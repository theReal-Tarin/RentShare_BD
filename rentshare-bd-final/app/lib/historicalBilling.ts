import "server-only";
import { productionInvoiceId, type InvoiceIdentity } from "./productionInvoicePolicy";
import { validPaymentAmount } from "./paymentDomain";
import { getServiceDefinition, isServiceType, isOfficialUtility } from "./serviceCatalog";

type Data = FirebaseFirestore.DocumentData;
const uid = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(s);
const validTime = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;

// Only full contractual periods can be proposed. No inferred arrears, proration,
// backfill from mutable listing prices or client-supplied balance is allowed.
export async function historicalTerms(
  tx: FirebaseFirestore.Transaction, db: FirebaseFirestore.Firestore, key: InvoiceIdentity,
  source: Data | undefined, now: number, actor: string
) {
  if (process.env.PAYMENT_REVIEWED_ARREARS_ENABLED !== "true" || !source) return null;
  const rent = key.purpose === "rent";
  const payer = rent ? source.tenantId : source.hirerId;
  const owner = rent ? source.landlordId : source.providerId;
  if (!uid(payer) || !uid(owner) || payer === owner || (actor !== payer && actor !== owner)) return null;
  const sourceRef = db.collection(rent ? "rentalAgreements" : "serviceHiringRequests").doc(key.sourceId);
  const id = productionInvoiceId(key);
  const [contract, review, hold, settlement] = await Promise.all([
    tx.get(sourceRef.collection("billingTerms").doc("accepted")),
    tx.get(db.collection("reviewedObligations").doc(id)),
    tx.get(db.collection("financialHolds").doc(id)),
    tx.get(db.collection("verifiedSettlements").doc(id))
  ]);
  const t = contract.data(), r = review.data();
  if (!t || !r || hold.exists || settlement.exists || t.schemaVersion !== 1 ||
      t.payerUid !== payer || t.recipientUid !== owner || t.sourceId !== key.sourceId ||
      t.purpose !== key.purpose || t.currency !== "BDT" || !validTime(t.startAtMs) ||
      !validPaymentAmount(t.amountPaisa)) return null;
  let end: number;
  if (rent) {
    const [y,m] = key.period.split("-").map(Number);
    const start = Date.UTC(y,m-1,1) - 21600000;
    end = Date.UTC(y,m,1) - 21600000;
    if (y < 2000 || t.startAtMs > start || source.activatedAt !== t.startAtMs ||
        t.propertyId !== source.propertyId || key.sourceId !== t.propertyId + "_" + payer ||
        t.occupancyConfirmed !== true || (source.status !== "active" && source.status !== "ended") ||
        (source.status === "ended" && (!validTime(source.endedAt) || source.endedAt < end)) ||
        (source.status === "active" && source.endedAt != null)) return null;
  } else {
    end = t.endAtMs;
    if (key.period !== "term" || !validTime(end) || end <= t.startAtMs ||
        source.startAt !== t.startAtMs || source.endAt !== end ||
        !["active","expired"].includes(source.status) || !isServiceType(t.serviceType) ||
        isOfficialUtility(t.serviceType) || t.serviceType !== source.serviceType ||
        !["monthly_hire","subscription"].includes(getServiceDefinition(t.serviceType).mode)) return null;
  }
  // Evidence is imported only by a separate, trusted review process. The app
  // cannot mint it. A participant assertion or an empty invoice query is insufficient.
  if (end > now || r.schemaVersion !== 1 || r.invoiceId !== id || r.mode !== "live" ||
      r.status !== "verified_outstanding" || r.currency !== "BDT" ||
      r.payerUid !== payer || r.recipientUid !== owner || r.amountPaisa !== t.amountPaisa ||
      r.sourceStartAtMs !== t.startAtMs || r.periodEndAtMs !== end ||
      r.offPlatformReconciled !== true || r.disputed !== false || r.externalPaymentsPaisa !== 0 ||
      !validTime(r.payerAcknowledgedAtMs) || r.payerAcknowledgedAtMs < end ||
      !validTime(r.reviewedAtMs) || r.reviewedAtMs < r.payerAcknowledgedAtMs || r.reviewedAtMs > now ||
      !validTime(r.expiresAtMs) || r.expiresAtMs <= now || r.expiresAtMs - r.reviewedAtMs > 86400000 ||
      !uid(r.reviewerUid) || [payer,owner].includes(r.reviewerUid) ||
      !(process.env.ADMIN_ALLOWED_UIDS ?? "").split(",").map(s=>s.trim()).includes(r.reviewerUid) ||
      typeof r.evidenceDigest !== "string" || !/^[a-f0-9]{64}$/.test(r.evidenceDigest)) return null;
  // Only an independently signed import can supply the immutable intake stamp.
  // An old review without that record cannot authorize a new charge.
  const [stampSnapshot, access] = await Promise.all([
    tx.get(db.collection("reviewedObligations").doc(id).collection("intake").doc(r.evidenceDigest)),
    tx.get(db.collection("accountRestrictions").doc(r.reviewerUid))
  ]);
  const stamp = stampSnapshot.data();
  if (!stamp || stamp.invoiceId !== id || stamp.digest !== r.evidenceDigest ||
      stamp.reviewerUid !== r.reviewerUid || stamp.reviewedAtMs !== r.reviewedAtMs ||
      !Array.isArray(stamp.signers) || stamp.signers.length !== 2 || stamp.signers[0] === stamp.signers[1] ||
      !stamp.signers.every((key: unknown) => typeof key === "string" && /^[a-f0-9]{64}$/.test(key)) ||
      !stamp.record || Object.keys(stamp.record).length !== Object.keys(r).length ||
      !Object.keys(r).every(key => stamp.record[key] === r[key])) return null;
  const restriction = access.data();
  if (restriction && (restriction.disabled !== false || !Number.isSafeInteger(restriction.minAuthTime) ||
      restriction.minAuthTime * 1000 >= r.reviewedAtMs)) return null;
  return {...key, payerUid:payer, recipientUid:owner, amountPaisa:t.amountPaisa as number,
    description:rent ? "Reviewed rent for " + key.period : "Reviewed service term",
    evidenceDigest:r.evidenceDigest as string};
}
