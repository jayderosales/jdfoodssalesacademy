import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { can, getAuthState } from "@/lib/auth";
import { manilaToday } from "@/lib/utils";
import { byCategory, byEmployee, byItem, byPayment, discounts, receipts, summary, type GroupRow } from "@/lib/sales-reports";
import { cogsRange } from "@/app/(app)/ceo/cogs/data";
import { loadSalesReport } from "@/app/(app)/ceo/sales-reports/data";

export const runtime = "nodejs";

const MONEY = '"₱"#,##0.00';
const n = (v: string | number) => Number(v);
/** Formats the given 1-based columns of a row as pesos. */
const money = (row: ExcelJS.Row, cols: number[]) => {
  for (const c of cols) row.getCell(c).numFmt = MONEY;
  return row;
};

/** Excel download of every sales report (one sheet each) for ?from&to (or ?range). CEO only. */
export async function GET(request: NextRequest) {
  const { profile, access } = await getAuthState();
  if (!profile || profile.status !== "active" || !can(access, "ceo.reports.view") || (access.mfaRequired && !access.mfaOk)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }
  const { from, to } = cogsRange(Object.fromEntries(request.nextUrl.searchParams), manilaToday());
  let data: Awaited<ReturnType<typeof loadSalesReport>>;
  try {
    data = await loadSalesReport(from, to);
  } catch (e) {
    console.error("sales reports export", e);
    return NextResponse.json({ error: "Couldn't build the report." }, { status: 400 });
  }
  const { lines, payments } = data;
  const wb = new ExcelJS.Workbook();
  wb.creator = "JD Foods OS";
  const title = (ws: ExcelJS.Worksheet, t: string, note: string) => {
    ws.addRow([`${t}, ${from} to ${to}`]).font = { bold: true, size: 13 };
    ws.addRow([note]);
    ws.addRow([]);
  };
  const basis = "An order counts as a sale on the day it's released for delivery. Amounts include VAT, as invoiced.";

  // Summary
  const s = summary(lines);
  const sum = wb.addWorksheet("Sales summary");
  title(sum, "Sales summary", basis);
  for (const [k, v] of [["Gross sales", s.gross], ["Discounts", s.discounts], ["Net sales", s.net], ["Cost of goods", s.cogs], ["Gross profit", s.profit]] as const) money(sum.addRow([k, n(v)]), [2]);
  sum.addRow(["Orders", s.orders]);
  money(sum.addRow(["Average order", n(s.average)]), [2]);
  sum.addRow([]);
  sum.addRow(["Date", "Orders", "Gross sales", "Discounts", "Net sales", "Cost", "Gross profit"]).font = { bold: true };
  for (const d of s.days) money(sum.addRow([d.day, d.orders, n(d.gross), n(d.discounts), n(d.net), n(d.cogs), n(d.profit)]), [3, 4, 5, 6, 7]);
  sum.columns = [{ width: 16 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 16 }];

  // Groupings
  const group = (name: string, first: string, rows: GroupRow[], withSku = false) => {
    const ws = wb.addWorksheet(name);
    title(ws, name, basis);
    ws.addRow([first, ...(withSku ? ["SKU"] : []), "Qty sold", "Orders", "Gross sales", "Discounts", "Net sales", "Cost", "Gross profit", "Margin %"]).font = { bold: true };
    for (const r of rows) ws.addRow([r.label, ...(withSku ? [r.sub ?? ""] : []), r.qty, r.orders, n(r.gross), n(r.discounts), n(r.net), n(r.cogs), n(r.profit), r.margin == null ? "" : Math.round(r.margin)]);
    ws.addRow(["Total", ...(withSku ? [""] : []), rows.reduce((a, r) => a + r.qty, 0), s.orders, n(s.gross), n(s.discounts), n(s.net), n(s.cogs), n(s.profit), s.margin == null ? "" : Math.round(s.margin)]).font = { bold: true };
    ws.columns = [{ width: 40 }, ...(withSku ? [{ width: 26 }] : []), { width: 10 }, { width: 8 }, ...Array.from({ length: 5 }, () => ({ width: 16, style: { numFmt: MONEY } })), { width: 10 }];
    ws.views = [{ state: "frozen", ySplit: 4 }];
  };
  group("Sales by item", "Item", byItem(lines), true);
  group("Sales by category", "Category", byCategory(lines));
  group("Sales by employee", "Employee", byEmployee(lines));

  // Payment types
  const p = byPayment(payments);
  const pay = wb.addWorksheet("Sales by payment type");
  title(pay, "Sales by payment type", "Confirmed payments received in these dates (money in, by date received).");
  pay.addRow(["Payment type", "Payments", "Amount", "Share %"]).font = { bold: true };
  for (const r of p.rows) pay.addRow([r.label, r.payments, n(r.amount), r.share == null ? "" : Math.round(r.share)]);
  pay.addRow(["Total", p.count, n(p.total), p.rows.length ? 100 : ""]).font = { bold: true };
  pay.columns = [{ width: 22 }, { width: 10 }, { width: 16, style: { numFmt: MONEY } }, { width: 10 }];

  // Receipts
  const rc = wb.addWorksheet("Receipts");
  title(rc, "Receipts", basis);
  rc.addRow(["Order", "Released (Manila)", "Customer", "Employee", "Channel", "Items", "Gross sales", "Discounts", "Total", "Payment", "Balance due"]).font = { bold: true };
  for (const r of receipts(lines)) {
    const at = new Date(r.released_at).toLocaleString("en-PH", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    rc.addRow([r.number, at, r.customer_name, r.rep_name, r.channel, r.items, n(r.gross), n(r.discounts), n(r.net), r.paid, n(r.balance)]);
  }
  rc.columns = [{ width: 16 }, { width: 20 }, { width: 30 }, { width: 22 }, { width: 12 }, { width: 8 }, ...Array.from({ length: 3 }, () => ({ width: 16, style: { numFmt: MONEY } })), { width: 10 }, { width: 14, style: { numFmt: MONEY } }];

  // Discounts
  const d = discounts(lines);
  const dc = wb.addWorksheet("Discounts");
  title(dc, "Discounts", "Any line sold below its price-list price.");
  dc.addRow(["Kind", "Lines", "Orders", "Before discount", "Discount"]).font = { bold: true };
  for (const k of d.kinds) money(dc.addRow([k.label, k.lines, k.orders, n(k.gross), n(k.discounts)]), [4, 5]);
  money(dc.addRow(["Total", d.lines.length, d.orders, null, n(d.total)]), [5]).font = { bold: true };
  dc.addRow([]);
  dc.addRow(["Order", "Date", "Customer", "SKU", "Item", "Kind", "Qty", "Price-list value", "Charged", "Discount"]).font = { bold: true };
  for (const l of d.lines) dc.addRow([l.number, l.sale_date, l.customer_name, l.sku, l.product_name, l.discount_kind ?? "Lower price", n(l.qty), n(l.gross), n(l.net), n(l.discount)]);
  dc.columns = [{ width: 24 }, { width: 12 }, { width: 28 }, { width: 24 }, { width: 34 }, { width: 24 }, { width: 8 }, ...Array.from({ length: 3 }, () => ({ width: 16, style: { numFmt: MONEY } }))];

  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="sales-reports-${from}-to-${to}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
