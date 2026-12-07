"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/auth";
import { dispatchLeadCampaigns, dispatchLeadCampaignsQuietly, sendBlastTest } from "@/lib/lead-campaigns";
import { createClient } from "@/lib/supabase/server";

export type FormState = { error?: string; message?: string };

const STAGES = ["new", "contacted", "qualified", "proposal", "negotiation", "won", "lost"] as const;
const uuid = z.string().uuid();
const PERM = "sales.campaigns.send";

const fields = z.object({
  name: z.string().trim().min(2, "Give the blast a name (only staff see it).").max(120),
  subject: z.string().trim().max(200, "Keep the subject under 200 characters."),
  body: z.string().max(20000, "The message is too long."),
});
const stagesOf = (form: FormData) => form.getAll("stages").map(String).filter((s): s is (typeof STAGES)[number] => (STAGES as readonly string[]).includes(s));

export async function createBlast(_: FormState, form: FormData): Promise<FormState> {
  await requirePermission(PERM);
  const v = fields.pick({ name: true }).safeParse({ name: form.get("name") });
  if (!v.success) return { error: v.error.issues[0].message };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("email_campaigns")
    .insert({ name: v.data.name, subject: "", body: "Hi {{name}},\n\n\n\nThank you,\nJD Foods" })
    .select("id")
    .single();
  if (error) return { error: error.message };
  redirect(`/sales/leads/blasts/${(data as { id: string }).id}`);
}

export async function saveBlast(_: FormState, form: FormData): Promise<FormState> {
  await requirePermission(PERM);
  const id = uuid.parse(form.get("id"));
  const v = fields.safeParse({ name: form.get("name"), subject: form.get("subject") ?? "", body: form.get("body") ?? "" });
  if (!v.success) return { error: v.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.from("email_campaigns").update({ ...v.data, stages: stagesOf(form) }).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath(`/sales/leads/blasts/${id}`);
  const intent = form.get("intent");
  if (intent === "test") {
    const me = await requireUser();
    if (!me.email) return { error: "Your account has no email address." };
    if (v.data.subject.length < 3 || v.data.body.trim().length < 10) return { error: "Write the subject and the message first." };
    const err = await sendBlastTest(me.email, { subject: v.data.subject, body: v.data.body, name: me.full_name });
    if (err) return { error: `Saved, but the test email didn't go out: ${err}` };
    return { message: `Saved. Test email sent to ${me.email}.` };
  }
  return { message: "Saved." };
}

export async function sendBlast(_: FormState, form: FormData): Promise<FormState> {
  await requirePermission(PERM);
  const id = uuid.parse(form.get("id"));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("send_email_campaign", { p_campaign: id });
  if (error) return { error: error.message };
  after(dispatchLeadCampaignsQuietly);
  revalidatePath(`/sales/leads/blasts/${id}`);
  revalidatePath("/sales/leads/blasts");
  return { message: `Sending to ${data} ${data === 1 ? "lead" : "leads"}. You can leave this page; it keeps going.` };
}

export async function continueSending(_: FormState, form: FormData): Promise<FormState> {
  await requirePermission(PERM);
  const id = uuid.parse(form.get("id"));
  const r = await dispatchLeadCampaigns(40_000);
  revalidatePath(`/sales/leads/blasts/${id}`);
  if (r.note === "email not configured") return { error: "Email isn't set up yet. Add RESEND_API_KEY and EMAIL_FROM in Vercel, then try again." };
  if (r.note) return { error: r.note };
  return { message: r.failed ? `Sent ${r.sent}; ${r.failed} will be retried.` : `Sent ${r.sent} more.` };
}

export async function stopBlast(_: FormState, form: FormData): Promise<FormState> {
  await requirePermission(PERM);
  const id = uuid.parse(form.get("id"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_email_campaign", { p_campaign: id });
  if (error) return { error: error.message };
  revalidatePath(`/sales/leads/blasts/${id}`);
  return { message: "Stopped. Emails already sent can't be recalled." };
}

export async function deleteDraft(_: FormState, form: FormData): Promise<FormState> {
  await requirePermission(PERM);
  const id = uuid.parse(form.get("id"));
  const supabase = await createClient();
  const { error } = await supabase.from("email_campaigns").delete().eq("id", id).eq("status", "draft");
  if (error) return { error: error.message };
  redirect("/sales/leads/blasts");
}

/** How many leads a blast to these stages would reach (one per email address, unsubscribed left out). */
export async function audienceCount(stages: string[]): Promise<number | null> {
  await requirePermission(PERM);
  const clean = stages.filter((s) => (STAGES as readonly string[]).includes(s));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("campaign_audience_count", { p_stages: clean });
  if (error) {
    console.error("campaign_audience_count", error.message);
    return null;
  }
  return data as number;
}
