import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

const isProtected = createRouteMatcher(["/account(.*)", "/subscriptions(.*)", "/profile(.*)", "/subscribe(.*)", "/download(.*)", "/admin(.*)", "/link(.*)", "/feedback(.*)"]);

const clerk = clerkMiddleware(async (auth, req) => {
  if (!isProtected(req)) return;
  const { userId, redirectToSignIn } = await auth();
  // Send signed-out visitors to sign in (and back again), not to a 404.
  if (!userId) return redirectToSignIn({ returnBackUrl: req.url });
}, { signInUrl: "/sign-in", signUpUrl: "/sign-up" });

export default function proxy(req: NextRequest, ev: NextFetchEvent) {
  // Until Clerk's keys are added the public pages still load.
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || !process.env.CLERK_SECRET_KEY) {
    return isProtected(req) ? NextResponse.redirect(new URL("/?setup=clerk", req.url)) : NextResponse.next();
  }
  return clerk(req, ev);
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
