import { describe, expect, it } from "vitest";
import { renderOrderEmail, type OrderEmailData } from "./order-emails";

const base: OrderEmailData = {
  number: "SO-2026-00042",
  customerName: "Liza Santos",
  total: "1129.00",
  paid: "0",
  lines: [{ name: "Sweet BBQ 1L", qty: 2, total: "512.00" }, { name: "Cups <small>", qty: 1, total: "617.00" }],
  courierNote: "Lalamove",
  pickupFrom: "Plaridel FG warehouse, Plaridel, Bulacan",
  courier: "J&T Express",
  trackingNo: "JT0001",
  cancelReason: "",
  bank: { bank: "Unionbank", accountName: "Jay De Rosales Venture Corporation", accountNo: "002610027479" },
  orderUrl: "https://app.jdfoods.ph/shop/order/SO-2026-00042",
  logoUrl: "https://example.supabase.co/storage/v1/object/public/branding/logo.png",
  companyName: "JD Foods",
};

describe("order emails", () => {
  it("confirmation has the items, total, bank details, logo and a link to upload proof", () => {
    const e = renderOrderEmail("order_placed", base);
    expect(e.subject).toBe("Order SO-2026-00042 received: please pay ₱1,129.00");
    expect(e.text).toContain("Account number: 002610027479");
    expect(e.text).toContain("2 × Sweet BBQ 1L  ₱512.00");
    expect(e.text).toContain("Upload proof of payment: https://app.jdfoods.ph/shop/order/SO-2026-00042");
    expect(e.html).toContain('src="https://example.supabase.co/storage/v1/object/public/branding/logo.png"');
    expect(e.html).toContain("Cups &lt;small&gt;"); // escaped
    expect(e.html).not.toContain("<small>");
  });

  it("each step has its own message", () => {
    expect(renderOrderEmail("payment_confirmed", base).subject).toBe("Payment confirmed for order SO-2026-00042");
    expect(renderOrderEmail("dispatched", base).text).toContain("Tracking number: JT0001");
    expect(renderOrderEmail("ready", base).text).toContain("Pickup address: Plaridel FG warehouse");
    expect(renderOrderEmail("cancelled", { ...base, cancelReason: "Not paid within 48 hours" }).text).toContain("cancelled: Not paid within 48 hours");
    expect(renderOrderEmail("delivered", base).html).toContain("Delivered. Enjoy!");
    const up = renderOrderEmail("order_updated", { ...base, total: "980.00" });
    expect(up.subject).toBe("Updated total for order SO-2026-00042: ₱980.00");
    expect(up.text).toContain("Account number: 002610027479");
  });

  it("falls back to the company name when there is no logo, and asks only for the balance", () => {
    const e = renderOrderEmail("order_placed", { ...base, logoUrl: null, paid: "129.00" });
    expect(e.html).toContain(">JD Foods</p>");
    expect(e.subject).toContain("₱1,000.00");
  });
});
