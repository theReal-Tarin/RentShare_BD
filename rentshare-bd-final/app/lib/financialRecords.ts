import "server-only";
import {createHash, randomUUID} from "node:crypto";
import type {DocumentData as Data, Firestore, Transaction} from "firebase-admin/firestore";
import {check, validId, validRevision, validUser} from "./financeAccess";
import {productionInvoiceId, type InvoiceIdentity} from "./productionInvoicePolicy";
import {isGatewayReference, validPaymentAmount} from "./paymentDomain";
import {reservePaymentBinding, type PaymentAttempt} from "./productionPaymentProtocol";

export const hash = (...parts:string[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
export const ledger = (db:Firestore, uid:string) => db.collection("paymentLedgers").doc(uid).collection("verifiedEntries");
export const audit = (db:Firestore, tx:Transaction, event:Data) =>
  tx.create(db.collection("paymentAuditLogs").doc(randomUUID()),{...event,mode:"live",createdAtMs:Date.now()});
export const get = async (db:Firestore,tx:Transaction,name:string,id:string) =>
  (await tx.get(db.collection(name).doc(id))).data();

export const bindingKeys = ["invoiceId","invoiceVersion","amountPaisa","currency","method","payerUid",
  "recipientUid","merchantRevision","merchantReference","attemptId"] as const;
export function same(a:Data,b:Data,keys:readonly string[]){
  return keys.every(k=>a[k]!==undefined && a[k]===b[k]);
}
export async function invoice(db:Firestore,tx:Transaction,id:string, participantUid?:string) {
  check(validId(id),400);
  const d=await get(db,tx,"paymentInvoices",id);
  check(d && (!participantUid || d.payerUid===participantUid || d.recipientUid===participantUid) && d.mode==="live" && d.schemaVersion===2 && validUser(d.payerUid) && validUser(d.recipientUid) &&
    d.payerUid!==d.recipientUid && validPaymentAmount(d.amountPaisa) && d.currency==="BDT" &&
    Number.isSafeInteger(d.version) && d.version>=1 && Number.isSafeInteger(d.revision) && d.revision>=1 &&
    d.version>=d.revision && typeof d.description==="string" && d.description.length<=250 &&
    productionInvoiceId(d as InvoiceIdentity)===id,404,"Invoice unavailable.");
  const h=(await tx.get(db.collection("paymentInvoices").doc(id).collection("history").doc(String(d.version)))).data();
  check(h && same(d,h,["purpose","period","sourceId","sourceStartAtMs","amountPaisa","currency","version","revision",
    "payerUid","recipientUid","status","mode","description","createdAtMs","updatedAtMs","schemaVersion"]) &&
    h.evidenceDigest===d.evidenceDigest);
  if(d.status==="confirmed") check(h.action==="confirm" && h.actorUid===d.payerUid);
  return d;
}
export function validateAttempt(a:Data|undefined, id:string, i:Data, invoiceId:string): asserts a is Data & PaymentAttempt {
  check(a && a.mode==="live" && a.schemaVersion===1 && a.attemptId===id && a.invoiceId===invoiceId &&
    i.status==="confirmed" && a.invoiceVersion===i.version && same(i,a,["payerUid","recipientUid","amountPaisa","currency"]));
  reservePaymentBinding(a as PaymentAttempt);
}
export function validateProof(p:Data|undefined,digest:string,a:Data,kind:"payment"|"refund"): asserts p is Data {
  check(p && validId(digest) && p.digest===digest && p.schemaVersion===1 && p.source==="independent_provider_query" &&
    p.mode==="live" && p.kind===kind && same(p,a,bindingKeys) && isGatewayReference(p.providerPaymentId) &&
    p.providerPaymentId===a.providerPaymentId && Number.isSafeInteger(p.checkedAtMs) &&
    Number.isSafeInteger(a.createdAtMs) && a.createdAtMs>0 &&
    p.checkedAtMs>=a.createdAtMs && p.checkedAtMs<=Date.now());
}
export function postPair(db:Firestore,tx:Transaction,receipt:Data,refund=false){
  for(const payer of [true,false]){
    const ownerUid=payer?receipt.payerUid:receipt.recipientUid;
    tx.create(ledger(db,ownerUid).doc(receipt.entryId),{...receipt,ownerUid,
      direction:payer===refund?"incoming":"outgoing"});
  }
}
// A single ledger document is never sufficient to render a receipt.
export async function verifiedReceipt(db:Firestore,tx:Transaction,id:string,refund=false){
  const s=await get(db,tx,refund?"verifiedRefunds":"verifiedSettlements",id);
  check(s && s.invoiceId===id && validId(s.entryId) && validRevision(s.attemptId) && validId(s.digest) &&
    s.mode==="live" && s.schemaVersion===1 && isGatewayReference(s.reference) && isGatewayReference(s.providerPaymentId) &&
    s.kind===(refund?"refund":"payment") && s.entryId===hash("bkash",s.kind,s.reference) &&
    validUser(s.payerUid) && validUser(s.recipientUid) && Number.isSafeInteger(s.recordedAtMs) && s.recordedAtMs>0);
  const [i,a,p,left,right,claim,original,used,checkout,history,review]=await Promise.all([
    invoice(db,tx,id),get(db,tx,"liveAttempts",s.attemptId),get(db,tx,"providerChecks",s.digest),
    tx.get(ledger(db,s.payerUid).doc(s.entryId)),tx.get(ledger(db,s.recipientUid).doc(s.entryId)),
    get(db,tx,"financialReferences",s.entryId),
    refund?get(db,tx,"verifiedSettlements",id):undefined,
    get(db,tx,"consumedChecks",s.digest),get(db,tx,"financialReferences",hash("bkash","checkout",s.providerPaymentId)),
    tx.get(db.collection("paymentInvoices").doc(id).collection("financialHistory").doc(s.entryId)),
    refund?get(db,tx,"financialCases",id):undefined
  ]);
  validateAttempt(a,s.attemptId,i,id);
  validateProof(p,s.digest,a,s.kind);
  const event=history.data();
  check(event && event.action===(refund?"refunded":"settled") &&
    same(event,s,["invoiceVersion","attemptId","recordedAtMs","digest"]) &&
    s.providerTransactionId===a.providerTransactionId && a.dispatch==="finished" &&
    s.state==="settlement_candidate");
  check(used?.attemptId===s.attemptId && used?.kind===s.kind && used?.outcome===(refund?"refunded":"settlement_candidate") &&
    checkout?.attemptId===s.attemptId && s.recordedAtMs>=p.checkedAtMs && s.recordedAtMs<=Date.now() &&
    a.state==="settlement_candidate" && a.settled===true && same(s,a,bindingKeys) &&
    i.settlementId===a.entryId && i.paymentState===(refund?"refunded":(i.refundId?"refunded":"paid")) &&
    s.providerPaymentId===p.providerPaymentId && p.outcome==="completed" &&
    p.providerTransactionId===a.providerTransactionId && claim?.invoiceId===id && claim.digest===s.digest);
  if(refund) check(review && review.mode==="live" && review.status==="refunded" && review.kind==="refund" &&
    review.invoiceId===id && review.entryId===i.settlementId && review.actorUid===s.payerUid &&
    validRevision(review.requestId) && p.requestId===review.requestId && validUser(review.reviewerUid) &&
    ![s.payerUid,s.recipientUid].includes(review.reviewerUid) && review.updatedAtMs===s.recordedAtMs &&
    same(review,s,["payerUid","recipientUid","invoiceVersion"]) &&
    original && original.entryId===i.settlementId && same(original,s,bindingKeys) &&
    Number.isSafeInteger(review.approvedAtMs) && review.approvedAtMs>=original.recordedAtMs &&
    review.approvedAtMs<=p.checkedAtMs &&
    original.reference===a.providerTransactionId && p.refundReference===s.reference && i.refundId===s.entryId);
  else check(a.lastCheckMs===p.checkedAtMs && i.settlementId===s.entryId && s.reference===p.providerTransactionId);
  for(const [snapshot,payer] of [[left,true],[right,false]] as const){
    const e=snapshot.data();
    check(e && e.ownerUid===(payer?s.payerUid:s.recipientUid) && e.direction===(payer===refund?"incoming":"outgoing") &&
      same(e,s,[...bindingKeys,"schemaVersion","providerTransactionId","state","entryId","recordedAtMs","mode","kind","reference","digest","providerPaymentId"]));
  }
  return {id:s.entryId as string, invoiceId:id, kind:s.kind as "refund"|"payment", amountPaisa:s.amountPaisa as number,
    reference:s.reference as string, recordedAtMs:s.recordedAtMs as number, purpose:i.purpose as "rent"|"service",
    description:i.description as string, payerUid:s.payerUid as string, recipientUid:s.recipientUid as string};
}
