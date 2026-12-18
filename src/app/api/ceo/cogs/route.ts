import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { can, getAuthState } from "@/lib/auth";
import { manilaToday } from "@/lib/utils";
import { cogsRange, loadCogs } from "@/app/(app)/ceo/cogs/data";

export const runtime = "nodejs";

/** Excel download of the CEO cost-of-goods-sold report for ?from&to (or ?range). CEO only. */
export async function GET(request: NextRequest) {
  const { profile, access } = await getAuthState();
  if (!profile || profile.status !== "active" || !can(access, "ceo.reports.view") || (access.mfaRequired && !access.mfaOk)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }
  const { from, to } = cogsRange(Object.fromEntries(request.nextUrl.searchParams), manilaToday());
  let data: Awaited<ReturnType<typeof loadCogs>>;
  try {
    data = await loadCogs(from, to);
  } catch (e) {
    console.error("cogs export", e);
    return NextResponse.json({ error: "Couldn't build the report." }, { status: 400 });
  }
  const money = { numFmt: '"₱"#,##0.00' };
  const wb = new ExcelJS.Workbook();
  wb.creator = "JD Foods OS";

  const ws = wb.addWorksheet("COGS by product");
  ws.addRow([`Cost of goods sold, ${from} to ${to}`]).font = { bold: true, size: 13 };
  ws.addRow(["Cost at the average cost on the day each order was released; customer returns put the cost back. Sales are released orders, as invoiced (VAT included)."]);
  ws.addRow([]);
  const header = ws.addRow(["SKU", "Product", "Brand", "Unit", "Qty sold", "Sales", "COGS", "Gross profit", "Margin %", "No cost on record"]);
  header.font = { bold: true };
  const first = ws.rowCount + 1;
  for (const r of data.rows) {
    ws.addRow([r.sku, r.name, r.brand, r.unit, Number(r.qty_sold), Number(r.sales), Number(r.cogs), null, null, r.no_cost ? "yes" : ""]);
    const row = ws.lastRow!;
    row.getCell(8).value = { formula: `F${row.number}-G${row.number}` };
    row.getCell(9).value = { formula: `IF(F${row.number}=0,"",ROUND(H${row.number}/F${row.number}*100,0))` };
  }
  const last = ws.rowCount;
  const total = ws.addRow(["Total", "", "", "", null, null, null, null, null, ""]);
  if (data.rows.length) {
    total.getCell(6).value = { formula: `SUM(F${first}:F${last})` };
    total.getCell(7).value = { formula: `SUM(G${first}:G${last})` };
    total.getCell(8).value = { formula: `SUM(H${first}:H${last})` };
    total.getCell(9).value = { formula: `IF(F${total.number}=0,"",ROUND(H${total.number}/F${total.number}*100,0))` };
  } else {
    total.getCell(6).value = 0;
    total.getCell(7).value = 0;
    total.getCell(8).value = 0;
  }
  total.font = { bold: true };
  ws.columns = [{ width: 26 }, { width: 40 }, { width: 14 }, { width: 8 }, { width: 10 }, { width: 16, style: money }, { width: 16, style: money }, { width: 16, style: money }, { width: 10 }, { width: 16 }];
  ws.views = [{ state: "frozen", ySplit: 4 }];

  const wb2 = wb.addWorksheet("Books");
  wb2.addRow(["Cost-of-sales accounts in the books", `${from} to ${to}`]).font = { bold: true };
  wb2.addRow(["Account", "Amount"]).font = { bold: true };
  for (const b of data.books) wb2.addRow([`${b.code} ${b.name}`, Number(b.amount)]);
  wb2.addRow(["Total", Number(data.totals.books)]).font = { bold: true };
  wb2.columns = [{ width: 40 }, { width: 18, style: money }];

  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="cogs-${from}-to-${to}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
