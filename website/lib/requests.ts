import "server-only";
import { getSetting } from "@/lib/settings";

/**
 * Admin → Requests → "Send them to a Google Sheet or Notion": posts each new request to that webhook as JSON.
 * Best-effort — a slow or broken sheet never stops the request being saved.
 */
export async function forwardRequest(r: { kind: string; title: string; body: string; email: string | null; mac?: string | null; appVersion?: string | null }) {
  let url: string | null = null;
  try { url = await getSetting("requests_webhook"); } catch { return; }
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...r, at: new Date().toISOString(), source: r.mac ? "app" : "website" }),
      signal: AbortSignal.timeout(6000), redirect: "follow",
    });
  } catch (e) { console.error("forwardRequest", e instanceof Error ? e.message : e); }
}
