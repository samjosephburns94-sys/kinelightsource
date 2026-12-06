/**
 * The two Macs on a subscription. Stored as "show" / "edit" (their first names, kept so older copies of the app
 * still understand them) and shown everywhere as Main / Backup.
 */
export type Role = "show" | "edit";
export const ROLE_LABEL: Record<Role, string> = { show: "Main Mac", edit: "Backup Mac" };
export const ROLE_SHORT: Record<Role, string> = { show: "Main", edit: "Backup" };
/** For the middle of a sentence: "your backup Mac". */
export const ROLE_NOUN: Record<Role, string> = { show: "main Mac", edit: "backup Mac" };
export const ROLE_HINT: Record<Role, string> = {
  show: "Runs the show.",
  edit: "Ready to take over the show, and for editing away from the venue.",
};
export const otherRole = (r: Role): Role => (r === "show" ? "edit" : "show");
/** Kinelight checks in every 30 s while it's open, so a Mac seen within two minutes counts as online. */
export const ONLINE_MS = 2 * 60_000;
