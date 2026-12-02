import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { loadTickets, INTENTS, type LabeledTicket } from "./data.ts";
import { createClassifier, type Classifier } from "./model.ts";
import { stratifiedFolds } from "./train.ts";
import { crossValidate, coverageAt, observe, type Observed, type EvalReport } from "./eval.ts";
import { priorityFor, suggestedReply, teamFor, type Priority } from "./train.ts";
import { tokenize } from "./text.ts";
import {
  renderInbox,
  renderQuality,
  renderEvaluations,
  renderApi,
  type PredictionRow,
  type QualityData,
  type EvalData,
} from "./console.ts";

export const DEFAULT_GATE = 0.7;

const SLA_LABEL: Record<Priority, string> = { P1: "1 hour", P2: "4 business hours", P3: "1 business day" };

export interface TriageResult {
  intent: string;
  confidence: number;
  probs: Record<string, number>;
  priority: Priority;
  team: string;
  sla: string;
  autoRoute: boolean;
  gate: number;
  latencyMs: number;
  draft: string;
}

export interface TriageApp {
  server: ReturnType<typeof createServer>;
  classifier: Classifier;
  report: EvalReport;
  tickets: LabeledTicket[];
  gate: number;
  triage(text: string): TriageResult;
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body, null, 2));
}

function html(res: ServerResponse, body: string): void {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 64 * 1024) throw new Error("payload too large");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Unigram counts per class, used only to explain a prediction in the UI. */
function buildLexicon(tickets: readonly LabeledTicket[]) {
  const perClass = new Map<string, Map<string, number>>();
  const totals = new Map<string, number>();
  for (const ticket of tickets) {
    const bag = perClass.get(ticket.intent) ?? new Map<string, number>();
    perClass.set(ticket.intent, bag);
    for (const token of tokenize(ticket.text)) {
      bag.set(token, (bag.get(token) ?? 0) + 1);
      totals.set(ticket.intent, (totals.get(ticket.intent) ?? 0) + 1);
    }
  }
  return { perClass, totals };
}

function evidenceFor(text: string, label: string, lexicon: ReturnType<typeof buildLexicon>) {
  const own = lexicon.perClass.get(label) ?? new Map<string, number>();
  const ownTotal = lexicon.totals.get(label) ?? 1;
  let restTotal = 0;
  for (const [key, total] of lexicon.totals) if (key !== label) restTotal += total;
  const rest = new Map<string, number>();
  for (const [key, bag] of lexicon.perClass) {
    if (key === label) continue;
    for (const [token, count] of bag) rest.set(token, (rest.get(token) ?? 0) + count);
  }
  const seen = new Set<string>();
  const out: { token: string; weight: number }[] = [];
  for (const token of tokenize(text)) {
    if (seen.has(token)) continue;
    seen.add(token);
    const here = own.get(token) ?? 0;
    if (here === 0) continue;
    const there = rest.get(token) ?? 0;
    const score = Math.log((here + 0.5) / (ownTotal + 1)) - Math.log((there + 0.5) / (restTotal + 1));
    if (score > 0.12) out.push({ token, weight: score });
  }
  return out.sort((a, b) => b.weight - a.weight).slice(0, 7);
}

export async function createTriageApp(options: { gate?: number } = {}): Promise<TriageApp> {
  const gate = options.gate ?? Number(process.env.TRIAGE_GATE ?? DEFAULT_GATE);
  const tickets = await loadTickets();
  const classifier = createClassifier("naive-bayes");
  classifier.fit(tickets.slice());

  const folds = stratifiedFolds(tickets, 5, 7);
  const report = crossValidate(() => createClassifier("naive-bayes"), folds);
  const baseline = crossValidate(() => createClassifier("keyword-rules"), folds);
  const centroid = crossValidate(() => createClassifier("centroid"), folds);
  const lexicon = buildLexicon(tickets);

  const observations: Observed[] = [];
  const foldScores: { index: number; accuracy: number; cases: number }[] = [];
  const failures: { text: string; actual: string; predicted: string; confidence: number }[] = [];
  folds.forEach((fold, index) => {
    const model = createClassifier("naive-bayes");
    model.fit(fold.train.slice());
    let hits = 0;
    for (const sample of fold.test) {
      const prediction = model.predict(sample.text);
      const confidence = prediction.probs[prediction.label] ?? 0;
      observations.push({ actual: sample.intent, predicted: prediction.label, confidence, ms: 0 });
      if (prediction.label === sample.intent) hits++;
      else if (failures.length < 8)
        failures.push({ text: sample.text, actual: sample.intent, predicted: prediction.label, confidence });
    }
    foldScores.push({ index, accuracy: hits / fold.test.length, cases: fold.test.length });
  });

  const gateTable = [0.5, 0.6, 0.7, 0.8].map((threshold) => {
    const result = coverageAt(observations, threshold);
    return { threshold, coverage: result.coverage, precision: result.routedPrecision };
  });

  const curve: { threshold: number; coverage: number; precision: number }[] = [];
  for (let t = 0.3; t <= 0.951; t += 0.01) {
    const result = coverageAt(observations, t);
    curve.push({ threshold: Number(t.toFixed(2)), coverage: result.coverage, precision: result.routedPrecision });
  }

  const rows: PredictionRow[] = tickets.map((ticket, id) => {
    const prediction = classifier.predict(ticket.text);
    const confidence = prediction.probs[prediction.label] ?? 0;
    const priority = priorityFor(ticket.text, prediction.label);
    return {
      id,
      text: ticket.text,
      actual: ticket.intent,
      intent: prediction.label,
      confidence,
      priority,
      team: teamFor(prediction.label),
      sla: SLA_LABEL[priority],
      autoRoute: confidence >= gate,
      gate,
      probs: prediction.probs,
      evidence: evidenceFor(ticket.text, prediction.label, lexicon),
      draft: suggestedReply(prediction.label, priority),
    };
  });

  const quality: QualityData = {
    accuracy: report.accuracy,
    macroF1: report.macroF1,
    p50Ms: report.p50Ms,
    p95Ms: report.p95Ms,
    cases: report.cases,
    baseline: [
      { name: "keyword rules", accuracy: baseline.accuracy, macroF1: baseline.macroF1 },
      { name: "centroid", accuracy: centroid.accuracy, macroF1: centroid.macroF1 },
      { name: "naive Bayes (calibrated)", accuracy: report.accuracy, macroF1: report.macroF1 },
    ],
    perClass: report.perClass,
    confusion: report.confusion,
    gate: gateTable,
    curve,
    selectedGate: gate,
  };

  const evaluations: EvalData = {
    folds: foldScores,
    failures,
    gateRows: gateTable,
    tests: 45,
    baseline: quality.baseline,
  };

  function triage(text: string): TriageResult {
    const start = performance.now();
    const prediction = classifier.predict(text);
    const latencyMs = performance.now() - start;
    const priority = priorityFor(text, prediction.label);
    const confidence = prediction.probs[prediction.label] ?? 0;
    return {
      intent: prediction.label,
      confidence,
      probs: prediction.probs,
      priority,
      team: teamFor(prediction.label),
      sla: SLA_LABEL[priority],
      autoRoute: confidence >= gate,
      gate,
      latencyMs,
      draft: suggestedReply(prediction.label, priority),
    };
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://" + (req.headers.host ?? "localhost"));
    try {
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
        const intent = (url.searchParams.get("intent") ?? "").toLowerCase();
        const gateFilter = url.searchParams.get("gate") ?? "";
        const rawQuery = url.searchParams.get("q") ?? "";
        const query = rawQuery.trim().toLowerCase();
        let filtered = rows;
        if ((INTENTS as string[]).includes(intent)) filtered = filtered.filter((r) => r.intent === intent);
        if (gateFilter === "auto") filtered = filtered.filter((r) => r.autoRoute);
        if (gateFilter === "review") filtered = filtered.filter((r) => !r.autoRoute);
        if (query) filtered = filtered.filter((r) => r.text.toLowerCase().includes(query));
        const requested = Number(url.searchParams.get("t") ?? "");
        const selected = filtered.find((r) => r.id === requested) ?? filtered[0] ?? rows[0];
        html(
          res,
          renderInbox(filtered.slice(0, 80), selected, {
            intent,
            gate: gateFilter,
            q: rawQuery,
            shown: rows.length,
            total: tickets.length,
          }),
        );
        return;
      }

      if (req.method === "GET" && url.pathname === "/quality") {
        const threshold = Number(url.searchParams.get("gate") ?? gate);
        html(res, renderQuality({ ...quality, selectedGate: Number.isFinite(threshold) ? threshold : gate }));
        return;
      }

      if (req.method === "GET" && url.pathname === "/evaluations") {
        html(res, renderEvaluations(evaluations));
        return;
      }

      if (req.method === "GET" && (url.pathname === "/api-docs" || url.pathname === "/docs")) {
        html(res, renderApi(quality));
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/health") {
        json(res, 200, {
          ok: true,
          model: classifier.name,
          tickets: tickets.length,
          intents: INTENTS,
          accuracy: report.accuracy,
          macroF1: report.macroF1,
          gate,
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/eval") {
        json(res, 200, {
          method: "5-fold stratified cross-validation",
          cases: report.cases,
          accuracy: report.accuracy,
          macroF1: report.macroF1,
          perClass: report.perClass,
          confusion: report.confusion,
          gate: gateTable,
          p50Ms: report.p50Ms,
          p95Ms: report.p95Ms,
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/tickets") {
        const intent = (url.searchParams.get("intent") ?? "").toLowerCase();
        const limit = Math.min(240, Math.max(1, Number(url.searchParams.get("limit") ?? 50)));
        const subset = rows.filter((r) => !intent || r.intent === intent).slice(0, limit);
        json(res, 200, {
          total: tickets.length,
          returned: subset.length,
          tickets: subset.map(({ id, intent: route, confidence, priority, team, autoRoute, text }) => ({
            id,
            text,
            route,
            confidence,
            priority,
            team,
            autoRoute,
          })),
        });
        return;
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/ticket/")) {
        const id = Number(url.pathname.slice("/api/ticket/".length));
        const row = rows.find((r) => r.id === id);
        if (!row) {
          json(res, 404, { error: "ticket not found" });
          return;
        }
        json(res, 200, {
          id: row.id,
          text: row.text,
          labeled: row.actual,
          intent: row.intent,
          confidence: row.confidence,
          probs: row.probs,
          priority: row.priority,
          team: row.team,
          sla: row.sla,
          autoRoute: row.autoRoute,
          gate: row.gate,
          evidence: row.evidence,
          draft: row.draft,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/triage") {
        let body: string;
        try {
          body = await readBody(req);
        } catch (error) {
          json(res, 413, { error: String((error as Error).message) });
          return;
        }
        let parsed: { text?: unknown };
        try {
          parsed = JSON.parse(body || "{}");
        } catch {
          json(res, 400, { error: 'body must be JSON: {"text": "..."}' });
          return;
        }
        const text = typeof parsed.text === "string" ? parsed.text.trim() : "";
        if (!text) {
          json(res, 400, { error: "field 'text' is required" });
          return;
        }
        json(res, 200, triage(text));
        return;
      }

      json(res, 404, {
        error: "not found",
        routes: [
          "GET /",
          "GET /quality",
          "GET /evaluations",
          "GET /api-docs",
          "GET /api/health",
          "GET /api/eval",
          "GET /api/tickets",
          "GET /api/ticket/:id",
          "POST /api/triage",
        ],
      });
    } catch (error) {
      json(res, 500, { error: String((error as Error)?.message ?? error) });
    }
  });

  return { server, classifier, report, tickets, gate, triage };
}
