import "server-only";
import { fromCentavos, toCentavos } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { addDays, isoOr, monthStartOf, yearStartOf } from "../parts";

export type CogsRow = { product_id: string; sku: string; name: string; brand: string; unit: string; qty_sold: string; sales: string; cogs: string; no_cost: boolean };
export type BooksRow = { code: string; name: string; amount: string };

/** Signed decimal string from Postgres numeric → centavos (exact). */
const cents = (v: string | number | null | undefined) => {
  const str = String(v ?? "0");
  return str.startsWith("-") ? -toCentavos(str.slice(1)) : toCentavos(str);
};

/** Date range from ?range=month|last|30|ytd or ?from&to (Manila dates). */
export function cogsRange(sp: Record<string, string | undefined>, today: string) {
  const lastStart = monthStartOf(addDays(monthStartOf(today), -1));
  const preset =
    sp.range === "ytd" ? [yearStartOf(today), today]
    : sp.range === "30" ? [addDays(today, -29), today]
    : sp.range === "last" ? [lastStart, addDays(monthStartOf(today), -1)]
    : [monthStartOf(today), today];
  return { from: isoOr(sp.from, preset[0]), to: isoOr(sp.to, preset[1]) };
}

/** COGS by product from the stock ledger, plus the books' cost-of-sales accounts, for one date range. CEO only (RLS + function check). */
export async function loadCogs(from: string, to: string) {
  const supabase = await createClient();
  const [{ data, error }, { data: tb, error: tbErr }] = await Promise.all([
    supabase.rpc("ceo_cogs", { p_from: from, p_to: to }),
    supabase.rpc("trial_balance", { p_from: from, p_to: to }),
  ]);
  if (error) throw new Error(error.message);
  if (tbErr) console.error("trial_balance", tbErr.message);
  const rows = (data as CogsRow[] | null) ?? [];
  const books: BooksRow[] = ((tb as { code: string; name: string; subtype: string; debit: string; credit: string }[] | null) ?? [])
    .filter((a) => a.subtype === "cost_of_sales")
    .map((a) => ({ code: a.code, name: a.name, amount: fromCentavos(cents(a.debit) - cents(a.credit)) }));
  let sales = 0n;
  let cogs = 0n;
  for (const r of rows) {
    sales += cents(r.sales);
    cogs += cents(r.cogs);
  }
  const booksTotal = books.reduce((t, b) => t + cents(b.amount), 0n);
  return {
    rows,
    books,
    totals: {
      sales: fromCentavos(sales),
      cogs: fromCentavos(cogs),
      gross: fromCentavos(sales - cogs),
      books: fromCentavos(booksTotal),
      noCost: rows.filter((r) => r.no_cost).length,
    },
  };
}
