import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Production-only envelope. Legacy v1 records must never be promoted implicitly.
const FIELDS = ["appKey", "appSecret", "username", "password"] as const;
type Credentials = Record<(typeof FIELDS)[number], string>;
type Context = { ownerUid: string; method: "bkash"; revision: string };
type Envelope = {
  version: 2; algorithm: "aes-256-gcm"; keyId: string;
  iv: string; ciphertext: string; tag: string;
};
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const UID = /^[A-Za-z0-9_-]{1,128}$/;
const HEX = /^[a-fA-F0-9]{64}$/;
const MAX_BYTES = 16384;

function invalid(): never {
  throw new Error("Invalid or unavailable production payment vault configuration.");
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function id(value: unknown): value is string {
  return typeof value === "string" && ID.test(value);
}
function contextValid(context: Context) {
  if (!context || typeof context.ownerUid !== "string" || !UID.test(context.ownerUid) ||
      context.method !== "bkash" || !id(context.revision)) invalid();
}
function settings() {
  const active = process.env.PAYMENT_VAULT_ACTIVE_KEY_ID;
  const namespace = process.env.PAYMENT_VAULT_NAMESPACE;
  const raw = process.env.PAYMENT_VAULT_KEYS;
  if (!id(active) || !id(namespace) || !raw || raw.length > 8192) invalid();
  let keys: Record<string, unknown>;
  try { keys = object(JSON.parse(raw)); } catch { return invalid(); }
  const entries = Object.entries(keys);
  if (!entries.length || entries.length > 32 || !Object.hasOwn(keys, active)) invalid();
  const seen = new Set<string>();
  const legacy = process.env.PAYMENT_CREDENTIAL_KEY?.toLowerCase();
  for (const [keyId, value] of entries) {
    if (!id(keyId) || typeof value !== "string" || !HEX.test(value)) invalid();
    const normalized = value.toLowerCase();
    if (seen.has(normalized) || normalized === legacy) invalid();
    seen.add(normalized);
  }
  return { active, namespace, keys };
}
function credentials(value: unknown): Credentials {
  const input = object(value);
  if (Object.keys(input).length !== FIELDS.length) invalid();
  const result = {} as Credentials;
  for (const field of FIELDS) {
    const item = input[field];
    if (!Object.hasOwn(input, field) || typeof item !== "string" || item.length < 1 ||
        item.length > 512 || item !== item.trim() || /[\r\n\u0000]/.test(item)) invalid();
    result[field] = item;
  }
  return result;
}
function aad(namespace: string, context: Context, keyId: string) {
  return Buffer.from(JSON.stringify([
    "rentshare-payment-v2", namespace, "live", context.ownerUid,
    context.method, context.revision, keyId,
  ]), "utf8");
}
function decode(value: unknown, max: number, exact?: number) {
  if (typeof value !== "string" || !value.length || value.length > Math.ceil(max / 3) * 4) invalid();
  const buffer = Buffer.from(value, "base64");
  if (!buffer.length || buffer.length > max || buffer.toString("base64") !== value ||
      (exact !== undefined && buffer.length !== exact)) invalid();
  return buffer;
}
export function productionVaultConfigured(): boolean {
  try { settings(); return true; } catch { return false; }
}
export function encryptProductionCredentials(value: unknown, context: Context): Envelope {
  contextValid(context);
  const { active, namespace, keys } = settings();
  const plain = Buffer.from(JSON.stringify(credentials(value)), "utf8");
  const key = Buffer.from(keys[active] as string, "hex");
  try {
    if (plain.length > MAX_BYTES) invalid();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
    cipher.setAAD(aad(namespace, context, active));
    const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
    return { version: 2, algorithm: "aes-256-gcm", keyId: active,
      iv: iv.toString("base64"), ciphertext: ciphertext.toString("base64"),
      tag: cipher.getAuthTag().toString("base64") };
  } finally { key.fill(0); plain.fill(0); }
}
export function decryptProductionCredentials(value: unknown, context: Context): Credentials {
  contextValid(context);
  const { namespace, keys } = settings();
  const envelope = object(value);
  if (Object.keys(envelope).length !== 6 || envelope.version !== 2 ||
      envelope.algorithm !== "aes-256-gcm" || !id(envelope.keyId) ||
      !Object.hasOwn(keys, envelope.keyId)) invalid();
  const iv = decode(envelope.iv, 12, 12);
  const tag = decode(envelope.tag, 16, 16);
  const ciphertext = decode(envelope.ciphertext, MAX_BYTES);
  const key = Buffer.from(keys[envelope.keyId] as string, "hex");
  let part: Buffer | undefined;
  let final: Buffer | undefined;
  let plain: Buffer | undefined;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
    decipher.setAAD(aad(namespace, context, envelope.keyId));
    decipher.setAuthTag(tag);
    part = decipher.update(ciphertext);
    final = decipher.final(); // Authenticate before reading plaintext.
    plain = Buffer.concat([part, final]);
    return credentials(JSON.parse(plain.toString("utf8")));
  } catch { return invalid(); }
  finally { key.fill(0); part?.fill(0); final?.fill(0); plain?.fill(0); }
}
