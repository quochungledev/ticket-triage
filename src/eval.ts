import { INTENTS } from "./data.ts";
import type { Classifier, Sample } from "./model.ts";

export interface ClassMetrics {
  support: number;
  precision: number;
  recall: number;
  f1: number;
}

export interface EvalReport {
  cases: number;
  accuracy: number;
  macroF1: number;
  perClass: Record<string, ClassMetrics>;
  /** confusion[actual][predicted] = count */
  confusion: Record<string, Record<string, number>>;
  p50Ms: number;
  p95Ms: number;
}

export interface Observed {
  actual: string;
  predicted: string;
  confidence: number;
  ms: number;
}

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

/** Run one fitted classifier over samples, recording labels, confidence, latency. */
export function observe(classifier: Classifier, samples: readonly Sample[]): Observed[] {
  const out: Observed[] = [];
  for (const sample of samples) {
    const start = performance.now();
    const prediction = classifier.predict(sample.text);
    const ms = performance.now() - start;
    out.push({
      actual: sample.intent,
      predicted: prediction.label,
      confidence: prediction.probs[prediction.label] ?? 0,
      ms,
    });
  }
  return out;
}

export function summarize(observations: readonly Observed[]): EvalReport {
  const confusion: Record<string, Record<string, number>> = {};
  for (const actual of INTENTS) {
    confusion[actual] = {};
    for (const predicted of INTENTS) confusion[actual][predicted] = 0;
  }
  let correct = 0;
  for (const item of observations) {
    const row = confusion[item.actual] ?? (confusion[item.actual] = {});
    row[item.predicted] = (row[item.predicted] ?? 0) + 1;
    if (item.actual === item.predicted) correct++;
  }

  const perClass: Record<string, ClassMetrics> = {};
  let f1Sum = 0;
  for (const label of INTENTS) {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const actual of Object.keys(confusion)) {
      const count = confusion[actual]?.[label] ?? 0;
      if (actual === label) tp += count;
      else fp += count;
    }
    for (const predicted of Object.keys(confusion)) {
      const count = confusion[label]?.[predicted] ?? 0;
      if (predicted !== label) fn += count;
    }
    const support = tp + fn;
    const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
    const recall = support === 0 ? 0 : tp / support;
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    perClass[label] = { support, precision, recall, f1 };
    f1Sum += f1;
  }

  const timings = observations.map((item) => item.ms);
  return {
    cases: observations.length,
    accuracy: observations.length === 0 ? 0 : correct / observations.length,
    macroF1: INTENTS.length === 0 ? 0 : f1Sum / INTENTS.length,
    perClass,
    confusion,
    p50Ms: percentile(timings, 50),
    p95Ms: percentile(timings, 95),
  };
}

export function evaluate(classifier: Classifier, test: readonly Sample[]): EvalReport {
  return summarize(observe(classifier, test));
}

export function trainAndEvaluate(
  classifier: Classifier,
  train: readonly Sample[],
  test: readonly Sample[],
): EvalReport {
  classifier.fit(train.slice());
  return evaluate(classifier, test);
}

/**
 * Cross-validation: fit a fresh classifier per fold, then pool every held-out
 * prediction into one confusion matrix. Pooling is more stable than averaging
 * six tiny per-fold accuracies.
 */
export function crossValidate(
  make: () => Classifier,
  folds: readonly { train: Sample[]; test: Sample[] }[],
): EvalReport {
  const observations: Observed[] = [];
  for (const fold of folds) {
    const classifier = make();
    classifier.fit(fold.train.slice());
    observations.push(...observe(classifier, fold.test));
  }
  return summarize(observations);
}

/**
 * Confidence gate: how much of the queue can we auto-route at a given
 * threshold, and how accurate are the ones we do route? This is the number a
 * support lead actually buys on.
 */
export function coverageAt(
  observations: readonly Observed[],
  threshold: number,
): { coverage: number; routedPrecision: number; routed: number } {
  const routed = observations.filter((item) => item.confidence >= threshold);
  const hits = routed.filter((item) => item.actual === item.predicted).length;
  return {
    routed: routed.length,
    coverage: observations.length === 0 ? 0 : routed.length / observations.length,
    routedPrecision: routed.length === 0 ? 0 : hits / routed.length,
  };
}
