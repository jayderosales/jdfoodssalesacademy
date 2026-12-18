import Link from "next/link";
import { Card, CardTitle, Input, PageHeader, Table, Td, Th } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { formatMoney } from "@/lib/money";
import { formatDate, manilaToday } from "@/lib/utils";
import { Tile } from "../parts";
import { cogsRange, loadCogs } from "./data";

export const metadata = { title: "CEO reports: cost of goods sold" };

const RANGES = [["", "This month"], ["last", "Last month"], ["30", "Last 30 days"], ["ytd", "Year to date"]] as const;

export default async function CeoCogs({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePermission("ceo.reports.view");
  const sp = await searchParams;
  const { from, to } = cogsRange(sp, manilaToday());
  const { rows, books, totals } = await loadCogs(from, to);
  const margin = Number(totals.sales) > 0 ? Math.round((Number(totals.gross) / Number(totals.sales)) * 100) : null;
  const exportHref = `/api/ceo/cogs?from=${from}&to=${to}`;

  return (
    <>
      <PageHeader
        title="Cost of goods sold"
        description="What the products you sold cost you, at the average cost on the day each order was released. Customer returns put the cost back."
        actions={<a href={exportHref} className="rounded-lg border px-3 py-1.5 text-sm">⬇ Download Excel</a>}
      />

      <div className="mb-3 flex flex-wrap items-end gap-2 text-sm">
        {RANGES.map(([k, l]) => (
          <Link key={k} href={k ? `/ceo/cogs?range=${k}` : "/ceo/cogs"} className={`rounded-full border px-3 py-1 ${(sp.range ?? "") === k && !sp.from ? "border-brand bg-brand text-white" : "hover:bg-muted"}`}>{l}</Link>
        ))}
        <form className="ml-auto flex flex-wrap items-end gap-2" action="/ceo/cogs">
          <label className="text-xs">From<Input name="from" type="date" defaultValue={from} className="h-8" /></label>
          <label className="text-xs">To<Input name="to" type="date" defaultValue={to} className="h-8" /></label>
          <button className="h-8 rounded-lg border px-3">Show</button>
        </form>
      </div>

      <p className="mb-2 text-sm font-medium">{formatDate(from)} – {formatDate(to)}</p>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Cost of goods sold" value={formatMoney(totals.cogs)} sub={`${rows.filter((r) => Number(r.qty_sold) !== 0).length} products sold`} tone={totals.noCost ? "warn" : "default"} />
        <Tile label="Sales (as invoiced)" value={formatMoney(totals.sales)} sub="Released orders, VAT included" />
        <Tile label="Gross profit" value={formatMoney(totals.gross)} sub={margin != null ? `${margin}% of sales` : "No sales in these dates"} />
        <Tile label="COGS in the books" value={formatMoney(totals.books)} sub="Cost-of-sales accounts, same dates" href={`/accounting/reports?r=pl&from=${from}&to=${to}`} />
      </div>
      {totals.noCost > 0 && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {totals.noCost} product{totals.noCost === 1 ? " was" : "s were"} sold with no cost on record, so their cost counts as ₱0 and gross profit looks higher than it is.
          Enter costs in <Link href="/inventory/prices" className="underline">Costs &amp; prices</Link>; sales from then on use the new cost.
        </p>
      )}

      <Card className="mb-4">
        <CardTitle>By product</CardTitle>
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <Table>
            <thead><tr><Th>Product</Th><Th>Brand</Th><Th className="text-right">Qty sold</Th><Th className="text-right">Sales</Th><Th className="text-right">COGS</Th><Th className="text-right">Gross profit</Th><Th className="text-right">Margin</Th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const gp = Number(r.sales) - Number(r.cogs);
                const m = Number(r.sales) > 0 ? Math.round((gp / Number(r.sales)) * 100) : null;
                return (
                  <tr key={r.product_id}>
                    <Td><span className="font-mono text-xs">{r.sku}</span><div className="text-xs text-muted-foreground">{r.name}</div></Td>
                    <Td>{r.brand || "—"}</Td>
                    <Td className="text-right tabular-nums">{Number(r.qty_sold).toLocaleString("en-PH")} {r.unit}</Td>
                    <Td className="text-right tabular-nums">{formatMoney(r.sales)}</Td>
                    <Td className={`text-right tabular-nums ${r.no_cost ? "text-amber-700" : ""}`}>{formatMoney(r.cogs)}{r.no_cost && <div className="text-xs">no cost on record</div>}</Td>
                    <Td className="text-right tabular-nums">{formatMoney(gp.toFixed(2))}</Td>
                    <Td className="text-right tabular-nums">{m != null ? `${m}%` : "—"}</Td>
                  </tr>
                );
              })}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 font-bold">
                  <td className="px-3 py-2" colSpan={3}>Total</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMoney(totals.sales)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMoney(totals.cogs)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMoney(totals.gross)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{margin != null ? `${margin}%` : "—"}</td>
                </tr>
              </tfoot>
            )}
          </Table>
        </div>
        {rows.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No sales in these dates.</p>}
      </Card>

      <Card>
        <CardTitle>In the accounting books</CardTitle>
        <Table>
          <thead><tr><Th>Account</Th><Th className="text-right">Amount</Th></tr></thead>
          <tbody>
            {books.map((b) => <tr key={b.code}><Td>{b.code} {b.name}</Td><Td className="text-right tabular-nums">{formatMoney(b.amount)}</Td></tr>)}
            <tr className="font-bold"><Td>Total cost of sales</Td><Td className="text-right tabular-nums">{formatMoney(totals.books)}</Td></tr>
          </tbody>
        </Table>
        <p className="mt-2 text-xs text-muted-foreground">Account 5010 should match the COGS above. The other accounts (price differences, freight-in) are added to cost of sales in the profit and loss but aren&apos;t tied to one product.</p>
      </Card>
    </>
  );
}
