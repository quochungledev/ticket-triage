import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { loadTickets, INTENTS, type LabeledTicket } from "./data.ts";
import { createClassifier, type Classifier } from "./model.ts";
import { stratifiedFolds } from "./train.ts";
import { crossValidate, coverageAt, observe, type Observed, type EvalReport } from "./eval.ts";
import { priorityFor, suggestedReply, teamFor, type Priority } from "./train.ts";
import { renderPage } from "./ui.ts";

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

/**
 * Builds the router: fits the production model on every labeled ticket, scores
 * it with 5-fold cross-validation (so the UI never quotes a training score),
 * and returns an unbound HTTP server the caller decides when to listen on.
 */
export async function createTriageApp(options: { gate?: number } = {}): Promise<TriageApp> {
  const gate = options.gate ?? Number(process.env.TRIAGE_GATE ?? DEFAULT_GATE);
  const tickets = await loadTickets();
  const classifier = createClassifier("naive-bayes");
  classifier.fit(tickets.slice());

  const folds = stratifiedFolds(tickets, 5, 7);
  const report = crossValidate(() => createClassifier("naive-bayes"), folds);
  const baseline = crossValidate(() => createClassifier("keyword-rules"), folds);

  const observations: Observed[] = [];
  for (const fold of folds) {
    const model = createClassifier("naive-bayes");
    model.fit(fold.train.slice());
    observations.push(...observe(model, fold.test));
  }
  const gateTable = [0.5, 0.6, 0.7, 0.8].map((threshold) => {
    const result = coverageAt(observations, threshold);
    return { threshold, coverage: result.coverage, precision: result.routedPrecision };
  });

  const samples = [
    "Our checkout API is returning 500 errors and two customers were charged twice — this is blocking sales today.",
    "Someone accessed our workspace from an unknown country last night, we need this investigated now.",
    "We're comparing vendors for 120 seats next quarter, can you share enterprise pricing and book a demo?",
  ];

  const page = renderPage({
    accuracy: report.accuracy,
    baselineAccuracy: baseline.accuracy,
    macroF1: report.macroF1,
    p50Ms: report.p50Ms,
    tickets: tickets.length,
    gate: gateTable,
    perClass: report.perClass,
    samples,
  });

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
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    try {
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(page);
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
        routes: ["GET /", "GET /api/health", "GET /api/eval", "POST /api/triage"],
      });
    } catch (error) {
      json(res, 500, { error: String((error as Error)?.message ?? error) });
    }
  });

  return { server, classifier, report, tickets, gate, triage };
}
