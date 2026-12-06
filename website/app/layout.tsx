import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { ClerkProvider } from "@clerk/nextjs";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { clerkReady } from "@/lib/auth";
import { clerkAppearance, clerkLocalization } from "@/lib/clerk-theme";
import "./globals.css";

const site = process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: "Kinelight — light the dance, fire the drop", template: "%s · Kinelight" },
  description:
    "Show control for dance and live shows on the Mac: lights, gobos, busking, cues on the music, pyro, dancer tracking and an iPad & phone remote. Two monthly plans, with a main and a backup Mac.",
  applicationName: "Kinelight",
  authors: [{ name: "BRNZY", url: "https://brnzy.co.uk" }],
  creator: "BRNZY",
  publisher: "BRNZY",
  openGraph: { type: "website", siteName: "Kinelight", locale: "en_GB" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#050505", colorScheme: "dark" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  const body = (
    <body className="min-h-dvh flex flex-col font-sans">
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </body>
  );
  return (
    <html lang="en-GB" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      {clerkReady() ? <ClerkProvider appearance={clerkAppearance} localization={clerkLocalization} signInUrl="/sign-in" signUpUrl="/sign-up" signInFallbackRedirectUrl="/account" signUpFallbackRedirectUrl="/activate">{body}</ClerkProvider> : body}
    </html>
  );
}
