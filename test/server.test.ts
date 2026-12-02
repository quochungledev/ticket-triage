import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createTriageApp } from "../src/app.ts";

const app = await createTriageApp({ gate: 0.7 });

async function withServer<T>(fn: (base: string) => Promise<T>): Promise<T> {
  await new Promise<void>((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const { port } = app.server.address() as AddressInfo;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => app.server.close(() => resolve()));
  }
}

test("health reports the model, dataset size and cross-validated accuracy", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.model, "naive-bayes");
    assert.equal(body.tickets, 240);
    assert.ok(body.accuracy > 0.8);
    assert.equal(body.gate, 0.7);
  });
});

test("eval endpoint exposes per-class metrics and a gate table", async () => {
  await withServer(async (base) => {
    const body = await (await fetch(`${base}/api/eval`)).json();
    assert.equal(body.method, "5-fold stratified cross-validation");
    assert.equal(body.cases, 240);
    assert.equal(Object.keys(body.perClass).length, 6);
    assert.equal(body.gate.length, 4);
  });
});

test("triage endpoint routes a clear security ticket to P1 and the Security team", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/triage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "Someone hacked our admin account and logins are coming from another country" }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.intent, "security");
    assert.equal(body.priority, "P1");
    assert.equal(body.team, "Security");
    assert.equal(body.autoRoute, true);
    assert.match(body.draft, /review before sending/);
    assert.ok(body.latencyMs >= 0);
  });
});

test("triage rejects an empty body with 400", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/triage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "   " }),
    });
    assert.equal(res.status, 400);
  });
});

test("triage rejects malformed JSON with 400", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/triage`, { method: "POST", body: "not json" });
    assert.equal(res.status, 400);
  });
});

test("unknown routes return 404 with the route list", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/nope`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.ok(Array.isArray(body.routes));
  });
});

test("the inbox page renders the queue, route verdict and draft", async () => {
  await withServer(async (base) => {
    const html = await (await fetch(`${base}/`)).text();
    assert.match(html, /Support Ops Console/);
    assert.match(html, /AUTO-ROUTED|HUMAN REVIEW/);
    assert.match(html, /Class probabilities/);
    assert.match(html, /Draft reply/);
    assert.match(html, /Evidence from this ticket/);
  });
});

test("quality page exposes the measured gate curve and confusion matrix", async () => {
  await withServer(async (base) => {
    const html = await (await fetch(`${base}/quality`)).text();
    assert.match(html, /Model comparison/);
    assert.match(html, /Confidence gate/);
    assert.match(html, /Confusion matrix/);
    assert.match(html, /const curve = \[/);
  });
});

test("evaluations page reports protocol, ablations and failure gallery", async () => {
  await withServer(async (base) => {
    const html = await (await fetch(`${base}/evaluations`)).text();
    assert.match(html, /5-fold <b>stratified<\/b> split/);
    assert.match(html, /Ablation/);
    assert.match(html, /Failure gallery/);
  });
});

test("api docs list every route", async () => {
  await withServer(async (base) => {
    const html = await (await fetch(`${base}/api-docs`)).text();
    assert.match(html, /\/api\/triage/);
    assert.match(html, /\/api\/tickets/);
    assert.match(html, /\/api\/ticket\/:id/);
  });
});

test("tickets endpoint returns scored rows that respect the intent filter", async () => {
  await withServer(async (base) => {
    const body = await (await fetch(`${base}/api/tickets?intent=security&limit=5`)).json();
    assert.equal(body.total, 240);
    assert.ok(body.tickets.length > 0);
    for (const ticket of body.tickets) {
      assert.equal(ticket.route, "security");
      assert.equal(typeof ticket.confidence, "number");
      assert.equal(typeof ticket.autoRoute, "boolean");
    }
  });
});

test("ticket detail endpoint returns probabilities, evidence and draft", async () => {
  await withServer(async (base) => {
    const body = await (await fetch(`${base}/api/ticket/0`)).json();
    assert.equal(body.id, 0);
    assert.ok(Object.keys(body.probs).length === 6);
    assert.ok(Array.isArray(body.evidence));
    assert.match(body.draft, /review before sending/);
    const missing = await fetch(`${base}/api/ticket/99999`);
    assert.equal(missing.status, 404);
  });
});
