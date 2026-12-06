"use client";
import { UserButton } from "@clerk/nextjs";

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

const account = <Icon d="M2.5 4.5h11v8h-11zM2.5 7h11" />;
const subs = <Icon d="M3 3.5h10v9H3zM5.5 6.5h5M5.5 9h3" />;
const shield = <Icon d="M8 1.8l5.2 2v4c0 3.1-2.2 5.4-5.2 6.4-3-1-5.2-3.3-5.2-6.4v-4z" />;
const bolt = <Icon d="M9 1.8 3.5 9h4L7 14.2 12.5 7h-4z" />;

/** The avatar in the header: Profile opens our own profile page, plus links to the account pages (and Admin). */
export function UserMenu({ admin = false, planLabel }: { admin?: boolean; planLabel: string }) {
  // Clerk only accepts its own items inside MenuItems, so each version is spelled out (no conditional children).
  return (
    <UserButton userProfileMode="navigation" userProfileUrl="/profile">
      {admin ? (
        <UserButton.MenuItems>
          <UserButton.Link label={planLabel} href="/subscriptions" labelIcon={bolt} />
          <UserButton.Link label="Admin" href="/admin" labelIcon={shield} />
          <UserButton.Link label="Your account" href="/account" labelIcon={account} />
          <UserButton.Link label="Subscriptions" href="/subscriptions" labelIcon={subs} />
        </UserButton.MenuItems>
      ) : (
        <UserButton.MenuItems>
          <UserButton.Link label={planLabel} href="/subscriptions" labelIcon={bolt} />
          <UserButton.Link label="Your account" href="/account" labelIcon={account} />
          <UserButton.Link label="Subscriptions" href="/subscriptions" labelIcon={subs} />
        </UserButton.MenuItems>
      )}
    </UserButton>
  );
}
