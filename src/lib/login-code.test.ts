import { describe, expect, it } from "vitest";
import { canTryCode, checkAttempt, cleanCode, codeMatches, hashCode, MAX_TRIES_PER_CODE, weakCode } from "./login-code";

describe("hashing", () => {
  it("matches the right code only, and differs per row", () => {
    const h = hashCode("0427", "row-1", "secret");
    expect(codeMatches("0427", "row-1", "secret", h)).toBe(true);
    expect(codeMatches("0428", "row-1", "secret", h)).toBe(false);
    expect(codeMatches("0427", "row-2", "secret", h)).toBe(false);
    expect(codeMatches("0427", "row-1", "other", h)).toBe(false);
    expect(h).not.toContain("0427");
  });
});

describe("cleanCode", () => {
  it("keeps digits and needs exactly four", () => {
    expect(cleanCode(" 04 27 ")).toBe("0427");
    expect(cleanCode("427")).toBeNull();
    expect(cleanCode("12345")).toBeNull();
    expect(cleanCode(null)).toBeNull();
  });
});

describe("weakCode", () => {
  it("refuses repeats and straight runs", () => {
    for (const c of ["0000", "1111", "1234", "3456", "9876", "6543"]) expect(weakCode(c)).toBe(true);
    for (const c of ["0427", "1357", "2019", "8302"]) expect(weakCode(c)).toBe(false);
  });
});

describe("canTryCode", () => {
  it("allows normal use and blocks after too many wrong tries per email or per IP", () => {
    expect(canTryCode({ emailLastHour: 9, ipLastHour: 29 }).ok).toBe(true);
    expect(canTryCode({ emailLastHour: 10, ipLastHour: 0 }).ok).toBe(false);
    expect(canTryCode({ emailLastHour: 0, ipLastHour: 30 }).ok).toBe(false);
  });
});

describe("checkAttempt", () => {
  const now = new Date("2026-12-22T10:00:00Z");
  const row = { expires_at: "2026-12-29T10:00:00Z", attempts: 0, used_at: null };
  it("accepts a matching, unused code", () => expect(checkAttempt(row, now, true)).toBe("ok"));
  it("counts a wrong code", () => expect(checkAttempt(row, now, false)).toBe("wrong"));
  it("refuses expired, used or missing codes", () => {
    expect(checkAttempt({ ...row, expires_at: "2026-12-22T09:59:59Z" }, now, true)).toBe("expired");
    expect(checkAttempt({ ...row, used_at: "2026-12-22T09:58:00Z" }, now, true)).toBe("expired");
    expect(checkAttempt(null, now, true)).toBe("expired");
  });
  it("kills the code after too many tries, even if the next one is right", () => {
    expect(checkAttempt({ ...row, attempts: MAX_TRIES_PER_CODE }, now, true)).toBe("used_up");
  });
});
