"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Keeps a page live: re-reads it every few seconds while the tab is showing (Macs checking in, switching roles). */
export function LiveRefresh({ every = 5000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = window.setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, every);
    return () => window.clearInterval(id);
  }, [router, every]);
  return null;
}
