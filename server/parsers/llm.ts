/** LLM parser placeholder: the upgrade path from the OCR baseline.
 *
 * Plan: send the image to a vision-capable LLM with a JSON schema for the output
 * (merchant, date, total, currency, items), then return the same shape as OcrParser.
 * Select it with RECEIPT_PARSER=llm once implemented.
 *
 * Keep the API key in an environment variable, never in the repo.
 */
import type { ParserStatus } from "../../shared/types.ts";
import type { ParsedReceipt, ReceiptParser } from "./types.ts";

export class LlmParser implements ReceiptParser {
  readonly name = "llm";

  async status(): Promise<ParserStatus> {
    return { parser: this.name, state: "unavailable", label: "Claude parser not set up",
      detail: "RECEIPT_PARSER=llm is selected, but server/parsers/llm.ts isn't implemented yet." };
  }

  async parse(_imagePath: string): Promise<ParsedReceipt> {
    throw new Error(
      "LLM parser isn't implemented yet. Add your provider call in " +
        "server/parsers/llm.ts, or use RECEIPT_PARSER=ocr.",
    );
  }
}
