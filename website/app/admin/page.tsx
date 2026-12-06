import Link from "next/link";
import { headers } from "next/headers";
import { and, count, desc, eq, gt, ilike, isNull, or, sql } from "drizzle-orm";
import { adminCheck } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { hashCode, normaliseCode, publicKeyRaw, secretSource } from "@/lib/crypto";
import { getSetting } from "@/lib/settings";
import { allFeatures, allPlans, stats } from "@/lib/licence";
import { ago, day, daysAgo, since } from "@/lib/format";
import { paymentSettings } from "@/lib/stripe";
import { downloadSettings } from "@/lib/downloads";
import { newReleasePage } from "@/lib/github-release";
import { PLANS, money } from "@/lib/plans";
import { DownloadForm, GiftForm, PaymentsForm } from "@/components/admin-payments";
import { NotAdmin, SetupCard, SetupResult, type Check } from "@/components/admin-setup";
import { CopyButton } from "@/components/copy-button";
import { LiveRefresh } from "@/components/live-refresh";
import { ONLINE_MS, ROLE_LABEL, type Role } from "@/lib/roles";
import { addFeature, setAppPolicy, setFeedbackStatus, setRequestsWebhook, signOutMac, togglePlanFeature } from "./actions";
import { applyLivePrices, stripeKey, stripePriceCheck } from "@/lib/prices";
import { PriceForm, StripeKeyForm } from "@/components/admin-price";

export const metadata = { title: "Admin" };

const TABS = [
  ["overview", "Overview"], ["subscriptions", "Subscriptions"], ["plans", "Plans & features"], ["payments", "Payments"],
  ["downloads", "Downloads"], ["requests", "Requests"], ["system", "System"],
] as const;
type Tab = (typeof TABS)[number][0];

async function checks(): Promise<{ list: Check[]; tables: boolean }> {
  const env = (k: string) => !!process.env[k];
  const list: Check[] = [
    { name: "Clerk keys", ok: env("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY") && env("CLERK_SECRET_KEY"), hint: "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY" },
    { name: "Database connection", ok: false, hint: "DATABASE_URL" },
    { name: "Licence signing key", ok: env("LICENCE_SIGNING_KEY"), hint: "made automatically once the database is connected" },
    { name: "Code pepper", ok: env("CODE_PEPPER"), hint: "made automatically once the database is connected" },
  ];
  let tables = false;
  try {
    await db().execute(sql`select 1`);
    list[1].ok = true;
    list[2].ok = true; list[3].ok = true; // kept in the database when not set as environment variables
    const r = await db().execute(sql`select to_regclass('public.licences') is not null as ok`);
    tables = !!(r as unknown as { ok: boolean }[])[0]?.ok;
  } catch {}
  return { list, tables };
}

/** Which database server this site is using (host only), to spot the wrong one at a glance. */
function dbHost() {
  try { return new URL((process.env.DATABASE_URL || process.env.POSTGRES_URL || "").trim()).hostname || null; } catch { return null; }
}

export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  await applyLivePrices(); // prices can be changed in Admin
  const a = await adminCheck();
  if (!a.ok) return <NotAdmin emails={a.emails} />;
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const q = one(sp.q)?.trim() ?? "";
  const tab: Tab = (TABS.find(([k]) => k === one(sp.tab))?.[0] ?? (q ? "subscriptions" : "overview")) as Tab;
  const result = { setup: one(sp.setup), step: one(sp.step), what: one(sp.what), why: one(sp.why) };
  const { list, tables } = await checks();
  const allOk = list.every((c) => c.ok);
  let newRequests = 0;
  if (tables) { try { [{ n: newRequests }] = await db().select({ n: count() }).from(schema.feedback).where(eq(schema.feedback.status, "new")); } catch {} }

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-12 sm:px-6">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <p className="label">Admin</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Kinelight admin</h1>
        </div>
        <p className="text-sm text-muted sm:ml-auto">Signed in as <span className="text-fg">{a.user.email}</span></p>
      </div>

      <nav className="admin-tabs" aria-label="Admin">
        {TABS.map(([k, label]) => (
          <Link key={k} href={`/admin?tab=${k}`} aria-current={tab === k ? "page" : undefined}>
            {label}{k === "requests" && newRequests > 0 && <b>{newRequests}</b>}
          </Link>
        ))}
      </nav>

      <SetupResult {...result} />
      {(!allOk || !tables) && <SetupCard list={list} tables={tables} host={dbHost()} />}

      {tables && tab === "overview" && <Overview />}
      {tables && tab === "subscriptions" && <Subscriptions q={q} />}
      {tables && tab === "plans" && <Plans />}
      {tables && tab === "payments" && <Payments />}
      {tables && tab === "downloads" && <Downloads />}
      {tables && tab === "requests" && <Requests />}
      {tables && tab === "system" && <System />}
    </div>
  );
}

function Head({ title, text }: { title: string; text: string }) {
  return <div><h2 className="text-xl font-medium">{title}</h2><p className="mt-1 max-w-3xl text-sm text-muted">{text}</p></div>;
}

// ── Overview: numbers, who's online, the rules for the app ─────────────

async function Overview() {
  const d = db();
  const { activations, licences } = schema;
  const [s, macs, requireSignIn, appMessage, backupOutput, byPlan] = await Promise.all([
    stats(),
    d.select({ id: activations.id, name: activations.name, role: activations.role, lastSeenAt: activations.lastSeenAt, licenceId: activations.licenceId, email: licences.ownerEmail })
      .from(activations).leftJoin(licences, eq(activations.licenceId, licences.id))
      .where(and(isNull(activations.revokedAt), gt(activations.lastSeenAt, daysAgo(7))))
      .orderBy(desc(activations.lastSeenAt)).limit(40),
    getSetting("require_sign_in"), getSetting("app_message"), getSetting("backup_output"),
    d.select({ plan: licences.planId, n: count() }).from(licences).where(eq(licences.status, "active")).groupBy(licences.planId),
  ]);
  const online = macs.filter((m) => since(m.lastSeenAt) < ONLINE_MS).length;
  return (
    <>
      <section className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {[["Active subscriptions", s.active], ...PLANS.map((p) => [p.name, byPlan.find((r) => r.plan === p.id)?.n ?? 0] as const), ["Unused codes", s.unused], ["Macs linked", s.macs], ["Online now", online]].map(([k, v]) => (
          <div key={String(k)} className="card p-5">
            <p className="text-sm text-muted">{k}</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums">{v}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 p-6 pb-3">
            <LiveRefresh every={10000} />
            <h2 className="font-medium">Macs signed in</h2>
            <span className="chip chip-ok"><span className="live-dot" />{online} online now</span>
            <p className="text-sm text-muted sm:ml-auto">Live — Kinelight checks in every 30 s while it’s open. Sign a Mac out and it locks within a minute.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="t">
              <thead><tr><th>Mac</th><th>Account</th><th>Role</th><th>Last seen</th><th /></tr></thead>
              <tbody>
                {macs.length === 0 && <tr><td colSpan={5} className="text-muted">No Macs have checked in this week.</td></tr>}
                {macs.map((m) => {
                  const on = since(m.lastSeenAt) < ONLINE_MS;
                  return (
                    <tr key={m.id}>
                      <td><span className={`mr-2 inline-block h-2 w-2 rounded-full ${on ? "bg-ok" : "bg-line-2"}`} />{m.name}</td>
                      <td className="max-w-48 truncate"><Link href={`/admin/licences/${m.licenceId}`} className="underline-offset-4 hover:underline">{m.email ?? m.licenceId}</Link></td>
                      <td className="text-muted">{ROLE_LABEL[m.role as Role]}</td>
                      <td className="text-muted">{on ? "Online" : ago(m.lastSeenAt)}</td>
                      <td className="text-right">
                        <form action={signOutMac}><input type="hidden" name="id" value={m.id} /><button className="btn btn-sm btn-danger">Sign out</button></form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <form action={setAppPolicy} className="card space-y-4 p-6">
          <h2 className="font-medium">Rules for the app</h2>
          <p className="text-sm text-muted">Required: a Mac that isn’t signed in to a live subscription shows the app faded with a sign-in box on top. The lights keep running either way. Reaches every open Mac within half a minute.</p>
          <label className="block space-y-1.5"><span className="label">Sign-in</span>
            <select name="require" defaultValue={requireSignIn === "0" ? "0" : "1"} className="input">
              <option value="1">Required to use Kinelight</option>
              <option value="0">Optional — paid extras need a subscription</option>
            </select>
          </label>
          <label className="block space-y-1.5"><span className="label">Backup Mac</span>
            <select name="backup" defaultValue={backupOutput === "0" ? "0" : "1"} className="input">
              <option value="1">Can run the show — sends light, ready to take over</option>
              <option value="0">Edit only — no light output</option>
            </select>
          </label>
          <label className="block space-y-1.5"><span className="label">Message on the sign-in screen</span>
            <input name="message" defaultValue={appMessage ?? ""} maxLength={300} placeholder="Optional, e.g. Subscriptions start 1 December" className="input" />
          </label>
          <button className="btn btn-primary w-full">Save</button>
        </form>
      </section>
    </>
  );
}

// ── Subscriptions: find anyone, give a free one, make codes ────────────

async function Subscriptions({ q }: { q: string }) {
  const d = db();
  const { licences } = schema;
  const code = q ? normaliseCode(q) : null;
  const codeHash = code ? await hashCode(code) : null;
  const where = !q ? undefined
    : codeHash ? eq(licences.codeHash, codeHash)
    : or(ilike(licences.ownerEmail, `%${q}%`), ilike(licences.id, `%${q}%`), ilike(licences.codeHint, q), ilike(licences.batch, `%${q}%`));
  const [plans, rows] = await Promise.all([allPlans(), d.select().from(licences).where(where).orderBy(desc(licences.createdAt)).limit(100)]);
  const planOptions = plans.map((p) => ({ id: p.id, name: p.name }));
  return (
    <>
      <Head title="Subscriptions" text="Every subscription and code. Open one to change its plan, end date, features or Macs. Stripe ones change by themselves when people pay, switch plan or cancel." />
      <section className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="card overflow-hidden">
          <form className="flex gap-2 border-b border-line p-4">
            <input type="hidden" name="tab" value="subscriptions" />
            <input name="q" defaultValue={q} placeholder="Search by code, email, batch or licence id" className="input" />
            <button className="btn">Search</button>
          </form>
          <div className="overflow-x-auto">
            <table className="t">
              <thead><tr><th>Code</th><th>Owner</th><th>Plan</th><th>Status</th><th>Ends</th><th>From</th></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={6} className="text-muted">No subscriptions{q ? " match" : " yet"}.</td></tr>}
                {rows.map((l) => (
                  <tr key={l.id}>
                    <td><Link href={`/admin/licences/${l.id}`} className="font-mono underline-offset-4 hover:underline">…{l.codeHint}</Link></td>
                    <td className="max-w-48 truncate">{l.ownerEmail ?? <span className="text-dim">—</span>}</td>
                    <td>{plans.find((p) => p.id === l.planId)?.name ?? l.planId}</td>
                    <td><span className={`chip ${l.status === "active" ? "chip-ok" : l.status === "revoked" ? "chip-bad" : ""}`}>{l.status}</span></td>
                    <td className="text-muted">{l.expiresAt ? day(l.expiresAt) : "—"}</td>
                    <td className="text-muted">{l.batch === "Stripe" ? "Card" : l.batch || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="space-y-6">
          <GiftForm plans={planOptions} defaultPlan="kinelight-pro" />
          <form action="/admin/codes" method="post" className="card space-y-4 p-6">
            <h2 className="font-medium">Make codes</h2>
            <p className="text-sm text-muted">Downloads a CSV for printing. Codes can’t be shown again afterwards.</p>
            <label className="block space-y-1.5"><span className="label">Plan</span>
              <select name="plan" className="input">{planOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5"><span className="label">How many</span>
                <input name="count" type="number" min={1} max={2000} defaultValue={10} className="input" />
              </label>
              <label className="block space-y-1.5"><span className="label">Months</span>
                <input name="months" type="number" min={0} defaultValue={0} className="input" title="0 = no end date" />
              </label>
            </div>
            <label className="block space-y-1.5"><span className="label">Batch name</span>
              <input name="batch" placeholder="APC shipment Dec 2026" className="input" />
            </label>
            <button className="btn btn-primary w-full">Make and download</button>
          </form>
        </div>
      </section>
    </>
  );
}

// ── Plans & features: what each plan switches on in the app ────────────

async function Plans() {
  const [plans, features, pf, apiKey] = await Promise.all([allPlans(), allFeatures(), db().select().from(schema.planFeatures), stripeKey()]);
  const check = apiKey ? await stripePriceCheck(apiKey) : null;
  const on = new Set(pf.map((r) => `${r.planId}|${r.featureKey}`));
  return (
    <>
      <Head title="Plans & features" text="Tick what each plan includes. The app locks anything that isn’t ticked, and every Mac picks a change up within half a minute. To give one person something extra, open their subscription instead." />
      <section className="grid gap-4 sm:grid-cols-2">
        {PLANS.map((p) => {
          const row = plans.find((x) => x.id === p.id);
          return (
            <div key={p.id} className="card p-6">
              <div className="flex items-baseline gap-3"><h3 className="text-lg font-medium">{row?.name ?? p.name}</h3><span className="text-muted">{money(p.price)}/month</span></div>
              <p className="mt-1 text-sm text-muted">{row?.description || p.tagline}</p>
              <p className="mt-3 text-xs text-dim">{features.filter((f) => on.has(`${p.id}|${f.key}`)).length} of {features.length} features on</p>
              <PriceForm plan={p.id} name={row?.name ?? p.name} price={p.price} stripe={!!apiKey} />
              {p.past?.length ? <p className="mt-2 text-xs text-dim">Earlier prices still recognised for existing subscribers: {p.past.map((x) => money(x / 100)).join(", ")}</p> : null}
            </div>
          );
        })}
      </section>
      <StripeKeyForm isSet={!!apiKey} fromEnv={!!process.env.STRIPE_SECRET_KEY} mode={apiKey ? (apiKey.includes("_live_") ? "live" : "test") : null} check={check} />
      <section className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="t">
            <thead><tr><th>Feature</th>{plans.map((p) => <th key={p.id} className="text-center">{p.name}</th>)}</tr></thead>
            <tbody>
              {features.map((f) => (
                <tr key={f.key}>
                  <td><p>{f.name}</p><p className="max-w-xl text-xs text-dim">{f.description} · <span className="font-mono">{f.key}</span></p></td>
                  {plans.map((p) => {
                    const has = on.has(`${p.id}|${f.key}`);
                    return (
                      <td key={p.id} className="text-center">
                        <form action={togglePlanFeature}>
                          <input type="hidden" name="plan" value={p.id} />
                          <input type="hidden" name="feature" value={f.key} />
                          <input type="hidden" name="on" value={has ? "0" : "1"} />
                          <button aria-label={`${has ? "Remove" : "Add"} ${f.name} ${has ? "from" : "to"} ${p.name}`}
                            className={`h-7 w-7 rounded-full border ${has ? "border-fg bg-fg text-bg" : "border-line-2 text-transparent hover:border-muted"}`}>✓</button>
                        </form>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form action={addFeature} className="flex flex-wrap gap-2 border-t border-line p-4">
          <input name="key" required placeholder="key, e.g. stream_deck" className="input max-w-44 font-mono text-sm" />
          <input name="name" required placeholder="Name" className="input max-w-52" />
          <input name="description" placeholder="Description" className="input min-w-52 flex-1" />
          <button className="btn">Add feature</button>
        </form>
      </section>
    </>
  );
}

// ── Payments ────────────────────────────────────────────────────────────

async function Payments() {
  const [pay, h] = await Promise.all([paymentSettings(), headers()]);
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "kinelight.brnzy.co.uk";
  const origin = `${host.startsWith("localhost") ? "http" : "https"}://${host}`;
  return (
    <>
      <Head title="Payments" text="Two Stripe Payment Links — one per plan — and the customer portal, where people change plan, update their card and cancel." />
      <PaymentsForm links={pay.links} portal={pay.portal} secretSet={!!pay.secret} secretFromEnv={!!process.env.STRIPE_WEBHOOK_SECRET}
        webhookUrl={`${origin}/api/stripe/webhook`} prices={PLANS.map((p) => ({ id: p.id, name: p.name, label: money(p.price) }))} />
    </>
  );
}

// ── Downloads ───────────────────────────────────────────────────────────

async function Downloads() {
  const [d, [url, version, size]] = await Promise.all([downloadSettings(), Promise.all(["download_url", "download_version", "download_size"].map((k) => getSetting(k).catch(() => null)))]);
  return (
    <>
      <Head title="Downloads" text="The Mac app people download once they’ve subscribed. Mac only for now." />
      <section className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <DownloadForm d={d} link={{ url: url ?? "", version: version ?? "", size: size ?? "" }} newRelease={newReleasePage()} />
        <div className="card space-y-3 p-6 text-sm">
          <h2 className="font-medium">What subscribers see</h2>
          <p className="text-muted">A <b className="text-fg">Download for Mac</b> button on Subscriptions and Account, with:</p>
          <ul className="list-disc space-y-1 pl-5 text-muted">
            <li>{d.chip}</li><li>{d.macos}</li>
            {d.version && <li>Version {d.version}{d.size ? ` · ${d.size}` : ""}</li>}
          </ul>
          <p className="text-dim">The button goes through <span className="font-mono">/download</span>, which checks the subscription first, then the file downloads straight from {d.source === "github" ? "GitHub" : "your link"}.</p>
        </div>
      </section>
    </>
  );
}

// ── Requests: from the app and the website ─────────────────────────────

const APPS_SCRIPT = `function doPost(e) {
  var d = JSON.parse(e.postData.contents);
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  if (sheet.getLastRow() === 0) sheet.appendRow(['When', 'Kind', 'Title', 'Details', 'From', 'Mac', 'App version']);
  sheet.appendRow([new Date(d.at), d.kind, d.title, d.body, d.email || '', d.mac || '', d.appVersion || '']);
  return ContentService.createTextOutput('ok');
}`;

async function Requests() {
  const [fb, forward] = await Promise.all([
    db().select().from(schema.feedback).orderBy(desc(schema.feedback.createdAt)).limit(100),
    getSetting("requests_webhook"),
  ]);
  return (
    <>
      <div className="flex flex-wrap items-end gap-4">
        <Head title="Requests & problems" text="Feature ideas and problems from Kinelight → Account and from the website, plus payment problems from Stripe." />
        <a href="/admin/requests.csv" className="btn btn-sm sm:ml-auto">Download CSV</a>
      </div>
      <section className="card overflow-hidden">
        <table className="t">
          <thead><tr><th>What</th><th>From</th><th>When</th><th>Status</th></tr></thead>
          <tbody>
            {fb.length === 0 && <tr><td colSpan={4} className="text-muted">Nothing yet.</td></tr>}
            {fb.map((f) => (
              <tr key={f.id}>
                <td>
                  <p><span className={`chip mr-2 ${f.kind === "problem" ? "chip-bad" : "chip-warm"}`}>{f.kind}</span>{f.title}</p>
                  {f.body && <p className="mt-1 max-w-xl whitespace-pre-wrap text-sm text-muted">{f.body}</p>}
                  {f.appVersion && <p className="mt-1 text-xs text-dim">Kinelight {f.appVersion}</p>}
                </td>
                <td className="text-muted">{f.email ?? (f.userId?.startsWith("device:") ? "a Mac" : "website")}</td>
                <td className="text-muted">{day(f.createdAt)}</td>
                <td>
                  <form action={setFeedbackStatus} className="flex flex-wrap gap-1">
                    <input type="hidden" name="id" value={f.id} />
                    {["new", "planned", "done", "wont"].map((st) => (
                      <button key={st} name="status" value={st} className={`chip ${f.status === st ? "chip-on" : ""}`}>{st === "wont" ? "won’t" : st}</button>
                    ))}
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="grid gap-6 lg:grid-cols-2">
        <form action={setRequestsWebhook} className="card space-y-4 p-6">
          <div className="flex flex-wrap items-center gap-3"><h2 className="font-medium">Send them to a Google Sheet or Notion</h2><span className={`chip ${forward ? "chip-ok" : ""}`}>{forward ? "On" : "Off"}</span></div>
          <p className="text-sm text-muted">Every new request is also posted here as it comes in. Use a Google Sheet’s Apps Script web app (right), or a Zapier or Make webhook that adds a row to Notion.</p>
          <label className="block space-y-1.5"><span className="label">Webhook URL</span>
            <input name="url" defaultValue={forward ?? ""} placeholder="https://script.google.com/macros/s/…/exec" className="input font-mono text-sm" inputMode="url" />
          </label>
          <button className="btn btn-primary">Save</button>
        </form>
        <div className="card space-y-3 p-6 text-sm">
          <h2 className="font-medium">Google Sheet in two minutes</h2>
          <ol className="list-decimal space-y-1 pl-5 text-muted">
            <li>Make a new Google Sheet in your Drive.</li>
            <li>Extensions → Apps Script, paste this in and save.</li>
            <li>Deploy → New deployment → Web app: run as you, anyone can access → Deploy.</li>
            <li>Copy the web app URL into the box on the left.</li>
          </ol>
          <pre className="max-h-48 overflow-auto rounded-lg bg-bg p-3 font-mono text-xs text-muted">{APPS_SCRIPT}</pre>
          <CopyButton text={APPS_SCRIPT} label="Copy the script" />
        </div>
      </section>
    </>
  );
}

// ── System ──────────────────────────────────────────────────────────────

async function System() {
  const src = secretSource();
  let pub = "";
  try { pub = await publicKeyRaw(); } catch {}
  return (
    <>
      <Head title="System" text="The database and the keys behind the licences." />
      <section className="grid gap-6 sm:grid-cols-2">
        <form action="/admin/setup" method="post" className="card space-y-2 p-6">
          <h2 className="font-medium">Database</h2>
          <p className="text-sm text-muted">Adds any new tables and starter data after an update. Safe to run any time — nothing is removed. Connected to <span className="font-mono text-fg">{dbHost() ?? "?"}</span>.</p>
          <button className="btn btn-sm">Update tables &amp; starter data</button>
        </form>
        <div className="card space-y-2 p-6">
          <h2 className="font-medium">App public key</h2>
          <p className="text-sm text-muted">Built into Kinelight to check licence files. Signing key: {src.signing} · code pepper: {src.pepper}.</p>
          <code className="block break-all rounded-lg bg-bg p-3 font-mono text-xs text-muted">{pub || "Signing key not set"}</code>
        </div>
      </section>
    </>
  );
}
