import test from "node:test";
import assert from "node:assert/strict";
import { normalize, tokenize, features, featuresOf, STOPWORDS } from "../src/text.ts";

test("normalize lowercases and strips punctuation but keeps digits and $", () => {
  assert.equal(normalize("  Hello, World!  "), "hello world");
  // Currency signs, digits and internal hyphens survive; the decimal point
  // deliberately does not, so "49.99" cannot split a token boundary later.
  assert.equal(normalize("Refund $49.99 by 2026-05-01"), "refund $49 99 by 2026-05-01");
});

test("tokenize drops stopwords and single characters", () => {
  const tokens = tokenize("I need a refund for the 5 seats");
  assert.deepEqual(tokens, ["refund", "seats"]);
});

test("tokenize keeps domain words that look like stopwords elsewhere", () => {
  assert.ok(!STOPWORDS.has("down"));
  assert.deepEqual(tokenize("the api is down"), ["api", "down"]);
});

test("features appends adjacent bigrams after unigrams", () => {
  assert.deepEqual(features(["charged", "twice"]), ["charged", "twice", "charged_twice"]);
});

test("featuresOf is stable for the same input", () => {
  const text = "Our webhook keeps timing out";
  assert.deepEqual(featuresOf(text), featuresOf(text));
  assert.ok(featuresOf(text).includes("timing_out"));
});
