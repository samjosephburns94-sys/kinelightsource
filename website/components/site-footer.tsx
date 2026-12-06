import Link from "next/link";
import { Logo } from "@/components/logo";

const COLS: [string, [string, string][]][] = [
  ["Product", [["/features", "Features"], ["/features#looks", "Looks & gobos"], ["/features#busk", "Busk"], ["/pyro", "Pyro & SFX"], ["/features#remote", "iPad & phone"]]],
  ["Kinelight", [["/pricing", "Pricing"], ["/faq", "FAQ"], ["/feedback", "Request a feature"]]],
  ["Account", [["/sign-in", "Sign in"], ["/activate", "Activate"], ["/account", "Your account"], ["/subscriptions", "Subscriptions"]]],
];

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <div className="flex items-center gap-2 font-semibold"><Logo className="h-7 w-7" /> Kinelight</div>
          <p className="mt-3 max-w-xs text-sm text-muted">Show control for dance and live shows. Light the dance, fire the drop.</p>
        </div>
        {COLS.map(([title, links]) => (
          <div key={title}>
            <p className="label">{title}</p>
            <ul className="mt-3 space-y-2 text-sm">
              {links.map(([href, label]) => <li key={href}><Link href={href} className="text-muted hover:text-fg">{label}</Link></li>)}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-wrap gap-3 px-4 py-6 text-xs text-dim sm:px-6">
          <span>© {new Date().getFullYear()} Kinelight · Built by <a href="https://brnzy.co.uk" target="_blank" rel="noopener" className="text-muted underline-offset-4 hover:text-fg hover:underline">BRNZY.co.uk</a></span>
          <span className="sm:ml-auto">Prices in GBP</span>
        </div>
      </div>
    </footer>
  );
}
