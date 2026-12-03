import { FallbackParser } from "./fallback.ts";
import { LlmParser } from "./llm.ts";
import { OcrParser } from "./ocr.ts";
import { OllamaParser } from "./ollama.ts";
import type { ReceiptParser } from "./types.ts";

export type { ParsedReceipt, ReceiptParser } from "./types.ts";

const PARSERS: Record<string, () => ReceiptParser> = {
  // Default: the local Ollama model, falling back to OCR if Ollama can't be reached.
  auto: () => {
    const ollama = new OllamaParser();
    return new FallbackParser(ollama, new OcrParser(), `local model (${ollama.model})`);
  },
  ollama: () => new OllamaParser(),
  ocr: () => new OcrParser(),
  llm: () => new LlmParser(),
};

export function getParser(name = process.env.RECEIPT_PARSER ?? "auto"): ReceiptParser {
  const make = PARSERS[name];
  if (!make) throw new Error(`Unknown parser '${name}'. Options: ${Object.keys(PARSERS).join(", ")}`);
  return make();
}
