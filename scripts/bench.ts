import { loadTickets, INTENTS } from "../src/data.ts";
import { createClassifier } from "../src/model.ts";
import { stratifiedFolds } from "../src/train.ts";
import { crossValidate, coverageAt, observe, type EvalReport } from "../src/eval.ts";

const KINDS = ["keyword-rules", "centroid", "naive-bayes"] as const;
type Kind = (typeof KINDS)[number];

const asJson = process.argv.includes("--json");
const folds = 5;

const tickets = await loadTickets();
const splits = stratifiedFolds(tickets, folds, 7);

const reports = new Map<Kind, EvalReport>();
const pooled = new Map<Kind, ReturnType<typeof observe>>();
for (const kind of KINDS) {
  const observations: ReturnType<typeof observe> = [];
  for (const fold of splits) {
    const classifier = createClassifier(kind);
    classifier.fit(fold.train.slice());
    observations.push(...observe(classifier, fold.test));
  }
  pooled.set(kind, observations);
  const { summarize } = await import("../src/eval.ts");
  reports.set(kind, summarize(observations));
}

const pct = (value: number) => (value * 100).toFixed(1) + "%";
const ms = (value: number) => value.toFixed(3) + "ms";

if (asJson) {
  const out = {
    dataset: { tickets: tickets.length, intents: INTENTS.length, folds },
    models: Object.fromEntries(
      KINDS.map((kind) => {
        const report = reports.get(kind)!;
        return [
          kind,
          {
            accuracy: report.accuracy,
            macroF1: report.macroF1,
            p50Ms: report.p50Ms,
            p95Ms: report.p95Ms,
            perClass: report.perClass,
            confusion: report.confusion,
            gate: Object.fromEntries(
              [0.5, 0.6, 0.7, 0.8].map((threshold) => [
                threshold,
                coverageAt(pooled.get(kind)!, threshold),
              ]),
            ),
          },
        ];
      }),
    ),
  };
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
}

console.log(`# Triage benchmark — ${tickets.length} tickets, ${INTENTS.length} intents, ${folds}-fold stratified CV\n`);

console.log("## Model comparison (pooled held-out predictions)\n");
console.log("| model | accuracy | macro F1 | p50 | p95 |");
console.log("| --- | ---: | ---: | ---: | ---: |");
for (const kind of KINDS) {
  const report = reports.get(kind)!;
  console.log(
    `| \`${kind}\` | ${pct(report.accuracy)} | ${report.macroF1.toFixed(3)} | ${ms(report.p50Ms)} | ${ms(report.p95Ms)} |`,
  );
}

console.log("\n## Per-class (naive-bayes)\n");
console.log("| intent | support | precision | recall | F1 |");
console.log("| --- | ---: | ---: | ---: | ---: |");
const nb = reports.get("naive-bayes")!;
for (const label of INTENTS) {
  const m = nb.perClass[label];
  console.log(`| ${label} | ${m.support} | ${m.precision.toFixed(2)} | ${m.recall.toFixed(2)} | ${m.f1.toFixed(2)} |`);
}

console.log("\n## Confusion matrix (naive-bayes) — rows = true, columns = predicted\n");
const header = INTENTS.map((label) => label.slice(0, 6).padStart(7)).join("");
console.log("| true \\ pred |" + header + " |");
console.log("| --- |" + INTENTS.map(() => " ---: |").join(""));
for (const actual of INTENTS) {
  const row = INTENTS.map((predicted) => String(nb.confusion[actual][predicted] ?? 0).padStart(7)).join("");
  console.log(`| ${actual} |` + row + " |");
}

console.log("\n## Auto-route gate — coverage vs precision on routed tickets\n");
console.log("| threshold | naive-bayes: coverage / precision | keyword-rules: coverage / precision |");
console.log("| ---: | --- | --- |");
for (const threshold of [0.5, 0.6, 0.7, 0.8]) {
  const a = coverageAt(pooled.get("naive-bayes")!, threshold);
  const b = coverageAt(pooled.get("keyword-rules")!, threshold);
  console.log(
    `| ≥ ${threshold.toFixed(2)} | ${pct(a.coverage)} / ${pct(a.routedPrecision)} | ${pct(b.coverage)} / ${pct(b.routedPrecision)} |`,
  );
}
