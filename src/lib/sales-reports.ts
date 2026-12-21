/**
 * Sales reports (summary, by item, category, employee, payment type, receipts, discounts). Pure: the page loads the
 * rows from sales_report_lines / sales_report_payments and these functions add them up in centavos (no float money).
 */
import { fromCentavos, toCentavos } from "@/lib/money";

export type SalesLine = {
  order_id: string;
  number: string;
  sale_date: string;
  released_at: string;
  customer_id: string;
  customer_name: string;
  channel: string;
  rep_name: string;
  payment_mode: string;
  order_total: string;
  order_paid: string;
  product_id: string;
  sku: string;
  product_name: string;
  category: string;
  brand: string;
  qty: string;
  gross: string;
  net: string;
  discount: string;
  discount_kind: string | null;
  cogs: string;
  no_cost: boolean;
};
export type PaymentRow = { method: string; payments: number; amount: string };

/** Signed decimal string → centavos (exact). */
export const cents = (v: string | number | null | undefined): bigint => {
  const s = String(v ?? "0").trim();
  return s.startsWith("-") ? -toCentavos(s.slice(1)) : toCentavos(s || "0");
};
const money = (c: bigint) => fromCentavos(c);
/** Whole-number percent of part in whole, or null when whole is 0. */
export const percent = (part: bigint, whole: bigint) => (whole > 0n ? Number((part * 1000n) / whole) / 10 : null);

export type Totals = { gross: string; discounts: string; net: string; cogs: string; profit: string; margin: number | null };
export type GroupRow = Totals & { key: string; label: string; sub?: string; qty: number; orders: number; lines: number; noCost: number };

type Acc = { gross: bigint; disc: bigint; net: bigint; cogs: bigint; qty: number; orders: Set<string>; lines: number; noCost: number };
const acc = (): Acc => ({ gross: 0n, disc: 0n, net: 0n, cogs: 0n, qty: 0, orders: new Set(), lines: 0, noCost: 0 });
function add(a: Acc, l: SalesLine) {
  a.gross += cents(l.gross);
  a.disc += cents(l.discount);
  a.net += cents(l.net);
  a.cogs += cents(l.cogs);
  a.qty += Number(l.qty);
  a.orders.add(l.order_id);
  a.lines += 1;
  if (l.no_cost) a.noCost += 1;
}
function totalsOf(a: Acc): Totals {
  const profit = a.net - a.cogs;
  return { gross: money(a.gross), discounts: money(a.disc), net: money(a.net), cogs: money(a.cogs), profit: money(profit), margin: percent(profit, a.net) };
}

export function summary(lines: SalesLine[]) {
  const all = acc();
  const days = new Map<string, Acc>();
  for (const l of lines) {
    add(all, l);
    if (!days.has(l.sale_date)) days.set(l.sale_date, acc());
    add(days.get(l.sale_date)!, l);
  }
  const orders = all.orders.size;
  return {
    ...totalsOf(all),
    orders,
    average: orders ? money(all.net / BigInt(orders)) : "0.00",
    noCost: all.noCost,
    days: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, a]) => ({ day, orders: a.orders.size, ...totalsOf(a) })),
  };
}

/** Group lines by a key (product, category, employee…), biggest net sales first. */
export function groupBy(lines: SalesLine[], keyOf: (l: SalesLine) => string, labelOf: (l: SalesLine) => string, subOf?: (l: SalesLine) => string): GroupRow[] {
  const groups = new Map<string, { label: string; sub?: string; a: Acc }>();
  for (const l of lines) {
    const k = keyOf(l);
    if (!groups.has(k)) groups.set(k, { label: labelOf(l), sub: subOf?.(l), a: acc() });
    add(groups.get(k)!.a, l);
  }
  return [...groups.entries()]
    .map(([key, g]) => ({ key, label: g.label, sub: g.sub, qty: g.a.qty, orders: g.a.orders.size, lines: g.a.lines, noCost: g.a.noCost, ...totalsOf(g.a) }))
    .sort((x, y) => (cents(y.net) > cents(x.net) ? 1 : cents(y.net) < cents(x.net) ? -1 : x.label.localeCompare(y.label)));
}

export const byItem = (lines: SalesLine[]) => groupBy(lines, (l) => l.product_id, (l) => l.product_name, (l) => l.sku);
export const byCategory = (lines: SalesLine[]) => groupBy(lines, (l) => l.category, (l) => l.category);
export const byEmployee = (lines: SalesLine[]) => groupBy(lines, (l) => l.rep_name, (l) => l.rep_name);

/** One row per order (a "receipt"), newest first. */
export function receipts(lines: SalesLine[]) {
  const orders = new Map<string, { first: SalesLine; a: Acc }>();
  for (const l of lines) {
    if (!orders.has(l.order_id)) orders.set(l.order_id, { first: l, a: acc() });
    add(orders.get(l.order_id)!.a, l);
  }
  return [...orders.values()]
    .map(({ first: f, a }) => ({
      order_id: f.order_id,
      number: f.number,
      released_at: f.released_at,
      customer_id: f.customer_id,
      customer_name: f.customer_name,
      channel: f.channel,
      rep_name: f.rep_name,
      payment_mode: f.payment_mode,
      items: a.qty,
      paid: cents(f.order_paid) >= cents(f.order_total) ? "Paid" : cents(f.order_paid) > 0n ? "Part paid" : "Unpaid",
      balance: money(cents(f.order_total) - cents(f.order_paid) > 0n ? cents(f.order_total) - cents(f.order_paid) : 0n),
      ...totalsOf(a),
    }))
    .sort((x, y) => y.released_at.localeCompare(x.released_at) || y.number.localeCompare(x.number));
}

/** Discounts given, by kind, plus every discounted line. */
export function discounts(lines: SalesLine[]) {
  const given = lines.filter((l) => cents(l.discount) > 0n);
  const kinds = groupBy(given, (l) => l.discount_kind ?? "Lower price", (l) => l.discount_kind ?? "Lower price");
  const total = given.reduce((s, l) => s + cents(l.discount), 0n);
  return { total: money(total), lines: given, kinds, orders: new Set(given.map((l) => l.order_id)).size };
}

export const PAYMENT_LABELS: Record<string, string> = {
  cash: "Cash",
  bank_transfer: "Bank transfer",
  gcash: "GCash",
  maya: "Maya",
  cheque: "Cheque",
  card: "Card",
  paymongo: "Online (PayMongo)",
  other: "Other",
};

export function byPayment(rows: PaymentRow[]) {
  const total = rows.reduce((s, r) => s + cents(r.amount), 0n);
  return {
    total: money(total),
    count: rows.reduce((s, r) => s + Number(r.payments), 0),
    rows: rows.map((r) => ({ method: r.method, label: PAYMENT_LABELS[r.method] ?? r.method, payments: Number(r.payments), amount: money(cents(r.amount)), share: percent(cents(r.amount), total) })),
  };
}
