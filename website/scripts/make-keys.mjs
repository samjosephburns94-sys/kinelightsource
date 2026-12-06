// Prints a fresh LICENCE_SIGNING_KEY and CODE_PEPPER for Vercel env vars.
// Run once (npm run keys) and keep a copy somewhere safe: if the signing key is
// lost, every Mac needs a new licence; if the pepper is lost, unused codes stop working.
import { generateKeyPairSync, randomBytes } from "node:crypto";
const { privateKey } = generateKeyPairSync("ed25519");
console.log("LICENCE_SIGNING_KEY=" + Buffer.from(privateKey.export({ type: "pkcs8", format: "pem" })).toString("base64"));
console.log("CODE_PEPPER=" + randomBytes(32).toString("base64url"));
