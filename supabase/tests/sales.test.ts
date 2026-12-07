/**
 * Phase 3: customers, pricing, CRM, sales orders, shop, payments, credit check, fulfilment and the inventory rule
 * (reserve on placement, deduct only at "ready for pickup" when paid or credit-approved), SI monitoring.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./harness";

type Db = Awaited<ReturnType<typeof createTestDb>>;
let t: Db;
const u = (n: number) => `50000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const ceo = u(1);
const ops = u(2);
const wh = u(3);
const acct = u(4);
const acct2 = u(5);
const rep = u(6);
const rep2 = u(7);
const head = u(8);
const qa = u(9);
let fg = "";
let sauce = ""; // P1-1L, SRP 256
let cups = ""; // merchandise, SRP 617

const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await t.db.query<T>(sql, params)).rows[0];
const num = (v: unknown) => Number(v);
const onHand = async (p: string) => num((await one<{ q: string }>(`select coalesce(sum(on_hand), 0) q from public.stock_balances where product_id = $1 and location_id = $2`, [p, fg])).q);
const available = async (p: string) => num((await one<{ q: string }>(`select coalesce(sum(available), 0) q from public.stock_available where product_id = $1 and location_id = $2`, [p, fg]))?.q ?? 0);
const order = (id: string) => one<{ status: string; total: string; paid_amount: string; number: string; due_date: string | null }>(`select * from public.sales_orders where id = $1`, [id]);

async function stock(product: string, qty: number, lot: string, cost: number) {
  const r = (await t.as<{ id: string }>(ops, `insert into public.stock_receipts (number, location_id) values ('x', $1) returning id`, [fg]))[0];
  await t.as(ops, `insert into public.stock_receipt_lines (receipt_id, product_id, unit_code, qty, unit_cost, lot_no, expiry_date) values ($1, $2, (select base_unit from public.products where id = $2), $3, $4, $5, current_date + 200)`, [r.id, product, qty, cost, lot]);
  await t.as(ops, `select public.post_receipt($1)`, [r.id]);
  const b = (await one<{ id: string; qa_status: string }>(`select id, qa_status from public.batches where product_id = $1 and lot_no = $2`, [product, lot]));
  if (b.qa_status !== "released") await t.as(qa, `select public.set_batch_status($1, 'released', 'ok')`, [b.id]);
}

async function staffOrder(by: string, customer: string, lines: { product: string; qty: number; price?: number; disc?: number }[], mode = "prepaid") {
  const o = (await t.as<{ id: string }>(by, `insert into public.sales_orders (number, customer_id, channel, payment_mode, location_id) values ('x', $1, 'phone', $2, $3) returning id`, [customer, mode, fg]))[0];
  for (const l of lines) {
    await t.as(by, `insert into public.sales_order_lines (order_id, product_id, qty, unit_price, discount_pct) values ($1, $2, $3, $4, $5)`, [o.id, l.product, l.qty, l.price ?? null, l.disc ?? 0]);
  }
  return o.id;
}
const approveStep = async (record: string, by: string) => {
  const s = await one<{ id: string }>(`select s.id from public.approval_steps s join public.approval_requests r on r.id = s.request_id where r.record_id = $1 and s.status = 'pending'`, [record]);
  await t.as(by, `select public.act_on_approval($1, 'approve', 'ok')`, [s.id]);
};
const shopOrder = (mobile: string, lines: { sku: string; qty: number }[], name = "Juan Cruz") =>
  t.asAnon<{ r: { number: string; total: number; status: string } }>(`select public.place_shop_order($1) r`, [
    JSON.stringify({ name, mobile, email: "", address: { line: "123 Rizal St, Brgy 1", city: "Quezon City" }, lines }),
  ]);

beforeAll(async () => {
  t = await createTestDb();
  fg = (await one<{ id: string }>(`select id from public.locations where code = 'PLR-FG'`)).id;
  await t.createUser(ceo, "ceo@x.ph", ["ceo"]);
  await t.createUser(ops, "ops@x.ph", ["operations_manager"]);
  await t.createUser(wh, "wh@x.ph", ["warehouse"]);
  await t.createUser(acct, "acct@x.ph", ["accounting_officer"]);
  await t.createUser(acct2, "acct2@x.ph", ["accounting_officer"]);
  await t.createUser(rep, "rep@x.ph", ["sales_rep"]);
  await t.createUser(rep2, "rep2@x.ph", ["sales_rep"]);
  await t.createUser(head, "head@x.ph", ["sales_head"]);
  await t.createUser(qa, "qa@x.ph", ["qa"]);
  sauce = (await t.as<{ id: string }>(ops, `insert into public.products (sku, name, item_type, base_unit, shelf_life_days, srp) values ('P1-1L', 'Premium Sweet Barbecue 1 liter', 'finished_good', 'bottle', 365, 256) returning id`))[0].id;
  cups = (await t.as<{ id: string }>(ops, `insert into public.products (sku, name, item_type, base_unit, release_on_receipt, track_expiry, srp) values ('MAT-CUPS-S', 'Plastic Cups S', 'merchandise', 'pcs', true, false, 617) returning id`))[0].id;
  await stock(sauce, 100, "L1", 120);
  await stock(cups, 50, "C1", 400);
});

describe("pricing", () => {
  it("customer price beats price list beats SRP", async () => {
    const c = (await t.as<{ id: string }>(head, `insert into public.customers (code, name, type) values ('', 'Mang Inasal Branch', 'distributor') returning id`))[0].id;
    const srp = await t.as<{ price: string; source: string }>(head, `select * from public.resolve_price($1, $2, 1)`, [c, sauce]);
    expect(srp[0]).toMatchObject({ price: "256.00", source: "SRP" });
    await t.as(head, `insert into public.price_list_items (price_list_id, product_id, min_qty, price) select id, $1, 1, 200 from public.price_lists where code = 'DISTRIBUTOR'`, [sauce]);
    await t.as(head, `insert into public.price_list_items (price_list_id, product_id, min_qty, price) select id, $1, 12, 190 from public.price_lists where code = 'DISTRIBUTOR'`, [sauce]);
    expect((await t.as<{ price: string }>(head, `select * from public.resolve_price($1, $2, 5)`, [c, sauce]))[0].price).toBe("200.00");
    expect((await t.as<{ price: string }>(head, `select * from public.resolve_price($1, $2, 24)`, [c, sauce]))[0].price).toBe("190.00");
    await t.as(head, `insert into public.customer_prices (customer_id, product_id, price) values ($1, $2, 180)`, [c, sauce]);
    expect((await t.as<{ price: string; source: string }>(head, `select * from public.resolve_price($1, $2, 24)`, [c, sauce]))[0]).toMatchObject({ price: "180.00", source: "customer" });
  });

  it("reps can't change price lists or credit terms", async () => {
    await expect(t.as(rep, `insert into public.price_list_items (price_list_id, product_id, price) select id, $1, 1 from public.price_lists where code = 'RETAIL'`, [sauce])).rejects.toThrow();
    const c = (await t.as<{ id: string; credit_limit: string }>(rep, `insert into public.customers (code, name, type, credit_limit, payment_terms_days, owner_id) values ('', 'Sari-sari ni Aling Nena', 'regular', 999999, 60, $1) returning id, credit_limit`, [rep]))[0];
    expect(c.credit_limit).toBe("0.00"); // reset: reps can't grant credit
    await expect(t.as(rep, `update public.customers set credit_limit = 5000 where id = $1`, [c.id])).rejects.toThrow(/credit terms/);
  });
});

describe("customers and CRM visibility", () => {
  it("reps see their own and unassigned customers, not another rep's", async () => {
    const mine = (await t.as<{ id: string }>(rep, `insert into public.customers (code, name, owner_id) values ('', 'Rep One Customer', $1) returning id`, [rep]))[0].id;
    expect((await t.as(rep2, `select id from public.customers where id = $1`, [mine])).length).toBe(0);
    expect((await t.as(head, `select id from public.customers where id = $1`, [mine])).length).toBe(1);
  });

  it("leads are private to their owner and convert into customers", async () => {
    const lead = (await t.as<{ id: string; number: string }>(rep, `insert into public.leads (number, name, company, mobile, customer_type) values ('', 'Ana Reyes', 'Ana''s Wings', '09171234567', 'reseller') returning id, number`))[0];
    expect(lead.number).toMatch(/^LD-/);
    expect((await t.as(rep2, `select id from public.leads where id = $1`, [lead.id])).length).toBe(0);
    await expect(t.as(rep, `update public.leads set stage = 'lost' where id = $1`, [lead.id])).rejects.toThrow(/why/);
    const cid = (await t.as<{ c: string }>(rep, `select public.convert_lead($1) c`, [lead.id]))[0].c;
    const c = await one<{ name: string; type: string; owner_id: string }>(`select name, type, owner_id from public.customers where id = $1`, [cid]);
    expect(c).toMatchObject({ name: "Ana's Wings", type: "reseller", owner_id: rep });
    expect((await one(`select stage from public.leads where id = $1`, [lead.id])).stage).toBe("won");
  });

  it("field visits store the GPS check-in", async () => {
    const c = (await t.as<{ id: string }>(rep, `insert into public.customers (code, name, owner_id) values ('', 'Visit Me Store', $1) returning id`, [rep]))[0].id;
    await t.as(rep, `insert into public.activities (kind, subject, customer_id, lat, lng, accuracy_m, checked_in_at, done_at) values ('visit', 'Product demo', $1, 14.6760, 121.0437, 12, now(), now())`, [c]);
    expect((await t.as<{ lat: string }>(rep, `select lat from public.activities where customer_id = $1`, [c]))[0].lat).toBe("14.676000");
  });
});

describe("shop (guests)", () => {
  it("guests read the catalog (no cost, no quantities) but nothing else", async () => {
    const cat = await t.asAnon<Record<string, unknown>>(`select * from public.shop_catalog()`);
    const s = cat.find((r) => r.sku === "P1-1L")!;
    expect(s.in_stock).toBe(true);
    expect(Object.keys(s)).not.toContain("avg_cost");
    expect(Object.keys(s)).not.toContain("available");
    expect(await t.asAnon(`select * from public.customers`)).toEqual([]);
    expect(await t.asAnon(`select * from public.sales_orders`)).toEqual([]);
    await expect(t.asAnon(`select * from public.resolve_price(null, $1, 1)`, [sauce])).rejects.toThrow();
  });

  it("a guest order reserves stock but doesn't deduct it", async () => {
    const before = await onHand(sauce);
    const avBefore = await available(sauce);
    const r = (await shopOrder("09181112222", [{ sku: "p1-1l", qty: 3 }]))[0].r;
    expect(r.status).toBe("awaiting_payment");
    expect(num(r.total)).toBe(768);
    expect(await onHand(sauce)).toBe(before);
    expect(await available(sauce)).toBe(avBefore - 3);
  });

  it("a guest never gets another customer's special price by using their mobile", async () => {
    const c = (await t.as<{ id: string }>(head, `insert into public.customers (code, name, type, mobile) values ('', 'Big Distributor', 'distributor', '09190000001') returning id`))[0].id;
    await t.as(head, `insert into public.customer_prices (customer_id, product_id, price) values ($1, $2, 100)`, [c, sauce]);
    const r = (await shopOrder("09190000001", [{ sku: "P1-1L", qty: 1 }]))[0].r;
    expect(num(r.total)).toBe(256);
  });

  it("validates input and rejects stock that isn't there", async () => {
    await expect(shopOrder("12345", [{ sku: "P1-1L", qty: 1 }])).rejects.toThrow(/mobile/);
    await expect(shopOrder("09181112223", [{ sku: "P1-1L", qty: 0 }])).rejects.toThrow(/Quantity/);
    await expect(shopOrder("09181112223", [{ sku: "MAT-CUPS-S", qty: 500 }])).rejects.toThrow(/Only 50/);
  });

  it("track page needs the right mobile", async () => {
    const r = (await shopOrder("09181113333", [{ sku: "MAT-CUPS-S", qty: 1 }]))[0].r;
    expect((await t.asAnon<{ s: unknown }>(`select public.shop_order_status($1, '09999999999') s`, [r.number]))[0].s).toBeNull();
    const st = (await t.asAnon<{ s: { status: string; lines: unknown[] } }>(`select public.shop_order_status($1, '+639181113333') s`, [r.number]))[0].s;
    expect(st.status).toBe("awaiting_payment");
    expect(st.lines.length).toBe(1);
  });
});

describe("pay → pack → ready (stock deducted) → dispatch → deliver", () => {
  it("runs the full shop flow and deducts stock only at ready for pickup", async () => {
    const r = (await shopOrder("09185550000", [{ sku: "P1-1L", qty: 2 }, { sku: "MAT-CUPS-S", qty: 1 }], "Liza Santos"))[0].r;
    const id = (await one<{ id: string }>(`select id from public.sales_orders where number = $1`, [r.number])).id;
    const sauceBefore = await onHand(sauce);

    // can't release an unpaid order
    await expect(t.as(wh, `select public.mark_ready_for_pickup($1)`, [id])).rejects.toThrow(/paid or credit-approved/);

    // customer submits the GCash reference; finance confirms
    await t.asAnon(`select public.submit_shop_payment($1, '09185550000', 'gcash', 'GC123456789', 1129)`, [r.number]);
    const pay = await one<{ id: string; status: string }>(`select id, status from public.payments where order_id = $1`, [id]);
    expect(pay.status).toBe("pending");
    expect((await t.as(acct, `select id from public.notifications where type = 'payment.submitted'`)).length).toBeGreaterThan(0);
    await t.as(acct, `select public.confirm_payment($1)`, [pay.id]);
    expect((await order(id)).status).toBe("confirmed");
    expect(await onHand(sauce)).toBe(sauceBefore); // paid, but not prepared yet

    await t.as(wh, `select public.start_packing($1)`, [id]);
    await t.as(wh, `select public.mark_ready_for_pickup($1)`, [id]);
    expect(await onHand(sauce)).toBe(sauceBefore - 2);
    const mv = await t.as<{ movement_type: string; qty: string }>(wh, `select movement_type, qty from public.stock_movements where doc_id = $1 order by id`, [id]);
    expect(mv.map((m) => [m.movement_type, num(m.qty)]).sort((a, b) => Number(a[1]) - Number(b[1]))).toEqual([["sale_dispatch", -2], ["sale_dispatch", -1]]);
    expect((await one(`select count(*)::int n from public.reservations where source_id = $1 and released_at is null`, [id])).n).toBe(0);
    const inv = await one<{ number: string; total: string }>(`select number, total from public.billing_invoices where order_id = $1`, [id]);
    expect(inv.number).toMatch(/^BI-/);
    expect(num(inv.total)).toBe(1129);

    await t.as(wh, `select public.dispatch_order($1, 'J&T Express', 'JT0001', 120, null)`, [id]);
    await t.as(wh, `select public.mark_delivered($1, 'Received by Liza')`, [id]);
    expect((await order(id)).status).toBe("delivered");
    const st = (await t.asAnon<{ s: { shipment: { tracking_no: string } } }>(`select public.shop_order_status($1, '09185550000') s`, [r.number]))[0].s;
    expect(st.shipment.tracking_no).toBe("JT0001");
  });

  it("whoever records a payment can't confirm it", async () => {
    const c = (await t.as<{ id: string }>(head, `insert into public.customers (code, name) values ('', 'Walk-in Buyer') returning id`))[0].id;
    const id = await staffOrder(head, c, [{ product: cups, qty: 1 }]);
    await t.as(head, `select public.place_sales_order($1)`, [id]);
    const pid = (await t.as<{ p: string }>(acct, `select public.record_payment($1, $2, 'cash', 617, '') p`, [c, id]))[0].p;
    await expect(t.as(acct, `select public.confirm_payment($1)`, [pid])).rejects.toThrow(/someone else/);
    await expect(t.as(rep, `select public.confirm_payment($1)`, [pid])).rejects.toThrow(/finance/);
    await t.as(acct2, `select public.confirm_payment($1)`, [pid]);
    expect((await order(id)).status).toBe("confirmed");
  });

  it("returns come back into a non-sellable RETURNS bin", async () => {
    const c = (await t.as<{ id: string }>(head, `insert into public.customers (code, name) values ('', 'Returner') returning id`))[0].id;
    const id = await staffOrder(head, c, [{ product: sauce, qty: 1 }]);
    await t.as(head, `select public.place_sales_order($1)`, [id]);
    const pid = (await t.as<{ p: string }>(acct, `select public.record_payment($1, $2, 'bank_transfer', 256, 'BDO-7788') p`, [c, id]))[0].p;
    await t.as(acct2, `select public.confirm_payment($1)`, [pid]);
    await t.as(wh, `select public.mark_ready_for_pickup($1)`, [id]);
    const avBefore = await available(sauce);
    const ohBefore = await onHand(sauce);
    await t.as(wh, `select public.return_sales_order($1, 'Damaged in transit')`, [id]);
    expect(await onHand(sauce)).toBe(ohBefore + 1);
    expect(await available(sauce)).toBe(avBefore); // not sellable until the warehouse moves it
    expect((await one(`select status from public.billing_invoices where order_id = $1`, [id])).status).toBe("void");
  });
});

describe("staff orders, discounts, credit", () => {
  it("reps can discount up to the limit (10%); bigger discounts need the sales head", async () => {
    const c = (await t.as<{ id: string }>(rep, `insert into public.customers (code, name, owner_id) values ('', 'Discount Seeker', $1) returning id`, [rep]))[0].id;
    await staffOrder(rep, c, [{ product: sauce, qty: 1, disc: 10 }]); // exactly the limit
    await expect(staffOrder(rep, c, [{ product: sauce, qty: 1, disc: 15 }])).rejects.toThrow(/up to 10% below.*15% off/);
    await expect(staffOrder(rep, c, [{ product: sauce, qty: 1, price: 200 }])).rejects.toThrow(/ask the sales head/); // ₱200 vs ₱256 = 21.88% off
    const id = await staffOrder(head, c, [{ product: sauce, qty: 2, disc: 10 }]);
    const o = await one<{ subtotal: string; discount_total: string; total: string }>(`select subtotal, discount_total, total from public.sales_orders where id = $1`, [id]);
    expect([num(o.subtotal), num(o.discount_total), num(o.total)]).toEqual([512, 51.2, 460.8]);
  });

  it("lines are locked once the order is placed", async () => {
    const c = (await t.as<{ id: string }>(rep, `insert into public.customers (code, name, owner_id) values ('', 'Locked Lines', $1) returning id`, [rep]))[0].id;
    const id = await staffOrder(rep, c, [{ product: cups, qty: 1 }]);
    await t.as(rep, `select public.place_sales_order($1)`, [id]);
    await expect(t.as(rep, `update public.sales_order_lines set qty = 5 where order_id = $1`, [id])).resolves.toEqual([]); // RLS: no longer editable
    expect(num((await one<{ qty: string }>(`select qty from public.sales_order_lines where order_id = $1`, [id])).qty)).toBe(1);
    await expect(t.as(rep, `update public.sales_orders set status = 'confirmed' where id = $1`, [id])).resolves.toEqual([]);
    expect((await order(id)).status).toBe("awaiting_payment");
  });

  it("terms orders over the limit go to the CEO; approval releases them without payment", async () => {
    const c = (await t.as<{ id: string }>(head, `insert into public.customers (code, name, type, payment_terms_days, credit_limit) values ('', 'Corporate Canteen', 'corporate', 30, 1000) returning id`))[0].id;
    const small = await staffOrder(head, c, [{ product: sauce, qty: 2 }], "terms");
    expect((await t.as<{ s: string }>(head, `select public.place_sales_order($1) s`, [small]))[0].s).toBe("confirmed");
    const big = await staffOrder(head, c, [{ product: sauce, qty: 3 }], "terms"); // 512 + 768 > 1000
    expect((await t.as<{ s: string }>(head, `select public.place_sales_order($1) s`, [big]))[0].s).toBe("credit_review");
    await expect(t.as(wh, `select public.mark_ready_for_pickup($1)`, [big])).rejects.toThrow(/paid or credit-approved/);
    await approveStep(big, ceo);
    expect((await order(big)).status).toBe("confirmed");
    const before = await onHand(sauce);
    await t.as(wh, `select public.mark_ready_for_pickup($1)`, [big]);
    expect(await onHand(sauce)).toBe(before - 3);
    expect((await order(big)).due_date).not.toBeNull();
    expect(num((await t.as<{ b: string }>(head, `select public.customer_balance($1) b`, [c]))[0].b)).toBe(1280);
  });

  it("rejected credit cancels the order and frees the stock", async () => {
    const c = (await t.as<{ id: string }>(head, `insert into public.customers (code, name, type, payment_terms_days, credit_limit, on_hold) values ('', 'On Hold Co', 'corporate', 30, 50000, true) returning id`))[0].id;
    const av = await available(cups);
    const id = await staffOrder(head, c, [{ product: cups, qty: 2 }], "terms");
    await t.as(head, `select public.place_sales_order($1)`, [id]);
    expect(await available(cups)).toBe(av - 2);
    const s = await one<{ id: string }>(`select s.id from public.approval_steps s join public.approval_requests r on r.id = s.request_id where r.record_id = $1 and s.status = 'pending'`, [id]);
    await t.as(ceo, `select public.act_on_approval($1, 'reject', 'customer on hold')`, [s.id]);
    expect((await order(id)).status).toBe("cancelled");
    expect(await available(cups)).toBe(av);
  });

  it("cancelling frees reservations; unpaid shop orders auto-cancel", async () => {
    const av = await available(cups);
    const r = (await shopOrder("09187770000", [{ sku: "MAT-CUPS-S", qty: 4 }]))[0].r;
    expect(await available(cups)).toBe(av - 4);
    await t.db.query(`update public.sales_orders set placed_at = now() - interval '49 hours' where number = $1`, [r.number]);
    expect((await one<{ n: number }>(`select public.cancel_unpaid_orders() n`)).n).toBeGreaterThan(0);
    expect((await one(`select status from public.sales_orders where number = $1`, [r.number])).status).toBe("cancelled");
    expect(await available(cups)).toBe(av);
  });
});

describe("official sales invoice monitoring", () => {
  it("flags duplicates, gaps, out-of-range numbers and invoices without SI", async () => {
    await t.as(acct, `insert into public.si_booklets (series, start_no, end_no) values ('A', 1001, 1050)`);
    await expect(t.as(acct, `insert into public.si_booklets (series, start_no, end_no) values ('A', 1040, 1100)`)).rejects.toThrow(/overlaps/);
    const invs = await t.as<{ id: string }>(acct, `select id from public.billing_invoices where status = 'issued' order by number`);
    expect(invs.length).toBeGreaterThan(1);
    await t.as(acct, `select public.record_si($1, 'A', 1001)`, [invs[0].id]);
    await expect(t.as(acct, `select public.record_si($1, 'A', 1001)`, [invs[1].id])).rejects.toThrow(/duplicate/);
    await expect(t.as(acct, `select public.record_si($1, 'A', 1005)`, [invs[0].id])).rejects.toThrow(/already has/);
    await t.as(acct, `select public.record_si(null, 'A', 1004, 'void', 'Wrong amount written')`); // invs[1] stays without SI
    await t.as(acct, `select public.record_si(null, 'A', 1002, 'spoiled', 'Torn')`);
    await t.as(acct, `select public.record_si(null, 'B', 77, 'void', 'Old booklet')`);
    await t.db.query(`update public.billing_invoices set issued_on = issued_on - 2`);
    const ex = await t.as<{ kind: string; si_no: number | null }>(acct, `select kind, si_no from public.si_exceptions order by kind, si_no`);
    expect(ex.filter((e) => e.kind === "gap").map((e) => e.si_no)).toEqual([1003]);
    expect(ex.filter((e) => e.kind === "out_of_range").map((e) => e.si_no)).toEqual([77]);
    expect(ex.some((e) => e.kind === "missing_si")).toBe(true);
    await expect(t.as(rep, `select public.record_si(null, 'A', 1010, 'void', 'x')`)).rejects.toThrow(/can't record/);
  });
});

describe("audit", () => {
  it("every new sales table is audited or exempt", async () => {
    const missing = await t.db.query<{ t: string }>(`
      select c.relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and c.relname in ('customers','customer_contacts','customer_addresses','customer_prices','price_lists','price_list_items','leads','activities',
                          'sales_orders','sales_order_lines','sales_order_allocations','payments','shipments','billing_invoices','si_booklets','si_issuances')
        and not exists (select 1 from public.audit_tables a where a.table_name = c.relname)
        and not exists (select 1 from public.audit_exempt e where e.table_name = c.relname)`);
    expect(missing.rows).toEqual([]);
  });
});

describe("shop: proof of payment photo and bank details", () => {
  it("guests see the bank details; a proof is recorded only for the right order and mobile, through the server", async () => {
    await t.db.query(`update public.app_settings set shop_bank_name = 'Unionbank', shop_bank_account_name = 'Test Corp', shop_bank_account_no = '0001'`);
    const d = (await t.asAnon<{ d: { bank: string; account_no: string } }>(`select public.shop_payment_details() d`))[0].d;
    expect(d).toMatchObject({ bank: "Unionbank", account_no: "0001" });

    const r = (await shopOrder("09185551234", [{ sku: "P1-1L", qty: 1 }], "Proof Buyer"))[0].r;
    const path = `${r.number}/abc.jpg`;
    // guests can't call it directly (only the server, after storing the photo)
    await expect(t.asAnon(`select public.submit_shop_payment_proof($1, '09185551234', $2, '', 256)`, [r.number, path])).rejects.toThrow(/permission denied/);
    // the server (service role) — wrong mobile, another order's file, then the real one
    await expect(t.db.query(`select public.submit_shop_payment_proof($1, '09180000000', $2, '', 256)`, [r.number, path])).rejects.toThrow(/not found/);
    await expect(t.db.query(`select public.submit_shop_payment_proof($1, '09185551234', 'SO-OTHER/x.jpg', '', 256)`, [r.number])).rejects.toThrow(/doesn't belong/);
    await t.db.query(`select public.submit_shop_payment_proof($1, '09185551234', $2, '', 256)`, [r.number, path]);
    const p = await one<{ status: string; method: string; proof_path: string; reference: string }>(`select p.status, p.method, p.proof_path, p.reference from public.payments p join public.sales_orders o on o.id = p.order_id where o.number = $1`, [r.number]);
    expect(p).toMatchObject({ status: "pending", method: "bank_transfer", proof_path: path, reference: "Proof photo" });
    // finance still confirms it like any other payment
    const st = (await t.asAnon<{ s: { payments: { status: string }[] } }>(`select public.shop_order_status($1, '09185551234') s`, [r.number]))[0].s;
    expect(st.payments[0].status).toBe("pending");
  });
});

describe("shop: customer emails at each order step", () => {
  it("queues one email per step for shop orders, claims each once, and retries failures", async () => {
    const r = (await t.asAnon<{ r: { number: string } }>(`select public.place_shop_order($1) r`, [
      JSON.stringify({ name: "Mail Buyer", mobile: "09185557777", email: "buyer@example.com", address: { line: "1 Mabini St", city: "Manila" }, lines: [{ sku: "P1-1L", qty: 1 }] }),
    ]))[0].r;
    const id = (await one<{ id: string }>(`select id from public.sales_orders where number = $1`, [r.number])).id;
    const q = () => t.db.query<{ event: string; status: string; to_address: string }>(`select event, status, to_address from public.customer_messages where order_id = $1 order by created_at`, [id]).then((x) => x.rows);
    expect(await q()).toEqual([{ event: "order_placed", status: "pending", to_address: "buyer@example.com" }]);
    // customers and other staff can't read or write the queue directly
    expect((await t.asAnon(`select 1 from public.customer_messages`).catch(() => [])).length).toBe(0);
    await expect(t.asAnon(`select public.claim_customer_messages(10)`)).rejects.toThrow(/permission denied/);

    // the sender (service role) claims it once; a second claim gets nothing; failure goes back to pending
    const c1 = (await t.db.query<{ id: string }>(`select id from public.claim_customer_messages(10) where order_id = $1`, [id])).rows;
    expect(c1.length).toBe(1);
    expect((await t.db.query(`select id from public.claim_customer_messages(10) where order_id = $1`, [id])).rows.length).toBe(0);
    await t.db.query(`select public.finish_customer_message($1, false, 'Resend 500')`, [c1[0].id]);
    expect((await q())[0].status).toBe("pending");
    const c2 = (await t.db.query<{ id: string }>(`select id from public.claim_customer_messages(10) where order_id = $1`, [id])).rows;
    await t.db.query(`select public.finish_customer_message($1, true)`, [c2[0].id]);
    expect((await q())[0].status).toBe("sent");

    // payment confirmed → next email; the same step never queues twice
    await t.asAnon(`select public.submit_shop_payment($1, '09185557777', 'gcash', 'GC-MAIL-1', 256)`, [r.number]);
    const p = (await one<{ id: string }>(`select id from public.payments where order_id = $1`, [id])).id;
    await t.as(acct, `select public.confirm_payment($1)`, [p]);
    expect((await q()).map((m) => m.event)).toEqual(["order_placed", "payment_confirmed"]);
  });
});

describe("repricing: price list % off SRP, negotiated prices, before payment", () => {
  it("applies a reseller list (% off SRP, fixed price wins), reprices unpaid shop orders, and emails the new total", async () => {
    const reseller = (await one<{ id: string }>(`select id from public.price_lists where code = 'RESELLER'`)).id;
    await t.db.query(`update public.price_lists set discount_pct = 20 where id = $1`, [reseller]);
    const r = (await t.asAnon<{ r: { number: string } }>(`select public.place_shop_order($1) r`, [
      JSON.stringify({ name: "Reseller Buyer", mobile: "09185558888", email: "reseller@example.com", address: { line: "2 Rizal St", city: "Cebu" }, lines: [{ sku: "P1-1L", qty: 2 }] }),
    ]))[0].r;
    const o = await one<{ id: string; total: string }>(`select id, total from public.sales_orders where number = $1`, [r.number]);
    expect(num(o.total)).toBe(512); // guest: SRP 256 × 2
    const line = (await one<{ id: string }>(`select id from public.sales_order_lines where order_id = $1`, [o.id])).id;

    // a rep applies the reseller list: 20% off SRP → 204.80 each
    expect(num((await t.as<{ t: string }>(rep, `select public.reprice_sales_order($1, $2) t`, [o.id, reseller]))[0].t)).toBe(409.6);
    // on top of the list, up to 10% more is fine for a rep; more needs the sales head
    expect(num((await t.as<{ t: string }>(rep, `select public.reprice_sales_order($1, $2, $3) t`, [o.id, reseller, JSON.stringify([{ line_id: line, discount_pct: 10 }])]))[0].t)).toBe(368.64);
    await expect(t.as(rep, `select public.reprice_sales_order($1, $2, $3)`, [o.id, reseller, JSON.stringify([{ line_id: line, unit_price: 150 }])])).rejects.toThrow(/ask the sales head/);
    expect(num((await t.as<{ t: string }>(head, `select public.reprice_sales_order($1, $2, $3) t`, [o.id, reseller, JSON.stringify([{ line_id: line, unit_price: 150 }])]))[0].t)).toBe(300);
    // a fixed price on the list beats the %
    await t.db.query(`insert into public.price_list_items (price_list_id, product_id, price) values ($1, $2, 190)`, [reseller, sauce]);
    expect(num((await t.as<{ t: string }>(rep, `select public.reprice_sales_order($1, $2) t`, [o.id, reseller]))[0].t)).toBe(380);
    // each repricing that changes the total emails the customer
    expect((await t.db.query(`select 1 from public.customer_messages where order_id = $1 and event = 'order_updated'`, [o.id])).rows.length).toBe(4);

    // once paid and confirmed, prices are locked
    await t.asAnon(`select public.submit_shop_payment($1, '09185558888', 'gcash', 'GC-RESELL-1', 380)`, [r.number]);
    const p = (await one<{ id: string }>(`select id from public.payments where order_id = $1`, [o.id])).id;
    await t.as(acct, `select public.confirm_payment($1)`, [p]);
    await expect(t.as(head, `select public.reprice_sales_order($1, null)`, [o.id])).rejects.toThrow(/before the order is paid|confirmed payment/);
    // warehouse staff can't reprice at all
    await expect(t.as(wh, `select public.reprice_sales_order($1, null)`, [o.id])).rejects.toThrow(/can't change prices/);
  });
});

describe("shop: proof photo added to a payment already waiting", () => {
  it("attaches to the customer's waiting payment instead of creating another", async () => {
    const r = (await t.asAnon<{ r: { number: string } }>(`select public.place_shop_order($1) r`, [
      JSON.stringify({ name: "Late Proof", mobile: "09185559999", email: "late@example.com", address: { line: "3 Luna St", city: "Davao" }, lines: [{ sku: "P1-1L", qty: 1 }] }),
    ]))[0].r;
    await t.asAnon(`select public.submit_shop_payment($1, '09185559999', 'bank_transfer', 'UB-REF-777', 256)`, [r.number]);
    await t.db.query(`select public.submit_shop_payment_proof($1, '09185559999', $2, '', null)`, [r.number, `${r.number}/late.jpg`]);
    const ps = (await t.db.query<{ reference: string; proof_path: string; status: string }>(`select p.reference, p.proof_path, p.status from public.payments p join public.sales_orders o on o.id = p.order_id where o.number = $1`, [r.number])).rows;
    expect(ps).toEqual([{ reference: "UB-REF-777", proof_path: `${r.number}/late.jpg`, status: "pending" }]);
  });
});

describe("staff: proof photo on a recorded payment", () => {
  it("whoever can record payments attaches a proof while it's pending; warehouse staff can't", async () => {
    const c = (await t.as<{ id: string }>(head, `insert into public.customers (code, name) values ('', 'Proof Customer') returning id`))[0].id;
    const p = (await t.as<{ p: string }>(acct, `select public.record_payment($1, null, 'gcash', 500, 'GC-STAFF-1') p`, [c]))[0].p;
    await expect(t.as(wh, `select public.attach_payment_proof($1, $2)`, [p, `staff/${p}/x.jpg`])).rejects.toThrow(/can't add proof/);
    await expect(t.as(acct, `select public.attach_payment_proof($1, 'staff/other/x.jpg')`, [p])).rejects.toThrow(/doesn't belong/);
    await t.as(acct, `select public.attach_payment_proof($1, $2)`, [p, `staff/${p}/x.jpg`]);
    expect((await one<{ proof_path: string }>(`select proof_path from public.payments where id = $1`, [p])).proof_path).toBe(`staff/${p}/x.jpg`);
    await t.as(acct2, `select public.confirm_payment($1)`, [p]);
    await expect(t.as(acct, `select public.attach_payment_proof($1, $2)`, [p, `staff/${p}/y.jpg`])).rejects.toThrow(/waiting to be confirmed/);
  });
});

describe("executive order alerts", () => {
  it("every placed order alerts the executives, queued for email; the sender claims and finishes it", async () => {
    await t.db.query(`insert into public.app_settings (id, email_enabled) values (true, true) on conflict (id) do update set email_enabled = true`); // live: the migration switches it on
    const r = (await shopOrder("09175550001", [{ sku: "P1-1L", qty: 1 }], "Exec Alert"))[0].r;
    const n = await one<{ id: string; email_status: string; title: string; href: string }>(
      `select id, email_status, payload->>'title' title, href from public.notifications where user_id = $1 and type = 'sales.order_received' and payload->>'title' like $2`,
      [ceo, `%${r.number}%`],
    );
    expect(n).toMatchObject({ email_status: "pending" });
    expect(n.href).toMatch(/^\/sales\/orders\//);
    // the sales rep isn't an executive
    expect((await one<{ c: number }>(`select count(*)::int c from public.notifications where user_id = $1 and type = 'sales.order_received'`, [rep])).c).toBe(0);
    const claimed = (await t.db.query<{ id: string; email: string }>(`select * from public.claim_notification_emails(100)`)).rows;
    expect(claimed.find((x) => x.id === n.id)?.email).toBe("ceo@x.ph");
    await t.db.query(`select public.finish_notification_email($1, true, '')`, [n.id]);
    expect((await one<{ email_status: string }>(`select email_status from public.notifications where id = $1`, [n.id])).email_status).toBe("sent");
    await expect(t.as(ceo, `select * from public.claim_notification_emails(10)`)).rejects.toThrow();
  });
});

describe("customer emails for staff orders", () => {
  it("a phone order emails the customer on file; a credit order gets 'order confirmed'", async () => {
    const c = (await t.as<{ id: string }>(head, `insert into public.customers (code, name, type, email) values ('', 'Email Buyer', 'regular', 'buyer@x.ph') returning id`))[0].id;
    const prepaid = await staffOrder(head, c, [{ product: sauce, qty: 1 }]);
    await t.as(head, `select public.place_sales_order($1)`, [prepaid]);
    expect((await t.db.query<{ event: string; to_address: string }>(`select event, to_address from public.customer_messages where order_id = $1`, [prepaid])).rows)
      .toEqual([{ event: "order_placed", to_address: "buyer@x.ph" }]);
    await t.db.query(`update public.customers set credit_limit = 100000, payment_terms_days = 30 where id = $1`, [c]);
    const credit = await staffOrder(head, c, [{ product: sauce, qty: 1 }], "terms");
    await t.as(head, `select public.place_sales_order($1)`, [credit]);
    expect((await t.db.query<{ event: string }>(`select event from public.customer_messages where order_id = $1`, [credit])).rows.map((r) => r.event)).toEqual(["order_confirmed"]);
  });
});
