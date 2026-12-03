import { describe, expect, it } from "vitest";
import {
  normalizeCurrency,
  parseMoney,
  roundMoney,
} from "@/lib/utils/currency";

describe("normalizeCurrency", () => {
  it("maps symbols and aliases", () => {
    expect(normalizeCurrency("$")).toBe("USD");
    expect(normalizeCurrency("eur")).toBe("EUR");
    expect(normalizeCurrency("USD")).toBe("USD");
  });
});

describe("parseMoney", () => {
  it("parses common formats", () => {
    expect(parseMoney("$1,234.56")).toBe(1234.56);
    expect(parseMoney("12.00")).toBe(12);
    expect(parseMoney("(9.50)")).toBe(-9.5);
  });

  it("parses European decimal comma", () => {
    expect(parseMoney("1.234,56")).toBe(1234.56);
  });
});

describe("roundMoney", () => {
  it("rounds to cents", () => {
    expect(roundMoney(10.126)).toBe(10.13);
    expect(roundMoney(10.124)).toBe(10.12);
  });
});
