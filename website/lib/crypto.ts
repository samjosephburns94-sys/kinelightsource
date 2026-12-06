import "server-only";
import { createHash, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, timingSafeEqual, type KeyObject } from "node:crypto";
import { getOrCreate } from "@/lib/settings";

// Easy to type off a card: no 0/O/1/I.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function randomChars(n: number) {
  const bytes = randomBytes(n);
  let s = "";
  for (let i = 0; i < n; i++) s += ALPHABET[bytes[i] % 32]; // 256 % 32 == 0 → unbiased
  return s;
}

/** KL-7Q4M-X2PD-9HRT */
export function newActivationCode() {
  const c = randomChars(12);
  return `KL-${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8, 12)}`;
}

/** Accepts lower case, spaces and missing dashes. Codes never contain 0, O, 1 or I. */
export function normaliseCode(input: string) {
  const fixed = input.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^KL(?=.{12}$)/, "");
  if (fixed.length !== 12) return null;
  for (const ch of fixed) if (!ALPHABET.includes(ch)) return null;
  return `KL-${fixed.slice(0, 4)}-${fixed.slice(4, 8)}-${fixed.slice(8, 12)}`;
}

// CODE_PEPPER and LICENCE_SIGNING_KEY can be set as environment variables. If they aren't, each is made
// once and kept in the database, so the site works as soon as it has a database. Never change either
// after codes or Macs exist: old codes would stop matching and Macs would reject their licence files.
const cache: { pepper?: string; key?: KeyObject } = {};

async function pepper() {
  return (cache.pepper ??= process.env.CODE_PEPPER || (await getOrCreate("code_pepper", () => randomBytes(32).toString("base64url"))));
}

export async function hashCode(code: string) {
  return createHmac("sha256", await pepper()).update(code).digest("hex");
}

export const secretSource = () => ({
  signing: process.env.LICENCE_SIGNING_KEY ? "environment" : "database",
  pepper: process.env.CODE_PEPPER ? "environment" : "database",
});

export function newId(prefix: string) {
  return `${prefix}_${randomChars(14).toLowerCase()}`;
}

export function newDeviceToken() {
  return `klt_${randomBytes(32).toString("base64url")}`;
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// ── Ed25519 licence signing ─────────────────────────────────────────────
// LICENCE_SIGNING_KEY = base64 of the PKCS#8 PEM private key.

async function privateKey() {
  if (cache.key) return cache.key;
  const b64 = process.env.LICENCE_SIGNING_KEY || (await getOrCreate("licence_signing_key", () =>
    Buffer.from(generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString()).toString("base64")));
  return (cache.key = createPrivateKey(Buffer.from(b64, "base64").toString("utf8")));
}

export async function publicKeyPem() {
  return createPublicKey(await privateKey()).export({ type: "spki", format: "pem" }).toString();
}

/** Raw 32-byte public key, base64 — the form the Mac app embeds. */
export async function publicKeyRaw() {
  const der = createPublicKey(await privateKey()).export({ type: "spki", format: "der" });
  return Buffer.from(der).subarray(-32).toString("base64");
}

/**
 * The licence file is { payload, sig }: payload is base64url JSON, sig is the
 * Ed25519 signature of the payload string's UTF-8 bytes, base64url.
 */
export async function signLicence(data: object) {
  const payload = Buffer.from(JSON.stringify(data)).toString("base64url");
  const sig = sign(null, Buffer.from(payload), await privateKey()).toString("base64url");
  return { format: "kinelight-licence/1", payload, sig };
}
