"use client";

import { useState, useTransition } from "react";
import { unsubscribe } from "./actions";

/** A button, not an automatic unsubscribe on page load: email scanners open links, and that mustn't unsubscribe anyone. */
export function UnsubscribeButton({ token }: { token: string }) {
  const [result, setResult] = useState<{ ok: boolean; error?: string } | null>(null);
  const [pending, start] = useTransition();
  if (result?.ok) return <p className="font-medium text-success">Done. You won&apos;t get these emails from us anymore.</p>;
  return (
    <div className="space-y-3">
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => setResult(await unsubscribe(token)))}
        className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
      >
        {pending ? "Please wait…" : "Unsubscribe"}
      </button>
      {result?.error && <p className="text-sm text-danger">{result.error}</p>}
    </div>
  );
}
