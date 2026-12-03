/** Tries one parser and falls back to another if it fails, e.g. the local model
 * when Ollama isn't running (PC off, model not downloaded), then OCR. */
import type { ParserStatus } from "../../shared/types.ts";
import type { ParsedReceipt, ReceiptParser } from "./types.ts";

export class FallbackParser implements ReceiptParser {
  readonly name: string;

  constructor(private primary: ReceiptParser, private fallback: ReceiptParser, private primaryLabel = primary.name) {
    this.name = `${primary.name}+${fallback.name}`;
  }

  async parse(imagePath: string): Promise<ParsedReceipt> {
    try {
      return await this.primary.parse(imagePath);
    } catch (err) {
      console.warn(`${this.primaryLabel} failed, falling back to ${this.fallback.name}:`, err instanceof Error ? err.message : err);
      const parsed = await this.fallback.parse(imagePath);
      return {
        ...parsed,
        warning: `The ${this.primaryLabel} couldn't read this receipt, so the basic OCR reader was used instead. Check the details carefully.`,
      };
    }
  }

  async status(): Promise<ParserStatus> {
    const primary = await this.primary.status?.();
    if (!primary || primary.state === "ready") return primary ?? { parser: this.name, state: "ready", label: "Ready", detail: "" };
    return { ...primary, parser: this.name, state: "fallback", label: "Using OCR fallback",
      detail: `${primary.detail} Until then, receipts are read with the basic OCR reader.` };
  }

  async close(): Promise<void> {
    await Promise.all([this.primary.close?.(), this.fallback.close?.()]);
  }
}
