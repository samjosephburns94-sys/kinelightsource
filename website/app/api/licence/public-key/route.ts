import { publicKeyPem, publicKeyRaw } from "@/lib/crypto";
import { handle, json } from "@/lib/http";

/** The key the Mac app uses to check licence files. Safe to share. */
export const GET = handle(async () => json({ alg: "Ed25519", raw: await publicKeyRaw(), pem: await publicKeyPem() }));
