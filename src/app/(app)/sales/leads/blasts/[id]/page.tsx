import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Alert, Badge, Card, CardTitle, PageHeader } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { emailConfigured } from "@/lib/email";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { continueSending, deleteDraft, sendBlast, stopBlast } from "../actions";
import { BLAST_STATUS } from "../parts";
import { BlastEditor } from "./blast-editor";

export const metadata = { title: "Email blast" };

type Blast = {
  id: string; name: string; subject: string; body: string; stages: string[]; status: string;
  recipients_count: number; sent_count: number; failed_count: number; queued_at: string | null; finished_at: string | null; created_at: string;
};
type Recipient = { id: string; email: string; name: string; status: string; last_error: string; sent_at: string | null };

export default async function BlastPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("sales.campaigns.send");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase
    .from("email_campaigns")
    .select("id, name, subject, body, stages, status, recipients_count, sent_count, failed_count, queued_at, finished_at, created_at")
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();
  const b = data as Blast;
  const s = BLAST_STATUS[b.status] ?? BLAST_STATUS.draft;
  const emailReady = emailConfigured();

  let problems: Recipient[] = [];
  let skipped = 0;
  if (b.status !== "draft") {
    const [{ data: bad }, { count }] = await Promise.all([
      supabase.from("email_campaign_recipients").select("id, email, name, status, last_error, sent_at").eq("campaign_id", id).eq("status", "failed").limit(50),
      supabase.from("email_campaign_recipients").select("id", { count: "exact", head: true }).eq("campaign_id", id).eq("status", "skipped"),
    ]);
    problems = (bad as Recipient[] | null) ?? [];
    skipped = count ?? 0;
  }
  const waiting = Math.max(0, b.recipients_count - b.sent_count - b.failed_count - skipped);

  return (
    <>
      <PageHeader
        title={b.name}
        description={b.status === "draft" ? "Draft: write it, send yourself a test, then send." : `Sent to ${b.stages.length ? b.stages.join(", ") : "all leads"} on ${formatDate(b.queued_at ?? b.created_at, true)}.`}
        actions={<Link href="/sales/leads/blasts" className="text-sm text-brand hover:underline">← All blasts</Link>}
      />
      {!emailReady && <div className="mb-4"><Alert tone="danger">Email isn&apos;t set up yet, so blasts will wait until it is. Add BREVO_API_KEY and EMAIL_FROM in Vercel (and verify the sender address or jdfoods.ph domain in Brevo).</Alert></div>}

      {b.status === "draft" ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
          <Card><BlastEditor blast={b} /></Card>
          <div className="space-y-4">
            <Card>
              <CardTitle>Send</CardTitle>
              <p className="mb-3 text-sm text-muted-foreground">Save your changes first. Once sent, the blast can&apos;t be edited or recalled.</p>
              <ActionForm action={sendBlast} submitLabel="Send blast now" confirm="Send this email to every lead shown? This can't be undone.">
                <input type="hidden" name="id" value={b.id} />
              </ActionForm>
            </Card>
            <ActionForm action={deleteDraft} submitLabel="Delete draft" variant="outline" confirm="Delete this draft?">
              <input type="hidden" name="id" value={b.id} />
            </ActionForm>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
          <Card>
            <p className="mb-1 text-sm text-muted-foreground">Subject</p>
            <p className="mb-4 font-semibold">{b.subject}</p>
            <p className="mb-1 text-sm text-muted-foreground">Message</p>
            <p className="whitespace-pre-wrap text-sm">{b.body}</p>
          </Card>
          <div className="space-y-4">
            <Card>
              <div className="mb-2 flex items-center justify-between"><CardTitle>Progress</CardTitle><Badge tone={s.tone}>{s.label}</Badge></div>
              <dl className="grid grid-cols-2 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Leads</dt><dd className="text-right tabular-nums">{b.recipients_count}</dd>
                <dt className="text-muted-foreground">Sent</dt><dd className="text-right tabular-nums">{b.sent_count}</dd>
                {b.status === "sending" && <><dt className="text-muted-foreground">Waiting</dt><dd className="text-right tabular-nums">{waiting}</dd></>}
                <dt className="text-muted-foreground">Failed</dt><dd className="text-right tabular-nums">{b.failed_count}</dd>
                <dt className="text-muted-foreground">Skipped</dt><dd className="text-right tabular-nums">{skipped}</dd>
              </dl>
              {b.finished_at && <p className="mt-2 text-xs text-muted-foreground">Finished {formatDate(b.finished_at, true)}</p>}
            </Card>
            {b.status === "sending" && (
              <>
                <ActionForm action={continueSending} submitLabel="Continue sending now" variant="outline">
                  <input type="hidden" name="id" value={b.id} />
                </ActionForm>
                <ActionForm action={stopBlast} submitLabel="Stop the blast" variant="danger" confirm="Stop sending? Emails already sent can't be recalled.">
                  <input type="hidden" name="id" value={b.id} />
                </ActionForm>
              </>
            )}
            {problems.length > 0 && (
              <Card>
                <CardTitle>Didn&apos;t go out</CardTitle>
                <ul className="space-y-1 text-xs">
                  {problems.map((p) => <li key={p.id}><b>{p.email}</b> · {p.last_error || "failed"}</li>)}
                </ul>
              </Card>
            )}
          </div>
        </div>
      )}
    </>
  );
}
