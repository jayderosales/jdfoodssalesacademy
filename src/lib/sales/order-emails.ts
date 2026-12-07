/**
 * Customer emails for shop orders, one per step. Pure (unit-tested): the sender loads the order and calls this.
 * Every email has a plain-text and an HTML version, the logo (Settings → Branding) and a link to the order page.
 */

export type OrderEmailEvent = "order_placed" | "order_confirmed" | "order_updated" | "payment_confirmed" | "ready" | "dispatched" | "delivered" | "cancelled";

export interface OrderEmailData {
  number: string;
  customerName: string;
  total: string; // decimal string
  paid: string;
  lines: { name: string; qty: number; total: string }[];
  courierNote: string;
  pickupFrom: string; // warehouse name + address, for "ready"
  courier: string | null;
  trackingNo: string | null;
  cancelReason: string;
  bank: { bank: string; accountName: string; accountNo: string } | null;
  orderUrl: string;
  logoUrl: string | null;
  companyName: string;
}

const peso = (v: string | number) => `₱${Number(v).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

interface Parts {
  subject: string;
  heading: string;
  intro: string[]; // paragraphs
  showItems?: boolean;
  showBank?: boolean;
  details?: [string, string][];
  cta: string;
}

function parts(event: OrderEmailEvent, d: OrderEmailData): Parts {
  const first = d.customerName.split(" ")[0] || "there";
  const balance = Math.max(0, Number(d.total) - Number(d.paid));
  switch (event) {
    case "order_placed":
      return {
        subject: `Order ${d.number} received: please pay ${peso(balance)}`,
        heading: `Thank you for your order, ${first}!`,
        intro: [
          `We received your order ${d.number}. To confirm it, please pay ${peso(balance)} and upload your proof of payment on your order page.`,
          "We pack your order as soon as we confirm your payment. Shipping isn't included: you pay the courier directly.",
        ],
        showItems: true,
        showBank: true,
        cta: "Upload proof of payment",
      };
    case "order_confirmed":
      return {
        subject: `Order ${d.number} confirmed`,
        heading: `Thank you for your order, ${first}!`,
        intro: [
          `We received and confirmed your order ${d.number} (${peso(d.total)}). We're now preparing your items.`,
          "We'll email you again when it's packed and when it's on its way.",
        ],
        showItems: true,
        cta: "View your order",
      };
    case "order_updated":
      return {
        subject: `Updated total for order ${d.number}: ${peso(balance)}`,
        heading: "Your order total was updated",
        intro: [
          `Hi ${first}, we updated the prices on order ${d.number} (for example, your reseller or agreed price). The new amount to pay is ${peso(balance)}.`,
          "If you already paid the old amount, no need to do anything: we'll sort out the difference with you.",
        ],
        showItems: true,
        showBank: true,
        cta: "View your order",
      };
    case "payment_confirmed":
      return {
        subject: `Payment confirmed for order ${d.number}`,
        heading: "We received your payment",
        intro: [`Thank you, ${first}! Your payment for order ${d.number} is confirmed. We're now preparing your items.`],
        showItems: true,
        cta: "View your order",
      };
    case "ready":
      return {
        subject: `Order ${d.number} is ready for your courier`,
        heading: "Your order is packed and ready",
        intro: [
          `Order ${d.number} is packed and waiting for your courier.${d.courierNote ? ` Your note: "${d.courierNote}".` : ""}`,
          "If you haven't booked a courier yet, please book one for pickup.",
        ],
        details: d.pickupFrom ? [["Pickup address", d.pickupFrom]] : undefined,
        cta: "View your order",
      };
    case "dispatched":
      return {
        subject: `Order ${d.number} is on its way`,
        heading: "Your order is on its way",
        intro: [`Order ${d.number} is now with the courier.`],
        details: [["Courier", d.courier || "—"], ["Tracking number", d.trackingNo || "—"]],
        cta: "Track your order",
      };
    case "delivered":
      return {
        subject: `Order ${d.number} delivered`,
        heading: "Delivered. Enjoy!",
        intro: [`Order ${d.number} has been delivered. Thank you for choosing ${d.companyName}, ${first}!`, "Questions about your order? Just reply to this email."],
        cta: "View your order",
      };
    case "cancelled":
      return {
        subject: `Order ${d.number} was cancelled`,
        heading: "Your order was cancelled",
        intro: [
          `Order ${d.number} was cancelled${d.cancelReason ? `: ${d.cancelReason}` : "."}`,
          "If you already paid or think this is a mistake, reply to this email with your order number and we'll sort it out.",
        ],
        cta: "View your order",
      };
  }
}

export function renderOrderEmail(event: OrderEmailEvent, d: OrderEmailData): { subject: string; text: string; html: string } {
  const p = parts(event, d);
  // ---- plain text
  const t: string[] = [p.heading, "", ...p.intro.flatMap((x) => [x, ""])];
  if (p.showItems) {
    t.push("Your items:");
    for (const l of d.lines) t.push(`- ${l.qty} × ${l.name}  ${peso(l.total)}`);
    t.push(`Total: ${peso(d.total)}`, "");
  }
  if (p.showBank && d.bank) t.push("Pay by bank transfer:", `Bank: ${d.bank.bank}`, `Account name: ${d.bank.accountName}`, `Account number: ${d.bank.accountNo}`, "");
  for (const [k, v] of p.details ?? []) t.push(`${k}: ${v}`);
  if (p.details) t.push("");
  t.push(`${p.cta}: ${d.orderUrl}`, "", `${d.companyName}`);
  const text = t.join("\n");

  // ---- HTML (inline styles: email clients ignore stylesheets)
  const row = (k: string, v: string, strong = false) =>
    `<tr><td style="padding:4px 0;color:#6b5f57">${esc(k)}</td><td style="padding:4px 0;text-align:right;${strong ? "font-weight:700;" : ""}">${esc(v)}</td></tr>`;
  const items = p.showItems
    ? `<table role="presentation" width="100%" style="border-collapse:collapse;margin:16px 0;font-size:14px">${d.lines
        .map((l) => `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${l.qty} × ${esc(l.name)}</td><td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right">${esc(peso(l.total))}</td></tr>`)
        .join("")}<tr><td style="padding:8px 0;font-weight:700">Total</td><td style="padding:8px 0;text-align:right;font-weight:700">${esc(peso(d.total))}</td></tr></table>`
    : "";
  const bank =
    p.showBank && d.bank
      ? `<div style="background:#fff5f5;border:1px solid #f3c9c9;border-radius:12px;padding:12px 16px;margin:16px 0"><p style="margin:0 0 6px;font-weight:700">Pay by bank transfer</p><table role="presentation" width="100%" style="font-size:14px">${row("Bank", d.bank.bank)}${row("Account name", d.bank.accountName)}${row("Account number", d.bank.accountNo, true)}</table></div>`
      : "";
  const details = p.details ? `<table role="presentation" width="100%" style="font-size:14px;margin:12px 0">${p.details.map(([k, v]) => row(k, v, true)).join("")}</table>` : "";
  const logo = d.logoUrl
    ? `<img src="${esc(d.logoUrl)}" alt="${esc(d.companyName)}" height="56" style="height:56px;width:auto;display:block;margin:0 auto 8px">`
    : `<p style="margin:0 0 8px;font-size:22px;font-weight:800;color:#b91c1c;text-align:center">${esc(d.companyName)}</p>`;
  const html = `<!doctype html><html><body style="margin:0;background:#faf6f2;font-family:Arial,Helvetica,sans-serif;color:#2b2420">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
  ${logo}
  <div style="background:#ffffff;border-radius:16px;padding:24px;border:1px solid #efe6de">
    <h1 style="margin:0 0 12px;font-size:20px">${esc(p.heading)}</h1>
    ${p.intro.map((x) => `<p style="margin:0 0 12px;line-height:1.5">${esc(x)}</p>`).join("")}
    ${items}${bank}${details}
    <p style="margin:20px 0 4px;text-align:center"><a href="${esc(d.orderUrl)}" style="display:inline-block;background:#b91c1c;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">${esc(p.cta)}</a></p>
    <p style="margin:8px 0 0;text-align:center;font-size:12px;color:#6b5f57">Order ${esc(d.number)} · open the link and enter the mobile number you used.</p>
  </div>
  <p style="text-align:center;font-size:12px;color:#8a7d73;margin:16px 0 0">${esc(d.companyName)} · You're getting this because you ordered from our online shop.</p>
</div></body></html>`;
  return { subject: p.subject, text, html };
}
