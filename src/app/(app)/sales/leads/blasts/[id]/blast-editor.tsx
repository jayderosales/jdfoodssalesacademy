"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { Alert, Button, Field, Input, Textarea } from "@/components/ui";
import { audienceCount, saveBlast, type FormState } from "../actions";

const STAGE_LABEL: Record<string, string> = { new: "New", contacted: "Contacted", qualified: "Qualified", proposal: "Proposal", negotiation: "Negotiation", won: "Won", lost: "Lost" };

/** Draft editor: name, subject, message, which stages (none = all leads), live audience count, save / send a test. */
export function BlastEditor({ blast }: { blast: { id: string; name: string; subject: string; body: string; stages: string[] } }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(saveBlast, {});
  const [stages, setStages] = useState<string[]>(blast.stages);
  const [count, setCount] = useState<number | null>(null);
  const [counting, startCount] = useTransition();

  useEffect(() => {
    startCount(async () => setCount(await audienceCount(stages)));
  }, [stages]);

  const toggle = (s: string) => setStages((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="id" value={blast.id} />
      <Field label="Blast name (only staff see this)" htmlFor="name"><Input id="name" name="name" defaultValue={blast.name} required /></Field>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Send to</legend>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setStages([])}
            className={`rounded-full border px-3 py-1 text-sm ${stages.length === 0 ? "border-brand bg-brand text-white" : "bg-white"}`}
          >
            All leads
          </button>
          {Object.entries(STAGE_LABEL).map(([k, v]) => (
            <label key={k} className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${stages.includes(k) ? "border-brand bg-brand/10 font-semibold" : "bg-white"}`}>
              <input type="checkbox" name="stages" value={k} checked={stages.includes(k)} onChange={() => toggle(k)} className="sr-only" />
              {v}
            </label>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">
          {counting || count === null ? "Counting…" : `${count} ${count === 1 ? "lead" : "leads"} with an email address`}
          {stages.length ? ` in ${stages.map((s) => STAGE_LABEL[s]).join(", ")}` : ""}. Unsubscribed addresses are left out; each address gets one email.
        </p>
      </fieldset>

      <Field label="Subject" htmlFor="subject"><Input id="subject" name="subject" defaultValue={blast.subject} maxLength={200} placeholder="e.g. New ThyChef sauces for {{business}}" /></Field>
      <Field
        label="Message"
        htmlFor="body"
        hint="Leave a blank line between paragraphs. {{name}} = lead's first name, {{business}} = their business. A line with only a web address becomes a button. An unsubscribe link is added at the bottom."
      >
        <Textarea id="body" name="body" defaultValue={blast.body} rows={12} maxLength={20000} />
      </Field>

      {state.error && <Alert tone="danger">{state.error}</Alert>}
      {state.message && <Alert tone="success">{state.message}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="intent" value="save" disabled={pending}>{pending ? "Saving…" : "Save draft"}</Button>
        <Button type="submit" name="intent" value="test" variant="outline" disabled={pending}>Save and email me a test</Button>
      </div>
    </form>
  );
}
