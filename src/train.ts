import type { Intent, LabeledTicket } from "./data.ts";
import { normalize } from "./text.ts";

export type Priority = "P1" | "P2" | "P3";

/**
 * Deterministic PRNG (mulberry32). Using a seeded generator instead of
 * Math.random means the train/test split — and therefore every published
 * benchmark — is reproducible on any machine.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Stratified holdout: every intent keeps the same train/test proportion, so a
 * six-class problem does not accidentally put all "security" tickets in test.
 */
export function split<T extends { intent: string }>(
  items: readonly T[],
  testRatio = 0.35,
  seed = 7,
): { train: T[]; test: T[] } {
  const rng = mulberry32(seed);
  const byIntent = new Map<string, T[]>();
  for (const item of items) {
    const bucket = byIntent.get(item.intent) ?? [];
    bucket.push(item);
    byIntent.set(item.intent, bucket);
  }
  const train: T[] = [];
  const test: T[] = [];
  for (const label of [...byIntent.keys()].sort()) {
    const bucket = shuffle(byIntent.get(label)!, rng);
    const testCount = Math.max(1, Math.round(bucket.length * testRatio));
    test.push(...bucket.slice(0, testCount));
    train.push(...bucket.slice(testCount));
  }
  return { train: shuffle(train, rng), test: shuffle(test, rng) };
}

const URGENT = /\b(down|outage|hacked|breach|breached|exposed|urgent|asap|cannot access|can't access|can not access|data loss|security incident)\b/i;
const ELEVATED = /\b(error|errors|fail|fails|failing|failed|declined|twice|timeout|timing out|crash|crashes|locked|wrong|chargeback)\b|\b5\d\d\b/i;

/**
 * Priority is a business rule layered on top of the predicted intent — not a
 * learned label. Support teams care that *security is always P1* even when the
 * wording is calm, and that an outage phrase escalates regardless of intent.
 */
export function priorityFor(text: string, intent: string): Priority {
  if (intent === "security") return "P1";
  const haystack = normalize(text);
  if (URGENT.test(haystack)) return "P1";
  if (ELEVATED.test(haystack)) return "P2";
  return "P3";
}

export const TEAM_BY_INTENT: Record<Intent, string> = {
  billing: "Finance",
  refund: "Billing Ops",
  technical: "Engineering",
  account: "Accounts",
  sales: "Sales",
  security: "Security",
};

export function teamFor(intent: string): string {
  return TEAM_BY_INTENT[intent as Intent] ?? "Frontline";
}

const SLA: Record<Priority, string> = {
  P1: "First response within 1 hour.",
  P2: "First response within 4 business hours.",
  P3: "First response within 1 business day.",
};

const OPENERS: Record<Intent, string> = {
  billing: "Thanks for flagging the billing issue — I can see how a surprise charge would be worrying.",
  refund: "Thanks for reaching out about a refund — happy to get this moving for you.",
  technical: "Thanks for the detailed report — I'm sorry this is blocking you.",
  account: "Thanks for contacting us about your account access.",
  sales: "Thanks for your interest — glad to help you evaluate the right plan.",
  security: "Thanks for raising this — we treat security reports as our highest priority.",
};

const QUESTIONS: Record<Intent, string> = {
  billing: "Could you confirm the invoice number and the last four digits of the card on file so I can match the charge?",
  refund: "Could you confirm the order reference and the date of purchase so I can check eligibility under our refund policy?",
  technical: "Could you share the exact request ID (or a screenshot of the error) and the time it happened in UTC?",
  account: "Could you confirm the email address on the account so I can verify ownership before making changes?",
  sales: "Could you tell me your team size, must-have features, and target go-live date so I can tailor a quote?",
  security: "Could you share the report details privately — affected host, timestamp, and steps to reproduce — so our security team can triage immediately?",
};

/**
 * Draft reply — a starting point for a human agent, never auto-sent. Keeping
 * the draft honest about the missing information stops over-promising.
 */
export function suggestedReply(intent: string, priority: Priority): string {
  const key = (intent in OPENERS ? intent : "technical") as Intent;
  return `${OPENERS[key]} ${QUESTIONS[key]} ${SLA[priority]}\n\n— drafted automatically, review before sending.`;
}

/**
 * k-fold cross-validation split: each fold keeps the per-intent proportion, so
 * a six-class problem never ends up with an empty "security" test fold.
 */
export function stratifiedFolds<T extends { intent: string }>(
  items: readonly T[],
  k = 5,
  seed = 7,
): { train: T[]; test: T[] }[] {
  const rng = mulberry32(seed);
  const byIntent = new Map<string, T[]>();
  for (const item of items) {
    const bucket = byIntent.get(item.intent) ?? [];
    bucket.push(item);
    byIntent.set(item.intent, bucket);
  }
  const folds: T[][] = Array.from({ length: k }, () => []);
  for (const label of [...byIntent.keys()].sort()) {
    const bucket = shuffle(byIntent.get(label)!, rng);
    bucket.forEach((item, i) => folds[i % k].push(item));
  }
  return folds.map((test) => {
    const testSet = new Set(test);
    return { test, train: items.filter((item) => !testSet.has(item)) };
  });
}
