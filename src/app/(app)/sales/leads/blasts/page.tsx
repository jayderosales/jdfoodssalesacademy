import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, CardTitle, Field, Input, PageHeader } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { createBlast } from "./actions";
import { BLAST_STATUS as STATUS } from "./parts";

export const metadata = { title: "Email blasts" };

/** Email blasts to leads: all leads with an email, or only chosen stages. */
export default async function BlastsPage() {
  await requirePermission("sales.campaigns.send");
  const supabase = await createClient();
  const { data } = await supabase
    .from("email_campaigns")
    .select("id, name, subject, stages, status, recipients_count, sent_count, failed_count, created_at, queued_at")
    .order("created_at", { ascending: false })
    .limit(100);
  const rows = (data as { id: string; name: string; subject: string; stages: string[]; status: string; recipients_count: number; sent_count: number; failed_count: number; created_at: string; queued_at: string | null }[] | null) ?? [];

  return (
    <>
      <PageHeader title="Email blasts" description="Send one email to all your leads, or only to leads in certain stages. Every email has an unsubscribe link." actions={<Link href="/sales/leads" className="text-sm text-brand hover:underline">← Leads</Link>} />
      <Card className="mb-6 max-w-xl">
        <CardTitle>New blast</CardTitle>
        <ActionForm action={createBlast} submitLabel="Start writing" className="flex flex-wrap items-end gap-3">
          <div className="min-w-60 flex-1"><Field label="Name (only staff see this)" htmlFor="name"><Input id="name" name="name" placeholder="e.g. December promo" required /></Field></div>
        </ActionForm>
      </Card>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No blasts yet.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-white">
          {rows.map((r) => {
            const s = STATUS[r.status] ?? STATUS.draft;
            return (
              <li key={r.id}>
                <Link href={`/sales/leads/blasts/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-muted/40">
                  <span>
                    <span className="font-medium">{r.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {r.subject || "No subject yet"} · {r.stages.length ? r.stages.join(", ") : "all leads"} · {formatDate(r.queued_at ?? r.created_at)}
                    </span>
                  </span>
                  <span className="flex items-center gap-2 text-sm">
                    {r.status !== "draft" && <span className="tabular-nums text-muted-foreground">{r.sent_count}/{r.recipients_count} sent{r.failed_count ? ` · ${r.failed_count} failed` : ""}</span>}
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
