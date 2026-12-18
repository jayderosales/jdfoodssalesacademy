/**
 * Money helpers. Amounts travel as decimal STRINGS ("1234.50") between the browser, server and Postgres numeric
 * columns, so no floating-point rounding ever touches them. Arithmetic on money belongs in SQL or uses centavos.
 */

const MAX = 10_000_000_000; // ₱10 billion, generous upper bound for input sanity

/** "₱1,234.5" / "1234.50" / " 1 234 " → "1234.50"; null if not a valid non-negative amount with ≤ 2 decimals. */
export function parseMoney(input: string | null | undefined): string | null {
  if (input == null) return null;
  const cleaned = String(input).replace(/[₱,\s]/g, "").replace(/^PHP/i, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const normalized = `${BigInt(whole).toString()}.${frac.padEnd(2, "0")}`;
  if (Number(normalized) > MAX) return null;
  return normalized;
}

/** Decimal string → integer centavos (exact). */
export function toCentavos(amount: string): bigint {
  const parsed = parseMoney(amount);
  if (parsed == null) throw new Error(`Not a money amount: ${amount}`);
  const [w, f] = parsed.split(".");
  return BigInt(w) * 100n + BigInt(f);
}

/** Integer centavos → "1234.50". */
export function fromCentavos(c: bigint): string {
  const neg = c < 0n;
  const abs = neg ? -c : c;
  return `${neg ? "-" : ""}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}`;
}

/** "1234.5" | 1234.5 → "₱1,234.50" (display only). */
export function formatMoney(amount: string | number | null | undefined): string {
  if (amount == null || amount === "") return "—";
  const s = typeof amount === "number" ? amount.toFixed(2) : (parseMoney(amount) ?? String(amount));
  const [w, f = "00"] = s.replace("-", "").split(".");
  return `${s.startsWith("-") ? "-" : ""}₱${w.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${f.padEnd(2, "0").slice(0, 2)}`;
}

/** "12.5" → { n: 125n, scale: 1 } (exact decimal); null for anything that isn't a plain non-negative decimal. */
function decimal(s: string | number | null | undefined): { n: bigint; scale: number } | null {
  if (s == null || s === "") return null;
  const str = typeof s === "number" ? String(s) : s.trim();
  if (!/^\d+(\.\d+)?$/.test(str)) return null;
  const [w, f = ""] = str.split(".");
  return { n: BigInt(w + f), scale: f.length };
}

/**
 * Quantity × unit price → centavos, exact, rounded half-up (e.g. stock on hand × average cost).
 * Missing or invalid inputs count as 0, so totals never break on a product without a price.
 */
export function valueCentavos(qty: string | number | null | undefined, price: string | number | null | undefined): bigint {
  const q = decimal(qty);
  const p = decimal(price);
  if (!q || !p) return 0n;
  const prod = q.n * p.n; // scale q.scale + p.scale
  const scale = q.scale + p.scale;
  if (scale <= 2) return prod * 10n ** BigInt(2 - scale);
  const div = 10n ** BigInt(scale - 2);
  return (prod + div / 2n) / div;
}
