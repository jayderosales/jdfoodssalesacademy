/**
 * Access codes: an admin registers someone's email and assigns a 4-digit code; they sign in once with email + code
 * and then set their own password. Pure parts here (unit-tested); the admin action stores codes and the login
 * action checks them. A 4-digit code is short, so these limits do the protecting.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const CODE_LENGTH = 4;
export const CODE_VALID_DAYS = 7;
export const MAX_TRIES_PER_CODE = 5;
export const LIMITS = { failedPerEmailPerHour: 10, failedPerIpPerHour: 30 };

/** HMAC of the code, tied to the row id so the same code in two rows hashes differently. */
export function hashCode(code: string, rowId: string, secret: string): string {
  return createHmac("sha256", secret).update(`${rowId}:${code}`).digest("hex");
}

export function codeMatches(code: string, rowId: string, secret: string, storedHash: string): boolean {
  const a = Buffer.from(hashCode(code, rowId, secret), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Digits only, e.g. "12 34" → "1234"; null unless exactly CODE_LENGTH digits. */
export function cleanCode(input: unknown, length = CODE_LENGTH): string | null {
  const s = String(input ?? "").replace(/\D/g, "");
  return s.length === length ? s : null;
}

/** Codes too easy to guess: all the same digit, or straight runs like 1234 / 9876. */
export function weakCode(code: string): boolean {
  if (/^(\d)\1+$/.test(code)) return true;
  const d = [...code].map(Number);
  const up = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  const down = d.every((x, i) => i === 0 || x === d[i - 1] - 1);
  return up || down;
}

/** Whether someone may try a code now, given recent wrong tries. */
export function canTryCode(failed: { emailLastHour: number; ipLastHour: number }): { ok: true } | { ok: false; reason: string } {
  if (failed.emailLastHour >= LIMITS.failedPerEmailPerHour || failed.ipLastHour >= LIMITS.failedPerIpPerHour) {
    return { ok: false, reason: "Too many wrong codes. Try again in an hour, or ask your admin for help." };
  }
  return { ok: true };
}

/** What to do with a code row when someone types a code. */
export function checkAttempt(row: { expires_at: string; attempts: number; used_at: string | null } | null, now: Date, matches: boolean): "ok" | "wrong" | "expired" | "used_up" {
  if (!row || row.used_at) return "expired";
  if (Date.parse(row.expires_at) <= now.getTime()) return "expired";
  if (row.attempts >= MAX_TRIES_PER_CODE) return "used_up";
  return matches ? "ok" : "wrong";
}
