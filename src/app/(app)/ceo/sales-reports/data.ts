import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { PaymentRow, SalesLine } from "@/lib/sales-reports";

export const TABS = [
  ["summary", "Sales summary"],
  ["item", "Sales by item"],
  ["category", "Sales by category"],
  ["employee", "Sales by employee"],
  ["payment", "Sales by payment type"],
  ["receipts", "Receipts"],
  ["discounts", "Discounts"],
] as const;
export type Tab = (typeof TABS)[number][0];
export const tabOf = (v: string | undefined): Tab => (TABS.some(([k]) => k === v) ? (v as Tab) : "summary");

/** Released-order lines and confirmed payments for one date range. CEO only (checked again in the functions). */
export async function loadSalesReport(from: string, to: string) {
  const supabase = await createClient();
  const [lines, pays] = await Promise.all([
    supabase.rpc("sales_report_lines", { p_from: from, p_to: to }),
    supabase.rpc("sales_report_payments", { p_from: from, p_to: to }),
  ]);
  if (lines.error) throw new Error(lines.error.message);
  if (pays.error) throw new Error(pays.error.message);
  const str = (v: unknown) => (v == null ? "0" : String(v));
  const rows = ((lines.data as Record<string, unknown>[] | null) ?? []).map(
    (r) =>
      ({
        ...r,
        qty: str(r.qty),
        gross: str(r.gross),
        net: str(r.net),
        discount: str(r.discount),
        cogs: str(r.cogs),
        order_total: str(r.order_total),
        order_paid: str(r.order_paid),
      }) as SalesLine,
  );
  const payments = ((pays.data as Record<string, unknown>[] | null) ?? []).map((p) => ({ method: String(p.method), payments: Number(p.payments), amount: str(p.amount) }) as PaymentRow);
  return { lines: rows, payments };
}
