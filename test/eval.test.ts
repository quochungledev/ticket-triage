import test from "node:test";
import assert from "node:assert/strict";
import { percentile, summarize, coverageAt, type Observed } from "../src/eval.ts";

const obs = (actual: string, predicted: string, confidence: number, ms = 1): Observed => ({
  actual,
  predicted,
  confidence,
  ms,
});

test("percentile returns the documented order statistics", () => {
  const values = [5, 1, 4, 2, 3];
  assert.equal(percentile(values, 50), 3);
  assert.equal(percentile(values, 100), 5);
  assert.equal(percentile([], 50), 0);
});

test("summarize computes accuracy over the observed cases", () => {
  const report = summarize([obs("billing", "billing", 0.9), obs("billing", "refund", 0.6)]);
  assert.equal(report.cases, 2);
  assert.equal(report.accuracy, 0.5);
});

test("summarize produces precision and recall per intent", () => {
  const report = summarize([
    obs("billing", "billing", 0.9),
    obs("billing", "refund", 0.6),
    obs("refund", "refund", 0.8),
  ]);
  assert.equal(report.perClass.billing.support, 2);
  assert.equal(report.perClass.billing.recall, 0.5);
  assert.equal(report.perClass.refund.precision, 0.5);
  assert.equal(report.perClass.refund.recall, 1);
});

test("confusion matrix rows are true labels and columns are predictions", () => {
  const report = summarize([obs("sales", "security", 0.7)]);
  assert.equal(report.confusion.sales.security, 1);
  assert.equal(report.confusion.sales.sales, 0);
});

test("macro F1 is zero on an empty report and perfect on a clean one", () => {
  assert.equal(summarize([]).macroF1, 0);
  const clean = summarize([
    obs("billing", "billing", 0.9),
    obs("refund", "refund", 0.9),
    obs("technical", "technical", 0.9),
    obs("account", "account", 0.9),
    obs("sales", "sales", 0.9),
    obs("security", "security", 0.9),
  ]);
  assert.equal(clean.macroF1, 1);
});

test("coverage gate only routes tickets above the threshold", () => {
  const observations = [obs("billing", "billing", 0.9), obs("billing", "refund", 0.5)];
  const gate = coverageAt(observations, 0.7);
  assert.equal(gate.routed, 1);
  assert.equal(gate.coverage, 0.5);
  assert.equal(gate.routedPrecision, 1);
});
