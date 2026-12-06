"use client";
import { useActionState } from "react";
import { sendFeedback, type FbState } from "@/app/feedback/actions";

export function FeedbackForm() {
  const [s, action, pending] = useActionState<FbState, FormData>(sendFeedback, undefined);
  if (s?.ok) return <p className="text-ok">Thanks — it’s with Sam.</p>;
  return (
    <form action={action} className="space-y-4">
      <div className="flex gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="radio" name="kind" value="feature" defaultChecked /> A feature idea</label>
        <label className="flex items-center gap-2"><input type="radio" name="kind" value="problem" /> Something’s wrong</label>
      </div>
      <input name="title" required maxLength={200} placeholder="In a few words" className="input" />
      <textarea name="body" rows={6} placeholder="What would it do, or what happened?" className="input h-auto py-3" />
      {s?.error && <p className="text-sm text-bad">{s.error}</p>}
      <button className="btn btn-primary" disabled={pending}>{pending ? "Sending…" : "Send"}</button>
    </form>
  );
}
