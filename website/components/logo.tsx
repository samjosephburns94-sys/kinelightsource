/** The Kinelight mark, exactly as the app draws it (its favicon): a lime bolt on a dark tile. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={`kl-logo ${className ?? ""}`} aria-hidden="true">
      <rect width="24" height="24" rx="6" fill="#11140f" />
      <path d="M5.8 13.2a.7.7 0 0 1-.55-1.14l7-7.2a.35.35 0 0 1 .6.32l-1.35 4.25a.7.7 0 0 0 .66.95h4.94a.7.7 0 0 1 .55 1.14l-7 7.2a.35.35 0 0 1-.6-.32l1.35-4.25a.7.7 0 0 0-.66-.95z" fill="#a3e635" />
    </svg>
  );
}
