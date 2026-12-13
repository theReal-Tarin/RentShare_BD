import "server-only";

import { randomUUID } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { sessionRestricted } from "./secureRequest";
import {
  encryptProductionCredentials,
  decryptProductionCredentials,
} from "./productionPaymentVault";

const UID = /^[A-Za-z0-9_-]{1,128}$/;
const REVISION = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const REF = /^[A-Za-z0-9_-]{3,80}$/;
const METHOD = "bkash" as const;

export class MerchantRevisionError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
function invalid(): never {
  throw new MerchantRevisionError(400, "Invalid merchant configuration.");
}
function validateOwner(uid: string) {
  if (typeof uid !== "string" || !UID.test(uid)) invalid();
}
function validateRevision(revision: string) {
  if (typeof revision !== "string" || !REVISION.test(revision)) invalid();
}
function settingsRef(db: Firestore, uid: string) {
  return db.collection("paymentSettings").doc(uid).collection("methods")
    .doc(METHOD).collection("liveConfig").doc("current");
}
function revisionRef(db: Firestore, uid: string, revision: string) {
  return db.collection("paymentCredentials").doc(uid).collection("methods")
    .doc(METHOD).collection("liveRevisions").doc(revision);
}

// Internal server helper only. The future API MUST verify the Firebase ID token
// (including revocation and verified email) before supplying these identity fields.
// Never accept identity or authTime from the HTTP request body.
type MerchantSession = { uid: string; authTime: number; emailVerified: boolean };
type StageInput = {
  merchantReference: string;
  expectedRevision: string | null;
  credentials: unknown;
};
function assertRecent(session: MerchantSession) {
  const age = Date.now() / 1000 - session.authTime;
  if (session.emailVerified !== true || !Number.isFinite(age) || age < -60 || age > 900) {
    throw new MerchantRevisionError(403, "Recent verified authentication required.");
  }
}

// Stage a new immutable encrypted revision. Never enables checkout, performs a
// gateway call, or treats an API token as proof of merchant ownership.
// Called by the gated production merchant settings API.
export async function stageProductionMerchantRevision(
  db: Firestore, session: MerchantSession, input: StageInput
) {
  const uid = session.uid;
  validateOwner(uid);
  assertRecent(session);
  if (!input || typeof input.merchantReference !== "string" ||
      !REF.test(input.merchantReference)) invalid();
  if (input.expectedRevision !== null) validateRevision(input.expectedRevision);
  const revision = randomUUID();
  const encrypted = encryptProductionCredentials(input.credentials, {
    ownerUid: uid, method: METHOD, revision,
  });
  const current = settingsRef(db, uid);
  const stored = revisionRef(db, uid, revision);
  const review = db.collection("paymentSettings").doc(uid).collection("methods")
    .doc(METHOD).collection("liveVerification").doc(revision);
  const profile = db.collection("users").doc(uid);
  const restriction = db.collection("accountRestrictions").doc(uid);
  await db.runTransaction(async (tx) => {
    const [user, access, previous, suspended] = await Promise.all([
      tx.get(profile), tx.get(restriction), tx.get(current),
      tx.get(db.collection("paymentSettings").doc(uid).collection("methods").doc(METHOD).collection("controls").doc("suspension")),
    ]);
    assertRecent(session);
    const role = user.data()?.role;
    if (suspended.exists || (role !== "landlord" && role !== "service_provider") ||
        sessionRestricted(access.data(), session.authTime)) {
      throw new MerchantRevisionError(403, "Merchant access required.");
    }
    const existing = previous.data();
    if (previous.exists && (!existing || existing.ownerUid !== uid ||
        existing.method !== METHOD || existing.mode !== "live" || existing.schemaVersion !== 2 ||
        existing.status !== "pending_verification" || existing.enabled !== false ||
        typeof existing.revision !== "string" || !REVISION.test(existing.revision))) {
      throw new MerchantRevisionError(409, "Merchant configuration requires review.");
    }
    if ((existing?.revision ?? null) !== input.expectedRevision) {
      throw new MerchantRevisionError(409, "Merchant configuration changed. Refresh first.");
    }
    const now = Date.now();
    // create(), not set(): revisions are immutable and never overwritten.
    tx.create(stored, {
      schemaVersion: 2, ownerUid: uid, method: METHOD, mode: "live", revision,
      merchantReference: input.merchantReference, encrypted, createdAtMs: now,
    });
    // Create a review case in the same transaction as the immutable credential.
    // A case records a request, NOT proof of gateway approval or ownership.
    tx.create(review, {
      schemaVersion: 1, ownerUid: uid, method: METHOD, mode: "live", revision,
      merchantReference: input.merchantReference,
      status: "awaiting_provider_confirmation", checkoutEnabled: false,
      createdAtMs: now,
    });
    // Reconfiguration disables new checkout until independent re-verification.
    tx.set(current, {
      schemaVersion: 2, ownerUid: uid, method: METHOD, mode: "live", revision,
      merchantReference: input.merchantReference, status: "pending_verification",
      enabled: false, updatedAtMs: now,
    });
  });
  return { revision, status: "pending_verification" as const, enabled: false as const };
}

// Internal only: a future checkout/reconciliation service must first authorize
// the invoice or attempt and bind ownerUid + revision to its immutable record.
// Never use the current settings pointer to reconcile an older attempt.
export async function loadProductionMerchantRevision(
  db: Firestore, ownerUid: string, revision: string
) {
  validateOwner(ownerUid);
  validateRevision(revision);
  const method = db.collection("paymentSettings").doc(ownerUid).collection("methods").doc(METHOD);
  const record = await db.runTransaction(async tx => {
    const [entry, revoked, suspended] = await Promise.all([
      tx.get(revisionRef(db,ownerUid,revision)), tx.get(method.collection("revocations").doc(revision)),
      tx.get(method.collection("controls").doc("suspension"))
    ]);
    if (revoked.exists || suspended.exists) throw new MerchantRevisionError(403, "Merchant access suspended.");
    return entry.data();
  });
  if (!record || record.schemaVersion !== 2 || record.ownerUid !== ownerUid ||
      record.method !== METHOD || record.mode !== "live" || record.revision !== revision ||
      typeof record.merchantReference !== "string" || !REF.test(record.merchantReference)) {
    throw new MerchantRevisionError(404, "Merchant credential revision unavailable.");
  }
  return decryptProductionCredentials(record.encrypted, { ownerUid, method: METHOD, revision });
}
