import test from "node:test";
import assert from "node:assert/strict";
import { parseTickets, isIntent, loadTickets, INTENTS } from "../src/data.ts";

test("parseTickets reads newline-delimited JSON and skips blank lines", () => {
  const rows = parseTickets('{"text":"a","intent":"billing"}\n\n{"text":"b","intent":"sales"}\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[1].intent, "sales");
});

test("parseTickets reports the offending line on invalid JSON", () => {
  assert.throws(() => parseTickets('{"text":"a","intent":"billing"}\nnot json'), /line 2/);
});

test("parseTickets rejects unknown intents", () => {
  assert.throws(() => parseTickets('{"text":"a","intent":"marketing"}'), /unknown intent on line 1/);
});

test("parseTickets rejects empty text", () => {
  assert.throws(() => parseTickets('{"text":"   ","intent":"billing"}'), /missing text/);
});

test("isIntent only accepts the six routing queues", () => {
  assert.ok(isIntent("security"));
  assert.ok(!isIntent("Security"));
  assert.ok(!isIntent(42));
});

test("the shipped dataset has 240 tickets balanced across six intents", async () => {
  const tickets = await loadTickets();
  assert.equal(tickets.length, 240);
  const counts = new Map<string, number>();
  for (const ticket of tickets) counts.set(ticket.intent, (counts.get(ticket.intent) ?? 0) + 1);
  assert.equal(counts.size, INTENTS.length);
  for (const label of INTENTS) assert.equal(counts.get(label), 40);
});
