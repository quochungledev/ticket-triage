import test from "node:test";
import assert from "node:assert/strict";
import { loadTickets } from "../src/data.ts";
import { createClassifier } from "../src/model.ts";
import { stratifiedFolds } from "../src/train.ts";
import { crossValidate } from "../src/eval.ts";

const tickets = await loadTickets();
const folds = stratifiedFolds(tickets, 5, 7);

test("naive Bayes returns a distribution that sums to one", () => {
  const model = createClassifier("naive-bayes");
  model.fit(tickets.slice(0, 120));
  const { probs, label } = model.predict("our invoice shows the wrong tax amount");
  const total = Object.values(probs).reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
  assert.equal(probs[label], Math.max(...Object.values(probs)));
});

test("prediction is deterministic across repeated fits", () => {
  const text = "the webhook keeps timing out and retries duplicate events";
  const first = createClassifier("naive-bayes");
  first.fit(tickets.slice());
  const second = createClassifier("naive-bayes");
  second.fit(tickets.slice());
  assert.deepEqual(first.predict(text), second.predict(text));
});

test("all three models expose their documented names", () => {
  assert.equal(createClassifier("naive-bayes").name, "naive-bayes");
  assert.equal(createClassifier("centroid").name, "centroid");
  assert.equal(createClassifier("keyword-rules").name, "keyword-rules");
});

test("keyword rules fall back to a uniform distribution when nothing matches", () => {
  const model = createClassifier("keyword-rules");
  model.fit(tickets.slice());
  const { probs } = model.predict("zzz qqq");
  const values = Object.values(probs);
  for (const value of values) assert.ok(Math.abs(value - 1 / values.length) < 1e-9);
});

test("naive Bayes beats the hand-written keyword baseline by a wide margin", () => {
  const nb = crossValidate(() => createClassifier("naive-bayes"), folds);
  const rules = crossValidate(() => createClassifier("keyword-rules"), folds);
  assert.ok(nb.accuracy > rules.accuracy + 0.08, `nb ${nb.accuracy} vs rules ${rules.accuracy}`);
});

test("naive Bayes clears 80% pooled cross-validated accuracy", () => {
  const nb = crossValidate(() => createClassifier("naive-bayes"), folds);
  assert.ok(nb.accuracy > 0.8, `accuracy ${nb.accuracy}`);
});
