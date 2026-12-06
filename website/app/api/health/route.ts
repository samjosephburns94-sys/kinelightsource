import { sql } from "drizzle-orm";
import { connectionUrl, db } from "@/lib/db";
import { json } from "@/lib/http";

/** Describes the database address without its password, so setup problems can be spotted. */
function describeUrl() {
  const raw = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
  if (!raw) return { set: false };
  try {
    const u = new URL(raw.trim());
    return {
      set: true,
      scheme: u.protocol.replace(":", ""),
      host: u.hostname,
      port: u.port || null,
      database: u.pathname.replace(/^\//, "") || null,
      hasUser: !!u.username,
      hasPassword: !!u.password,
      quotedOrSpaced: /^["'\s]|["'\s]$/.test(raw),
      pooled: connectionUrl(raw).pooled,
    };
  } catch {
    return { set: true, scheme: "not a URL", quotedOrSpaced: /^["'\s]|["'\s]$/.test(raw) };
  }
}

export async function GET() {
  const checks: Record<string, boolean> = {
    clerk: !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && !!process.env.CLERK_SECRET_KEY,
    database: false,
  };
  let databaseError: string | null = null;
  try {
    await db().execute(sql`select 1`);
    checks.database = true;
  } catch (e) {
    const err = e as { code?: string; message?: string; cause?: { code?: string; message?: string } };
    const code = err.code ?? err.cause?.code ?? "";
    // Strip anything that looks like a connection string before showing the message.
    const msg = (err.cause?.message ?? err.message ?? String(e)).replace(/\b\w+:\/\/\S+/g, "<url>").slice(0, 200);
    databaseError = code ? `${code}: ${msg}` : msg;
    console.error("health: database", databaseError);
  }
  // Made automatically in the database when not set as environment variables.
  checks.signingKey = !!process.env.LICENCE_SIGNING_KEY || checks.database;
  checks.codePepper = !!process.env.CODE_PEPPER || checks.database;
  // Whether Admin → Create tables has been run (a yes/no only).
  let tables: boolean | null = null;
  if (checks.database) {
    try {
      const r = await db().execute(sql`select to_regclass('public.licences') is not null as ok`);
      tables = !!(r as unknown as { ok: boolean }[])[0]?.ok;
    } catch { tables = false; }
  }
  return json({
    ok: Object.values(checks).every(Boolean),
    checks,
    tables,
    ...(checks.database ? {} : { databaseError, databaseUrl: describeUrl() }),
  });
}
