import { eq } from "drizzle-orm";
import { isAdmin } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { hashCode, newActivationCode, newId } from "@/lib/crypto";

/**
 * POST /admin/codes (form: plan, count, batch, months) → CSV download.
 * Codes are only ever shown here; the database keeps a hash.
 */
export async function POST(req: Request) {
  if (!(await isAdmin())) return new Response("Not found", { status: 404 });
  const f = await req.formData();
  const planId = String(f.get("plan") ?? "kinelight");
  const n = Math.max(1, Math.min(2000, Number(f.get("count")) || 1));
  const batch = String(f.get("batch") ?? "").trim().slice(0, 60) || new Date().toISOString().slice(0, 10);
  const months = Number(f.get("months")) || 0;

  const [plan] = await db().select().from(schema.plans).where(eq(schema.plans.id, planId));
  if (!plan) return new Response("Unknown plan", { status: 400 });

  const rows: { code: string; id: string }[] = [];
  const seen = new Set<string>();
  while (rows.length < n) {
    const code = newActivationCode();
    if (!seen.has(code)) { seen.add(code); rows.push({ code, id: newId("lic") }); }
  }
  const expiresAt = months > 0 ? new Date(Date.now() + months * 30.44 * 86400_000) : null;
  const hashes = await Promise.all(rows.map((r) => hashCode(r.code)));
  for (let i = 0; i < rows.length; i += 500) {
    await db().insert(schema.licences).values(rows.slice(i, i + 500).map((r, j) => ({
      id: r.id, codeHash: hashes[i + j], codeHint: r.code.slice(-4), batch, planId, expiresAt,
    })));
  }
  const csv = ["code,licence,plan,batch", ...rows.map((r) => `${r.code},${r.id},${planId},"${batch.replace(/"/g, "'")}"`)].join("\n");
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="kinelight-codes-${batch.replace(/[^\w-]/g, "_")}.csv"`,
      "cache-control": "no-store",
    },
  });
}
