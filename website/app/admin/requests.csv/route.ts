import { desc } from "drizzle-orm";
import { isAdmin } from "@/lib/auth";
import { db, schema } from "@/lib/db";

/** GET /admin/requests.csv — every request and problem, for a spreadsheet. Admins only. */
export async function GET() {
  if (!(await isAdmin())) return new Response("Not found", { status: 404 });
  const rows = await db().select().from(schema.feedback).orderBy(desc(schema.feedback.createdAt));
  const cell = (v: unknown) => { const t = v == null ? "" : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const lines = [["When", "Kind", "Title", "Details", "From", "App version", "Status"].join(",")];
  for (const r of rows) lines.push([r.createdAt.toISOString(), r.kind, r.title, r.body, r.email ?? (r.userId?.startsWith("device:") ? "a Mac" : "website"), r.appVersion ?? "", r.status].map(cell).join(","));
  return new Response(lines.join("\n") + "\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="kinelight-requests-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" },
  });
}
