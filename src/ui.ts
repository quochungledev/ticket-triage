export interface PageData {
  accuracy: number;
  macroF1: number;
  baselineAccuracy: number;
  p50Ms: number;
  tickets: number;
  gate: { threshold: number; coverage: number; precision: number }[];
  perClass: Record<string, { precision: number; recall: number; f1: number; support: number }>;
  samples: string[];
}

const esc = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const pct = (value: number) => (value * 100).toFixed(1) + "%";

export function renderPage(data: PageData): string {
  const gateRows = data.gate
    .map(
      (row) => `<tr><td>${row.threshold.toFixed(2)}</td><td>${pct(row.coverage)}</td><td>${pct(row.precision)}</td></tr>`,
    )
    .join("");

  const classRows = Object.entries(data.perClass)
    .sort((a, b) => b[1].f1 - a[1].f1)
    .map(
      ([label, metric]) => `<li>
        <span class="cls">${label}</span>
        <span class="bar"><i style="width:${(metric.f1 * 100).toFixed(0)}%"></i></span>
        <span class="num">${metric.f1.toFixed(2)}</span>
      </li>`,
    )
    .join("");

  const chips = data.samples
    .map((sample) => `<button class="chip" type="button" data-sample="${esc(sample)}">${esc(sample)}</button>`)
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Triage — support inbox router</title>
<style>
  :root {
    color-scheme: dark;
    --bg: #0a0d12;
    --panel: #11161d;
    --panel-2: #0d1218;
    --line: #1d2530;
    --text: #e7edf5;
    --muted: #8290a3;
    --accent: #5eead4;
    --accent-2: #818cf8;
    --p1: #fb7185;
    --p2: #fbbf24;
    --p3: #7dd3fc;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: radial-gradient(1200px 600px at 80% -10%, #12202b 0%, var(--bg) 55%);
    color: var(--text);
    font: 15px/1.55 ui-sans-serif, -apple-system, "SF Pro Text", "Segoe UI", Inter, system-ui, sans-serif;
    min-height: 100vh;
  }
  .wrap { max-width: 1180px; margin: 0 auto; padding: 28px 28px 40px; }
  header { display: flex; align-items: center; gap: 14px; margin-bottom: 6px; }
  .mark {
    width: 34px; height: 34px; border-radius: 10px;
    background: linear-gradient(140deg, var(--accent), var(--accent-2));
    display: grid; place-items: center; color: #06121a; font-weight: 800;
  }
  h1 { font-size: 19px; margin: 0; letter-spacing: -0.01em; }
  .sub { color: var(--muted); font-size: 13px; margin: 0; }
  .status {
    margin-left: auto; display: inline-flex; align-items: center; gap: 8px;
    border: 1px solid var(--line); background: var(--panel-2);
    padding: 6px 12px; border-radius: 999px; font-size: 12.5px; color: var(--muted);
  }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 3px #5eead422; }
  .grid { display: grid; grid-template-columns: 1.55fr 1fr; gap: 20px; margin-top: 22px; align-items: start; }
  .card {
    background: var(--panel); border: 1px solid var(--line); border-radius: 16px; padding: 18px 18px 16px;
  }
  .card h2 { font-size: 12px; text-transform: uppercase; letter-spacing: .12em; color: var(--muted); margin: 0 0 12px; font-weight: 600; }
  textarea {
    width: 100%; min-height: 96px; resize: vertical; background: var(--panel-2); color: var(--text);
    border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; font: inherit; line-height: 1.5;
  }
  textarea:focus { outline: none; border-color: #2f4a5c; box-shadow: 0 0 0 3px #5eead415; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 4px; }
  .chip {
    background: #0f1620; color: var(--muted); border: 1px solid var(--line); border-radius: 999px;
    padding: 6px 11px; font: inherit; font-size: 12.5px; cursor: pointer; max-width: 100%;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .chip:hover { color: var(--text); border-color: #2b3a4a; }
  .row { display: flex; align-items: center; gap: 10px; margin-top: 14px; }
  button.go {
    background: linear-gradient(140deg, var(--accent), #7cc7f0); color: #05141b; border: 0; border-radius: 10px;
    padding: 9px 18px; font: inherit; font-weight: 650; cursor: pointer;
  }
  button.go:disabled { opacity: .6; cursor: progress; }
  .hint { color: var(--muted); font-size: 12.5px; }
  .hint.ok { color: var(--accent); }
  .hint.warn { color: var(--p2); }
  .baseline { margin: 0 0 14px; color: var(--muted); font-size: 12px; line-height: 1.5; }
  .baseline b { color: var(--text); font-weight: 600; }
  .result { margin-top: 18px; border-top: 1px solid var(--line); padding-top: 16px; display: none; }
  .result.on { display: block; }
  .verdict { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .intent { font-size: 26px; font-weight: 650; letter-spacing: -.02em; margin: 0; text-transform: capitalize; }
  .badge { font-size: 12px; font-weight: 700; padding: 3px 9px; border-radius: 6px; letter-spacing: .04em; }
  .P1 { background: #fb718522; color: var(--p1); border: 1px solid #fb718544; }
  .P2 { background: #fbbf2422; color: var(--p2); border: 1px solid #fbbf2444; }
  .P3 { background: #7dd3fc22; color: var(--p3); border: 1px solid #7dd3fc44; }
  .meta { color: var(--muted); font-size: 13px; margin: 6px 0 0; display: flex; gap: 14px; flex-wrap: wrap; }
  .meta b { color: var(--text); font-weight: 600; }
  .bars { margin: 16px 0 0; }
  .bars li { list-style: none; display: grid; grid-template-columns: 88px 1fr 52px; align-items: center; gap: 10px; margin-bottom: 7px; }
  .bars { padding: 0; }
  .bars .cls { font-size: 12.5px; color: var(--muted); text-transform: capitalize; }
  .bars .bar { height: 7px; background: #141c26; border-radius: 999px; overflow: hidden; }
  .bars .bar i { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, #2dd4bf, #60a5fa); }
  .bars li:first-child .cls { color: var(--text); font-weight: 600; }
  .bars .num { font-size: 12px; color: var(--muted); text-align: right; font-variant-numeric: tabular-nums; }
  .draft {
    margin-top: 16px; background: var(--panel-2); border: 1px solid var(--line); border-left: 2px solid var(--accent);
    border-radius: 10px; padding: 12px 14px; white-space: pre-wrap; font-size: 13.5px; color: #cbd5e1;
  }
  .draft-head { display: flex; align-items: center; justify-content: space-between; margin-top: 18px; }
  .draft-head span { font-size: 12px; text-transform: uppercase; letter-spacing: .12em; color: var(--muted); font-weight: 600; }
  .copy { background: none; border: 1px solid var(--line); color: var(--muted); border-radius: 7px; padding: 4px 10px; font: inherit; font-size: 12px; cursor: pointer; }
  .copy:hover { color: var(--text); }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 16px; }
  .stat { background: var(--panel-2); border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; }
  .stat b { display: block; font-size: 19px; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
  .stat span { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .08em; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; font-variant-numeric: tabular-nums; }
  th { text-align: left; color: var(--muted); font-weight: 600; padding: 0 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: .08em; }
  td { padding: 5px 0; border-top: 1px solid #161e28; color: #cbd5e1; }
  td:nth-child(n+2), th:nth-child(n+2) { text-align: right; }
  .classes { list-style: none; padding: 0; margin: 14px 0 0; }
  .classes li { display: grid; grid-template-columns: 74px 1fr 40px; gap: 9px; align-items: center; margin-bottom: 8px; }
  .classes .cls { font-size: 12.5px; text-transform: capitalize; color: var(--muted); }
  .classes .bar { height: 6px; background: #141c26; border-radius: 999px; overflow: hidden; }
  .classes .bar i { display: block; height: 100%; background: linear-gradient(90deg, #818cf8, #5eead4); border-radius: 999px; }
  .classes .num { font-size: 12px; color: var(--muted); text-align: right; font-variant-numeric: tabular-nums; }
  .foot { margin-top: 18px; color: #5c6b7d; font-size: 12px; display: flex; gap: 16px; flex-wrap: wrap; }
  .foot code { color: #93a4b8; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="mark">T</div>
    <div>
      <h1>Triage</h1>
      <p class="sub">Support inbox router · intent, priority, queue and a draft reply in one pass</p>
    </div>
    <div class="status"><span class="dot"></span> naive Bayes · ${pct(data.accuracy)} CV accuracy</div>
  </header>

  <div class="grid">
    <section class="card">
      <h2>Incoming ticket</h2>
      <textarea id="ticket" spellcheck="false">Our production checkout API is returning 500 errors on every request and the dashboard is down — customers cannot pay and we are losing revenue.</textarea>
      <div class="chips">${chips}</div>
      <div class="row">
        <button class="go" id="run" type="button">Triage ticket</button>
        <span class="hint" id="hint">Deterministic · runs offline · ~0.01 ms per ticket</span>
      </div>

      <div class="result" id="result">
        <div class="verdict">
          <p class="intent" id="intent">—</p>
          <span class="badge" id="priority">P3</span>
        </div>
        <p class="meta">
          <span>Queue <b id="team">—</b></span>
          <span>Confidence <b id="confidence">—</b></span>
          <span>Latency <b id="latency">—</b></span>
          <span>SLA <b id="sla">—</b></span>
        </p>
        <ul class="bars" id="bars"></ul>
        <div class="draft-head"><span>Draft reply</span><button class="copy" id="copy" type="button">Copy</button></div>
        <div class="draft" id="draft"></div>
      </div>
    </section>

    <aside class="card">
      <h2>Model card</h2>
      <div class="stats">
        <div class="stat"><b>${pct(data.accuracy)}</b><span>accuracy</span></div>
        <div class="stat"><b>${data.macroF1.toFixed(3)}</b><span>macro F1</span></div>
        <div class="stat"><b>${data.p50Ms.toFixed(3)}<small style="font-size:11px;color:var(--muted)">ms</small></b><span>p50 latency</span></div>
      </div>
      <p class="baseline">Hand-written keyword rules score <b>${pct(data.baselineAccuracy)}</b> on the same five folds — the learned router adds <b>+${((data.accuracy - data.baselineAccuracy) * 100).toFixed(1)} pts</b>.</p>
      <h2 style="margin-top:4px">Auto-route gate</h2>
      <table>
        <thead><tr><th>min confidence</th><th>coverage</th><th>precision</th></tr></thead>
        <tbody>${gateRows}</tbody>
      </table>
      <h2 style="margin-top:18px">Per-intent F1</h2>
      <ul class="classes">${classRows}</ul>
      <div class="foot">
        <span><code>${data.tickets}</code> labeled tickets</span>
        <span><code>6</code> queues</span>
        <span>5-fold stratified CV</span>
      </div>
    </aside>
  </div>
</div>
<script>
const $ = (id) => document.getElementById(id);
const bars = $("bars");

async function run() {
  const text = $("ticket").value.trim();
  if (!text) return;
  $("run").disabled = true;
  $("hint").textContent = "Routing…";
  try {
    const res = await fetch("/api/triage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "triage failed");
    render(data);
  } catch (error) {
    $("hint").textContent = String(error.message || error);
  } finally {
    $("run").disabled = false;
  }
}

function render(data) {
  $("result").classList.add("on");
  $("intent").textContent = data.intent;
  const badge = $("priority");
  badge.textContent = data.priority;
  badge.className = "badge " + data.priority;
  $("team").textContent = data.team;
  $("confidence").textContent = (data.confidence * 100).toFixed(1) + "%";
  $("latency").textContent = data.latencyMs.toFixed(3) + " ms";
  $("sla").textContent = data.sla;
  const hint = $("hint");
  hint.textContent = data.autoRoute
    ? "Above gate " + (data.gate * 100).toFixed(0) + "% — safe to auto-route"
    : "Below gate " + (data.gate * 100).toFixed(0) + "% — routed to human review";
  hint.className = "hint " + (data.autoRoute ? "ok" : "warn");

  const entries = Object.entries(data.probs).sort((a, b) => b[1] - a[1]);
  bars.innerHTML = entries
    .map(([label, value]) =>
      '<li><span class="cls">' + label + '</span><span class="bar"><i style="width:' +
      Math.max(1, value * 100).toFixed(1) + '%"></i></span><span class="num">' +
      (value * 100).toFixed(1) + '%</span></li>')
    .join("");

  $("draft").textContent = data.draft;
}

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => { $("ticket").value = chip.dataset.sample; run(); });
});
$("run").addEventListener("click", run);
$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("draft").textContent);
  $("copy").textContent = "Copied";
  setTimeout(() => ($("copy").textContent = "Copy"), 1200);
});
run();
</script>
</body>
</html>`;
}
