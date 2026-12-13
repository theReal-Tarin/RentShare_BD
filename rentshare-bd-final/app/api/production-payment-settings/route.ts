import { NextResponse } from "next/server";
import { getAdminServices } from "../../lib/firebaseAdmin";
import { readSecureJson, RequestInputError, sessionRestricted } from "../../lib/secureRequest";
import { productionVaultConfigured } from "../../lib/productionPaymentVault";
import { stageProductionMerchantRevision, MerchantRevisionError } from "../../lib/productionMerchantRevisions";

const UID = /^[A-Za-z0-9_-]{1,128}$/;
const REV = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const REF = /^[A-Za-z0-9_-]{3,80}$/;
const FIELDS = ["appKey", "appSecret", "username", "password"];
const allowedRole = (role: unknown) => role === "landlord" || role === "service_provider";
function reply(body: object, status = 200) {
  return NextResponse.json(body, {status, headers: {
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  }});
}
function fail(error: unknown) {
  if (error instanceof MerchantRevisionError || error instanceof RequestInputError) {
    return reply({error: error.message}, error.status);
  }
  // Never log request bodies, credentials, tokens, or SDK error objects.
  return reply({error: "Unable to complete merchant settings operation."}, 500);
}
function onboardingEnabled() {
  const namespace = process.env.PAYMENT_VAULT_NAMESPACE ?? "";
  return process.env.NODE_ENV === "production" &&
    process.env.PAYMENT_PRODUCTION_ONBOARDING_ENABLED === "true" && process.env.PAYMENT_LIVE_ENABLED === "false" &&
    namespace.startsWith("rentshare-production-") && productionVaultConfigured();
}
async function authenticate(request: Request) {
  if (new URL(request.url).search) throw new MerchantRevisionError(400, "Unexpected query parameters.");
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ") || header.length > 16384) throw new MerchantRevisionError(401, "Please sign in.");
  const {adminAuth, adminDb} = getAdminServices();
  const token = await adminAuth.verifyIdToken(header.slice(7), true).catch(() => null);
  if (!token || !UID.test(token.uid)) throw new MerchantRevisionError(401, "Invalid session.");
  const uid = token.uid;
  const [profile, access] = await Promise.all([
    adminDb.collection("users").doc(uid).get(),
    adminDb.collection("accountRestrictions").doc(uid).get(),
  ]);
  if (token.email_verified !== true || !Number.isSafeInteger(token.auth_time) ||
      sessionRestricted(access.data(), token.auth_time) || !allowedRole(profile.data()?.role)) {
    throw new MerchantRevisionError(403, "Merchant access required.");
  }
  return {adminDb, uid, authTime: token.auth_time, emailVerified: true};
}
export async function GET(request: Request) {
  try {
    const {adminDb, uid} = await authenticate(request);
    const data = (await adminDb.collection("paymentSettings").doc(uid).collection("methods")
      .doc("bkash").collection("liveConfig").doc("current").get()).data();
    if (data && (data.schemaVersion !== 2 || data.ownerUid !== uid || data.method !== "bkash" ||
        data.mode !== "live" || typeof data.revision !== "string" || !REV.test(data.revision) ||
        typeof data.merchantReference !== "string" || !REF.test(data.merchantReference) ||
        data.status !== "pending_verification" || data.enabled !== false)) {
      throw new MerchantRevisionError(409, "Merchant configuration requires review.");
    }
    return reply({method: "bkash", canConfigure: new URL(request.url).protocol === "https:" && onboardingEnabled(), checkoutEnabled: false,
      revision: data?.revision ?? null, merchantReference: data?.merchantReference ?? "",
      status: data ? "pending_verification" : "not_configured", enabled: false});
  } catch (error) { return fail(error); }
}
export async function POST(request: Request) {
  try {
    const {adminDb, ...session} = await authenticate(request);
    if (new URL(request.url).protocol !== "https:" || !onboardingEnabled()) throw new MerchantRevisionError(503, "Production merchant onboarding is not available.");
    const age = Date.now() / 1000 - session.authTime;
    if (age < -60 || age > 900) throw new MerchantRevisionError(403, "Sign in again before changing payment settings.");
    const body = await readSecureJson(request, 12000);
    if (Object.keys(body).length !== 5 || !["action", "merchantReference", "expectedRevision", "credentials", "consent"].every(k => Object.hasOwn(body,k)) ||
        body.action !== "save" || body.consent !== true ||
        typeof body.merchantReference !== "string" || !REF.test(body.merchantReference) ||
        (body.expectedRevision !== null && (typeof body.expectedRevision !== "string" || !REV.test(body.expectedRevision))) ||
        !body.credentials || typeof body.credentials !== "object" || Array.isArray(body.credentials)) {
      throw new MerchantRevisionError(400, "Invalid merchant configuration.");
    }
    const credentials = body.credentials as Record<string, unknown>;
    if (Object.keys(credentials).length !== FIELDS.length || FIELDS.some(field => {
      const v = credentials[field];
      return !Object.hasOwn(credentials,field) || typeof v !== "string" || !v.length || v.length > 512 || v.trim() !== v || /[\r\n\u0000]/.test(v);
    })) throw new MerchantRevisionError(400, "Invalid merchant API credentials.");
    // Reserve at most one staging attempt per minute, including failed writes.
    const usage = adminDb.collection("paymentGatewayUsage").doc(`live_onboarding_${session.uid}`);
    await adminDb.runTransaction(async tx => {
      const previous = (await tx.get(usage)).data();
      const now = Date.now();
      if (previous && (!Number.isSafeInteger(previous.lastAttemptMs) || now - previous.lastAttemptMs < 60000)) {
        throw new MerchantRevisionError(429, "Wait one minute before trying again.");
      }
      tx.set(usage, {lastAttemptMs: now});
    });
    const result = await stageProductionMerchantRevision(adminDb, session, {
      merchantReference: body.merchantReference, expectedRevision: body.expectedRevision as string | null, credentials,
    });
    return reply({...result, checkoutEnabled: false, message: "Merchant configuration saved. Independent merchant verification is required."}, 201);
  } catch (error) { return fail(error); }
}
