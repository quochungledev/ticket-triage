import { featuresOf, normalize } from "./text.ts";

export interface Sample {
  text: string;
  intent: string;
}

export interface Prediction {
  label: string;
  /** Normalized confidence per class, summing to 1. */
  probs: Record<string, number>;
}

export interface Classifier {
  readonly name: string;
  fit(samples: Sample[]): void;
  predict(text: string): Prediction;
}

function softmax(scores: readonly number[]): number[] {
  const max = Math.max(...scores);
  const exps = scores.map((score) => Math.exp(score - max));
  const total = exps.reduce((sum, value) => sum + value, 0) || 1;
  return exps.map((value) => value / total);
}

function argmax(values: readonly number[]): number {
  let best = 0;
  for (let i = 1; i < values.length; i++) if (values[i] > values[best]) best = i;
  return best;
}

interface NbStats {
  classes: string[];
  counts: Map<string, Map<string, number>>;
  totals: Map<string, number>;
  priors: Map<string, number>;
  vocabSize: number;
}

const ALPHA = 1;

function buildStats(samples: readonly Sample[]): NbStats {
  const classes = [...new Set(samples.map((sample) => sample.intent))].sort();
  const counts = new Map<string, Map<string, number>>();
  const totals = new Map<string, number>();
  const priors = new Map<string, number>();
  const vocab = new Set<string>();

  for (const label of classes) {
    counts.set(label, new Map());
    totals.set(label, 0);
    priors.set(label, 0);
  }
  for (const sample of samples) {
    const bag = counts.get(sample.intent)!;
    for (const feature of featuresOf(sample.text)) {
      bag.set(feature, (bag.get(feature) ?? 0) + 1);
      totals.set(sample.intent, (totals.get(sample.intent) ?? 0) + 1);
      vocab.add(feature);
    }
    priors.set(sample.intent, (priors.get(sample.intent) ?? 0) + 1);
  }
  const size = Math.max(1, samples.length);
  for (const label of classes) priors.set(label, (priors.get(label) ?? 0) / size);

  return { classes, counts, totals, priors, vocabSize: Math.max(1, vocab.size) };
}

/**
 * Average log-likelihood per feature. Averaging (instead of summing) keeps a
 * long ticket from becoming arbitrarily more confident than a short one.
 */
function logLikelihood(stats: NbStats, features: readonly string[]): number[] {
  return stats.classes.map((label) => {
    const bag = stats.counts.get(label)!;
    const total = stats.totals.get(label) ?? 0;
    const prior = stats.priors.get(label) ?? 1 / stats.classes.length;
    let sum = Math.log(prior || 1 / stats.classes.length);
    for (const feature of features) {
      const count = bag.get(feature) ?? 0;
      sum += Math.log((count + ALPHA) / (total + ALPHA * stats.vocabSize));
    }
    return sum / Math.max(1, features.length);
  });
}

/**
 * Multinomial naive Bayes over unigram+bigram counts with Laplace smoothing
 * and temperature scaling fitted on out-of-fold predictions.
 *
 * Raw naive Bayes is wildly overconfident — on this dataset every ticket scores
 * ~99.9% — which makes a confidence gate useless. The temperature is therefore
 * fitted with an internal 3-fold split inside `fit`, so the probabilities the
 * console shows are usable as a routing decision rather than decoration.
 */
export class NaiveBayes implements Classifier {
  readonly name = "naive-bayes";
  private stats: NbStats = buildStats([]);
  private temperature = 1;

  fit(samples: Sample[]): void {
    this.stats = buildStats(samples);
    this.temperature = this.calibrate(samples);
  }

  private calibrate(samples: readonly Sample[], folds = 3): number {
    const held: { index: number; scores: number[] }[] = [];
    for (let fold = 0; fold < folds; fold++) {
      const train = samples.filter((_, i) => i % folds !== fold);
      const test = samples.filter((_, i) => i % folds === fold);
      if (train.length === 0 || test.length === 0) continue;
      const stats = buildStats(train);
      for (const sample of test) {
        held.push({ index: stats.classes.indexOf(sample.intent), scores: logLikelihood(stats, featuresOf(sample.text)) });
      }
    }
    if (held.length === 0) return 1;

    const grid = [0.5, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
    let best = 8;
    let bestLoss = Infinity;
    for (const temperature of grid) {
      let loss = 0;
      for (const { index, scores } of held) {
        const probs = softmax(scores.map((value) => value * temperature));
        loss -= Math.log(Math.max(1e-12, probs[index]));
      }
      if (loss < bestLoss) {
        bestLoss = loss;
        best = temperature;
      }
    }
    return best;
  }

  predict(text: string): Prediction {
    const scores = logLikelihood(this.stats, featuresOf(text));
    const probs = softmax(scores.map((value) => value * this.temperature));
    const record: Record<string, number> = {};
    this.stats.classes.forEach((label, i) => (record[label] = probs[i]));
    return { label: this.stats.classes[argmax(probs)], probs: record };
  }
}

/**
 * Rocchio-style class centroids on L2-normalized feature counts, ranked by
 * cosine. A transparent baseline that answers "is naive Bayes actually doing
 * work, or is any bag-of-words model good enough?".
 */
export class Centroid implements Classifier {
  readonly name = "centroid";
  private classes: string[] = [];
  private centroids = new Map<string, Map<string, number>>();

  fit(samples: Sample[]): void {
    this.classes = [...new Set(samples.map((sample) => sample.intent))].sort();
    const sums = new Map<string, Map<string, number>>();
    for (const label of this.classes) sums.set(label, new Map());
    for (const sample of samples) {
      const bag = sums.get(sample.intent)!;
      for (const feature of featuresOf(sample.text)) bag.set(feature, (bag.get(feature) ?? 0) + 1);
    }
    for (const label of this.classes) {
      const bag = sums.get(label)!;
      const norm = Math.sqrt([...bag.values()].reduce((sum, value) => sum + value * value, 0)) || 1;
      const unit = new Map<string, number>();
      for (const [feature, value] of bag) unit.set(feature, value / norm);
      this.centroids.set(label, unit);
    }
  }

  predict(text: string): Prediction {
    const query = new Map<string, number>();
    for (const feature of featuresOf(text)) query.set(feature, (query.get(feature) ?? 0) + 1);
    const norm = Math.sqrt([...query.values()].reduce((sum, value) => sum + value * value, 0)) || 1;
    const scores = this.classes.map((label) => {
      const centroid = this.centroids.get(label)!;
      let dot = 0;
      for (const [feature, value] of query) dot += (value / norm) * (centroid.get(feature) ?? 0);
      return dot * 8; // temperature so cosine differences survive softmax
    });
    const probs = softmax(scores);
    const record: Record<string, number> = {};
    this.classes.forEach((label, i) => (record[label] = probs[i]));
    return { label: this.classes[argmax(probs)], probs: record };
  }
}

/** Hand-written keyword rules — the baseline a support lead would start with. */
const KEYWORDS: Record<string, string[]> = {
  billing: ["invoice", "billing", "charge", "charged", "payment", "card", "receipt", "vat", "price", "plan price"],
  refund: ["refund", "money back", "cancel", "chargeback", "prorated", "trial", "reimburse", "return"],
  technical: ["error", "down", "outage", "api", "webhook", "crash", "timeout", "latency", "cors", "sso", "bug", "500"],
  account: ["password", "login", "email", "teammate", "workspace", "two-factor", "2fa", "account", "verify", "user"],
  sales: ["demo", "quote", "pricing", "seats", "reseller", "enterprise", "trial extension", "on-premise", "sales call"],
  security: ["hacked", "breach", "encrypted", "soc 2", "gdpr", "vulnerability", "phishing", "security", "data center"],
};

export class KeywordRules implements Classifier {
  readonly name = "keyword-rules";
  private classes: string[] = [];

  fit(samples: Sample[]): void {
    this.classes = [...new Set(samples.map((sample) => sample.intent))].sort();
  }

  predict(text: string): Prediction {
    const haystack = normalize(text);
    const scores = this.classes.map((label) => {
      let score = 0;
      for (const keyword of KEYWORDS[label] ?? []) if (haystack.includes(keyword)) score += 1;
      return score;
    });
    if (scores.every((score) => score === 0)) {
      // No rule fires: fall back to a uniform distribution so the router can
      // flag low confidence instead of confidently guessing.
      const record: Record<string, number> = {};
      for (const label of this.classes) record[label] = 1 / this.classes.length;
      return { label: this.classes[0], probs: record };
    }
    const probs = softmax(scores.map((score) => score * 2));
    const record: Record<string, number> = {};
    this.classes.forEach((label, i) => (record[label] = probs[i]));
    return { label: this.classes[argmax(probs)], probs: record };
  }
}

export function createClassifier(kind: "naive-bayes" | "centroid" | "keyword-rules"): Classifier {
  if (kind === "centroid") return new Centroid();
  if (kind === "keyword-rules") return new KeywordRules();
  return new NaiveBayes();
}
