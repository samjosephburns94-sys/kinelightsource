import "server-only";
import { getSetting } from "@/lib/settings";

/**
 * What the website tells every Kinelight Mac (Admin → Sign-in in the app):
 * - requireSignIn: a Mac that isn't signed in to a live subscription shows the sign-in screen over the app.
 *   On unless switched off; KINELIGHT_REQUIRE_SIGNIN=1 forces it on. Off while there's no database to sign in to.
 * - backupOutput: whether the backup Mac may send light (so it can take over the show). On unless switched off.
 */
export async function appPolicy() {
  let requireSignIn = true, message = "", backupOutput = true;
  try {
    const [r, m, b] = await Promise.all([getSetting("require_sign_in"), getSetting("app_message"), getSetting("backup_output")]);
    requireSignIn = r !== "0";
    message = m ?? "";
    backupOutput = b !== "0";
  } catch {
    requireSignIn = false;
  }
  if (process.env.KINELIGHT_REQUIRE_SIGNIN === "1") requireSignIn = true;
  return { requireSignIn, message, backupOutput };
}
