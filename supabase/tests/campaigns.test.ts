/**
 * Email blasts to leads: only sales heads / marketing (and the CEO) send them; the audience is every lead with an
 * email in the chosen stages, one email per address; unsubscribed addresses are never emailed again.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./harness";

type Db = Awaited<ReturnType<typeof createTestDb>>;
let t: Db;
const u = (n: number) => `72000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const head = u(1);
const rep = u(2);
const cmo = u(3);
const rep2 = u(4);

const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await t.db.query<T>(sql, params)).rows[0];
const lead = async (by: string, name: string, email: string, stage = "new") => {
  const l = (await t.as<{ id: string }>(by, `insert into public.leads (number, name, company, mobile, email, customer_type) values ('', $1, $1 || ' Store', '09170000000', $2, 'reseller') returning id`, [name, email]))[0];
  if (stage !== "new") await t.db.query(`update public.leads set stage = $2 where id = $1`, [l.id, stage]);
  return l.id;
};
const audience = async (by: string, stages: string[]) => (await t.as<{ n: number }>(by, `select public.campaign_audience_count($1::text[]) n`, [stages]))[0].n;

beforeAll(async () => {
  t = await createTestDb();
  await t.createUser(head, "head@z.ph", ["sales_head"]);
  await t.createUser(rep, "rep@z.ph", ["sales_rep"]);
  await t.createUser(cmo, "cmo@z.ph", ["cmo"]);
  await t.createUser(rep2, "rep2@z.ph", ["sales_rep"]);
  await lead(rep, "Ana", "ana@a.ph");
  await lead(rep2, "Ana again", "ANA@a.ph ", "contacted"); // same address, another rep
  await lead(rep, "Ben", "ben@b.ph", "qualified");
  await lead(rep2, "Cy", "cy@c.ph", "won");
  await lead(rep, "No email", "");
  await lead(rep, "Bad email", "not-an-email");
});

describe("email blasts", () => {
  it("count every lead with an email across owners, once per address, filtered by stage", async () => {
    expect(await audience(head, [])).toBe(3); // ana, ben, cy
    expect(await audience(cmo, ["qualified", "won"])).toBe(2);
    expect(await audience(head, ["contacted"])).toBe(1);
    await expect(audience(rep, [])).rejects.toThrow(/can't send/);
  });

  it("only senders write blasts; a sent blast can't be edited or sent twice", async () => {
    await expect(t.as(rep, `insert into public.email_campaigns (name) values ('Promo')`)).rejects.toThrow();
    const c = (await t.as<{ id: string; status: string }>(head, `insert into public.email_campaigns (name, subject, body, stages, status) values ('Promo', 'New flavors', 'Hi {{name}}, try our new wings sauce this month.', '{new,contacted}', 'sent') returning id, status`))[0];
    expect(c.status).toBe("draft");
    await expect(t.as(head, `update public.email_campaigns set status = 'sent' where id = $1`, [c.id])).rejects.toThrow(/Use Send/);
    await expect(t.as(rep, `select public.send_email_campaign($1)`, [c.id])).rejects.toThrow(/can't send/);
    const n = (await t.as<{ n: number }>(head, `select public.send_email_campaign($1) n`, [c.id]))[0].n;
    expect(n).toBe(1); // ana once, though two leads carry her address
    await expect(t.as(head, `select public.send_email_campaign($1)`, [c.id])).rejects.toThrow(/already sent/);
    await expect(t.as(head, `update public.email_campaigns set subject = 'x' where id = $1`, [c.id])).rejects.toThrow(/can't be edited/);
    expect((await t.as(rep, `select id from public.email_campaign_recipients`)).length).toBe(0);
  });

  it("the sender claims, finishes and retries recipients, then marks the blast sent", async () => {
    const c = (await t.as<{ id: string }>(cmo, `insert into public.email_campaigns (name, subject, body) values ('All', 'Hello all', 'A message for every lead we have.') returning id`))[0];
    expect((await t.as<{ n: number }>(cmo, `select public.send_email_campaign($1) n`, [c.id]))[0].n).toBe(3);
    const batch = (await t.db.query<{ id: string; email: string; unsubscribe_token: string; campaign_id: string }>(`select * from public.claim_campaign_recipients(100)`)).rows.filter((r) => r.campaign_id === c.id);
    expect(batch.length).toBe(3);
    expect((await t.db.query(`select * from public.claim_campaign_recipients(100)`)).rows.length).toBe(0); // nothing claimed twice
    const [a, b, d] = batch.map((r) => r.id);
    await t.db.query(`select public.finish_campaign_recipients($1::uuid[], $2::uuid[], 'bounce')`, [[a, b], [d]]);
    let k = await one<{ status: string; sent_count: number }>(`select status, sent_count from public.email_campaigns where id = $1`, [c.id]);
    expect(k).toMatchObject({ status: "sending", sent_count: 2 });
    for (let i = 0; i < 2; i++) {
      const r = (await t.db.query<{ id: string }>(`select id from public.claim_campaign_recipients(100)`)).rows;
      expect(r.map((x) => x.id)).toContain(d);
      await t.db.query(`select public.finish_campaign_recipients('{}'::uuid[], $1::uuid[], 'bounce')`, [[d]]);
    }
    k = await one(`select status, sent_count, failed_count from public.email_campaigns where id = $1`, [c.id]);
    expect(k).toMatchObject({ status: "sent", sent_count: 2, failed_count: 1 }); // failed after 3 tries
    await expect(t.as(head, `select * from public.claim_campaign_recipients(10)`)).rejects.toThrow();
  });

  it("unsubscribe stops future blasts to the address (all leads with it)", async () => {
    const tok = (await one<{ unsubscribe_token: string }>(`select unsubscribe_token from public.leads where email = 'ana@a.ph'`)).unsubscribe_token;
    const c = (await t.as<{ id: string }>(head, `insert into public.email_campaigns (name, subject, body) values ('Next', 'Next promo', 'Another message for all leads.') returning id`))[0];
    await t.as(head, `select public.send_email_campaign($1)`, [c.id]);
    expect((await t.asAnon<{ ok: boolean }>(`select public.unsubscribe_lead($1) ok`, [tok]))[0].ok).toBe(true);
    expect((await t.asAnon<{ ok: boolean }>(`select public.unsubscribe_lead(gen_random_uuid()) ok`))[0].ok).toBe(false);
    expect(await audience(head, [])).toBe(2);
    expect((await one<{ status: string }>(`select status from public.email_campaign_recipients where campaign_id = $1 and lower(email) = 'ana@a.ph'`, [c.id])).status).toBe("skipped");
    await t.as(head, `select public.cancel_email_campaign($1)`, [c.id]);
    expect((await one<{ n: number }>(`select count(*)::int n from public.email_campaign_recipients where campaign_id = $1 and status = 'pending'`, [c.id])).n).toBe(0);
    expect((await one<{ status: string }>(`select status from public.email_campaigns where id = $1`, [c.id])).status).toBe("cancelled"); // stopped part-way
  });
});
