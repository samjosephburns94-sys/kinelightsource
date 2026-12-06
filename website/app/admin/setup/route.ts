import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { SETUP_STATEMENTS } from "@/lib/setup-sql";
import postgres from "postgres";

/**
 * Some hosts (PlanetScale Postgres) give the app's database user read/write access but no right to create
 * tables. When ADMIN_DATABASE_URL holds the owner login (e.g. PlanetScale's "postgres" role), use it once to
 * let the app's own user create tables in public, so the app user owns everything it makes. Remove
 * ADMIN_DATABASE_URL from Vercel afterwards; the site never needs it again.
 */
async function grantSchemaAccess(app: postgres.Sql) {
  const url = process.env.ADMIN_DATABASE_URL;
  if (!url) return;
  const [{ me }] = await app<{ me: string }[]>`select current_user as me`;
  const owner = postgres(url, { max: 1, prepare: false, ssl: url.includes("localhost") ? false : "require", onnotice: () => {} });
  try {
    const role = `"${me.replace(/"/g, '""')}"`; // quoted identifier: the name comes from the database itself
    await owner.unsafe(`grant usage, create on schema public to ${role}`);
  } finally {
    await owner.end({ timeout: 5 });
  }
}

/**
 * POST /admin/setup — Admin → Create / Update tables & starter data. Runs each statement in turn (all of them are
 * safe to repeat) and goes back to /admin saying it worked, or exactly which step failed and why.
 * A plain form post rather than a server action, so a page opened before a new deploy still works.
 */
export async function POST(req: Request) {
  if (!(await isAdmin())) return new Response("Not found", { status: 404 });
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(req.url).host) return new Response("Forbidden", { status: 403 });

  const back = new URL("/admin", req.url);
  let step = 0;
  try {
    const client = db().$client;
    await grantSchemaAccess(client);
    for (const statement of SETUP_STATEMENTS) {
      step++;
      await client.unsafe(statement);
    }
    back.searchParams.set("setup", "ok");
  } catch (e) {
    const err = e as { code?: string; message?: string; cause?: { code?: string; message?: string } };
    const code = err.code ?? err.cause?.code ?? "";
    const msg = (err.message ?? err.cause?.message ?? String(e)).replace(/\b\w+:\/\/\S+/g, "<url>").slice(0, 300);
    const what = (SETUP_STATEMENTS[step - 1] ?? "").replace(/\s+/g, " ").slice(0, 70);
    console.error(`admin setup failed at step ${step}/${SETUP_STATEMENTS.length} (${what}):`, e);
    back.searchParams.set("setup", "failed");
    back.searchParams.set("step", `${step} of ${SETUP_STATEMENTS.length}`);
    back.searchParams.set("what", what);
    back.searchParams.set("why", code ? `${code}: ${msg}` : msg);
  }
  return NextResponse.redirect(back, 303);
}
