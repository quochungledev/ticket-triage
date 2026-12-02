import test from "node:test";
import assert from "node:assert/strict";
import { loadTickets } from "../src/data.ts";
import { split, stratifiedFolds, priorityFor, teamFor, suggestedReply, mulberry32 } from "../src/train.ts";

const tickets = await loadTickets();

test("split keeps every intent in both partitions", () => {
  const { train, test: holdout } = split(tickets, 0.35, 7);
  const trainIntents = new Set(train.map((ticket) => ticket.intent));
  const testIntents = new Set(holdout.map((ticket) => ticket.intent));
  assert.equal(trainIntents.size, 6);
  assert.equal(testIntents.size, 6);
});

test("split is deterministic for a fixed seed", () => {
  const a = split(tickets, 0.35, 7);
  const b = split(tickets, 0.35, 7);
  assert.deepEqual(a.train.map((ticket) => ticket.text), b.train.map((ticket) => ticket.text));
});

test("split changes when the seed changes", () => {
  const a = split(tickets, 0.35, 7);
  const b = split(tickets, 0.35, 8);
  assert.notDeepEqual(a.test.map((ticket) => ticket.text), b.test.map((ticket) => ticket.text));
});

test("stratified folds partition the dataset exactly once", () => {
  const folds = stratifiedFolds(tickets, 5, 7);
  assert.equal(folds.length, 5);
  const seen = folds.flatMap((fold) => fold.test.map((ticket) => ticket.text)).sort();
  assert.equal(seen.length, tickets.length);
  assert.deepEqual(seen, tickets.map((ticket) => ticket.text).sort());
  for (const fold of folds) assert.equal(fold.test.length, 48);
});

test("mulberry32 is deterministic and stays in [0, 1)", () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  for (let i = 0; i < 20; i++) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
  }
});

test("security tickets are always P1 regardless of wording", () => {
  assert.equal(priorityFor("we would like your SOC 2 report", "security"), "P1");
});

test("outage wording escalates any intent to P1", () => {
  assert.equal(priorityFor("the whole dashboard is down for everyone", "billing"), "P1");
});

test("failure wording gives P2, calm wording gives P3", () => {
  assert.equal(priorityFor("our export keeps failing with an error", "technical"), "P2");
  assert.equal(priorityFor("how do I add a teammate to my workspace", "account"), "P3");
});

test("intents map to the right owning team", () => {
  assert.equal(teamFor("billing"), "Finance");
  assert.equal(teamFor("refund"), "Billing Ops");
  assert.equal(teamFor("technical"), "Engineering");
  assert.equal(teamFor("account"), "Accounts");
  assert.equal(teamFor("sales"), "Sales");
  assert.equal(teamFor("security"), "Security");
  assert.equal(teamFor("mystery"), "Frontline");
});

test("draft replies carry the matching SLA and a review disclaimer", () => {
  const p1 = suggestedReply("security", "P1");
  assert.match(p1, /within 1 hour/);
  assert.match(p1, /review before sending/);
  const p3 = suggestedReply("account", "P3");
  assert.match(p3, /within 1 business day/);
  assert.notEqual(p1.split(" ").slice(0, 6).join(" "), p3.split(" ").slice(0, 6).join(" "));
});
