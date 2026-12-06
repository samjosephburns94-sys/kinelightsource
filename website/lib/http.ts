import "server-only";
import { NextResponse } from "next/server";
import { SetupError } from "@/lib/db";

export function bearer(req: Request) {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  return m?.[1] ?? null;
}

export const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "cache-control": "no-store" } });

/** Wraps a handler so setup problems come back as a clear 503, never a stack trace. */
export function handle<A extends unknown[]>(fn: (...a: A) => Promise<Response>) {
  return async (...a: A) => {
    try {
      return await fn(...a);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (e instanceof SetupError || /is not set/.test(msg)) return json({ error: "not_configured", message: msg }, 503);
      console.error(e);
      return json({ error: "server_error" }, 500);
    }
  };
}
