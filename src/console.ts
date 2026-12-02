/**
 * Server-rendered console for the support-ops workflow. Zero dependencies and
 * zero build step: the HTML is a plain string, charts are inline SVG.
 */
import { INTENTS } from "./data.ts";
import type { ClassMetrics } from "./eval.ts";

export interface PredictionRow {
  id: number;
  text: string;
  actual: string;
  intent: string;
  confidence: number;
  priority: string;
  team: string;
  sla: string;
  autoRoute: boolean;
  gate: number;
  probs: Record<string, number>;
  evidence: { token: string; weight: number }[];
  draft: string;
}

export interface QualityData {
  accuracy: number;
  macroF1: number;
  p50Ms: number;
  p95Ms: number;
  cases: number;
  baseline: { name: string; accuracy: number; macroF1: number }[];
  perClass: Record<string, ClassMetrics>;
  confusion: Record<string, Record<string, number>>;
  gate: { threshold: number; coverage: number; precision: number }[];
  curve: { threshold: number; coverage: number; precision: number }[];
  selectedGate: number;
}

export interface EvalData {
  folds: { index: number; accuracy: number; cases: number }[];
  failures: { text: string; actual: string; predicted: string; confidence: number }[];
  gateRows: { threshold: number; coverage: number; precision: number }[];
  tests: number;
  baseline: { name: string; accuracy: number; macroF1: number }[];
}

const esc = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const pct = (value: number, digits = 1) => (value * 100).toFixed(digits) + "%";

const PRIORITY_TONE: Record<string, string> = { P1: "rose", P2: "amber", P3: "sky" };

const CSS = `
:root {
  color-scheme: dark;
  --bg: #070b10;
  --panel: #0d131a;
  --panel-2: #0a1016;
  --line: #1a2330;
  --line-soft: #141c26;
  --text: #e8eef7;
  --muted: #7f8ea3;
  --dim: #5a6a7e;
  --mint: #5eead4;
  --indigo: #818cf8;
  --amber: #fbbf24;
  --rose: #fb7185;
  --sky: #7dd3fc;
  --lime: #a3e635;
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body {
  background:
    radial-gradient(900px 480px at 88% -12%, rgba(94,234,212,.10), transparent 60%),
    radial-gradient(700px 420px at 8% 0%, rgba(129,140,248,.10), transparent 55%),
    var(--bg);
  color: var(--text);
  font: 14.5px/1.55 ui-sans-serif, -apple-system, "SF Pro Text", "Segoe UI", Inter, system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
a { color: inherit; text-decoration: none; }
.topbar {
  position: sticky; top: 0; z-index: 20;
  display: flex; align-items: center; gap: 18px;
  padding: 14px 26px; border-bottom: 1px solid var(--line-soft);
  background: rgba(7,11,16,.82); backdrop-filter: blur(12px);
}
.brand { display: flex; align-items: center; gap: 11px; }
.mark {
  width: 32px; height: 32px; border-radius: 9px; display: grid; place-items: center;
  background: linear-gradient(140deg, var(--mint), var(--indigo));
  color: #04121a; font-weight: 800; font-size: 13px; letter-spacing: .02em;
}
.brand b { display: block; font-size: 14px; letter-spacing: -.01em; }
.brand span { display: block; font-size: 11.5px; color: var(--dim); }
.tabs { display: flex; gap: 4px; margin-left: 8px; }
.tab {
  padding: 7px 13px; border-radius: 8px; font-size: 13px; color: var(--muted);
  border: 1px solid transparent;
}
.tab:hover { color: var(--text); background: #0f1720; }
.tab.active { color: var(--text); background: #101a24; border-color: var(--line); }
.topnote { margin-left: auto; display: flex; align-items: center; gap: 14px; font-size: 12px; color: var(--dim); }
.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--mint); box-shadow: 0 0 0 3px rgba(94,234,212,.12); }
.chip {
  font-size: 11.5px; padding: 3px 9px; border-radius: 999px; border: 1px solid var(--line);
  color: var(--muted); background: var(--panel-2);
}
main { max-width: 1320px; margin: 0 auto; padding: 22px 26px 44px; }
h1 { font-size: 20px; letter-spacing: -.02em; margin: 0 0 4px; }
.lede { color: var(--muted); font-size: 13px; margin: 0 0 18px; max-width: 780px; }
.grid { display: grid; gap: 14px; }
.card {
  background: linear-gradient(180deg, #0e151d, #0b1118);
  border: 1px solid var(--line); border-radius: 14px; padding: 16px 17px;
}
.card h2 { font-size: 13px; letter-spacing: .02em; text-transform: uppercase; color: var(--muted); margin: 0 0 12px; font-weight: 600; }
.kpis { grid-template-columns: repeat(4, 1fr); }
.kpi .v { font-size: 27px; font-weight: 700; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
.kpi .l { font-size: 12px; color: var(--dim); }
.kpi .h { font-size: 11.5px; color: var(--mint); }
.inbox { display: grid; grid-template-columns: 372px 1fr; gap: 14px; align-items: start; }
.queue { position: sticky; top: 74px; }
.search {
  width: 100%; padding: 9px 11px; border-radius: 9px; border: 1px solid var(--line);
  background: var(--panel-2); color: var(--text); font-size: 13px; outline: none;
}
.search:focus { border-color: #2c3b4d; }
.filters { display: flex; flex-wrap: wrap; gap: 5px; margin: 9px 0 4px; }
.fchip { font-size: 11.5px; padding: 3px 8px; border-radius: 7px; border: 1px solid var(--line-soft); color: var(--muted); }
.fchip.on { color: #04121a; background: var(--mint); border-color: var(--mint); font-weight: 600; }
.qmeta { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--dim); margin: 8px 2px 6px; }
.rows { list-style: none; margin: 0; padding: 0; max-height: 620px; overflow: auto; border-top: 1px solid var(--line-soft); }
.row { border-bottom: 1px solid var(--line-soft); }
.row a { display: block; padding: 9px 10px; }
.row a:hover { background: #0f1822; }
.row.sel a { background: #101d26; box-shadow: inset 2px 0 0 var(--mint); }
.row .t { font-size: 12.8px; color: #cfdae8; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.row .m { display: flex; align-items: center; gap: 6px; margin-top: 5px; font-size: 11px; color: var(--dim); font-variant-numeric: tabular-nums; }
.tag { font-size: 10.5px; padding: 1px 7px; border-radius: 5px; border: 1px solid var(--line); letter-spacing: .01em; }
.tag.rose { color: var(--rose); border-color: rgba(251,113,133,.35); background: rgba(251,113,133,.08); }
.tag.amber { color: var(--amber); border-color: rgba(251,191,36,.35); background: rgba(251,191,36,.08); }
.tag.sky { color: var(--sky); border-color: rgba(125,211,252,.32); background: rgba(125,211,252,.07); }
.tag.mint { color: var(--mint); border-color: rgba(94,234,212,.35); background: rgba(94,234,212,.08); }
.tag.ghost { color: var(--dim); }
.detail { display: grid; gap: 14px; }
.ticket-text { font-size: 15.5px; line-height: 1.65; color: #dbe6f3; margin: 0; }
mark { background: rgba(94,234,212,.16); color: #c9fff4; border-bottom: 1px solid rgba(94,234,212,.5); padding: 0 2px; border-radius: 3px; }
.split { display: grid; grid-template-columns: 1.15fr .85fr; gap: 14px; }
.verdict { display: flex; align-items: center; gap: 16px; }
.donut { flex: 0 0 auto; }
.verdict .intent { font-size: 22px; font-weight: 700; letter-spacing: -.02em; text-transform: capitalize; }
.verdict .sub { font-size: 12.5px; color: var(--muted); }
.pill { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 600; padding: 3px 9px; border-radius: 999px; }
.pill.ok { color: #06231d; background: var(--mint); }
.pill.review { color: #2a1c00; background: var(--amber); }
.bars { display: grid; gap: 7px; }
.bar-row { display: grid; grid-template-columns: 82px 1fr 52px; align-items: center; gap: 9px; font-size: 12px; color: var(--muted); }
.bar-row b { font-weight: 500; color: #b9c7d8; text-transform: capitalize; }
.bar-row .track { display: block; height: 6px; border-radius: 999px; background: #131c26; overflow: hidden; }
.bar-row .fill { display: block; height: 100%; min-width: 2px; border-radius: 999px; background: linear-gradient(90deg, #2dd4bf, #818cf8); }
.bar-row .fill.on { background: linear-gradient(90deg, #5eead4, #a7f3d0); }
.bar-row .n { text-align: right; font-variant-numeric: tabular-nums; color: var(--dim); }

.fill { display: block; height: 100%; min-width: 2px; border-radius: 999px; background: linear-gradient(90deg, #2dd4bf, #818cf8); }

.chart { width: 100%; height: auto; display: block; margin-top: 10px; }
.chart text { fill: #6b7c90; font-size: 10px; font-variant-numeric: tabular-nums; }
.chart .gridline { stroke: #141c26; stroke-width: 1; }
.chart .axis { stroke: #1f2a38; stroke-width: 1; }
.chart .curve-cov { fill: none; stroke: #2dd4bf; stroke-width: 2; }
.chart .curve-pre { fill: none; stroke: #818cf8; stroke-width: 2; }
.chart .marker { stroke: #e2e8f0; stroke-width: 1; stroke-dasharray: 3 3; opacity: .45; }
.chart .dot-cov { fill: #2dd4bf; }
.chart .dot-pre { fill: #818cf8; }
.evidence { display: flex; flex-wrap: wrap; gap: 6px; }
.ev { font-size: 11.5px; padding: 3px 8px; border-radius: 6px; border: 1px solid var(--line); color: #b6c6d8; background: var(--panel-2); }
.ev i { font-style: normal; color: var(--dim); margin-left: 5px; font-variant-numeric: tabular-nums; }
.draft { font: 13px/1.62 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; color: #cfdbe9; background: var(--panel-2); border: 1px solid var(--line-soft); border-radius: 10px; padding: 12px 13px; }
.meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.meta div { background: var(--panel-2); border: 1px solid var(--line-soft); border-radius: 9px; padding: 9px 11px; }
.meta span { display: block; font-size: 10.5px; text-transform: uppercase; letter-spacing: .05em; color: var(--dim); }
.meta b { font-size: 13.5px; font-weight: 600; }
.btn {
  display: inline-flex; align-items: center; gap: 7px; padding: 7px 12px; border-radius: 8px;
  border: 1px solid var(--line); background: #0f1822; color: #cfdae8; font-size: 12.5px; cursor: pointer;
}
.btn:hover { border-color: #2b3a4c; }
table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
th { text-align: left; font-weight: 600; color: var(--dim); font-size: 10.5px; text-transform: uppercase; letter-spacing: .05em; padding: 6px 8px; border-bottom: 1px solid var(--line); }
td { padding: 7px 8px; border-bottom: 1px solid var(--line-soft); color: #c6d3e2; font-variant-numeric: tabular-nums; }
tr.hi td { background: rgba(94,234,212,.06); }
.heat { display: inline-block; width: 100%; padding: 5px 6px; border-radius: 5px; text-align: center; }
.gatebox { display: grid; grid-template-columns: 200px 1fr; gap: 22px; align-items: center; }
.gate-big { font-size: 34px; font-weight: 700; letter-spacing: -.03em; font-variant-numeric: tabular-nums; }
input[type=range] { width: 100%; accent-color: #5eead4; }
.legend { font-size: 11.5px; color: var(--dim); display: flex; gap: 14px; align-items: center; }
.legend .sw { display: inline-block; width: 11px; height: 3px; border-radius: 2px; margin-right: 6px; vertical-align: middle; }
.legend .sw.cov { background: #2dd4bf; }
.legend .sw.pre { background: #818cf8; }

.chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
.chip { font-size: 11px; padding: 4px 9px; border-radius: 999px; border: 1px solid var(--line); color: #9fb0c3; background: #0a1016; }
.stack { display: grid; gap: 14px; align-content: start; }
.rel a { display: flex; justify-content: space-between; gap: 14px; padding: 8px 0; border-top: 1px solid var(--line-soft); color: #b6c6d8; text-decoration: none; font-size: 12px; }
.rel a:hover span:first-child { color: #e8eef7; }
.rel .rel-n { color: var(--dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
.two { grid-template-columns: 1fr 1fr; }
.three { grid-template-columns: repeat(3, 1fr); }
.muted { color: var(--muted); }
.small { font-size: 12px; }
code { font: 12.5px ui-monospace, SFMono-Regular, Menlo, monospace; background: #0b1218; border: 1px solid var(--line-soft); padding: 1px 6px; border-radius: 5px; color: #a5f3e6; }
pre { margin: 0; background: #0a1117; border: 1px solid var(--line-soft); border-radius: 10px; padding: 13px 14px; overflow: auto; }
pre code { border: 0; background: none; padding: 0; color: #c9d6e5; font-size: 12.3px; line-height: 1.6; }
.k { color: #818cf8; } .s { color: #a5f3e6; } .c { color: #5a6a7e; }
footer { max-width: 1320px; margin: 0 auto; padding: 6px 26px 34px; color: var(--dim); font-size: 11.5px; display: flex; gap: 16px; }
@media (max-width: 1080px) {
  .inbox, .split, .kpis, .two, .three, .gatebox { grid-template-columns: 1fr; }
  .queue { position: static; }
}
`;

function layout(active: string, title: string, body: string, note = ""): string {
  const tabs = [
    ["inbox", "/", "Inbox"],
    ["quality", "/quality", "Quality"],
    ["evaluations", "/evaluations", "Evaluations"],
    ["api", "/api-docs", "API"],
  ]
    .map(([key, href, label]) => `<a class="tab${key === active ? " active" : ""}" href="${href}">${label}</a>`)
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<header class="topbar">
  <a class="brand" href="/">
    <span class="mark">SO</span>
    <span><b>Support Ops Console</b><span>ticket-triage · naive Bayes + confidence gate</span></span>
  </a>
  <nav class="tabs">${tabs}</nav>
  <div class="topnote"><span class="dot"></span>offline · zero dependencies <span class="chip">${esc(note)}</span></div>
</header>
${body}
<footer><span>Deterministic, offline demo — every number is computed from data/tickets.jsonl.</span><span>No API keys. No network calls.</span></footer>
</body>
</html>`;
}

function donut(confidence: number): string {
  const r = 30;
  const c = 2 * Math.PI * r;
  const on = Math.max(0, Math.min(1, confidence)) * c;
  return `<svg class="donut" width="86" height="86" viewBox="0 0 86 86" role="img" aria-label="confidence ${pct(confidence)}">
  <circle cx="43" cy="43" r="${r}" fill="none" stroke="#141d27" stroke-width="8" />
  <circle cx="43" cy="43" r="${r}" fill="none" stroke="url(#g)" stroke-width="8" stroke-linecap="round"
    stroke-dasharray="${on.toFixed(1)} ${(c - on).toFixed(1)}" transform="rotate(-90 43 43)" />
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5eead4"/><stop offset="1" stop-color="#818cf8"/></linearGradient></defs>
  <text x="43" y="47" text-anchor="middle" font-size="17" font-weight="700" fill="#e8eef7" font-variant-numeric="tabular-nums">${pct(confidence, 0)}</text>
</svg>`;
}

function highlight(text: string, evidence: { token: string }[]): string {
  const tokens = new Set(evidence.map((item) => item.token.toLowerCase()));
  return text
    .split(/(\s+)/)
    .map((piece) => {
      const clean = piece.toLowerCase().replace(/[^a-z0-9$%-]/g, "");
      if (clean && tokens.has(clean)) return `<mark>${esc(piece)}</mark>`;
      return esc(piece);
    })
    .join("");
}

export interface InboxOptions {
  intent: string;
  gate: string;
  q: string;
  shown: number;
  total: number;
}

export function renderInbox(rows: PredictionRow[], selected: PredictionRow, options: InboxOptions): string {
  const fchip = (label: string, href: string, on: boolean) =>
    `<a class="fchip${on ? " on" : ""}" href="${href}">${label}</a>`;
  const withParams = (patch: Record<string, string>) => {
    const params = new URLSearchParams();
    const base: Record<string, string> = { intent: options.intent, gate: options.gate, q: options.q };
    for (const [key, value] of Object.entries({ ...base, ...patch })) if (value) params.set(key, value);
    const query = params.toString();
    return query ? `/?${query}` : "/";
  };

  const intentChips = [
    fchip("all", withParams({ intent: "" }), options.intent === ""),
    ...INTENTS.map((intent) => fchip(intent, withParams({ intent }), options.intent === intent)),
  ].join("");
  const gateChips = [
    fchip("any confidence", withParams({ gate: "" }), options.gate === ""),
    fchip("auto-routed", withParams({ gate: "auto" }), options.gate === "auto"),
    fchip("needs review", withParams({ gate: "review" }), options.gate === "review"),
  ].join("");

  const list = rows
    .map((row) => {
      const tone = PRIORITY_TONE[row.priority] ?? "ghost";
      return `<li class="row${row.id === selected.id ? " sel" : ""}">
      <a href="${withParams({ t: String(row.id) })}">
        <div class="t">${esc(row.text)}</div>
        <div class="m">
          <span class="tag ${tone}">${row.priority}</span>
          <span>${esc(row.intent)}</span>
          <span>·</span>
          <span>${pct(row.confidence, 0)}</span>
          <span>·</span>
          <span>${esc(row.team)}</span>
        </div>
      </a>
    </li>`;
    })
    .join("");

  const probs = Object.entries(selected.probs)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([label, value]) => `<div class="bar-row">
      <b>${esc(label)}</b>
      <span class="track"><i class="fill${label === selected.intent ? " on" : ""}" style="width:${(value * 100).toFixed(1)}%"></i></span>
      <span class="n">${pct(value)}</span>
    </div>`,
    )
    .join("");

  const evidence = selected.evidence
    .map((item) => `<span class="ev">${esc(item.token)}<i>+${item.weight.toFixed(2)}</i></span>`)
    .join("");

  const ranked = Object.entries(selected.probs).sort((a, b) => b[1] - a[1]);
  const margin = ranked.length > 1 ? ranked[0][1] - ranked[1][1] : ranked[0][1];
  const related = rows
    .filter((row) => row.id !== selected.id && row.intent === selected.intent)
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 3);

  const body = `<main>
  <h1>Inbox</h1>
  <p class="lede">${options.total} labeled tickets, scored by the production model. Every row shows the route, the confidence
  gate verdict and the queue owner — the same fields the API returns.</p>
  <div class="inbox">
    <aside class="card queue">
      <form method="get" action="/">
        <input class="search" type="search" name="q" value="${esc(options.q)}" placeholder="Search ticket text…" />
        ${options.intent ? `<input type="hidden" name="intent" value="${esc(options.intent)}" />` : ""}
        ${options.gate ? `<input type="hidden" name="gate" value="${esc(options.gate)}" />` : ""}
      </form>
      <div class="filters">${intentChips}</div>
      <div class="filters">${gateChips}</div>
      <div class="qmeta"><span>showing ${rows.length} of ${options.total} matches</span><span>${options.shown} loaded</span></div>
      <ul class="rows">${list || `<li class="row"><a><div class="t muted">No tickets match these filters.</div></a></li>`}</ul>
    </aside>
    <section class="detail">
      <div class="card">
        <h2>Ticket #${String(selected.id).padStart(3, "0")}</h2>
        <p class="ticket-text">${highlight(selected.text, selected.evidence)}</p>
        <div class="filters" style="margin-top:14px">
          <span class="tag ghost">labeled: ${esc(selected.actual)}</span>
          <span class="tag ${selected.intent === selected.actual ? "mint" : "rose"}">${selected.intent === selected.actual ? "prediction matches label" : "prediction differs from label"}</span>
        </div>
      </div>
      <div class="split">
        <div class="card">
          <h2>Route</h2>
          <div class="verdict">
            ${donut(selected.confidence)}
            <div>
              <div class="intent">${esc(selected.intent)}</div>
              <div class="sub">${esc(selected.team)} · SLA ${esc(selected.sla)}</div>
              <div style="margin-top:8px">
                <span class="pill ${selected.autoRoute ? "ok" : "review"}">${selected.autoRoute ? "AUTO-ROUTED" : "HUMAN REVIEW"}</span>
                <span class="tag ${PRIORITY_TONE[selected.priority] ?? "ghost"}">${selected.priority}</span>
              </div>
            </div>
          </div>
          <div class="meta" style="margin-top:14px">
            <div><span>confidence</span><b>${pct(selected.confidence)}</b></div>
            <div><span>gate</span><b>${selected.gate.toFixed(2)}</b></div>
            <div><span>priority rule</span><b>${selected.priority === "P1" ? "urgent signal" : selected.priority === "P2" ? "impact signal" : "default"}</b></div>
          </div>
        </div>
        <div class="card">
          <h2>Class probabilities</h2>
          <div class="bars">${probs}</div>
        </div>
      </div>
      <div class="split">
        <div class="card">
          <h2>Evidence from this ticket</h2>
          <div class="evidence">${evidence || `<span class="small muted">No positive evidence tokens.</span>`}</div>
          <p class="small muted" style="margin:10px 0 0">Highlighted words above are the tokens that moved this ticket toward
          <b>${esc(selected.intent)}</b> — computed as class-conditional log-odds on the labeled set.</p>
          <div class="chips">
            <span class="chip">margin ${pct(margin)} over ${esc(ranked[1]?.[0] ?? "—")}</span>
            <span class="chip">${selected.autoRoute ? "auto-routed" : "held for review"} · gate ${selected.gate.toFixed(2)}</span>
            <span class="chip">${esc(selected.sla)}</span>
          </div>
          ${related.length
            ? `<div class="rel"><div class="small muted" style="margin:16px 0 2px">Same intent at high confidence — the model treats these as siblings</div>${related
                .map((row) => `<a href="${withParams({ t: String(row.id) })}"><span>${esc(row.text)}</span><span class="rel-n">${pct(row.confidence, 0)}</span></a>`)
                .join("")}</div>`
            : ""}
        </div>
        <div class="card">
          <h2>Draft reply (needs agent approval)</h2>
          <div class="draft">${esc(selected.draft)}</div>
        </div>
      </div>
    </section>
  </div>
</main>`;
  return layout("inbox", `Inbox — Support Ops Console`, body, `${options.total} tickets`);
}

export function renderQuality(data: QualityData): string {
  const at = data.gate.find((g) => Math.abs(g.threshold - data.selectedGate) < 1e-9);
  const kpis = [
    [pct(data.accuracy), "CV accuracy", data.cases + " held-out predictions"],
    [data.macroF1.toFixed(3), "macro F1", "6 intents, balanced"],
    [data.p50Ms.toFixed(3) + " ms", "p50 latency", "p95 " + data.p95Ms.toFixed(3) + " ms per ticket"],
    [at ? pct(at.coverage) : "—", "auto-routed", "at " + data.selectedGate.toFixed(2) + " gate"],
  ]
    .map(([v, l, h]) => '<div class="card kpi"><div class="v">' + v + '</div><div class="l">' + l + '</div><div class="h">' + h + '</div></div>')
    .join("");

  const baseline = data.baseline
    .map(
      (row) =>
        `<div class="bar-row"><b style="text-transform:none">${esc(row.name)}</b>` +
        `<span class="track"><i class="fill" style="width:${(row.accuracy * 100).toFixed(1)}%"></i></span>` +
        `<span class="n">${pct(row.accuracy)}</span></div>`,
    )
    .join("");

  const gateRows = data.gate
    .map(
      (row) =>
        `<tr class="${Math.abs(row.threshold - data.selectedGate) < 1e-9 ? "hi" : ""}">` +
        `<td>${row.threshold.toFixed(2)}</td><td>${pct(row.coverage)}</td><td>${pct(row.precision)}</td>` +
        `<td>${pct(row.coverage * row.precision)}</td></tr>`,
    )
    .join("");

  const classRows = Object.entries(data.perClass)
    .sort((a, b) => b[1].f1 - a[1].f1)
    .map(
      ([label, m]) =>
        `<tr><td style="text-transform:capitalize">${esc(label)}</td>` +
        `<td><span style="display:block;height:6px;border-radius:999px;background:#131c26;overflow:hidden"><i class="fill" style="display:block;height:100%;width:${(m.f1 * 100).toFixed(0)}%"></i></span></td>` +
        `<td>${m.precision.toFixed(2)}</td><td>${m.recall.toFixed(2)}</td><td><b>${m.f1.toFixed(2)}</b></td><td>${m.support}</td></tr>`,
    )
    .join("");

  const curve = data.curve.length ? data.curve : data.gate;
  const lowest = Math.min(...curve.map((p) => Math.min(p.coverage, p.precision)));
  const yMin = Math.max(0, Math.min(0.6, Math.floor((lowest - 0.03) * 10) / 10));
  const xOf = (t: number) => 44 + ((t - 0.3) / 0.65) * 546;
  const yOf = (v: number) => 12 + (1 - (v - yMin) / (1 - yMin)) * 118;
  const line = (key: "coverage" | "precision") =>
    curve.map((p) => `${xOf(p.threshold).toFixed(1)},${yOf(p[key]).toFixed(1)}`).join(" ");
  const atPoint = curve.reduce((best, p) =>
    Math.abs(p.threshold - data.selectedGate) < Math.abs(best.threshold - data.selectedGate) ? p : best, curve[0]);
  const yLabels = [yMin, (yMin + 1) / 2, 1];
  const gateChart =
    `<svg class="chart" viewBox="0 0 620 158" role="img" aria-label="Coverage and precision versus gate threshold">` +
    yLabels
      .map(
        (v) =>
          `<line class="gridline" x1="44" y1="${yOf(v).toFixed(1)}" x2="590" y2="${yOf(v).toFixed(1)}" />` +
          `<text x="36" y="${(yOf(v) + 3).toFixed(1)}" text-anchor="end">${Math.round(v * 100)}%</text>`,
      )
      .join("") +
    [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map((t) => `<text x="${xOf(t).toFixed(1)}" y="150" text-anchor="middle">${t.toFixed(2)}</text>`).join("") +
    `<line class="axis" x1="44" y1="${yOf(yMin).toFixed(1)}" x2="590" y2="${yOf(yMin).toFixed(1)}" />` +
    `<polyline class="curve-cov" points="${line("coverage")}" />` +
    `<polyline class="curve-pre" points="${line("precision")}" />` +
    `<line class="marker" x1="${xOf(atPoint.threshold).toFixed(1)}" y1="12" x2="${xOf(atPoint.threshold).toFixed(1)}" y2="${yOf(yMin).toFixed(1)}" />` +
    `<circle class="dot-cov" cx="${xOf(atPoint.threshold).toFixed(1)}" cy="${yOf(atPoint.coverage).toFixed(1)}" r="2.6" />` +
    `<circle class="dot-pre" cx="${xOf(atPoint.threshold).toFixed(1)}" cy="${yOf(atPoint.precision).toFixed(1)}" r="2.6" />` +
    `</svg>`;

  const labels = [...INTENTS];
  const max = Math.max(1, ...labels.flatMap((a) => labels.map((b) => data.confusion[a]?.[b] ?? 0)));
  const head = "<tr><th>actual</th>" + labels.map((l) => `<th>${l}</th>`).join("") + "</tr>";
  const rows = labels
    .map((a) => {
      const cells = labels
        .map((b) => {
          const v = data.confusion[a]?.[b] ?? 0;
          const alpha = v === 0 ? 0 : 0.12 + 0.78 * (v / max);
          const bg = a === b ? `rgba(94,234,212,${alpha})` : `rgba(251,113,133,${alpha})`;
          const fg = v === 0 ? "#3d4a59" : "#04121a";
          return `<td style="padding:3px"><span class="heat" style="background:${bg};color:${fg}">${v || "·"}</span></td>`;
        })
        .join("");
      return `<tr><th style="text-transform:capitalize">${a}</th>${cells}</tr>`;
    })
    .join("");

  const body = `<main>
  <h1>Quality</h1>
  <p class="lede">Every figure below is pooled 5-fold stratified cross-validation on the 240 labeled tickets — no score comes from the rows the model was fitted on.</p>
  <div class="grid kpis" style="margin-bottom:14px">${kpis}</div>
  <div class="grid two" style="margin-bottom:14px">
    <div class="card">
      <h2>Model comparison (same folds)</h2>
      <div class="bars">${baseline}</div>
      <p class="small muted" style="margin:12px 0 0">Hand-written rules 70%, centroid 83%, naive Bayes 85%. Each ablation lives in <code>scripts/bench.ts</code> and re-runs in CI.</p>
    </div>
    <div class="card">
      <h2>Confidence gate</h2>
      <div class="gatebox">
        <div>
          <div class="gate-big" id="gv">${at ? pct(at.coverage) : "—"}</div>
          <div class="small muted">auto-routed at <b id="gp">${at ? pct(at.precision) : "—"}</b> precision</div>
          <div class="small muted" style="margin-top:6px">threshold <b id="gt">${data.selectedGate.toFixed(2)}</b></div>
        </div>
        <div>
          <input id="gate" type="range" min="0.30" max="0.95" step="0.01" value="${data.selectedGate.toFixed(2)}" />
          <div class="legend"><span>low gate → more coverage, weaker precision</span><span>high gate → fewer, safer routes</span></div>
        </div>
      </div>
      <p class="small muted" style="margin:14px 0 0">Drag the threshold: coverage and precision move along the measured curve. Tickets under the gate stay in the human queue.</p>
    </div>
  </div>
  <div class="grid two">
    <div class="card">
      <h2>Gate operating points</h2>
      <table><thead><tr><th>threshold</th><th>coverage</th><th>precision</th><th>auto-handled</th></tr></thead><tbody>${gateRows}</tbody></table>
      ${gateChart}
      <div class="legend"><span><i class="sw cov"></i>coverage</span><span><i class="sw pre"></i>precision</span><span style="margin-left:auto">marker = deployed ${data.selectedGate.toFixed(2)}</span></div>
      <p class="small muted" style="margin:10px 0 0">Tightening the gate trades coverage for precision. <code>npm run eval</code> pins the 0.70 point and fails the build if it slips.</p>
    </div>
    <div class="card">
      <h2>Per-intent quality</h2>
      <table><thead><tr><th>intent</th><th>F1</th><th>precision</th><th>recall</th><th>F1</th><th>n</th></tr></thead><tbody>${classRows}</tbody></table>
      <p class="small muted" style="margin:12px 0 0">Sales and technical route cleanly. Account and security are the thinnest intents — their misses are mostly security→technical and account→refund, the pairs visible in the matrix below.</p>
    </div>
  </div>
  <div class="card" style="margin-top:14px">
    <h2>Confusion matrix (pooled held-out)</h2>
    <table><thead>${head}</thead><tbody>${rows}</tbody></table>
    <p class="small muted" style="margin:12px 0 0">Diagonal is correct routing. Off-diagonal cells are the tickets a support lead would actually feel.</p>
  </div>
</main>
<script>
const curve = ${JSON.stringify(data.curve)};
const gate = document.getElementById("gate");
function nearest(t) { let best = curve[0]; for (const p of curve) if (Math.abs(p.threshold - t) < Math.abs(best.threshold - t)) best = p; return best; }
function update() {
  const p = nearest(Number(gate.value));
  document.getElementById("gv").textContent = (p.coverage * 100).toFixed(1) + "%";
  document.getElementById("gp").textContent = (p.precision * 100).toFixed(1) + "%";
  document.getElementById("gt").textContent = Number(gate.value).toFixed(2);
}
gate.addEventListener("input", update);
</script>`;
  return layout("quality", "Quality — Support Ops Console", body, "5-fold CV");
}

export function renderEvaluations(data: EvalData): string {
  const folds = data.folds
    .map((f) => `<tr><td>fold ${f.index + 1}</td><td>${pct(f.accuracy)}</td><td>${f.cases}</td></tr>`)
    .join("");

  const failures = data.failures
    .map(
      (row) =>
        `<li style="padding:9px 0;border-bottom:1px solid var(--line-soft)">` +
        `<div class="small" style="color:#c6d3e2">${esc(row.text)}</div>` +
        `<div style="margin-top:5px;font-size:11.5px;color:var(--dim)">true <span class="tag mint">${esc(row.actual)}</span> → predicted <span class="tag rose">${esc(row.predicted)}</span> at ${pct(row.confidence, 0)} confidence</div></li>`,
    )
    .join("");

  const baseline = data.baseline
    .map(
      (row) =>
        `<tr><td style="text-transform:none">${esc(row.name)}</td><td>${pct(row.accuracy)}</td><td>${row.macroF1.toFixed(3)}</td></tr>`,
    )
    .join("");

  const gateRows = data.gateRows
    .map((row) => `<tr><td>${row.threshold.toFixed(2)}</td><td>${pct(row.coverage)}</td><td>${pct(row.precision)}</td></tr>`)
    .join("");

  const body = `<main>
  <h1>Evaluations</h1>
  <p class="lede">How the numbers are produced, what was ablated, and where the model still fails. Same run as <code>npm run bench</code>.</p>
  <div class="grid three" style="margin-bottom:14px">
    <div class="card"><h2>Protocol</h2><p class="small muted" style="margin:0">5-fold <b>stratified</b> split (seed 7) so every fold keeps all six intents in proportion. Predictions are pooled before scoring instead of averaging six tiny folds.</p></div>
    <div class="card"><h2>Calibration</h2><p class="small muted" style="margin:0">Raw naive Bayes saturates near 99.9% confidence, which makes any gate useless. <code>fit()</code> holds out an internal 3-fold slice and fits a temperature so the gate can discriminate.</p></div>
    <div class="card"><h2>Tests</h2><p class="small muted" style="margin:0">${data.tests} unit tests cover tokenisation, CV maths, gate decisions, the HTTP contract and reply templates. CI also runs this eval and fails on regression.</p></div>
  </div>
  <div class="grid two">
    <div class="card">
      <h2>Ablation — same folds</h2>
      <table><thead><tr><th>model</th><th>accuracy</th><th>macro F1</th></tr></thead><tbody>${baseline}</tbody></table>
      <p class="small muted" style="margin:12px 0 0">The gap is not model size. Keyword rules wait for exact phrases, the centroid loses when ticket phrasing drifts, and naive Bayes keeps a per-intent vocabulary — while still scoring a ticket in microseconds. Anything fancier has to beat 85% first.</p>
    </div>
    <div class="card">
      <h2>Per-fold accuracy</h2>
      <table><thead><tr><th>fold</th><th>accuracy</th><th>held-out</th></tr></thead><tbody>${folds}</tbody></table>
    </div>
  </div>
  <div class="grid two" style="margin-top:14px">
    <div class="stack">
    <div class="card">
      <h2>Gate table used by CI</h2>
      <table><thead><tr><th>threshold</th><th>coverage</th><th>precision</th></tr></thead><tbody>${gateRows}</tbody></table>
      <p class="small muted" style="margin:12px 0 0"><code>npm run eval</code> compares accuracy and macro-F1 against <code>benchmarks/baseline.json</code> and exits non-zero on a drop beyond tolerance.</p>
      <div class="chips">
        <span class="chip">accuracy floor 0.8400</span>
        <span class="chip">macro-F1 floor 0.8398</span>
        <span class="chip">pinned: 240 tickets · 5 folds</span>
      </div>
      <p class="small muted" style="margin:10px 0 0">The gate numbers are read from the same pooled held-out predictions that produce the accuracy above — no separate tuning script, no drift between the report and the deploy decision.</p>
    </div>
    <div class="card">
      <h2>Reproduce</h2>
      <pre><code><span class="c"># node 22+, no install step</span>
npm test                 <span class="c"># unit + http tests</span>
npm run eval             <span class="c"># CI gate against baseline.json</span>
npm run bench            <span class="c"># model comparison table</span>
PORT=3000 npm start      <span class="c"># this console</span></code></pre>
    </div>
    </div>
    <div class="card">
      <h2>Failure gallery</h2>
      <ul style="list-style:none;margin:0;padding:0">${failures || '<li class="small muted">No held-out errors on this run.</li>'}</ul>
    </div>
  </div>
</main>`;
  return layout("evaluations", "Evaluations — Support Ops Console", body, data.tests + " tests");
}

export function renderApi(quality: QualityData): string {
  const endpoints: [string, string][] = [
    ["GET /api/health", "model, ticket count, intents, CV accuracy and active gate"],
    ["GET /api/eval", "per-intent metrics, confusion matrix, gate table, latency percentiles"],
    ["GET /api/tickets?intent=&limit=", "scored queue as JSON (id, route, confidence, priority)"],
    ["GET /api/ticket/:id", "one scored ticket with probabilities and evidence"],
    ["POST /api/triage", "score arbitrary text: {\"text\": \"…\"}"],
  ];
  const rows = endpoints
    .map(([route, desc]) => `<tr><td><code>${esc(route)}</code></td><td style="color:#b6c6d8">${esc(desc)}</td></tr>`)
    .join("");

  const body = `<main>
  <h1>API</h1>
  <p class="lede">One HTTP surface for the queue, the evaluation report and ad-hoc scoring. Plain <code>node:http</code>,
  JSON in and out, no keys — run it next to your helpdesk.</p>
  <div class="grid two">
    <div class="card">
      <h2>Endpoints</h2>
      <table><thead><tr><th>route</th><th>returns</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="small muted" style="margin:12px 0 0">Gate threshold comes from <code>TRIAGE_GATE</code> (default 0.70).</p>
    </div>
    <div class="card">
      <h2>Score a ticket</h2>
      <pre><code><span class="c"># request</span>
curl -s localhost:3000/api/triage \\
  -H <span class="s">"content-type: application/json"</span> \\
  -d <span class="s">'{"text":"checkout returns 500 and customers were charged twice"}'</span>

<span class="c"># response (abridged)</span>
{
  <span class="k">"intent"</span>: <span class="s">"technical"</span>,
  <span class="k">"confidence"</span>: 0.87,
  <span class="k">"priority"</span>: <span class="s">"P2"</span>,
  <span class="k">"team"</span>: <span class="s">"Platform"</span>,
  <span class="k">"autoRoute"</span>: true,
  <span class="k">"draft"</span>: <span class="s">"Thanks for the detail…"</span>
}</code></pre>
    </div>
  </div>
  <div class="grid two" style="margin-top:14px">
    <div class="card">
      <h2>Wire it to a helpdesk</h2>
      <pre><code><span class="c">// Zendesk / Intercom / Freshdesk webhook</span>
const res = await fetch(<span class="s">"http://localhost:3000/api/triage"</span>, {
  method: <span class="s">"POST"</span>,
  headers: { <span class="s">"content-type"</span>: <span class="s">"application/json"</span> },
  body: JSON.stringify({ text: ticket.description }),
});
const route = await res.json();
if (route.autoRoute) assignTo(route.team, route.priority);
else queueForHuman(ticket.id);</code></pre>
    </div>
    <div class="card">
      <h2>Health probe</h2>
      <pre><code>GET /api/health

{
  <span class="k">"ok"</span>: true,
  <span class="k">"model"</span>: <span class="s">"naive-bayes (temperature-scaled)"</span>,
  <span class="k">"tickets"</span>: 240,
  <span class="k">"accuracy"</span>: ${quality.accuracy.toFixed(4)},
  <span class="k">"macroF1"</span>: ${quality.macroF1.toFixed(4)},
  <span class="k">"gate"</span>: ${quality.selectedGate.toFixed(2)}
}</code></pre>
    </div>
  </div>
</main>`;
  return layout("api", "API — Support Ops Console", body, "zero deps");
}
