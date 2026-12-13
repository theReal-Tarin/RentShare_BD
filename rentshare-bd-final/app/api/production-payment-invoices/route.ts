import { historicalTerms } from "../../lib/historicalBilling";
import { NextResponse } from "next/server";
import { getAdminServices } from "../../lib/firebaseAdmin";
import { readSecureJson, RequestInputError, sessionRestricted, transientStoreFailure } from "../../lib/secureRequest";
import { validPaymentAmount } from "../../lib/paymentDomain";
import { isServiceType, isOfficialUtility, getServiceDefinition } from "../../lib/serviceCatalog";
import { productionInvoiceId, transitionProductionInvoice, type InvoiceIdentity, type InvoiceState, type InvoiceAction } from "../../lib/productionInvoicePolicy";

type Data = FirebaseFirestore.DocumentData;
type Terms = InvoiceIdentity & { payerUid: string; recipientUid: string; description: string; amountPaisa: number | null; evidenceDigest?: string };
class InvoiceError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: {
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"
  }});
}
function fail(error: unknown) {
  if (error instanceof InvoiceError || error instanceof RequestInputError) return reply({ error: error.message }, error.status);
  if (transientStoreFailure(error)) {
    const response=reply({error:"Request interrupted. Refresh invoices before retrying."},503);
    response.headers.set("Retry-After","5");
    return response;
  }
  return reply({ error: "Unable to complete invoice operation." }, 500);
}
function validUid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value)
  );
}

function dhakaMonth(now: number) {
  return new Date(
    now + 21600000
  ).toISOString().slice(0, 7);
}

function validTime(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

function readTerms(
  purpose: "rent" | "service",
  id: string,
  data: Data | undefined,
  now: number
): Terms | null {

  if (!data) return null;

  // ====================================
  // MONTHLY RENT INVOICE
  // ====================================

  if (purpose === "rent") {

    if (
      data.status !== "active" || data.endRequestId || data.endedAt != null ||
      data.currency !== "BDT" ||
      !validUid(data.tenantId) ||
      !validUid(data.landlordId) ||
      data.tenantId === data.landlordId ||
      typeof data.propertyId !== "string" ||
      !/^[A-Za-z0-9]{20}$/.test(data.propertyId) ||
      id !== `${data.propertyId}_${data.tenantId}` ||
      !validPaymentAmount(data.monthlyRentPaisa) ||
      !validTime(data.activatedAt) ||
      data.activatedAt > now ||
      typeof data.propertyTitle !== "string"
    ) {
      return null;
    }

    return {
      purpose,
      sourceId: id,
      period: dhakaMonth(now),
      payerUid: data.tenantId,
      recipientUid: data.landlordId,
      description:
        `${data.propertyTitle.slice(0, 100)} - monthly rent`,
      amountPaisa: data.monthlyRentPaisa,
    };
  }

  // ====================================
  // SERVICE INVOICE
  // ====================================

  if (
    !/^[A-Za-z0-9]{20}$/.test(id) ||
    !validUid(data.hirerId) ||
    !validUid(data.providerId) ||
    data.hirerId === data.providerId ||
    !isServiceType(data.serviceType) ||
    isOfficialUtility(data.serviceType) ||
    !validTime(data.startAt) ||
    data.startAt > now
  ) {
    return null;
  }

  const mode =
    data.serviceMode ?? "monthly_hire";

  const definition =
    getServiceDefinition(data.serviceType);

  if (mode !== definition.mode) {
    return null;
  }

  let amountPaisa: number | null = null;
  let period: string;

  if (
    mode === "monthly_hire" ||
    mode === "subscription"
  ) {

    if (
      data.status !== "active" ||
      !validTime(data.endAt) ||
      data.endAt <= now ||
      data.endAt <= data.startAt
    ) {
      return null;
    }

    const price =
      data.priceAmount ?? data.monthlyCharge;

    if (
      typeof price !== "number" ||
      !validPaymentAmount(price * 100)
    ) {
      return null;
    }

    amountPaisa = price * 100;
    period = "term";

  } else if (mode === "service_request") {

    // On-demand invoices are issued only
    // after the customer completes the job.

    if (
      data.status !== "completed" ||
      !validTime(data.completedAt) ||
      data.completedAt < data.startAt ||
      data.completedAt > now
    ) {
      return null;
    }

    // Final charge requires customer consent.
    // This supports quantity and quotation jobs.

    period = "job";

  } else {
    return null;
  }

  return {
    purpose,
    sourceId: id,
    period,
    payerUid: data.hirerId,
    recipientUid: data.providerId,
    description: definition.label + " service",
    amountPaisa,
  };
}

// No route segment config: this project uses Cache Components.
function writesEnabled() {
  return process.env.NODE_ENV === "production" &&
    process.env.PAYMENT_PRODUCTION_INVOICES_ENABLED === "true" &&
    process.env.PAYMENT_INVOICES_ENABLED === "false" && process.env.PAYMENT_LIVE_ENABLED === "false";
}
function identity(d: Data): InvoiceIdentity {
  if ((d.purpose !== "rent" && d.purpose !== "service") ||
      typeof d.sourceId !== "string" || typeof d.period !== "string" ||
      !(d.purpose === "rent" ? /^[A-Za-z0-9]{20}_[A-Za-z0-9_-]{1,128}$/.test(d.sourceId) : /^[A-Za-z0-9]{20}$/.test(d.sourceId))) {
    throw new InvoiceError(400, "Invalid invoice source.");
  }
  const result = { purpose: d.purpose, sourceId: d.sourceId, period: d.period } as InvoiceIdentity;
  try { productionInvoiceId(result); } catch { throw new InvoiceError(400, "Invalid billing period."); }
  return result;
}
function roleAllowed(role: unknown) {
  return role === "tenant" || role === "landlord" || role === "service_provider";
}
function rolesMatch(purpose: string, payer: unknown, recipient: unknown) {
  return purpose === "rent" ? payer === "tenant" && recipient === "landlord" :
    (payer === "tenant" || payer === "landlord") && recipient === "service_provider";
}
function unavailable(access: Data | undefined) {
  return access !== undefined && (access.disabled !== false || !Number.isSafeInteger(access.minAuthTime));
}
async function authenticate(request: Request) {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ") || header.length > 16384) throw new InvoiceError(401, "Please sign in.");
  const { adminDb, adminAuth } = getAdminServices();
  const token = await adminAuth.verifyIdToken(header.slice(7), true).catch(() => null);
  if (!token || !validUid(token.uid) || !Number.isSafeInteger(token.auth_time) || token.auth_time <= 0 || token.auth_time > Date.now() / 1000 + 60) throw new InvoiceError(401, "Invalid session.");
  if (token.email_verified !== true) throw new InvoiceError(403, "Verify your email first.");
  return { db: adminDb, uid: token.uid, authTime: token.auth_time };
}
function publicRecord(id: string, d: Data | undefined, uid: string) {
  if (!d || d.mode !== "live" || (d.payerUid !== uid && d.recipientUid !== uid)) throw new InvoiceError(404, "Invoice not found.");
  const key = identity(d);
  if (productionInvoiceId(key) !== id || d.schemaVersion !== 2 || d.currency !== "BDT" ||
      !validUid(d.payerUid) || !validUid(d.recipientUid) || d.payerUid === d.recipientUid ||
      !validPaymentAmount(d.amountPaisa) || !validTime(d.sourceStartAtMs) || !validTime(d.createdAtMs) ||
      !validTime(d.updatedAtMs) || !Number.isSafeInteger(d.revision) || d.revision < 1 ||
      !Number.isSafeInteger(d.version) || d.version < d.revision ||
      !["proposed", "confirmed", "declined", "withdrawn"].includes(d.status) ||
      typeof d.description !== "string") throw new InvoiceError(409, "Invoice requires review.");
  return { id, ...key, financiallyLocked:d.paymentState!=null, payerUid: d.payerUid as string, recipientUid: d.recipientUid as string,
    amountPaisa: d.amountPaisa, status: d.status as InvoiceState["status"],
    version: d.version as number, revision: d.revision as number, currency: "BDT", mode: "live",
    description: d.description as string, sourceStartAtMs: d.sourceStartAtMs as number,
    createdAtMs: d.createdAtMs as number, updatedAtMs: d.updatedAtMs as number };
}
async function checkActor(tx: FirebaseFirestore.Transaction, auth: Awaited<ReturnType<typeof authenticate>>) {
  const [p, a] = await Promise.all([
    tx.get(auth.db.collection("users").doc(auth.uid)),
    tx.get(auth.db.collection("accountRestrictions").doc(auth.uid))
  ]);
  if (!roleAllowed(p.data()?.role) || sessionRestricted(a.data(), auth.authTime)) throw new InvoiceError(403, "Account restricted.");
  return p.data()?.role;
}
// Bounded historical invoice lookup. Missing documents are not evidence of debt.
function monthIndex(value: string): number {
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(value)) throw new InvoiceError(400, "Invalid month.");
  const [year, month] = value.split("-").map(Number);
  if (year < 2000) throw new InvoiceError(400, "Invalid month.");
  return year * 12 + month - 1;
}
function monthLabel(index: number): string {
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${String(index % 12 + 1).padStart(2, "0")}`;
}
function historicalRange(params: URLSearchParams) {
  const keys = ["purpose", "sourceId", "fromMonth", "toMonth"];
  if (Array.from(params.keys()).length !== keys.length || keys.some(k => params.getAll(k).length !== 1) || params.get("purpose") !== "rent") throw new InvoiceError(400, "Invalid rent history query.");
  const sourceId = params.get("sourceId")!;
  const fromMonth = params.get("fromMonth")!;
  const toMonth = params.get("toMonth")!;
  identity({ purpose: "rent", sourceId, period: fromMonth });
  const first = monthIndex(fromMonth), last = monthIndex(toMonth);
  if (last < first || last - first > 11 || last > monthIndex(dhakaMonth(Date.now()))) throw new InvoiceError(400, "Select up to 12 months ending no later than the current month.");
  return { sourceId, fromMonth, toMonth, months: Array.from({ length: last - first + 1 }, (_, i) => monthLabel(first + i)) };
}
async function readRentHistory(tx: FirebaseFirestore.Transaction, auth: Awaited<ReturnType<typeof authenticate>>, range: ReturnType<typeof historicalRange>) {
  const refs = range.months.map(period => auth.db.collection("paymentInvoices").doc(productionInvoiceId({ purpose: "rent", sourceId: range.sourceId, period })));
  const snapshots = await Promise.all(refs.map(ref => tx.get(ref)));
  const records = snapshots.flatMap((snapshot, i) => {
    const d = snapshot.data();
    // Do not disclose the existence of another participant's invoice or legacy data.
    if (!d || d.mode !== "live" || (d.payerUid !== auth.uid && d.recipientUid !== auth.uid)) return [];
    const invoice = publicRecord(refs[i].id, d, auth.uid);
    return [{ invoice, ref: refs[i] }];
  });
  await Promise.all(records.map(({ invoice, ref }) => verifySnapshot(tx, ref, invoice)));
  return { sourceId: range.sourceId, fromMonth: range.fromMonth, toMonth: range.toMonth,
    invoices: records.map(({ invoice }) => invoice).reverse(), checkoutEnabled: false, retroactiveIssuanceEnabled: false };
}
async function verifySnapshot(tx: FirebaseFirestore.Transaction, ref: FirebaseFirestore.DocumentReference, invoice: ReturnType<typeof publicRecord>) {
  const h = (await tx.get(ref.collection("history").doc(String(invoice.version)))).data();
  if (!h || h.mode !== "live" || h.schemaVersion !== 2 || h.currency !== invoice.currency ||
      h.purpose !== invoice.purpose || h.sourceId !== invoice.sourceId || h.period !== invoice.period ||
      h.payerUid !== invoice.payerUid || h.recipientUid !== invoice.recipientUid || h.amountPaisa !== invoice.amountPaisa ||
      h.sourceStartAtMs !== invoice.sourceStartAtMs || h.version !== invoice.version || h.revision !== invoice.revision ||
      h.status !== invoice.status || h.description !== invoice.description || h.createdAtMs !== invoice.createdAtMs || h.updatedAtMs !== invoice.updatedAtMs) {
    throw new InvoiceError(409, "Invoice history requires review.");
  }
  const expected = {confirmed:["confirm"],proposed:["issue","reissue"],declined:["decline"],withdrawn:["void","withdraw"]};
  const actor = ["confirm","decline"].includes(h.action) ? invoice.payerUid : invoice.recipientUid;
  if (!expected[invoice.status].includes(h.action) || h.actorUid!==actor) {
    throw new InvoiceError(409, "Invalid invoice history actor.");
  }
  if (invoice.status==="confirmed" && !invoice.financiallyLocked) {
    const [lock,hold]=await Promise.all([
      tx.get(ref.firestore.collection("paymentLocks").doc(invoice.id)),
      tx.get(ref.firestore.collection("financialHolds").doc(invoice.id))
    ]);
    if(lock.exists || hold.exists) invoice.financiallyLocked=true;
  }
  return h;
}
// Filter before pagination. A sandbox document must never supply a cursor.
async function listInvoices(tx: FirebaseFirestore.Transaction, auth: Awaited<ReturnType<typeof authenticate>>, params: URLSearchParams) {
  const direction = params.get("list");
  const after = params.get("after");
  if ((direction !== "incoming" && direction !== "outgoing") || params.getAll("list").length !== 1 ||
      params.getAll("after").length > 1 || Array.from(params.keys()).some(k => k !== "list" && k !== "after") ||
      (after !== null && !/^[a-f0-9]{64}$/.test(after))) throw new InvoiceError(400, "Invalid invoice list query.");
  let q = auth.db.collection("paymentInvoices").where(direction === "incoming" ? "recipientUid" : "payerUid", "==", auth.uid).where("mode", "==", "live").orderBy("__name__").limit(26);
  if (after) q = q.startAfter(after);
  const snapshot = await tx.get(q);
  const page = snapshot.docs.slice(0,25);
  const records = page.flatMap(doc => {
    const d = doc.data();
    if (d.mode !== "live") return [];
    const invoice = publicRecord(doc.id, d, auth.uid);
    if (direction === "incoming" ? invoice.recipientUid !== auth.uid : invoice.payerUid !== auth.uid) throw new InvoiceError(409, "Invoice requires review.");
    return [{ invoice, ref: doc.ref }];
  });
  await Promise.all(records.map(({invoice,ref}) => verifySnapshot(tx,ref,invoice)));
  const cursor = snapshot.size > 25 ? page[page.length-1].id : null;
  if (cursor !== null && !/^[a-f0-9]{64}$/.test(cursor)) throw new InvoiceError(409, "Invoice list requires review.");
  return { direction, invoices: records.map(({invoice}) => invoice), nextCursor: cursor, canWrite: writesEnabled(), checkoutEnabled: false };
}
async function invoiceCandidate(tx: FirebaseFirestore.Transaction, auth: Awaited<ReturnType<typeof authenticate>>, params: URLSearchParams, role: unknown) {
  const purpose = params.get("candidate"), sourceId = params.get("sourceId");
  const requested = params.get("period");
  if (params.getAll("candidate").length !== 1 || params.getAll("sourceId").length !== 1 || Array.from(params.keys()).length !== (requested === null ? 2 : 3) ||
      (purpose !== "rent" && purpose !== "service") || !sourceId) throw new InvoiceError(400, "Invalid invoice candidate query.");
  identity({purpose,sourceId,period:purpose === "rent" ? dhakaMonth(Date.now()) : "term"});
  if (role !== (purpose === "rent" ? "landlord" : "service_provider")) throw new InvoiceError(404, "No eligible invoice candidate.");
  const source = (await tx.get(auth.db.collection(purpose === "rent" ? "rentalAgreements" : "serviceHiringRequests").doc(sourceId))).data();
  const now = Date.now();
  const historical = requested !== null && (purpose === "service" || requested !== dhakaMonth(now));
  const terms = historical
    ? await historicalTerms(tx,auth.db,identity({purpose,sourceId,period:requested}),source,now,auth.uid)
    : readTerms(purpose,sourceId,source,now);
  const empty = {candidate:null,canWrite:writesEnabled(),checkoutEnabled:false};
  if (!terms || terms.recipientUid !== auth.uid) return empty;
  const [payer, recipient, pa, ra, existing, lock, hold, receipt] = await Promise.all([
    tx.get(auth.db.collection("users").doc(terms.payerUid)), tx.get(auth.db.collection("users").doc(terms.recipientUid)),
    tx.get(auth.db.collection("accountRestrictions").doc(terms.payerUid)), tx.get(auth.db.collection("accountRestrictions").doc(terms.recipientUid)),
    tx.get(auth.db.collection("paymentInvoices").doc(productionInvoiceId(terms))),
    tx.get(auth.db.collection("paymentLocks").doc(productionInvoiceId(terms))),
    tx.get(auth.db.collection("financialHolds").doc(productionInvoiceId(terms))),
    tx.get(auth.db.collection("verifiedSettlements").doc(productionInvoiceId(terms)))
  ]);
  if (existing.exists || lock.exists || hold.exists || receipt.exists || !rolesMatch(purpose,payer.data()?.role,recipient.data()?.role) || unavailable(pa.data()) || unavailable(ra.data())) return empty;
  if (purpose === "rent" && !historical) {
    const [o,p] = await Promise.all([tx.get(auth.db.collection("rentalOccupancy").doc(source!.propertyId)),tx.get(auth.db.collection("properties").doc(source!.propertyId))]);
    if (o.data()?.agreementId !== sourceId || o.data()?.tenantId !== terms.payerUid || o.data()?.landlordId !== auth.uid || p.data()?.ownerId !== auth.uid || p.data()?.moderationBlocked === true) return empty;
  }
  const {payerUid, recipientUid, period, description, amountPaisa} = terms;
  return {candidate:{purpose,sourceId,payerUid,recipientUid,period,description,amountPaisa,id:productionInvoiceId(terms)},canWrite:writesEnabled(),checkoutEnabled:false};
}
// Numeric history IDs are fetched directly so versions 10 and 2 sort correctly.
async function versions(tx:FirebaseFirestore.Transaction,auth:Awaited<ReturnType<typeof authenticate>>,params:URLSearchParams){
  const id=params.get("versions"),raw=params.get("before");
  if(!id || !/^[a-f0-9]{64}$/.test(id) || Array.from(params.keys()).length!==(raw===null?1:2) ||
    (raw!==null && !/^[1-9][0-9]{0,14}$/.test(raw)))throw new InvoiceError(400,"Invalid invoice history query.");
  const ref=auth.db.collection("paymentInvoices").doc(id);
  const current=publicRecord(id,(await tx.get(ref)).data(),auth.uid);
  await verifySnapshot(tx,ref,current);
  const high=raw===null?current.version:Number(raw)-1;
  if(high<1 || high>current.version)throw new InvoiceError(400,"Invalid history cursor.");
  const snapshots=await Promise.all(Array.from({length:Math.min(high,12)},(_,n)=>tx.get(ref.collection("history").doc(String(high-n)))));
  const changes=snapshots.map((snapshot,n)=>{
    const h=snapshot.data(), row=publicRecord(id,h,auth.uid);
    const payer=h?.action==="confirm" || h?.action==="decline";
    if(!h || row.version!==high-n || row.recipientUid!==current.recipientUid || row.payerUid!==current.payerUid ||
       row.sourceStartAtMs!==current.sourceStartAtMs || row.createdAtMs!==current.createdAtMs ||
       !["confirm","decline","issue","withdraw","void","reissue"].includes(h.action) ||
       h.actorUid!==(payer?current.payerUid:current.recipientUid))throw new InvoiceError(409,"Inconsistent version history.");
    return {action:h.action,version:row.version,revision:row.revision,amountPaisa:row.amountPaisa,at:row.updatedAtMs};
  });
  return {id,changes,before:high>12?high-11:null,checkoutEnabled:false};
}

export async function GET(request: Request) {
  try {
    const auth = await authenticate(request);
    const params = new URL(request.url).searchParams;
    if (params.has("versions")) return reply(await auth.db.runTransaction(async tx=>{
      await checkActor(tx,auth);
      return versions(tx,auth,params);
    },{readOnly:true}));
    if (params.has("list") || params.has("candidate")) {
      return reply(await auth.db.runTransaction(async tx => {
        const role = await checkActor(tx,auth);
        return params.has("list") ? listInvoices(tx,auth,params) : invoiceCandidate(tx,auth,params,role);
      },{readOnly:true}));
    }
    if (params.has("purpose") || params.has("sourceId") || params.has("fromMonth") || params.has("toMonth")) {
      const range = historicalRange(params);
      return reply(await auth.db.runTransaction(async tx => {
        await checkActor(tx, auth);
        return readRentHistory(tx, auth, range);
      },{readOnly:true}));
    }
    const ids = params.getAll("invoiceId");
    if (Array.from(params.keys()).some(k => k !== "invoiceId") || ids.length > 1 || (ids.length && !/^[a-f0-9]{64}$/.test(ids[0]))) throw new InvoiceError(400, "Invalid query.");
    return reply(await auth.db.runTransaction(async tx => {
      await checkActor(tx, auth);
      if (!ids.length) return { canWrite: writesEnabled(), checkoutEnabled: false };
      const ref = auth.db.collection("paymentInvoices").doc(ids[0]);
      const snap = await tx.get(ref);
      const invoice = publicRecord(ids[0],snap.data(),auth.uid);
      await verifySnapshot(tx,ref,invoice);
      return { invoice, checkoutEnabled: false };
    },{readOnly:true}));
  } catch (error) { return fail(error); }
}
export async function POST(request: Request) {
  try {
    const auth = await authenticate(request);
    if (new URL(request.url).search) throw new InvoiceError(400, "Unexpected query parameters.");
    if (!writesEnabled()) throw new InvoiceError(503, "Production invoice operations are disabled.");
    const body = await readSecureJson(request, 4000);
    const action = body.action;
    const issue = action === "issue";
    if (!issue && action !== "void" && action !== "confirm" && action !== "decline" && action !== "withdraw" && action !== "reissue") throw new InvoiceError(400, "Invalid invoice action.");
    const keys = issue ? ["action", "purpose", "sourceId", "period", "amountPaisa", "consent"] : ["action", "invoiceId", "expectedVersion", "amountPaisa", "consent"];
    if (Object.keys(body).length !== keys.length || keys.some(k => !Object.prototype.hasOwnProperty.call(body, k)) || body.consent !== true || !validPaymentAmount(body.amountPaisa)) throw new InvoiceError(400, "Invalid invoice fields.");
    const amount = body.amountPaisa;
    const id = issue ? productionInvoiceId(identity(body)) : body.invoiceId;
    if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id) || (!issue && (!Number.isSafeInteger(body.expectedVersion) || Number(body.expectedVersion) < 1))) throw new InvoiceError(400, "Invalid invoice reference or version.");
    const { db, uid } = auth;
    const ref = db.collection("paymentInvoices").doc(id);
    const invoice = await db.runTransaction(async tx => {
      const role = await checkActor(tx, auth);
      const snapshot = await tx.get(ref);
      const now = Date.now();
      if (issue && snapshot.exists) throw new InvoiceError(409, "An invoice already exists for this billing period.");
      const old = issue ? null : publicRecord(id, snapshot.data(), uid);
      const key = issue ? identity(body) : identity(old!);
      if (old) {
        const h = await verifySnapshot(tx,ref,old);
        if (h.evidenceDigest !== snapshot.data()?.evidenceDigest) throw new InvoiceError(409, "Evidence mismatch.");
      }
      // A reserved or uncertain transaction also blocks cancellation.
      const [lock,receipt,hold,refund,support] = await Promise.all([
        tx.get(db.collection("paymentLocks").doc(id)),
        tx.get(db.collection("verifiedSettlements").doc(id)),
        tx.get(db.collection("financialHolds").doc(id)),
        tx.get(db.collection("verifiedRefunds").doc(id)),
        tx.get(db.collection("financialCases").doc(id))
      ]);
      if (lock.exists || receipt.exists || hold.exists || refund.exists ||
        (support.exists && !["resolved","rejected"].includes(support.data()?.status)) || snapshot.data()?.paymentState != null || snapshot.data()?.settlementId != null || snapshot.data()?.refundId != null)
        throw new InvoiceError(409, "Payment review required before changing this invoice.");
      const recipientAction = issue || action === "void" || action === "withdraw" || action === "reissue";
      if (old && uid !== (recipientAction ? old.recipientUid : old.payerUid)) throw new InvoiceError(404, "Invoice not found.");
      // Closing a proposal remains possible when the original agreement has expired.
      let terms: Terms | null = null;
      let start = old?.sourceStartAtMs ?? 0;
      if (issue || action === "confirm" || action === "reissue") {
        const source = (await tx.get(db.collection(key.purpose === "rent" ? "rentalAgreements" : "serviceHiringRequests").doc(key.sourceId))).data();
        terms = readTerms(key.purpose, key.sourceId, source, now);
        if (!terms || terms.period !== key.period || snapshot.data()?.evidenceDigest) {
          terms = await historicalTerms(tx,db,key,source,now,uid);
        }
        if (!terms || terms.period !== key.period || uid !== (recipientAction ? terms.recipientUid : terms.payerUid) || (terms.amountPaisa !== null && amount !== terms.amountPaisa)) throw new InvoiceError(409, "Agreement or invoice amount is no longer eligible.");
        start = key.purpose === "rent" ? source?.activatedAt : source?.startAt;
        if (!validTime(start) || (old && (old.sourceStartAtMs !== start || old.payerUid !== terms.payerUid || old.recipientUid !== terms.recipientUid))) throw new InvoiceError(409, "Agreement revision requires review.");
        if (key.purpose === "rent" && !terms.evidenceDigest) {
          const [o, p] = await Promise.all([
            tx.get(db.collection("rentalOccupancy").doc(source!.propertyId)),
            tx.get(db.collection("properties").doc(source!.propertyId))
          ]);
          if (o.data()?.agreementId !== key.sourceId || o.data()?.tenantId !== terms.payerUid || o.data()?.landlordId !== terms.recipientUid || p.data()?.ownerId !== terms.recipientUid || p.data()?.moderationBlocked === true) throw new InvoiceError(409, "Tenancy occupancy cannot be verified.");
        }
      }
      if (old && action==="confirm" && snapshot.data()?.evidenceDigest && snapshot.data()?.evidenceDigest!==terms?.evidenceDigest)
        throw new InvoiceError(409,"Outstanding evidence changed. Request a new proposal.");
      const payer = terms?.payerUid ?? old!.payerUid;
      const recipient = terms?.recipientUid ?? old!.recipientUid;
      const [p, r, pa, ra] = await Promise.all([
        tx.get(db.collection("users").doc(payer)), tx.get(db.collection("users").doc(recipient)),
        tx.get(db.collection("accountRestrictions").doc(payer)), tx.get(db.collection("accountRestrictions").doc(recipient))
      ]);
      if (!rolesMatch(key.purpose, p.data()?.role, r.data()?.role) || role !== (recipientAction ? r.data()?.role : p.data()?.role) || unavailable(pa.data()) || unavailable(ra.data())) throw new InvoiceError(403, "A payment participant is unavailable.");
      let state: InvoiceState;
      if (issue) state = { payerUid: payer, recipientUid: recipient, amountPaisa: amount, status: "proposed", revision: 1, version: 1 };
      else {
        try {
          state = transitionProductionInvoice({ payerUid: old!.payerUid, recipientUid: old!.recipientUid, amountPaisa: old!.amountPaisa, status: old!.status, version: old!.version, revision: old!.revision }, uid, action as InvoiceAction, Number(body.expectedVersion), amount);
        } catch { throw new InvoiceError(409, "Invoice changed or action not permitted."); }
      }
      const evidenceDigest = terms?.evidenceDigest ?? snapshot.data()?.evidenceDigest;
      const next = { ...(evidenceDigest ? {evidenceDigest} : {}), schemaVersion: 2, ...key, ...state, sourceStartAtMs: start, description: terms?.description ?? old!.description,
        mode: "live", currency: "BDT", createdAtMs: old?.createdAtMs ?? now, updatedAtMs: now };
      // Both writes are atomic; history is append-only (create, not set).
      if (issue) tx.create(ref, next); else tx.update(ref, next);
      tx.create(ref.collection("history").doc(String(state.version)), { ...next, action, actorUid: uid });
      return publicRecord(id, next, uid);
    },{maxAttempts:5});
    return reply({ invoice, checkoutEnabled: false }, issue ? 201 : 200);
  } catch (error) { return fail(error); }
}
