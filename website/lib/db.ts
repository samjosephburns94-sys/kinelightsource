import "server-only";
import postgres from "postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/db/schema";

type DB = PostgresJsDatabase<typeof schema> & { $client: postgres.Sql };

const g = globalThis as unknown as { __klDb?: DB; __klSweep?: { done: boolean; at: number } };

export class SetupError extends Error {}

/**
 * PlanetScale runs PgBouncer next to every Postgres database on port 6432, with the same login. Going through it
 * means paused Vercel functions hold a cheap PgBouncer slot instead of one of the database's few real connections —
 * so lots of deploys and instances can't use them all up ("53300 too many connections"). DATABASE_POOLER=0 turns
 * this off; a URL with any port other than 5432 is left as it is.
 */
export function connectionUrl(raw: string) {
  const url = raw.trim();
  if (process.env.DATABASE_POOLER === "0") return { url, pooled: false };
  try {
    const u = new URL(url);
    if (u.hostname.endsWith(".psdb.cloud") && (u.port === "" || u.port === "5432")) {
      u.port = "6432";
      return { url: u.toString(), pooled: true };
    }
    return { url, pooled: u.port === "6432" };
  } catch {
    return { url, pooled: false };
  }
}

/** Postgres (Neon, Supabase, PlanetScale…). Lazily connected so pages can show a setup notice when it isn't configured. */
export function db(): DB {
  if (g.__klDb) { sweep(g.__klDb.$client); return g.__klDb; }
  const raw = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!raw) throw new SetupError("DATABASE_URL is not set");
  const { url } = connectionUrl(raw);
  const client = postgres(url, {
    max: 2,
    prepare: false,        // needed for PgBouncer's transaction pooling
    idle_timeout: 5,       // let go quickly, before Vercel pauses the function with the connection still open
    max_lifetime: 60 * 5,
    connect_timeout: 10,
    onnotice: () => {},
    ssl: url.includes("localhost") ? false : "require",
  });
  g.__klDb = drizzle(client, { schema }) as DB;
  sweep(client);
  return g.__klDb;
}

/**
 * Once per instance: close this site's own connections that have sat idle for over five minutes. Live instances
 * let go after five seconds, so these are left behind by paused or replaced functions from earlier deploys.
 * (A role may always end its own sessions; nothing else is touched.) Runs in the background and never throws.
 */
function sweep(client: postgres.Sql) {
  const st = (g.__klSweep ??= { done: false, at: 0 });
  if (st.done || process.env.DATABASE_SWEEP === "0" || Date.now() - st.at < 30_000) return;
  st.at = Date.now();
  setTimeout(() => {
    client`
      select count(pg_terminate_backend(pid))::int as n from pg_stat_activity
      where usename = current_user and pid <> pg_backend_pid() and backend_type = 'client backend'
        and state = 'idle' and state_change < now() - interval '5 minutes'`
      .then((r) => { st.done = true; if (r[0]?.n) console.log(`db: closed ${r[0].n} stale connection(s)`); })
      .catch(() => {});   // tried again on a later request, at most every 30 seconds
  }, 1500);
}

export { schema };
