import {
  pgTable, text, integer, boolean, timestamp, primaryKey, uniqueIndex, serial, index,
} from "drizzle-orm/pg-core";

// Users live in Clerk. Licences point at the Clerk user id.

export const plans = pgTable("plans", {
  id: text("id").primaryKey(),                       // 'kinelight', 'kinelight-pro'
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  sort: integer("sort").notNull().default(0),
});

export const features = pgTable("features", {
  key: text("key").primaryKey(),                     // 'tracking', 'timecode' …
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  paid: boolean("paid").notNull().default(true),
  sort: integer("sort").notNull().default(0),
});

export const planFeatures = pgTable("plan_features", {
  planId: text("plan_id").notNull().references(() => plans.id, { onDelete: "cascade" }),
  featureKey: text("feature_key").notNull().references(() => features.key, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.planId, t.featureKey] })]);

export const licences = pgTable("licences", {
  id: text("id").primaryKey(),                       // 'lic_…'
  codeHash: text("code_hash").notNull().unique(),    // HMAC-SHA256 of the activation code
  codeHint: text("code_hint").notNull(),             // last 4 characters, for support
  codeDisplay: text("code_display"),                 // full code, kept only for codes made for one person (Stripe, gifts)
  batch: text("batch").notNull().default(""),
  planId: text("plan_id").notNull().references(() => plans.id),
  ownerId: text("owner_id"),                         // Clerk user id
  ownerEmail: text("owner_email"),
  status: text("status").notNull().default("unused"), // unused | active | revoked
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  maxShow: integer("max_show").notNull().default(1),
  maxEdit: integer("max_edit").notNull().default(1),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  note: text("note").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  activatedAt: timestamp("activated_at", { withTimezone: true }),
}, (t) => [index("licences_owner_idx").on(t.ownerId)]);

export const licenceFeatures = pgTable("licence_features", {
  licenceId: text("licence_id").notNull().references(() => licences.id, { onDelete: "cascade" }),
  featureKey: text("feature_key").notNull().references(() => features.key, { onDelete: "cascade" }),
  mode: text("mode").notNull(),                      // 'add' | 'remove'
}, (t) => [primaryKey({ columns: [t.licenceId, t.featureKey] })]);

export const activations = pgTable("activations", {
  id: text("id").primaryKey(),                       // 'mac_…'
  licenceId: text("licence_id").notNull().references(() => licences.id, { onDelete: "cascade" }),
  machineId: text("machine_id").notNull(),
  name: text("name").notNull().default("Mac"),
  role: text("role").notNull(),                      // 'show' | 'edit'
  tokenHash: text("token_hash").notNull().unique(),  // SHA-256 of the device token
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => [uniqueIndex("activations_licence_machine").on(t.licenceId, t.machineId)]);

export const activationAttempts = pgTable("activation_attempts", {
  id: serial("id").primaryKey(),
  userId: text("user_id").notNull(),
  ok: boolean("ok").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("attempts_user_at").on(t.userId, t.at)]);

export const feedback = pgTable("feedback", {
  id: serial("id").primaryKey(),
  userId: text("user_id"),
  email: text("email"),
  kind: text("kind").notNull().default("feature"),   // feature | problem
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  appVersion: text("app_version"),
  status: text("status").notNull().default("new"),   // new | planned | done | wont
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Stripe webhook events already handled (Stripe retries; each event is applied once).
export const stripeEvents = pgTable("stripe_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
