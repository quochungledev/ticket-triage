import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { loadTickets } from "../src/data.ts";
import { createClassifier } from "../src/model.ts";
import { stratifiedFolds } from "../src/train.ts";
import { crossValidate } from "../src/eval.ts";

/**
 * CI quality gate. Runs the same 5-fold cross-validation as the benchmark and
 * fails the build when accuracy or macro F1 drops below the pinned baseline
 * (minus a small tolerance for floating-point noise).
 *
 *   npm run eval            # check
 *   npm run eval -- --update  # re-pin the baseline after an intentional change
 */
const BASELINE = "benchmarks/baseline.json";
const TOLERANCE = 0.01;

const tickets = await loadTickets();
const folds = stratifiedFolds(tickets, 5, 7);
const report = crossValidate(() => createClassifier("naive-bayes"), folds);

const measured = {
  tickets: tickets.length,
  folds: folds.length,
  accuracy: Number(report.accuracy.toFixed(4)),
  macroF1: Number(report.macroF1.toFixed(4)),
  p95Ms: Number(report.p95Ms.toFixed(4)),
};

if (process.argv.includes("--update")) {
  await mkdir(dirname(BASELINE), { recursive: true });
  await writeFile(BASELINE, JSON.stringify(measured, null, 2) + "\n");
  console.log(`baseline updated → ${BASELINE}`);
  console.log(measured);
  process.exit(0);
}

let baseline: typeof measured;
try {
  baseline = JSON.parse(await readFile(BASELINE, "utf8"));
} catch {
  console.error(`missing ${BASELINE}; run npm run eval -- --update to pin one`);
  process.exit(1);
}

const failures: string[] = [];
for (const metric of ["accuracy", "macroF1"] as const) {
  const floor = baseline[metric] - TOLERANCE;
  const status = measured[metric] >= floor ? "ok" : "REGRESSED";
  console.log(`${metric.padEnd(9)} ${measured[metric].toFixed(4)} (floor ${floor.toFixed(4)}, baseline ${baseline[metric].toFixed(4)}) — ${status}`);
  if (measured[metric] < floor) failures.push(metric);
}

if (measured.tickets !== baseline.tickets) {
  console.warn(`note: dataset size changed ${baseline.tickets} → ${measured.tickets}`);
}

if (failures.length > 0) {
  console.error(`\nquality gate failed: ${failures.join(", ")} fell below baseline`);
  process.exit(1);
}

console.log("\nquality gate passed");
