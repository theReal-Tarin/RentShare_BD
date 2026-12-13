import { NextResponse } from "next/server";
import { getAdminServices } from "../../lib/firebaseAdmin";
import { readSecureJson, RequestInputError, sessionRestricted } from "../../lib/secureRequest";

const UID = /^[A-Za-z0-9_-]{1,128}$/;
const REV = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const REF = /^[A-Za-z0-9_-]{3,80}$/;
class ReviewError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
function reply(data: object, status = 200) {
  return NextResponse.json(data, {status, headers: {"Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff"}});
}
function fail(error: unknown) {
  if (error instanceof ReviewError || error instanceof RequestInputError) return reply({error:error.message}, error.status);
  return reply({error:"Unable to review merchant case."}, 500);
}
function allowed(uid: string) {
  return (process.env.ADMIN_ALLOWED_UIDS ?? "").split(",").map(v=>v.trim()).includes(uid);
}
function recent(authTime: number) {
  const age = Date.now()/1000-authTime;
  return Number.isSafeInteger(authTime) && age >= -60 && age <= 900;
}
async function authenticate(request: Request) {
  if (new URL(request.url).search) throw new ReviewError(400,"Unexpected query parameters.");
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ") || header.length > 16384) throw new ReviewError(401,"Please sign in.");
  const {adminAuth, adminDb} = getAdminServices();
  const token = await adminAuth.verifyIdToken(header.slice(7),true).catch(()=>null);
  if (!token || !UID.test(token.uid)) throw new ReviewError(401,"Invalid session.");
  if (!allowed(token.uid) || token.email_verified !== true || !Number.isSafeInteger(token.auth_time)) throw new ReviewError(403,"Administrator access required.");
  const access = await adminDb.collection("accountRestrictions").doc(token.uid).get();
  if (sessionRestricted(access.data(),token.auth_time)) throw new ReviewError(403,"Administrator access required.");
  return {adminDb, uid:token.uid, authTime:token.auth_time};
}
// Capability check only. No merchant records are read.
export async function GET(request: Request) {
  try {
    const {authTime} = await authenticate(request);
    return reply({allowed:true, recentAuthentication:recent(authTime), checkoutEnabled:false});
  } catch(error) { return fail(error); }
}
// POST is a targeted, read-only lookup. No approval or credential access.
export async function POST(request: Request) {
  try {
    const {adminDb,uid,authTime} = await authenticate(request);
    if (!recent(authTime)) throw new ReviewError(403,"Sign in again before reviewing a merchant.");
    const body = await readSecureJson(request,1000);
    if (Object.keys(body).length !== 2 || body.action !== "lookup" || typeof body.merchantUid !== "string" || !UID.test(body.merchantUid)) throw new ReviewError(400,"Invalid lookup.");
    const owner = body.merchantUid;
    if (owner === uid) throw new ReviewError(403,"A different administrator must review this merchant.");
    const method = adminDb.collection("paymentSettings").doc(owner).collection("methods").doc("bkash");
    const result = await adminDb.runTransaction(async tx=>{
      const [access,profile,merchantAccess,current] = await Promise.all([
        tx.get(adminDb.collection("accountRestrictions").doc(uid)),
        tx.get(adminDb.collection("users").doc(owner)),
        tx.get(adminDb.collection("accountRestrictions").doc(owner)),
        tx.get(method.collection("liveConfig").doc("current")),
      ]);
      if (!allowed(uid) || !recent(authTime) || sessionRestricted(access.data(),authTime)) throw new ReviewError(403,"Administrator access required.");
      const role=profile.data()?.role;
      if (role!=="landlord" && role!=="service_provider") throw new ReviewError(404,"Merchant case not found.");
      const d=current.data();
      if (!current.exists) throw new ReviewError(404,"No current merchant configuration.");
      if (!d || d.schemaVersion!==2 || d.ownerUid!==owner || d.method!=="bkash" || d.mode!=="live" || d.status!=="pending_verification" || d.enabled!==false || typeof d.revision!=="string" || !REV.test(d.revision) || typeof d.merchantReference!=="string" || !REF.test(d.merchantReference)) throw new ReviewError(409,"Merchant configuration requires investigation.");
      const c=(await tx.get(method.collection("liveVerification").doc(d.revision))).data();
      if (!c || c.schemaVersion!==1 || c.ownerUid!==owner || c.method!=="bkash" || c.mode!=="live" || c.revision!==d.revision || c.merchantReference!==d.merchantReference || c.status!=="awaiting_provider_confirmation" || c.checkoutEnabled!==false || !Number.isSafeInteger(c.createdAtMs) || c.createdAtMs<=0 || c.createdAtMs>Date.now()+60000) throw new ReviewError(409,"Current verification case is missing or inconsistent.");
      const restriction=merchantAccess.data();
      return {merchantUid:owner, role, method:"bkash", revision:d.revision, merchantReference:d.merchantReference, status:"awaiting_provider_confirmation", createdAtMs:c.createdAtMs, accountRestricted:merchantAccess.exists && (!restriction || restriction.disabled!==false || !Number.isSafeInteger(restriction.minAuthTime)), checkoutEnabled:false};
    },{readOnly:true});
    return reply(result);
  } catch(error) { return fail(error); }
}
