# Kinelight website

The public site, accounts and licences for Kinelight, plus the switch that controls sign-in in the app.

Next.js 16 · three.js · Clerk · Postgres (Drizzle) · Vercel (team BRNZY, project `kinelight`)

The app's public page and Mac releases: **[samjosephburns94-sys/kinelight.app](https://github.com/samjosephburns94-sys/kinelight.app)**.

## Publish
Live at **https://kinelight.brnzy.co.uk** — Vercel project `kinelight` (team BRNZY), deployed from
github.com/samjosephburns94-sys/kinelight: every push to `main` goes live on its own.

From the showcontrol folder, double-click **Publish Website.command**: it copies this folder into a clone of the repo,
commits and pushes to `main`, and Vercel publishes it. (If this Mac can't push to GitHub it offers to publish straight
to the same Vercel project with the Vercel CLI instead — then push the same files to `main` later, or the next push
from the old code will put the old site back.)

## Still to switch on
Already set on Vercel: Clerk, `LICENCE_SIGNING_KEY`, `CODE_PEPPER`, `ADMIN_EMAILS`, the sign-in/up URLs.
Missing: **`DATABASE_URL`** (Vercel → kinelight → Storage → Postgres: Neon or PlanetScale). Then sign in with the admin
email, open **/admin** and press **Create tables & starter data**. Linking Macs, codes and the sign-in switch need it.

The licence signing key's public half is built into Kinelight, so never change `LICENCE_SIGNING_KEY` now.

## Controlling sign-in in the app
- Kinelight checks in with the site **every minute** while it's open (`/api/app/policy`, and `/api/licence/refresh` when linked).
- **Admin → Sign-in in the app**: *Optional* (paid extras need a licence) or *Required* (any Mac not signed in to a live
  licence shows a sign-in screen; the lights keep running underneath). Reaches every open Mac within a minute.
- **Admin → Macs signed in**: who's online now; **Sign out** locks that Mac within a minute.
- Revoke a licence on its admin page to stop it signing in again.

## Plans
Two plans (lib/plans.ts — words, prices, defaults): **Kinelight £49.99/month** — control & patching (Control page,
groups, looks, stage & 3D, 670 profiles, one Art-Net or sACN output, APC mini & MIDI) — and **Kinelight Pro £99/month**
— everything: busk, shows & timeline, pyro & SFX, iPad & phone remote, second screens & video, the Art-Net & sACN
network (many nodes, monitor, OSC), camera tracking, AI looks. Both include a main Mac and a backup Mac.
- The database decides what each Mac is told: **Admin → Plans & features** ticks features per plan; a subscription's
  own page adds or removes one for that person. The app locks anything not ticked (a "Part of Kinelight Pro" screen with
  Upgrade), and the bridge enforces the node limit and the remote. Changes reach every Mac within 30 s.
- First request after deploying plans: a one-time data migration (`plans_v2`, lib/migrate.ts) sets the two plans up.
- Macs follow the best subscription: when someone gets a better one, their linked Macs move to it.

## Payments (Stripe) — no API key, no Stripe code to run
People pay through **Stripe Payment Links** (one per plan). Stripe tells the site through a **webhook**; the amount
charged (before discounts) decides the plan; the activation code appears on their **Subscriptions** page, already live.

1. Stripe → **Product catalogue**: *Kinelight* **£49.99 monthly** and *Kinelight Pro* **£99 monthly**.
2. **Payment Links** for each. *After payment* → redirect to `https://kinelight.brnzy.co.uk/subscriptions?paid=1`.
3. **Settings → Billing → Customer portal**: allow cancelling, card changes and **switching plans** (both products).
4. **Developers → Webhooks → Add endpoint** `https://kinelight.brnzy.co.uk/api/stripe/webhook` with
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`, `invoice.payment_failed`,
   `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`.
5. **Admin → Payments**: both payment links, the portal link and the endpoint's **signing secret** (`whsec_…`,
   write-only — never in chat or git). Env vars work instead: `NEXT_PUBLIC_SUBSCRIBE_URL_KINELIGHT`,
   `NEXT_PUBLIC_SUBSCRIBE_URL_PRO`, `NEXT_PUBLIC_STRIPE_PORTAL_URL`, `STRIPE_WEBHOOK_SECRET` (Sensitive).

What happens: **Subscribe** (`/subscribe?plan=…`) signs the person in, then sends them to that plan's link tagged with
their account. Paid → code made once per subscription. Plan switches in the portal arrive as
`customer.subscription.updated` and change the plan. Each `invoice.paid` moves the end date to the period end + 3
days; cancelling ends it at the period end; refunds, disputes, failed payments and unmatched amounts land in Admin →
Requests. Someone who pays through a bare link without an account gets a code that waits for whoever signs up with
that email.

**For free:** Admin → Subscriptions → **Give a free subscription**; as admin, your own empty Subscriptions page has
**Add free subscription** (Pro); or Stripe test mode (`4242 4242 4242 4242`) or a 100%-off promotion code.

## Downloads
**Admin → Downloads**: the .dmg link — until one is set, the latest release on the public
[kinelight.app](https://github.com/samjosephburns94-sys/kinelight.app/releases/latest) repo (or `NEXT_PUBLIC_DOWNLOAD_URL`), version, size, notes and requirements
(default: Apple silicon, macOS 12+ — the build's `LSMinimumSystemVersion` and arm64). Subscribers get **Download for
Mac** on Subscriptions and Account; `/download` checks for a live subscription before handing out the link.

## Requests
Ideas and problems from **Kinelight → Account** (with the Mac's name and version) and the website land in **Admin →
Requests** (CSV download). Paste a Google Apps Script web-app URL (the script is on that page) or a Zapier/Make webhook
to also add each one to a Google Sheet or Notion as it arrives.

## Main and backup Macs
Roles are stored as `show` (main) / `edit` (backup). The app asks main or backup when it signs in (the website's /link
page confirms it, swapping the two Macs if needed); either side can swap them later (`POST /api/licence/role` from the
app, Make main / Make backup on /account) and both update live. Admin → Overview → Rules for the app: sign-in required
(the default) or optional, and whether the backup sends light (default yes) or is edit-only.

## Pages
| | |
|---|---|
| `/` | Home: live three.js stage, real screenshots of the app, gobos, pricing, FAQ |
| `/features`, `/pyro`, `/pricing`, `/faq` | Product pages (all screenshots are the real app) |
| `/sign-in`, `/sign-up` | Clerk, themed to match |
| `/activate` | Make an account → subscribe or enter a code → sign in from the app |
| `/account` | Plan, features, Macs, enter a code |
| `/subscriptions` | Plan chip, Download for Mac, each subscription: what's switched on, code, dates, change plan / upgrade |
| `/download` | The Mac app (.dmg) for anyone with a live subscription |
| `/profile` | Photo upload, name, company, role, phone, town; email, password & security (Clerk) |
| `/subscribe?plan=kinelight\|kinelight-pro` | Signs in, then on to that plan's Stripe Payment Link tagged with the account |
| `/link?machine=&name=&role=&callback=&state=` | Opened by the app's **Sign in & link this Mac** |
| `/admin` | Tabs: Overview (numbers, Macs online, app rules) · Subscriptions · Plans & features · Payments · Downloads · Requests · System |

## API (for the Mac app)
| | |
|---|---|
| `GET /api/app/policy` | `{ requireSignIn, message }` — read every minute by every Mac |
| `POST /api/licence/refresh` · `Authorization: Bearer klt_…` | Signed licence file for that Mac |
| `GET /api/licence/public-key` | Ed25519 public key |
| `POST /api/licence/activate`, `POST /api/feedback`, `GET /api/health` | |
| `POST /api/stripe/webhook` | Stripe events, checked with the endpoint’s signing secret |
| `POST /api/licence/role` · `Authorization: Bearer klt_…` | `{ role: "show" \| "edit" }` — main/backup from the app (swaps) |

## Screenshots
`public/screens/*.webp` are captured from the real app with a real show loaded; `lib/shots.ts` lists them with their
sizes. Gobos in `public/gobos` come from Kinelight's own gobo library.

## Optional
- Until a Payment Link is set (Admin → Payments), “Start my subscription” sends a request you'll see in Admin → Requests.
- `KINELIGHT_REQUIRE_SIGNIN=1` — force sign-in on, whatever the admin switch says.
