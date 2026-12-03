import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FallbackParser } from "../server/parsers/fallback.ts";
import { normalizeAnswer, OllamaParser } from "../server/parsers/ollama.ts";
import type { ParsedReceipt, ReceiptParser } from "../server/parsers/types.ts";
import { makeReceiptImage, SAMPLE } from "./helpers.ts";

let dir: string;
let imagePath: string;
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "receipt-ollama-"));
  imagePath = join(dir, "r.png");
  writeFileSync(imagePath, await makeReceiptImage(SAMPLE));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => vi.unstubAllGlobals());

function stubOllama(response: { status?: number; body: unknown }) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(response.body), { status: response.status ?? 200 }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("normalizeAnswer", () => {
  it("keeps well-formed fields", () => {
    const r = normalizeAnswer({
      merchant: " Blue Bottle Coffee ", date: "2026-11-14", total: 10.6, currency: "usd",
      category: "Dining", items: [{ name: "Latte", price: 5.5 }],
    }, "raw");
    expect(r).toEqual({
      merchant: "Blue Bottle Coffee", date: "2026-11-14", total: 10.6, currency: "USD",
      category: "Dining", items: [{ name: "Latte", price: 5.5 }], raw_text: "raw", flags: [],
    });
  });

  it("drops malformed values instead of trusting them", () => {
    const r = normalizeAnswer({
      merchant: "null", date: "2026-02-30", total: "$1,204.505", currency: "dollars",
      category: "Snacks", items: [{ name: "", price: 1 }, { name: "Tea", price: "n/a" }, null, { name: "Cake", price: "4.25" }],
    }, "");
    expect(r.merchant).toBeNull();
    expect(r.date).toBeNull();
    expect(r.total).toBe(1204.51);
    expect(r.currency).toBe("USD");
    expect(r.category).toBeNull();
    expect(r.items).toEqual([{ name: "Cake", price: 4.25 }]);
  });

  it("keeps the model's unsure fields and flags future dates", () => {
    expect(normalizeAnswer({ unsure: ["total", "items", "nonsense"] }, "").flags).toEqual(["total"]);
    expect(normalizeAnswer({ date: "2099-01-01", unsure: [] }, "").flags).toEqual(["date"]);
  });

  it("fixes all-caps merchant names", () => {
    expect(normalizeAnswer({ merchant: "GREEN LEAF MARKET" }, "").merchant).toBe("Green Leaf Market");
  });

  it("copes with a non-object answer", () => {
    expect(normalizeAnswer("nope", "").items).toEqual([]);
  });
});

describe("OllamaParser", () => {
  it("sends the image with a JSON schema and parses the answer", async () => {
    const fetchMock = stubOllama({
      body: { message: { content: JSON.stringify({ merchant: "Blue Bottle Coffee", date: "2026-11-14", total: 10.6, currency: "USD", category: "Dining", items: [] }) } },
    });
    const parser = new OllamaParser({ host: "nas.local:11434", model: "test-model" });
    const r = await parser.parse(imagePath);
    expect(r.total).toBe(10.6);
    expect(r.raw_text).toContain("Read by test-model");

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://nas.local:11434/api/chat");
    const sent = JSON.parse(String(init.body));
    expect(sent.model).toBe("test-model");
    expect(sent.stream).toBe(false);
    expect(sent.format.required).toContain("total");
    expect(sent.messages[0].images[0]).toMatch(/^\/9j\//); // base64 JPEG
  });

  it("throws on an Ollama error so a fallback can take over", async () => {
    stubOllama({ status: 404, body: { error: "model 'x' not found" } });
    await expect(new OllamaParser({ model: "x" }).parse(imagePath)).rejects.toThrow(/model 'x' not found/);
  });

  it("throws when the model's answer isn't JSON", async () => {
    stubOllama({ body: { message: { content: "Sure! The total is $10.60" } } });
    await expect(new OllamaParser().parse(imagePath)).rejects.toThrow(/valid JSON/);
  });
});

describe("FallbackParser", () => {
  const result: ParsedReceipt = { merchant: "M", date: null, total: 1, currency: "USD", items: [], raw_text: "" };
  const ok: ReceiptParser = { name: "ok", parse: async () => result };
  const broken: ReceiptParser = { name: "broken", parse: async () => { throw new Error("connection refused"); } };

  it("uses the primary parser when it works", async () => {
    expect(await new FallbackParser(ok, broken).parse(imagePath)).toEqual(result);
  });

  it("falls back and warns when the primary parser fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await new FallbackParser(broken, ok, "local model").parse(imagePath);
    expect(r.total).toBe(1);
    expect(r.warning).toMatch(/local model couldn't read this receipt/);
  });

  it("skips an unreachable primary without trying it", async () => {
    let tried = false;
    const offline: ReceiptParser = {
      name: "offline",
      parse: async () => { tried = true; return result; },
      status: async () => ({ parser: "offline", state: "unavailable", label: "Ollama isn't running", detail: "" }),
    };
    const r = await new FallbackParser(offline, ok).parse(imagePath);
    expect(tried).toBe(false);
    expect(r.warning).toMatch(/^Ollama isn't running, so this receipt was read with the basic OCR reader/);
  });
});
