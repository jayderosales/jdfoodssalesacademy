import { describe, expect, it } from "vitest";
import { byCategory, byEmployee, byItem, byPayment, discounts, percent, receipts, summary, type SalesLine } from "./sales-reports";

const line = (o: Partial<SalesLine>): SalesLine => ({
  order_id: "o1",
  number: "SO-1",
  sale_date: "2026-12-01",
  released_at: "2026-12-01T02:00:00Z",
  customer_id: "c1",
  customer_name: "Cafe A",
  channel: "phone",
  rep_name: "Ana",
  payment_mode: "prepaid",
  order_total: "0.00",
  order_paid: "0.00",
  product_id: "p1",
  sku: "P1",
  product_name: "Sauce",
  category: "Sauces",
  brand: "ThyChef",
  qty: "1",
  gross: "100.00",
  net: "100.00",
  discount: "0.00",
  discount_kind: null,
  cogs: "60.00",
  no_cost: false,
  ...o,
});

const lines = [
  line({ order_total: "190.00", order_paid: "190.00", gross: "100.00", net: "90.00", discount: "10.00", discount_kind: "Discount 10%", cogs: "60.00" }),
  line({ order_total: "190.00", order_paid: "190.00", product_id: "p2", sku: "P2", product_name: "Powder", category: "Powders", qty: "2", gross: "100.00", net: "100.00", cogs: "40.10" }),
  line({ order_id: "o2", number: "SO-2", sale_date: "2026-12-02", released_at: "2026-12-02T02:00:00Z", rep_name: "No rep (shop / office)", order_total: "33.33", order_paid: "10.00", net: "33.33", gross: "33.33", cogs: "0.00", no_cost: true }),
];

describe("summary", () => {
  it("adds up gross, discounts, net, cost and profit exactly", () => {
    const s = summary(lines);
    expect(s).toMatchObject({ gross: "233.33", discounts: "10.00", net: "223.33", cogs: "100.10", profit: "123.23", orders: 2, noCost: 1 });
    expect(s.average).toBe("111.66");
    expect(s.days.map((d) => [d.day, d.net, d.orders])).toEqual([["2026-12-01", "190.00", 1], ["2026-12-02", "33.33", 1]]);
  });

  it("is all zeros with no sales", () => {
    expect(summary([])).toMatchObject({ net: "0.00", orders: 0, average: "0.00", margin: null });
  });
});

describe("groupings", () => {
  it("groups by item, biggest net sales first, with quantities", () => {
    const rows = byItem(lines);
    expect(rows.map((r) => [r.label, r.net, r.qty])).toEqual([["Sauce", "123.33", 2], ["Powder", "100.00", 2]]);
  });

  it("groups by category and by employee", () => {
    expect(byCategory(lines).map((r) => [r.label, r.net])).toEqual([["Sauces", "123.33"], ["Powders", "100.00"]]);
    expect(byEmployee(lines).map((r) => [r.label, r.orders])).toEqual([["Ana", 1], ["No rep (shop / office)", 1]]);
  });
});

describe("receipts", () => {
  it("is one row per order, newest first, with paid status and balance", () => {
    const r = receipts(lines);
    expect(r.map((x) => [x.number, x.net, x.paid, x.balance])).toEqual([["SO-2", "33.33", "Part paid", "23.33"], ["SO-1", "190.00", "Paid", "0.00"]]);
  });
});

describe("discounts", () => {
  it("lists only discounted lines, by kind", () => {
    const d = discounts(lines);
    expect(d.total).toBe("10.00");
    expect(d.orders).toBe(1);
    expect(d.kinds.map((k) => [k.label, k.discounts])).toEqual([["Discount 10%", "10.00"]]);
  });
});

describe("byPayment", () => {
  it("labels methods and works out each share", () => {
    const p = byPayment([{ method: "gcash", payments: 3, amount: "750.00" }, { method: "cash", payments: 1, amount: "250.00" }]);
    expect(p).toMatchObject({ total: "1000.00", count: 4 });
    expect(p.rows.map((r) => [r.label, r.share])).toEqual([["GCash", 75], ["Cash", 25]]);
  });

  it("percent handles zero", () => {
    expect(percent(5n, 0n)).toBeNull();
  });
});
