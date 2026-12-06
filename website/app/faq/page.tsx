import Link from "next/link";
import { FaqList } from "@/components/mocks";
import { FAQ } from "@/lib/content";

export const metadata = {
  title: "FAQ",
  description: "What Kinelight is, what you need to run it, gobos, busking, pyro, the phone remote, the two plans and signing in from the app.",
};

export default function FaqPage() {
  const ld = {
    "@context": "https://schema.org", "@type": "FAQPage",
    mainEntity: FAQ.flatMap((g) => g.items).map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      <section className="page-hero">
        <div className="grid-floor absolute inset-0 opacity-50" />
        <div className="wrap relative">
          <p className="kicker">FAQ</p>
          <h1>Questions, answered.</h1>
          <p className="lead max-w-xl">Can’t find yours? <Link href="/feedback" className="underline underline-offset-4">Ask us</Link> — every question makes Kinelight better.</p>
          <nav className="toc" aria-label="Topics">{FAQ.map((g) => <a key={g.title} href={`#${slug(g.title)}`}>{g.title}</a>)}</nav>
        </div>
      </section>
      <section className="section pt-0">
        <div className="wrap narrow space-y-14">
          {FAQ.map((g) => (
            <div key={g.title} id={slug(g.title)} className="scroll-mt-24">
              <h2 className="faq-group">{g.title}</h2>
              <FaqList items={g.items} />
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function slug(s: string) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""); }
