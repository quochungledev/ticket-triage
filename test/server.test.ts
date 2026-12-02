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

test("the console page renders with the model card and sample chips", async () => {
  await withServer(async (base) => {
    const html = await (await fetch(`${base}/`)).text();
    assert.match(html, /Support inbox router/);
    assert.match(html, /Model card/);
    assert.match(html, /Auto-route gate/);
    assert.match(html, /class="chip"/);
  });
});
