import { describe, expect, it } from "vitest";
import { extractDate, extractItems, extractMerchant, extractTotal } from "../server/parsers/ocr.ts";

describe("OCR text extractors", () => {
  it("prefers the TOTAL line over the subtotal", () => {
    expect(extractTotal(["Subtotal 9.75", "TOTAL 10.60"])).toBe(10.6);
  });

  it("falls back to the largest amount when there is no total line", () => {
    expect(extractTotal(["Latte 5.50", "Cake 1,204.25"])).toBe(1204.25);
    expect(extractTotal(["nothing here"])).toBeNull();
  });

  it("reads dates in several formats", () => {
    expect(extractDate("paid on 11/14/2026")).toBe("2026-11-14");
    expect(extractDate("Date: 2026-11-14")).toBe("2026-11-14");
    expect(extractDate("11/14/26")).toBe("2026-11-14");
    expect(extractDate("Nov 14, 2026")).toBe("2026-11-14");
    expect(extractDate("September 3 2025")).toBe("2025-09-03");
    expect(extractDate("no date here")).toBeNull();
  });

  it("rejects impossible or out-of-range dates", () => {
    expect(extractDate("2026-02-30")).toBeNull();
    expect(extractDate("Total 14, 2026")).toBeNull();
    expect(extractDate("1999-01-01")).toBeNull();
  });

  it("takes the merchant from the first line with letters and no price", () => {
    expect(extractMerchant(["*** BLUE BOTTLE COFFEE ***", "123 Main St"])).toBe("Blue Bottle Coffee");
    expect(extractMerchant(["TRADER JOE'S"])).toBe("Trader Joe's");
    expect(extractMerchant(["12.00", "Corner Deli"])).toBe("Corner Deli");
  });

  it("extracts line items and skips totals, tax and payments", () => {
    expect(extractItems(["Latte .... 5.50", "Wax candle 3.00", "2 x Bagel 4.00", "Tax 0.85", "VISA 10.60"]))
      .toEqual([
        { name: "Latte", price: 5.5 },
        { name: "Wax candle", price: 3 },
        { name: "2 x Bagel", price: 4 },
      ]);
  });
});
