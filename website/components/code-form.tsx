"use client";
import { useActionState } from "react";
import { submitCode, type CodeState } from "@/app/account/actions";

export function CodeForm({ compact = false }: { compact?: boolean }) {
  const [state, action, pending] = useActionState<CodeState, FormData>(submitCode, undefined);
  return (
    <form action={action} className="space-y-3">
      <div className={compact ? "flex gap-2" : "flex flex-col gap-3 sm:flex-row"}>
        <input
          name="code" required autoComplete="off" spellCheck={false} autoCapitalize="characters"
          placeholder="KL-XXXX-XXXX-XXXX" aria-label="Activation code"
          className="input font-mono uppercase tracking-[0.15em] sm:text-lg"
          style={compact ? undefined : { height: "3rem" }}
        />
        <button className={`btn btn-primary ${compact ? "" : "h-12 px-6"}`} disabled={pending}>
          {pending ? "Checking…" : "Activate"}
        </button>
      </div>
      {state?.error && <p role="alert" className="text-sm text-bad">{state.error}</p>}
      {state?.ok && <p className="text-sm text-ok">Activated.</p>}
    </form>
  );
}
