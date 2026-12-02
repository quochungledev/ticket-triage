# Triage — an offline support-inbox router

Point it at a raw support ticket and it returns **intent, priority, owning team, a confidence
distribution and a draft first reply** — in about **0.004 ms**, with **no API calls, no GPU and no
runtime dependencies**.

Built as the front door of an AI support-automation stack: deterministic routing first, so an LLM
only has to handle the tickets a cheap model is genuinely unsure about.

It ships with a four-page **Support Ops Console** — a routed inbox with per-ticket evidence, a
quality dashboard with a live confidence-gate slider, an evaluation report, and API docs. All
server-rendered from the same fitted model the API serves: the dashboard cannot drift from the
deployment.

![Routed inbox with ticket evidence](docs/inbox.png)

![Quality dashboard with live gate](docs/quality.png)

![Evaluation report](docs/evaluations.png)

## Results (measured, not asserted)

240 labeled tickets, 6 queues, **5-fold stratified cross-validation**, predictions pooled across
folds (`npm run bench`):

| model | accuracy | macro F1 | p50 | p95 |
| --- | ---: | ---: | ---: | ---: |
| `keyword-rules` (hand-written) | 70.4% | 0.704 | 0.005 ms | 0.016 ms |
| `centroid` (Rocchio / cosine) | 83.3% | 0.832 | 0.008 ms | 0.017 ms |
| **`naive-bayes` (shipped)** | **85.0%** | **0.850** | **0.004 ms** | **0.006 ms** |

Per-intent quality for the shipped model:

| intent | support | precision | recall | F1 |
| --- | ---: | ---: | ---: | ---: |
| sales | 40 | 0.92 | 0.88 | 0.90 |
| technical | 40 | 0.88 | 0.88 | 0.88 |
| refund | 40 | 0.79 | 0.95 | 0.86 |
| billing | 40 | 0.89 | 0.78 | 0.83 |
| security | 40 | 0.89 | 0.78 | 0.83 |
| account | 40 | 0.77 | 0.85 | 0.81 |

**Confidence gate — the number that actually decides whether you can automate:**

| min confidence | coverage (auto-routed) | precision on routed tickets |
| ---: | ---: | ---: |
| ≥ 0.50 | 92.5% | 86.5% |
| ≥ 0.60 | 83.8% | 90.5% |
| ≥ 0.70 | 77.9% | 92.0% |
| ≥ 0.80 | 70.8% | 93.5% |

So at the default gate of 0.70 the router sends **~78% of tickets straight to a queue with 92%
precision** and escalates the rest to a human — instead of guessing on all of them.

## Quick start

```bash
npm start           # http://localhost:3000 — node 22+, no install step
```

```bash
curl -s localhost:3000/api/triage -H 'content-type: application/json' -d '{
  "text": "Our production checkout API is returning 500 errors and the dashboard is down"
}'
```

```json
{
  "intent": "technical",
  "confidence": 0.87,
  "priority": "P1",
  "team": "Engineering",
  "sla": "1 hour",
  "autoRoute": true,
  "latencyMs": 0.09,
  "draft": "Thanks for the detailed report — … Could you share the exact request ID …"
}
```

Useful scripts:

| command | what it does |
| --- | --- |
| `npm test` | 45 tests (unit, model, HTTP, console pages) |
| `npm run bench` | full benchmark: 3 models, per-class, confusion matrix, gate table (`--json` for machine output) |
| `npm run eval` | CI quality gate — fails if accuracy or macro F1 regresses vs `benchmarks/baseline.json` |
| `npm run typecheck` | `tsc --noEmit` |

### Console pages

| page | what it shows |
| --- | --- |
| `/` | routed inbox: filter by intent or gate verdict, search, per-ticket probabilities, evidence tokens, margin, same-intent siblings, draft reply |
| `/quality` | KPI cards, model ablation, gate table plus a coverage/precision curve, per-intent F1, pooled confusion matrix |
| `/evaluations` | protocol, calibration, test count, per-fold accuracy, failure gallery with real held-out misses, reproduce commands |
| `/api-docs` | endpoint table, curl example, helpdesk webhook snippet, live health payload |

## How a ticket is routed

```
ticket text
   │
   ├─ normalize → tokenize → drop stopwords → unigrams + adjacent bigrams
   │      "charged twice"  →  charged, twice, charged_twice
   │
   ├─ multinomial naive Bayes (Laplace α=1, log-space, length-normalized)
   │      → per-class average log-likelihood
   │
   ├─ temperature scaling, fitted with an internal 3-fold split inside fit()
   │      → calibrated probabilities → confidence gate
   │
   ├─ priority rules (business logic, not learned)
   │      security → P1 · "down|outage|hacked|data loss|urgent" → P1
   │      "error|failed|timeout|declined|chargeback|5xx" → P2 · else P3
   │
   └─ intent → owning team + draft first reply + SLA target
```

### Why these choices

- **Zero runtime dependencies.** `node:http` + `node:test` only. The whole service is auditable in
  an afternoon, boots in ~40 ms, and cannot be broken by a transitive supply-chain update.
- **Naive Bayes, not an LLM, for routing.** Routing is a 6-way classification over short texts.
  A 0.004 ms local model that never rate-limits is the right default; the LLM budget is better spent
  on the *reply*, on the ~20% the gate escalates.
- **Temperature fitted out-of-fold.** Raw naive Bayes scored every ticket at ~99.9% on this data,
  which makes a confidence gate meaningless. Instead of hand-waving, `fit()` runs a 3-fold split on
  the training set, grid-searches a temperature on the held-out log-likelihood, and uses that. The
  gate table above is a direct consequence.
- **Priority is a rule, not a label.** Support leads want *guarantees* — "security is always P1" —
  which a 240-row classifier cannot give. Rules can.
- **Drafts are drafts.** The reply template always ends with `— drafted automatically, review before
  sending`. Nothing auto-sends.

## HTTP API

| method | path | returns |
| --- | --- | --- |
| `GET` | `/` | the console (server-rendered, no build step) |
| `GET` | `/quality` | quality dashboard (HTML) |
| `GET` | `/evaluations` | evaluation report (HTML) |
| `GET` | `/api-docs` | API reference (HTML) |
| `GET` | `/api/health` | model name, ticket count, CV accuracy, gate |
| `GET` | `/api/eval` | pooled CV metrics: per-class P/R/F1, confusion matrix, gate table, p50/p95 |
| `GET` | `/api/tickets?intent=&limit=` | scored queue as JSON |
| `GET` | `/api/ticket/:id` | one scored ticket with probabilities and evidence tokens |
| `POST` | `/api/triage` | `{ intent, confidence, probs, priority, team, sla, autoRoute, latencyMs, draft }` |

`POST /api/triage` accepts `{ "text": "..." }`, caps bodies at 64 KB, and returns `400` on empty or
non-JSON input.

## The dataset

`data/tickets.jsonl` holds **240 tickets, 40 per intent** (`billing`, `refund`, `technical`,
`account`, `sales`, `security`). They are **written, not scraped**: realistic short customer
messages with deliberate overlap between neighbouring queues (a "cancelled but still charged"
ticket is a billing ticket even though it contains *cancel* and *refund*), which is what makes 85%
a meaningful number rather than a leaky one.

The set is small on purpose. It is enough to compare models honestly and to keep the repo
self-contained; it is **not** a production training set. `npm run bench` and `npm run eval` both read
the same file, so swapping in a real export is a one-line change.

## Evaluation, not vibes

- **5-fold stratified CV** — every intent keeps its share in each fold, so `security` can never end
  up with an empty test fold.
- **Pooled confusion matrix**, not an average of fold accuracies — 240 predictions, one table.
- **Per-class P/R/F1 and macro F1**, because a router that always answers `billing` would look fine
  on accuracy alone and be useless.
- **Latency measured per prediction** (`performance.now()`), reported as p50/p95.
- **CI gate** — `benchmarks/baseline.json` pins accuracy and macro F1; `npm run eval` fails the build
  if either drops by more than one point.

## Limitations / next steps

- 240 tickets is a demo set; real inboxes drift, and vocabulary shifts seasonally. Next step is a
  weekly re-fit plus a drift check on the gate's coverage.
- Evidence marks are token log-odds, not explanations of intent. They help a reviewer move fast; they
  are not a reason to trust a route on their own.
- No multi-label routing yet — a "charged twice *and* login broken" ticket currently lands in the
  top queue only. Priority still escalates correctly, but the second queue is lost.
- The learnable next step is an LLM fallback for the escalated slice, evaluated on the same harness:
  the interesting question is how much of the 22% the model can recover per dollar.

## Project structure

```
src/
  text.ts      normalization, stopwords, unigram+bigram features
  data.ts      JSONL parsing and the Intent type
  model.ts     naive Bayes (calibrated), centroid and keyword-rule baselines
  train.ts     seeded PRNG, stratified splits/folds, priority rules, team map, reply drafts
  eval.ts      per-class metrics, confusion matrix, percentiles, cross-validation, gate coverage
  app.ts       HTTP app (routes, JSON, the fitted model) — testable without listening
  server.ts    thin entry point (PORT, signals)
  console.ts   the four server-rendered pages: layout, inline SVG charts, no build step
scripts/
  bench.ts     model comparison + gate table (markdown or --json)
  eval-gate.ts CI regression gate (--update re-pins the baseline)
test/          45 tests across text, data, models, training, evaluation, HTTP and pages
```

## License

MIT © 2026 quochungledev
