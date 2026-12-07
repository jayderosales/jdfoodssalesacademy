import { describe, expect, it } from "vitest";
import { nextCashCode } from "./cash-code";

describe("nextCashCode", () => {
  it("fills the tens after the seeded cash accounts first", () => {
    expect(nextCashCode(["1010", "1020", "1030", "1040", "1050", "1060", "1100"])).toBe("1070");
    expect(nextCashCode(["1060", "1070"])).toBe("1080");
    expect(nextCashCode(["1070", "1080", "1090"])).toBe("1061");
  });
  it("falls back to five digits that still sort before receivables", () => {
    const all = ["1070", "1080", "1090"];
    for (let n = 1061; n <= 1099; n++) all.push(String(n));
    expect(nextCashCode(all)).toBe("10901");
    expect("10901" < "1100").toBe(true);
  });
});
