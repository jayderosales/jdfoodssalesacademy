import Link from "next/link";
import { Card, CardTitle, Input, PageHeader, Table, Td, Th } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { formatMoney } from "@/lib/money";
import { byCategory, byEmployee, byItem, byPayment, discounts, receipts, summary, type GroupRow } from "@/lib/sales-reports";
import { formatDate, manilaToday } from "@/lib/utils";
import { cogsRange } from "../cogs/data";
import { Tile } from "../parts";
import { loadSalesReport, tabOf, TABS } from "./data";

export const metadata = { title: "CEO reports: sales reports" };

const RANGES = [["", "This month"], ["last", "Last month"], ["30", "Last 30 days"], ["ytd", "Year to date"]] as const;
const qtyFmt = (n: number) => n.toLocaleString("en-PH", { maximumFractionDigits: 2 });
const pctFmt = (n: number | null) => (n == null ? "—" : `${Math.round(n)}%`);
const CHANNELS: Record<string, string> = { walk_in: "Walk-in", shopify: "Shopify" };
const channel = (c: string) => CHANNELS[c] ?? c.charAt(0).toUpperCase() + c.slice(1).replace(/_/g, " ");
const manilaTime = (iso: string) => new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default async function SalesReports({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePermission("ceo.reports.view");
  const sp = await searchParams;
  const tab = tabOf(sp.tab);
  const { from, to } = cogsRange(sp, manilaToday());
  const { lines, payments } = await loadSalesReport(from, to);
  const s = summary(lines);
  const q = (extra: Record<string, string>) => {
    const p = new URLSearchParams();
    if (sp.from || sp.to) {
      p.set("from", from);
      p.set("to", to);
    } else if (sp.range) p.set("range", sp.range);
    for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
    const str = p.toString();
    return `/ceo/sales-reports${str ? `?${str}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Sales reports"
        description="An order counts as a sale on the day it's released for delivery (Ready for pickup). Amounts include VAT, as invoiced."
        actions={<a href={`/api/ceo/sales-reports?from=${from}&to=${to}`} className="rounded-lg border px-3 py-1.5 text-sm">⬇ Download Excel (all reports)</a>}
      />

      <nav className="-mx-1 mb-3 flex gap-1 overflow-x-auto pb-1 text-sm" aria-label="Report">
        {TABS.map(([k, label]) => (
          <Link key={k} href={q({ tab: k === "summary" ? "" : k })} aria-current={tab === k ? "page" : undefined} className={`shrink-0 rounded-lg px-3 py-1.5 ${tab === k ? "bg-brand font-medium text-white" : "border hover:bg-muted"}`}>
            {label}
          </Link>
        ))}
      </nav>

      <div className="mb-3 flex flex-wrap items-end gap-2 text-sm">
        {RANGES.map(([k, l]) => (
          <Link key={k} href={`/ceo/sales-reports?${new URLSearchParams({ ...(tab !== "summary" ? { tab } : {}), ...(k ? { range: k } : {}) })}`} className={`rounded-full border px-3 py-1 ${(sp.range ?? "") === k && !sp.from ? "border-brand bg-brand text-white" : "hover:bg-muted"}`}>
            {l}
          </Link>
        ))}
        <form className="ml-auto flex flex-wrap items-end gap-2" action="/ceo/sales-reports">
          {tab !== "summary" && <input type="hidden" name="tab" value={tab} />}
          <label className="text-xs">From<Input name="from" type="date" defaultValue={from} className="h-8" /></label>
          <label className="text-xs">To<Input name="to" type="date" defaultValue={to} className="h-8" /></label>
          <button className="h-8 rounded-lg border px-3">Show</button>
        </form>
      </div>
      <p className="mb-3 text-sm font-medium">{formatDate(from)} – {formatDate(to)}</p>

      {tab === "summary" && (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label="Gross sales" value={formatMoney(s.gross)} sub="Before discounts" />
            <Tile label="Discounts" value={formatMoney(s.discounts)} sub="Discounts and lower prices" href={q({ tab: "discounts" })} />
            <Tile label="Net sales" value={formatMoney(s.net)} sub={`${s.orders} orders · average ${formatMoney(s.average)}`} href={q({ tab: "receipts" })} />
            <Tile label="Gross profit" value={formatMoney(s.profit)} sub={`Cost ${formatMoney(s.cogs)} · margin ${pctFmt(s.margin)}`} tone={s.noCost ? "warn" : "default"} />
          </div>
          {s.noCost > 0 && <NoCostNote count={s.noCost} />}
          <Card>
            <CardTitle>By day</CardTitle>
            <div className="-mx-4 overflow-x-auto sm:mx-0">
              <Table>
                <thead><tr><Th>Date</Th><Th className="text-right">Orders</Th><Th className="text-right">Gross sales</Th><Th className="text-right">Discounts</Th><Th className="text-right">Net sales</Th><Th className="text-right">Cost</Th><Th className="text-right">Gross profit</Th><Th className="text-right">Margin</Th></tr></thead>
                <tbody>
                  {s.days.map((d) => (
                    <tr key={d.day}>
                      <Td><Link href={q({ tab: "receipts", from: d.day, to: d.day })} className="underline">{formatDate(d.day)}</Link></Td>
                      <Td className="text-right tabular-nums">{d.orders}</Td>
                      <Money v={d.gross} /><Money v={d.discounts} /><Money v={d.net} /><Money v={d.cogs} /><Money v={d.profit} />
                      <Td className="text-right tabular-nums">{pctFmt(d.margin)}</Td>
                    </tr>
                  ))}
                </tbody>
                {s.days.length > 0 && (
                  <tfoot><tr className="border-t-2 font-bold"><Td>Total</Td><Td className="text-right tabular-nums">{s.orders}</Td><Money v={s.gross} /><Money v={s.discounts} /><Money v={s.net} /><Money v={s.cogs} /><Money v={s.profit} /><Td className="text-right tabular-nums">{pctFmt(s.margin)}</Td></tr></tfoot>
                )}
              </Table>
            </div>
            {s.days.length === 0 && <Empty />}
          </Card>
        </>
      )}

      {tab === "item" && <GroupTable title="By item" first="Item" rows={byItem(lines)} total={s} showQty />}
      {tab === "category" && <GroupTable title="By category" first="Category" rows={byCategory(lines)} total={s} showQty />}
      {tab === "employee" && (
        <GroupTable title="By employee" first="Employee" rows={byEmployee(lines)} total={s} note="The sales rep on each order. Shop and office orders with no rep are grouped together." />
      )}

      {tab === "payment" && <PaymentTable data={byPayment(payments)} net={s.net} />}

      {tab === "receipts" && <ReceiptTable rows={receipts(lines)} />}

      {tab === "discounts" && <DiscountTables data={discounts(lines)} />}
    </>
  );
}

function Money({ v, className = "" }: { v: string; className?: string }) {
  return <Td className={`text-right tabular-nums ${className}`}>{formatMoney(v)}</Td>;
}
function Empty() {
  return <p className="py-6 text-center text-sm text-muted-foreground">No sales in these dates.</p>;
}
function NoCostNote({ count }: { count: number }) {
  return (
    <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      {count} sold line{count === 1 ? " has" : "s have"} no cost on record, so cost counts as ₱0 and gross profit looks higher than it is. Sales made after costs were entered in{" "}
      <Link href="/inventory/prices" className="underline">Costs &amp; prices</Link> use the real cost.
    </p>
  );
}

function GroupTable({ title, first, rows, total, showQty, note }: { title: string; first: string; rows: GroupRow[]; total: ReturnType<typeof summary>; showQty?: boolean; note?: string }) {
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      {note && <p className="mb-2 text-xs text-muted-foreground">{note}</p>}
      <div className="-mx-4 overflow-x-auto sm:mx-0">
        <Table>
          <thead>
            <tr>
              <Th>{first}</Th>{showQty && <Th className="text-right">Qty sold</Th>}<Th className="text-right">Orders</Th><Th className="text-right">Gross sales</Th><Th className="text-right">Discounts</Th><Th className="text-right">Net sales</Th><Th className="text-right">Cost</Th><Th className="text-right">Gross profit</Th><Th className="text-right">Margin</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <Td>{r.label}{r.sub && <div className="font-mono text-xs text-muted-foreground">{r.sub}</div>}</Td>
                {showQty && <Td className="text-right tabular-nums">{qtyFmt(r.qty)}</Td>}
                <Td className="text-right tabular-nums">{r.orders}</Td>
                <Money v={r.gross} /><Money v={r.discounts} /><Money v={r.net} className="font-medium" />
                <Td className={`text-right tabular-nums ${r.noCost ? "text-amber-700" : ""}`}>{formatMoney(r.cogs)}{r.noCost > 0 && <div className="text-xs">no cost on record</div>}</Td>
                <Money v={r.profit} />
                <Td className="text-right tabular-nums">{pctFmt(r.margin)}</Td>
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="border-t-2 font-bold">
                <Td>Total</Td>{showQty && <Td className="text-right tabular-nums">{qtyFmt(rows.reduce((a, r) => a + r.qty, 0))}</Td>}<Td className="text-right tabular-nums">{total.orders}</Td>
                <Money v={total.gross} /><Money v={total.discounts} /><Money v={total.net} /><Money v={total.cogs} /><Money v={total.profit} /><Td className="text-right tabular-nums">{pctFmt(total.margin)}</Td>
              </tr>
            </tfoot>
          )}
        </Table>
      </div>
      {rows.length === 0 && <Empty />}
    </Card>
  );
}

function PaymentTable({ data, net }: { data: ReturnType<typeof byPayment>; net: string }) {
  return (
    <Card>
      <CardTitle>By payment type</CardTitle>
      <p className="mb-2 text-xs text-muted-foreground">
        Confirmed payments received in these dates, by the date received. This is money in, so it won&apos;t match net sales ({formatMoney(net)}) when customers pay before or after release, or buy on terms.
      </p>
      <Table>
        <thead><tr><Th>Payment type</Th><Th className="text-right">Payments</Th><Th className="text-right">Amount</Th><Th className="text-right">Share</Th></tr></thead>
        <tbody>
          {data.rows.map((r) => (
            <tr key={r.method}><Td>{r.label}</Td><Td className="text-right tabular-nums">{r.payments}</Td><Money v={r.amount} /><Td className="text-right tabular-nums">{pctFmt(r.share)}</Td></tr>
          ))}
        </tbody>
        {data.rows.length > 0 && <tfoot><tr className="border-t-2 font-bold"><Td>Total</Td><Td className="text-right tabular-nums">{data.count}</Td><Money v={data.total} /><Td className="text-right">100%</Td></tr></tfoot>}
      </Table>
      {data.rows.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No confirmed payments in these dates.</p>}
      <p className="mt-2 text-xs text-muted-foreground"><Link href="/sales/payments" className="underline">See all payments</Link></p>
    </Card>
  );
}

function ReceiptTable({ rows }: { rows: ReturnType<typeof receipts> }) {
  return (
    <Card>
      <CardTitle>Receipts ({rows.length})</CardTitle>
      <div className="-mx-4 overflow-x-auto sm:mx-0">
        <Table>
          <thead><tr><Th>Order</Th><Th>Released</Th><Th>Customer</Th><Th>Employee</Th><Th>Channel</Th><Th className="text-right">Items</Th><Th className="text-right">Discounts</Th><Th className="text-right">Total</Th><Th>Payment</Th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.order_id}>
                <Td><Link href={`/sales/orders/${r.order_id}`} className="font-mono text-xs underline">{r.number}</Link></Td>
                <Td className="whitespace-nowrap">{manilaTime(r.released_at)}</Td>
                <Td><Link href={`/sales/customers/${r.customer_id}`} className="underline">{r.customer_name}</Link></Td>
                <Td>{r.rep_name}</Td>
                <Td>{channel(r.channel)}</Td>
                <Td className="text-right tabular-nums">{qtyFmt(r.items)}</Td>
                <Money v={r.discounts} /><Money v={r.net} className="font-medium" />
                <Td className={r.paid === "Paid" ? "" : "text-amber-700"}>{r.paid}{r.paid !== "Paid" && <div className="text-xs">{formatMoney(r.balance)} due{r.payment_mode === "terms" ? " (terms)" : ""}</div>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      {rows.length === 0 && <Empty />}
    </Card>
  );
}

function DiscountTables({ data }: { data: ReturnType<typeof discounts> }) {
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Tile label="Discounts given" value={formatMoney(data.total)} sub={`${data.lines.length} lines on ${data.orders} orders`} />
      </div>
      <Card className="mb-4">
        <CardTitle>By kind</CardTitle>
        <Table>
          <thead><tr><Th>Kind</Th><Th className="text-right">Lines</Th><Th className="text-right">Orders</Th><Th className="text-right">Before discount</Th><Th className="text-right">Discount</Th></tr></thead>
          <tbody>
            {data.kinds.map((k) => (
              <tr key={k.key}><Td>{k.label}</Td><Td className="text-right tabular-nums">{k.lines}</Td><Td className="text-right tabular-nums">{k.orders}</Td><Money v={k.gross} /><Money v={k.discounts} className="font-medium" /></tr>
            ))}
          </tbody>
        </Table>
        {data.kinds.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No discounts in these dates.</p>}
        <p className="mt-2 text-xs text-muted-foreground">A discount is any line sold below its price-list price: a % discount, a customer or price-list price, or a price changed on the order.</p>
      </Card>
      {data.lines.length > 0 && (
        <Card>
          <CardTitle>Every discounted line</CardTitle>
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <Table>
              <thead><tr><Th>Order</Th><Th>Customer</Th><Th>Item</Th><Th>Kind</Th><Th className="text-right">Qty</Th><Th className="text-right">Price-list value</Th><Th className="text-right">Charged</Th><Th className="text-right">Discount</Th></tr></thead>
              <tbody>
                {data.lines.map((l, i) => (
                  <tr key={`${l.order_id}-${l.product_id}-${i}`}>
                    <Td><Link href={`/sales/orders/${l.order_id}`} className="font-mono text-xs underline">{l.number}</Link><div className="text-xs text-muted-foreground">{formatDate(l.sale_date)}</div></Td>
                    <Td>{l.customer_name}</Td>
                    <Td>{l.product_name}<div className="font-mono text-xs text-muted-foreground">{l.sku}</div></Td>
                    <Td>{l.discount_kind ?? "Lower price"}</Td>
                    <Td className="text-right tabular-nums">{qtyFmt(Number(l.qty))}</Td>
                    <Money v={l.gross} /><Money v={l.net} /><Money v={l.discount} className="font-medium" />
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </Card>
      )}
    </>
  );
}
