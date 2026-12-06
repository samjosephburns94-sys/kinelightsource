import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * Small key/value store in the database: site switches (like "require sign-in in the app") and, when they
 * aren't set as environment variables, the licence signing key and code pepper — made once, automatically.
 */
let ready: Promise<unknown> | null = null;
const ensure = () => (ready ??= db().execute(sql`create table if not exists site_settings (key text primary key, value text not null, updated_at timestamptz not null default now())`).catch((e) => { ready = null; throw e; }));

export async function getSetting(key: string): Promise<string | null> {
  await ensure();
  const rows = (await db().execute(sql`select value from site_settings where key = ${key}`)) as unknown as { value: string }[];
  return rows[0]?.value ?? null;
}

export async function setSetting(key: string, value: string) {
  await ensure();
  await db().execute(sql`insert into site_settings (key, value) values (${key}, ${value}) on conflict (key) do update set value = excluded.value, updated_at = now()`);
}

/** Read a value, creating it on first use. Safe if two requests race: the first one written wins. */
export async function getOrCreate(key: string, make: () => string): Promise<string> {
  const have = await getSetting(key);
  if (have) return have;
  await db().execute(sql`insert into site_settings (key, value) values (${key}, ${make()}) on conflict (key) do nothing`);
  return (await getSetting(key))!;
}
