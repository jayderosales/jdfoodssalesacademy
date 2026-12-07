import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { CHANNEL_LABEL } from "../../../parts";
import { PrintButton } from "./print-button";

export const metadata = { title: "Warehouse slip" };

type ShipTo = { recipient?: string; phone?: string; email?: string; line?: string; city?: string; province?: string; zip?: string };

/**
 * Warehouse pick & pack slip for one sales order: customer, delivery address, courier, notes, items with
 * lots/bins to pick (earliest expiry first) and sign-off lines. No prices on the items; payment status only.
 */
export default async function OrderSlip({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ auto?: string }> }) {
  const { id } = await params;
  const { auto } = await searchParams;
  await requireUser();
  const supabase = await createClient();
  const { data: o } = await supabase
    .from("sales_orders")
    .select("id, number, status, channel, payment_mode, terms_days, total, paid_amount, placed_at, created_at, courier_note, notes, ship_to, customers(name, code, mobile, email), locations(name, address, city)")
    .eq("id", id)
    .maybeSingle();
  if (!o) notFound();
  const order = o as unknown as {
    id: string; number: string; status: string; channel: string; payment_mode: string; terms_days: number; total: string; paid_amount: string;
    placed_at: string | null; created_at: string; courier_note: string; notes: string; ship_to: ShipTo | null;
    customers: { name: string; code: string; mobile: string; email: string | null } | null;
    locations: { name: string; address: string | null; city: string | null } | null;
  };
  const [{ data: lines }, { data: allocs }, { data: ent }] = await Promise.all([
    supabase.from("sales_order_lines").select("id, qty, products(sku, name, base_unit)").eq("order_id", id).order("id"),
    supabase.from("sales_order_allocations").select("id, qty, products(sku, name), batches(lot_no, expiry_date), bins(code)").eq("order_id", id),
    supabase.from("entities").select("name, legal_name, address").order("created_at").limit(1).maybeSingle(),
  ]);
  const ls = (lines as unknown as { id: string; qty: string; products: { sku: string; name: string; base_unit: string } }[] | null) ?? [];
  const al = ((allocs as unknown as { id: string; qty: string; products: { sku: string; name: string }; batches: { lot_no: string; expiry_date: string | null } | null; bins: { code: string } | null }[] | null) ?? [])
    .sort((a, b) => a.products.sku.localeCompare(b.products.sku) || (a.batches?.expiry_date ?? "9999").localeCompare(b.batches?.expiry_date ?? "9999"));
  const e = ent as { name: string; legal_name: string; address: string } | null;

  const s = order.ship_to ?? {};
  const addr = [s.line, s.city, s.province, s.zip].filter(Boolean).join(", ");
  const balance = Math.max(0, Number(order.total) - Number(order.paid_amount));
  const unpaidPrepaid = order.payment_mode === "prepaid" && balance > 0;
  const closed = ["cancelled", "returned"].includes(order.status);
  const totalQty = ls.reduce((t, l) => t + Number(l.qty), 0);

  return (
    <div className="mx-auto max-w-3xl bg-white p-6 text-sm text-black print:max-w-none print:p-0">
      <div className="mb-4 flex items-center justify-between gap-2 print:hidden">
        <Link href={`/sales/orders/${id}`} className="text-sm underline">← Back to order</Link>
        <PrintButton auto={auto === "1"} />
      </div>
      {closed && <p className="mb-3 rounded border-2 border-black p-2 text-center text-base font-bold">ORDER {order.status.toUpperCase()}: DO NOT SHIP</p>}
      {!closed && unpaidPrepaid && <p className="mb-3 rounded border-2 border-black p-2 text-center font-bold">NOT YET PAID: do not hand to the courier until payment is confirmed</p>}

      <div className="flex justify-between gap-4 border-b-2 border-black pb-3">
        <div>
          <p className="text-base font-bold">{e?.legal_name || e?.name || "JD Foods"}</p>
          <p className="text-xs">Ships from: {order.locations?.name ?? "—"}{order.locations?.city ? `, ${order.locations.city}` : ""}</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold">WAREHOUSE SLIP</p>
          <p className="font-mono text-xl font-bold">{order.number}</p>
          <p className="text-xs">Placed {formatDate(order.placed_at ?? order.created_at, true)} · {CHANNEL_LABEL[order.channel] ?? order.channel}</p>
          <p className="text-xs">Printed {formatDate(new Date().toISOString(), true)}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 border-b py-3">
        <div>
          <p className="text-xs font-semibold uppercase">Customer</p>
          <p className="text-base font-semibold">{order.customers?.name ?? "—"}</p>
          <p>{order.customers?.code}</p>
          {order.customers?.mobile && <p>{order.customers.mobile}</p>}
          {(s.email || order.customers?.email) && <p className="break-all">{s.email || order.customers?.email}</p>}
          <p className="mt-2 text-xs">
            Payment: {order.payment_mode === "terms" ? `${order.terms_days}-day terms` : "prepaid"} · total {formatMoney(order.total)} ·{" "}
            {balance > 0 ? <b>balance {formatMoney(balance.toFixed(2))}</b> : <b>fully paid</b>}
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase">Deliver to</p>
          <p className="text-base font-semibold">{s.recipient || order.customers?.name || "—"}</p>
          <p>{s.phone || order.customers?.mobile || "—"}</p>
          <p className="whitespace-pre-line">{addr || "No delivery address (pickup?)"}</p>
          <p className="mt-2"><span className="text-xs font-semibold uppercase">Courier:</span> <b>{order.courier_note || "—"}</b></p>
        </div>
      </div>

      {order.notes && (
        <div className="my-3 rounded border-2 border-black p-2">
          <p className="text-xs font-semibold uppercase">Notes</p>
          <p className="whitespace-pre-line text-base">{order.notes}</p>
        </div>
      )}

      <p className="mt-3 text-xs font-semibold uppercase">Items ({ls.length} line{ls.length === 1 ? "" : "s"}, {totalQty.toLocaleString("en-PH")} total)</p>
      <table className="w-full border-collapse">
        <thead><tr className="border-y border-black text-left text-xs uppercase"><th className="w-8 py-1">✓</th><th className="py-1">Item</th><th className="py-1 text-right">Qty</th></tr></thead>
        <tbody>
          {ls.map((l) => (
            <tr key={l.id} className="border-b">
              <td className="py-2"><span className="inline-block h-4 w-4 border border-black" /></td>
              <td className="py-2"><span className="font-medium">{l.products.name}</span><div className="font-mono text-xs">{l.products.sku}</div></td>
              <td className="py-2 text-right text-base font-bold tabular-nums">{Number(l.qty).toLocaleString("en-PH")} {l.products.base_unit}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {al.length > 0 && (
        <>
          <p className="mt-4 text-xs font-semibold uppercase">Pick from (earliest expiry first)</p>
          <table className="w-full border-collapse">
            <thead><tr className="border-y border-black text-left text-xs uppercase"><th className="w-8 py-1">✓</th><th className="py-1">Item</th><th className="py-1">Bin</th><th className="py-1">Lot</th><th className="py-1">Expiry</th><th className="py-1 text-right">Qty</th></tr></thead>
            <tbody>
              {al.map((a) => (
                <tr key={a.id} className="border-b">
                  <td className="py-1"><span className="inline-block h-4 w-4 border border-black" /></td>
                  <td className="py-1 font-mono text-xs">{a.products.sku}</td>
                  <td className="py-1 font-mono">{a.bins?.code ?? "—"}</td>
                  <td className="py-1 font-mono">{a.batches?.lot_no ?? "—"}</td>
                  <td className="py-1">{a.batches?.expiry_date ? formatDate(a.batches.expiry_date) : "—"}</td>
                  <td className="py-1 text-right font-bold tabular-nums">{Number(a.qty).toLocaleString("en-PH")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <div className="mt-10 grid grid-cols-4 gap-4 text-xs">
        {["Picked by", "Checked by", "Packed by", "Handed to courier"].map((x) => (
          <div key={x}><div className="h-8 border-b border-black" /><p className="mt-1">{x} / date</p></div>
        ))}
      </div>
      <p className="mt-4 text-xs">Tracking no.: ______________________ · Boxes/packs: ______</p>
    </div>
  );
}
