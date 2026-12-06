// Creates every table if missing and seeds the starting plans and features.
// Safe to run any number of times (Admin → Set up database).

export const SETUP_SQL = /* sql */ `
create table if not exists plans (
  id text primary key, name text not null, description text not null default '', sort integer not null default 0
);
create table if not exists features (
  key text primary key, name text not null, description text not null default '',
  paid boolean not null default true, sort integer not null default 0
);
create table if not exists plan_features (
  plan_id text not null references plans(id) on delete cascade,
  feature_key text not null references features(key) on delete cascade,
  primary key (plan_id, feature_key)
);
create table if not exists licences (
  id text primary key,
  code_hash text not null unique,
  code_hint text not null,
  batch text not null default '',
  plan_id text not null references plans(id),
  owner_id text, owner_email text,
  status text not null default 'unused',
  expires_at timestamptz,
  max_show integer not null default 1,
  max_edit integer not null default 1,
  stripe_customer_id text, stripe_subscription_id text,
  note text not null default '',
  created_at timestamptz not null default now(),
  activated_at timestamptz
);
create index if not exists licences_owner_idx on licences(owner_id);
alter table licences add column if not exists code_display text;
create index if not exists licences_owner_email_idx on licences(lower(owner_email));
create unique index if not exists licences_stripe_sub_key on licences(stripe_subscription_id) where stripe_subscription_id is not null;
create table if not exists stripe_events (id text primary key, type text not null, created_at timestamptz not null default now());
create table if not exists site_settings (key text primary key, value text not null, updated_at timestamptz not null default now());
create table if not exists licence_features (
  licence_id text not null references licences(id) on delete cascade,
  feature_key text not null references features(key) on delete cascade,
  mode text not null,
  primary key (licence_id, feature_key)
);
create table if not exists activations (
  id text primary key,
  licence_id text not null references licences(id) on delete cascade,
  machine_id text not null,
  name text not null default 'Mac',
  role text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);
create unique index if not exists activations_licence_machine on activations(licence_id, machine_id);
create table if not exists activation_attempts (
  id serial primary key, user_id text not null, ok boolean not null, at timestamptz not null default now()
);
create index if not exists attempts_user_at on activation_attempts(user_id, at);
create table if not exists feedback (
  id serial primary key, user_id text, email text,
  kind text not null default 'feature', title text not null, body text not null default '',
  app_version text, status text not null default 'new', created_at timestamptz not null default now()
);

insert into plans (id, name, description, sort) values
  ('kinelight', 'Kinelight', 'Control and patching — the bare essentials.', 0),
  ('kinelight-pro', 'Kinelight Pro', 'Everything Kinelight does.', 1)
on conflict (id) do nothing;

insert into features (key, name, description, paid, sort) values
  ('core', 'Control & patching', 'Control page, groups, looks, stage & 3D, 670 fixture profiles, one Art-Net or sACN output, the APC mini and MIDI controllers', false, 0),
  ('busk', 'Busk', 'The busk page: effect windows, masters and the busk fader', true, 1),
  ('timecode', 'Shows & timeline', 'Acts, pieces and cues on the music, timeline lanes and live REC', true, 2),
  ('pyro', 'Pyro & SFX', 'Arm and fire, switch packs, haze and smoke on a level', true, 3),
  ('phone_remote', 'iPad & phone remote', 'Control, Busk and Stage on the iPad; Run, Faders, Cues and Focus on the phone', true, 4),
  ('video_wall', 'Second screens & video', 'Stage or cue list on extra screens, and the back-wall video on a display', true, 5),
  ('network', 'Art-Net & sACN network', 'As many nodes as you need, Find nodes, the live network monitor and OSC', true, 6),
  ('tracking', 'Camera tracking', 'Follow dancers from a camera or a rehearsal video', true, 7),
  ('ai_help', 'AI looks', 'Describe a look in your own words and Kinelight builds it', true, 8)
on conflict (key) do nothing;

insert into plan_features (plan_id, feature_key) values
  ('kinelight','core'),
  ('kinelight-pro','core'), ('kinelight-pro','busk'), ('kinelight-pro','timecode'), ('kinelight-pro','pyro'),
  ('kinelight-pro','phone_remote'), ('kinelight-pro','video_wall'), ('kinelight-pro','network'),
  ('kinelight-pro','tracking'), ('kinelight-pro','ai_help')
on conflict do nothing;
`;

/** The same SQL one statement at a time, so a failure says exactly where it stopped. */
export const SETUP_STATEMENTS = SETUP_SQL.split(/;\s*\n/).map((x) => x.trim().replace(/;$/, "")).filter(Boolean);
