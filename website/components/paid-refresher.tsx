"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** After a payment, Stripe's message can take a few seconds to reach the site: look again every 3 s for a minute. */
export function PaidRefresher() {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const id = window.setInterval(() => { if (++n > 20) window.clearInterval(id); router.refresh(); }, 3000);
    return () => window.clearInterval(id);
  }, [router]);
  return null;
}
