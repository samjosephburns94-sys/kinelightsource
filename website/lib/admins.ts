/**
 * Who can open /admin. The owner's address is built in, so admin never depends on a setting being typed right;
 * ADMIN_EMAILS adds more people, and so does role "admin" in a user's public metadata (set in the Clerk dashboard).
 */
export const OWNER_EMAILS = ["samjosephburns94@gmail.com"];

/** ADMIN_EMAILS may be separated by commas, semicolons, spaces or new lines, with or without quotes. */
export function parseAdminEmails(raw: string | undefined | null): string[] {
  return (raw ?? "")
    .split(/[\s,;]+/)
    .map((s) => s.trim().replace(/^["'<]+|["'>]+$/g, "").toLowerCase())
    .filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s));
}

export function adminEmailSet(raw: string | undefined | null = process.env.ADMIN_EMAILS) {
  return new Set([...OWNER_EMAILS, ...parseAdminEmails(raw)]);
}

type EmailLike = { emailAddress: string; verification?: { status?: string | null } | null };
type UserLike = { emailAddresses?: EmailLike[] | null; publicMetadata?: Record<string, unknown> | null } | null | undefined;

/**
 * Any of the person's **verified** addresses counts (not just the primary one). Unverified addresses never do:
 * anyone can type an address into their account, but only its owner can verify it.
 */
export function isAdminUser(user: UserLike, raw: string | undefined | null = process.env.ADMIN_EMAILS) {
  if (!user) return false;
  if (user.publicMetadata?.role === "admin") return true;
  const admins = adminEmailSet(raw);
  return (user.emailAddresses ?? []).some((e) => e.verification?.status === "verified" && admins.has(e.emailAddress.trim().toLowerCase()));
}
