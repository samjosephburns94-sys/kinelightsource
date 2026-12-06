import type { Faq } from "@/lib/content";
import { GOBOS } from "@/lib/gobos";

/** Two gerbs going off, in CSS. */
export function SparkFountain() {
  return (
    <div className="fountain-wrap" aria-hidden="true">
      {[0, 1].map((f) => (
        <div key={f} className="fountain" style={{ left: f ? "68%" : "32%" }}>
          {Array.from({ length: 30 }, (_, i) => {
            const r = (n: number) => ((Math.sin((i + 1) * (f + 3) * n) + 1) / 2);
            return <i key={i} style={{ ["--x" as string]: `${(r(12.9) - 0.5) * 120}px`, ["--h" as string]: `${170 + r(78.2) * 150}px`, animationDelay: `${-r(3.7) * 1.6}s` }} />;
          })}
          <span className="fountain-base" />
        </div>
      ))}
    </div>
  );
}

/** Gobos from Kinelight's own library, thrown in light: the gaps glow, the metal stays dark. */
export function GoboGallery() {
  const tints = ["#ffffff", "#ffc56b", "#7dd3fc", "#f0abfc", "#a3e635", "#fca5a5"];
  return (
    <div className="gobo-grid">
      {GOBOS.map((g, i) => (
        <figure key={g.file} className="gobo" style={{ ["--tint" as string]: tints[i % tints.length] }}>
          <div className="gobo-light"><img src={`/gobos/${g.file}`} alt="" width={80} height={80} loading="lazy" /></div>
          <figcaption>{g.name}</figcaption>
        </figure>
      ))}
    </div>
  );
}

export function FaqList({ items }: { items: Faq[] }) {
  return (
    <div className="faq">
      {items.map((f) => (
        <details key={f.q}>
          <summary>{f.q}<span aria-hidden="true" /></summary>
          <p>{f.a}</p>
        </details>
      ))}
    </div>
  );
}
