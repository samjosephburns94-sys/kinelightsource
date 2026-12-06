import type { Shot } from "@/lib/shots";

/**
 * Real screenshots of Kinelight, shown on the device they come from: a laptop, an iPad, a phone or an extra
 * display. Generic devices drawn in CSS — no brand marks.
 */
export function MacShot({ shot, className = "", eager = false }: { shot: Shot; title?: string; className?: string; eager?: boolean }) {
  return (
    <figure className={`frame-mac ${className}`}>
      <div className="fm-lid">
        <i className="fm-cam" aria-hidden="true" />
        <div className="fm-screen"><img src={shot.src} width={shot.w} height={shot.h} alt={shot.alt} loading={eager ? "eager" : "lazy"} decoding="async" fetchPriority={eager ? "high" : undefined} /></div>
      </div>
      <div className="fm-base" aria-hidden="true"><i /></div>
    </figure>
  );
}

/** An extra monitor or TV — for the second screens. */
export function DisplayShot({ shot, className = "" }: { shot: Shot; className?: string }) {
  return (
    <figure className={`frame-display ${className}`}>
      <div className="fd-panel"><img src={shot.src} width={shot.w} height={shot.h} alt={shot.alt} loading="lazy" decoding="async" /></div>
      <div className="fd-stand" aria-hidden="true"><i /><b /></div>
    </figure>
  );
}

export function IpadShot({ shot, className = "" }: { shot: Shot; className?: string }) {
  return <figure className={`frame-ipad ${className}`}><i className="fi-cam" aria-hidden="true" /><img src={shot.src} width={shot.w} height={shot.h} alt={shot.alt} loading="lazy" decoding="async" /></figure>;
}

export function PhoneShot({ shot, className = "" }: { shot: Shot; className?: string }) {
  return <figure className={`frame-phone ${className}`}><i className="fp-island" aria-hidden="true" /><img src={shot.src} width={shot.w} height={shot.h} alt={shot.alt} loading="lazy" decoding="async" /></figure>;
}

export function CardShot({ shot, className = "" }: { shot: Shot; className?: string }) {
  return <figure className={`frame-card ${className}`}><img src={shot.src} width={shot.w} height={shot.h} alt={shot.alt} loading="lazy" decoding="async" /></figure>;
}
