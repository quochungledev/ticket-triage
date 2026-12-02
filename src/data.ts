import { readFile } from "node:fs/promises";

/** The six team-owned queues the router can dispatch to. */
export type Intent = "billing" | "refund" | "technical" | "account" | "sales" | "security";

export const INTENTS: Intent[] = ["billing", "refund", "technical", "account", "sales", "security"];

export interface LabeledTicket {
  text: string;
  intent: Intent;
}

export function isIntent(value: unknown): value is Intent {
  return typeof value === "string" && (INTENTS as string[]).includes(value);
}

/** Parse newline-delimited JSON. Throws with the offending line number. */
export function parseTickets(jsonl: string): LabeledTicket[] {
  const out: LabeledTicket[] = [];
  const lines = jsonl.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    let row: unknown;
    try {
      row = JSON.parse(line);
    } catch {
      throw new Error(`invalid JSON on line ${i + 1}`);
    }
    const record = row as { text?: unknown; intent?: unknown };
    if (typeof record.text !== "string" || !record.text.trim()) {
      throw new Error(`missing text on line ${i + 1}`);
    }
    if (!isIntent(record.intent)) {
      throw new Error(`unknown intent on line ${i + 1}`);
    }
    out.push({ text: record.text.trim(), intent: record.intent });
  }
  return out;
}

export async function loadTickets(path = "data/tickets.jsonl"): Promise<LabeledTicket[]> {
  return parseTickets(await readFile(path, "utf8"));
}
