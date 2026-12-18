import { describe, expect, it } from "vitest";
import { formatMoney, fromCentavos, parseMoney, toCentavos, valueCentavos } from "./money";

describe("parseMoney", () => {
  it("accepts common ways people type amounts", () => {
    expect(parseMoney("1234")).toBe("1234.00");
    expect(parseMoney("₱1,234.5")).toBe("1234.50");
    expect(parseMoney(" 50 000.25 ")).toBe("50000.25");
    expect(parseMoney("PHP 0.10")).toBe("0.10");
  });
  it("rejects negatives, more than 2 decimals and junk", () => {
    for (const bad of ["-5", "1.234", "abc", "", "1e5", "12,34.5.6"]) expect(parseMoney(bad), bad).toBeNull();
  });
});

describe("centavos", () => {
  it("round-trips exactly (no floating point)", () => {
    expect(toCentavos("0.10") + toCentavos("0.20")).toBe(30n);
    expect(fromCentavos(toCentavos("50000.01"))).toBe("50000.01");
    expect(fromCentavos(-150n)).toBe("-1.50");
  });
});

describe("formatMoney", () => {
  it("formats pesos", () => {
    expect(formatMoney("1234567.5")).toBe("₱1,234,567.50");
    expect(formatMoney(50000)).toBe("₱50,000.00");
    expect(formatMoney(null)).toBe("—");
  });
});

describe("valueCentavos", () => {
  it("multiplies quantity by unit price exactly, rounding half-up to centavos", () => {
    expect(valueCentavos("99", "100")).toBe(990000n);
    expect(valueCentavos("3", "0.1")).toBe(30n); // 0.30, no 0.30000000000000004
    expect(valueCentavos("2.5000", "33.333333")).toBe(8333n); // 83.3333325 → 83.33
    expect(valueCentavos("1", "0.005")).toBe(1n); // half-up
    expect(valueCentavos(12, "150.00")).toBe(180000n);
  });
  it("treats missing or invalid values as zero", () => {
    expect(valueCentavos("5", null)).toBe(0n);
    expect(valueCentavos(null, "10")).toBe(0n);
    expect(valueCentavos("-1", "10")).toBe(0n);
  });
});
