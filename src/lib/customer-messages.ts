import "server-only";
import { logoUrlFor } from "@/lib/branding";
import { sendEmail } from "@/lib/email";
import { dispatchNotificationEmails } from "@/lib/notification-emails";
import { renderOrderEmail, type OrderEmailEvent } from "@/lib/sales/order-emails";
import { createAdminClient, serviceKeyMissing } from "@/lib/supabase/server";

type Order = {
  number: string; total: string; paid_amount: string; ship_to: { recipient?: string } | null; courier_note: string; cancel_reason: string;
  locations: { name: string; address: string; city: string } | null;
  sales_order_lines: { qty: string; line_total: string; products: { name: string } | null }[];
  shipments: { courier: string; tracking_no: string; dispatched_at: string }[];
};

/**
 * Sends queued customer emails (customer_messages). Safe to call often and from several places at once: each message
 * is claimed by one sender. Without Resend configured, messages stay queued (and are skipped after 3 days).
 */
export async function dispatchCustomerMessages(limit = 20): Promise<{ sent: number; failed: number; note?: string }> {
  if (serviceKeyMissing()) return { sent: 0, failed: 0, note: "service key not set" };
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return { sent: 0, failed: 0, note: "email not configured" };
  const admin = createAdminClient();
  const { data: claimed, error } = await admin.rpc("claim_customer_messages", { p_limit: limit });
  if (error) {
    console.error("claim_customer_messages", error.message);
    return { sent: 0, failed: 0, note: error.message };
  }
  const msgs = (claimed as { id: string; order_id: string; channel: string; to_address: string; event: OrderEmailEvent }[] | null) ?? [];
  if (!msgs.length) return { sent: 0, failed: 0 };

  const [{ data: pay }, { data: brand }] = await Promise.all([admin.rpc("shop_payment_details"), admin.rpc("public_branding")]);
  const p = pay as { bank: string; account_name: string; account_no: string } | null;
  const b = brand as { logo_path: string | null; company_name: string | null } | null;
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://app.jdfoods.ph").replace(/\/$/, "");
  let sent = 0;
  let failed = 0;
  for (const m of msgs) {
    if (m.channel !== "email") {
      await admin.rpc("release_customer_message", { p_id: m.id }); // SMS isn't set up yet
      continue;
    }
    try {
      const { data: o, error: oErr } = await admin
        .from("sales_orders")
        .select("number, total, paid_amount, ship_to, courier_note, cancel_reason, locations(name, address, city), sales_order_lines(qty, line_total, products(name)), shipments(courier, tracking_no, dispatched_at)")
        .eq("id", m.order_id)
        .single();
      if (oErr || !o) throw new Error(oErr?.message ?? "order not found");
      const order = o as unknown as Order;
      const ship = [...(order.shipments ?? [])].sort((x, y) => y.dispatched_at.localeCompare(x.dispatched_at))[0];
      const email = renderOrderEmail(m.event, {
        number: order.number,
        customerName: order.ship_to?.recipient ?? "",
        total: order.total,
        paid: order.paid_amount,
        lines: order.sales_order_lines.map((l) => ({ name: l.products?.name ?? "Item", qty: Number(l.qty), total: l.line_total })),
        courierNote: order.courier_note,
        pickupFrom: order.locations ? [order.locations.name, order.locations.address, order.locations.city].filter(Boolean).join(", ") : "",
        courier: ship?.courier ?? null,
        trackingNo: ship?.tracking_no ?? null,
        cancelReason: order.cancel_reason,
        bank: p?.account_no ? { bank: p.bank, accountName: p.account_name, accountNo: p.account_no } : null,
        orderUrl: `${site}/shop/order/${encodeURIComponent(order.number)}`,
        logoUrl: logoUrlFor(b?.logo_path),
        companyName: b?.company_name || "JD Foods",
      });
      const r = await sendEmail(m.to_address, email.subject, email.text, email.html);
      await admin.rpc("finish_customer_message", { p_id: m.id, p_ok: r.sent, p_error: r.error ?? "" });
      if (r.sent) sent++;
      else failed++;
    } catch (e) {
      failed++;
      await admin.rpc("finish_customer_message", { p_id: m.id, p_ok: false, p_error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { sent, failed };
}

/** Fire-and-forget wrapper for after(): customer emails, then staff notification emails (e.g. new orders to the
 * executives). Never throws. */
export async function dispatchCustomerMessagesQuietly() {
  try {
    await dispatchCustomerMessages();
  } catch (e) {
    console.error("dispatchCustomerMessages", e);
  }
  try {
    await dispatchNotificationEmails();
  } catch (e) {
    console.error("dispatchNotificationEmails", e);
  }
}
