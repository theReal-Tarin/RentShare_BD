import "server-only";
import {randomUUID} from "node:crypto";
import type {Firestore,Transaction,DocumentData as Data} from "firebase-admin/firestore";
import {requireProviderWorker} from "./providerGate";
import {check,authorize,validId,validRevision,isAdmin,type Session} from "./financeAccess";
import {methodRef,ownership} from "./merchantControl";
import {historicalTerms} from "./historicalBilling";
import {reservePaymentBinding,recordCreation,evaluateProviderObservation,type ProviderObservation} from "./productionPaymentProtocol";
import {audit,hash,invoice,get,postPair,same,validateAttempt,validateProof,verifiedReceipt} from "./financialRecords";
import {isGatewayReference} from "./paymentDomain";
import {getServiceDefinition,isServiceType,isOfficialUtility} from "./serviceCatalog";

// Re-read account restrictions inside the same transaction as the action.
async function requireReviewer(db:Firestore,tx:Transaction,uid:string,approvedAtMs:number){
  check(isAdmin(uid) && Number.isSafeInteger(approvedAtMs) && approvedAtMs>0 && approvedAtMs<=Date.now());
  const restriction=await get(db,tx,"accountRestrictions",uid);
  check(!restriction || (restriction.disabled===false && Number.isSafeInteger(restriction.minAuthTime) &&
    restriction.minAuthTime>=0 && restriction.minAuthTime*1000<approvedAtMs));
}

// Worker only. No network calls or externally visible effects in retryable transactions.
async function approved(db:Firestore,tx:Transaction,owner:string,revision?:string){
  const m=methodRef(db,owner);
  const current=(await tx.get(m.collection("liveConfig").doc("current"))).data();
  check(current && current.schemaVersion===2 && current.method==="bkash" && current.mode==="live" &&
    current.ownerUid===owner && validRevision(current.revision) && (!revision || revision===current.revision) &&
    current.status==="active" && current.enabled===true);
  const rev=current.revision;
  const [review,stop,revoked,credential,digest]=await Promise.all([
    tx.get(m.collection("reviewDecisions").doc(rev)), tx.get(m.collection("controls").doc("suspension")),
    tx.get(m.collection("revocations").doc(rev)),
    tx.get(db.collection("paymentCredentials").doc(owner).collection("methods").doc("bkash").collection("liveRevisions").doc(rev)),
    ownership(tx,db,owner,rev,current.merchantReference,Date.now())
  ]);
  const decision=review.data(), c=credential.data();
  check(!stop.exists && !revoked.exists && decision && decision.action==="approve_review" &&
    decision.digest===digest && decision.actorUid!==owner && isAdmin(decision.actorUid) &&
    same(current,decision,["ownerUid","method","mode","merchantReference","revision"]) &&
    c && c.schemaVersion===2 && c.encrypted?.version===2 &&
    same(current,c,["ownerUid","method","mode","merchantReference","revision"]));
  await requireReviewer(db,tx,decision.actorUid,decision.createdAtMs);
  return current;
}

async function collectible(db:Firestore,tx:Transaction,id:string,i:Data,s:Session,revision?:string) {
  const payerRole=await authorize(tx,db,s,false,true);
  check(i.payerUid===s.uid && i.status==="confirmed" && !i.paymentState && !i.settlementId,403);
  const rent=i.purpose==="rent", now=Date.now();
  const [merchant,profile,access,hold,paid,source,refund,review]=await Promise.all([
    approved(db,tx,i.recipientUid,revision),get(db,tx,"users",i.recipientUid),
    get(db,tx,"accountRestrictions",i.recipientUid),get(db,tx,"financialHolds",id),
    get(db,tx,"verifiedSettlements",id),get(db,tx,rent?"rentalAgreements":"serviceHiringRequests",i.sourceId),
    get(db,tx,"verifiedRefunds",id),get(db,tx,"financialCases",id)
  ]);
  check(Number.isSafeInteger(i.sourceStartAtMs) && i.sourceStartAtMs>0 && i.sourceStartAtMs<=now &&
    !hold && !paid && !refund && !i.refundId && (!review ||
    (review.mode==="live" && review.invoiceId===id && ["resolved","rejected"].includes(review.status))) && source && (!access || (access.disabled===false && Number.isSafeInteger(access.minAuthTime) && access.minAuthTime>=0)) &&
    (rent ? payerRole==="tenant" && profile?.role==="landlord" : ["tenant","landlord"].includes(payerRole) && profile?.role==="service_provider"));
  if(i.evidenceDigest) {
    const terms=await historicalTerms(tx,db,{purpose:i.purpose,sourceId:i.sourceId,period:i.period},source,now,s.uid);
    check(terms && same(terms,i,["amountPaisa","payerUid","recipientUid","evidenceDigest"]) &&
      i.sourceStartAtMs===(rent?source.activatedAt:source.startAt));
  }else if(rent){
    check(typeof source.propertyId==="string" && /^[A-Za-z0-9]{20}$/.test(source.propertyId) &&
      i.sourceId===source.propertyId+"_"+s.uid && source.endedAt==null);
    const occupancy=await get(db,tx,"rentalOccupancy",source.propertyId);
    const property=await get(db,tx,"properties",source.propertyId);
    check(source.status==="active" && !source.endRequestId && source.activatedAt===i.sourceStartAtMs &&
      source.monthlyRentPaisa===i.amountPaisa && source.currency==="BDT" && source.tenantId===s.uid &&
      source.landlordId===i.recipientUid && occupancy && occupancy.agreementId===i.sourceId && occupancy.tenantId===s.uid &&
      occupancy.landlordId===i.recipientUid && property?.ownerId===i.recipientUid && property?.moderationBlocked!==true &&
      i.period===new Date(now+21600000).toISOString().slice(0,7));
  }else{
    check(source.hirerId===s.uid && source.providerId===i.recipientUid && source.startAt===i.sourceStartAtMs &&
      isServiceType(source.serviceType) && !isOfficialUtility(source.serviceType));
    const mode=getServiceDefinition(source.serviceType).mode;
    const price=source.priceAmount??source.monthlyCharge;
    check(mode===(source.serviceMode??"monthly_hire") && (i.period==="job"
      ? mode==="service_request" && source.status==="completed" && Number.isSafeInteger(source.completedAt) &&
        source.completedAt>=source.startAt && source.completedAt<=now
      : ["monthly_hire","subscription"].includes(mode) && source.status==="active" &&
        Number.isSafeInteger(source.endAt) && source.endAt>now && typeof price==="number" && price*100===i.amountPaisa));
  }
  return merchant;
}

export async function reserve(db:Firestore,s:Session,invoiceId:string,version:number,key:string){
  requireProviderWorker();
  check(validRevision(key) && validId(invoiceId),400);
  const attemptId=randomUUID();
  const request=db.collection("paymentRequests").doc(hash(s.uid,key));
  return db.runTransaction(async tx=>{
    const i=await invoice(db,tx,invoiceId);
    const [prior,lock]=await Promise.all([tx.get(request),tx.get(db.collection("paymentLocks").doc(invoiceId))]);
    if(prior.exists){
      await authorize(tx,db,s);
      const d=prior.data()!;
      check(d.invoiceId===invoiceId && d.invoiceVersion===version && d.payerUid===s.uid && validRevision(d.attemptId));
      // A request pointer alone cannot authenticate an idempotent replay.
      const attempt=await get(db,tx,"liveAttempts",d.attemptId);
      validateAttempt(attempt,d.attemptId,i,invoiceId);
      check(attempt.payerUid===s.uid && attempt.invoiceVersion===version);
      return d.attemptId;
    }
    check(!lock.exists && i.version===version);
    const m=await collectible(db,tx,invoiceId,i,s);
    const a=reservePaymentBinding({invoiceId,invoiceVersion:version,payerUid:s.uid,recipientUid:i.recipientUid,
      merchantRevision:m.revision,merchantReference:m.merchantReference,amountPaisa:i.amountPaisa,currency:"BDT",method:"bkash",attemptId});
    const now=Date.now();
    tx.create(request,{attemptId,invoiceId,invoiceVersion:version,payerUid:s.uid});
    tx.create(db.collection("paymentLocks").doc(invoiceId),{attemptId,invoiceVersion:version});
    tx.create(db.collection("liveAttempts").doc(attemptId),{...a,mode:"live",schemaVersion:1,createdAtMs:now,updatedAtMs:now,dispatch:"ready"});
    audit(db,tx,{action:"reserve",invoiceId,attemptId,actorUid:s.uid});
    return attemptId;
  },{maxAttempts:5});
}

async function locked(db:Firestore,tx:Transaction,id:string) {
  check(validRevision(id),400);
  const ref=db.collection("liveAttempts").doc(id), a=(await tx.get(ref)).data();
  check(a && validId(a.invoiceId));
  const i=await invoice(db,tx,a.invoiceId);
  validateAttempt(a,id,i,a.invoiceId);
  const lock=await get(db,tx,"paymentLocks",a.invoiceId);
  check(lock?.attemptId===id && lock.invoiceVersion===i.version && !a.settled && a.entryId==null &&
    a.providerTransactionId===null && i.paymentState==null && i.settlementId==null && i.refundId==null &&
    Number.isSafeInteger(a.createdAtMs) && a.createdAtMs>0 && Number.isSafeInteger(a.updatedAtMs) &&
    a.updatedAtMs>=a.createdAtMs && a.updatedAtMs<=Date.now());
  if(a.dispatch==="ready" || a.dispatch==="claimed"){
    check(a.state==="reserved" && a.providerPaymentId===null && a.lastCheckMs==null && !a.reconcileRequested);
  }else{
    check(a.dispatch==="finished" && (a.state==="redirect_ready" || a.state==="uncertain") &&
      (a.providerPaymentId===null ? a.state==="uncertain" : isGatewayReference(a.providerPaymentId)));
    // An existing checkout must still belong to this attempt. Check before
    // consuming proof, accepting a callback or releasing any invoice lock.
    if(a.providerPaymentId!==null){
      const claim=await get(db,tx,"financialReferences",hash("bkash","checkout",a.providerPaymentId));
      check(claim?.attemptId===id);
    }
  }
  return {ref,a,i};
}
// Must commit before creating a checkout. An interrupted claim is never re-sent.
export async function claimDispatch(db:Firestore,s:Session,id:string){
  requireProviderWorker();
  return db.runTransaction(async tx=>{
    const {ref,a,i}=await locked(db,tx,id);
    const now=Date.now();
    check(a.dispatch==="ready" && a.state==="reserved" && Number.isSafeInteger(a.createdAtMs) &&
      a.createdAtMs<=now && now-a.createdAtMs<300000 && a.updatedAtMs===a.createdAtMs &&
      a.providerPaymentId===null && a.providerTransactionId===null && !a.reconcileRequested && a.lastCheckMs==null);
    const m=await collectible(db,tx,a.invoiceId,i,s,a.merchantRevision);
    check(m.merchantReference===a.merchantReference);
    tx.update(ref,{dispatch:"claimed",updatedAtMs:Date.now()});
    audit(db,tx,{action:"dispatch",attemptId:id,invoiceId:a.invoiceId});
    return reservePaymentBinding(a);
  },{maxAttempts:5});
}
export async function finishCreation(db:Firestore,id:string,outcome:Parameters<typeof recordCreation>[1]){
  requireProviderWorker();
  return db.runTransaction(async tx=>{
    const {ref,a}=await locked(db,tx,id);
    check(a.dispatch==="claimed");
    const next=recordCreation(a,outcome);
    if(next.providerPaymentId) tx.create(db.collection("financialReferences").doc(hash("bkash","checkout",next.providerPaymentId)),{attemptId:id});
    tx.update(ref,{state:next.state,providerPaymentId:next.providerPaymentId,dispatch:"finished",updatedAtMs:Date.now()});
    audit(db,tx,{action:next.state,attemptId:id,invoiceId:a.invoiceId});
  },{maxAttempts:5});
}
// A callback can only request verification. The future authenticated adapter must
// validate authenticity and stable event identity before projecting this signal.
export async function callbackHint(db:Firestore,id:string,digest:string){
  requireProviderWorker();
  check(validId(digest),400);
  return db.runTransaction(async tx=>{
    const {ref,a}=await locked(db,tx,id);
    const hint=await get(db,tx,"authenticatedCallbacks",digest);
    check(hint && hint.digest===digest && hint.mode==="live" && hint.method==="bkash" && hint.attemptId===id &&
      a.providerPaymentId && hint.providerPaymentId===a.providerPaymentId && hint.merchantRevision===a.merchantRevision);
    tx.create(db.collection("consumedCallbacks").doc(digest),{attemptId:id,receivedAtMs:Date.now()});
    tx.update(ref,{reconcileRequested:true});
    audit(db,tx,{action:"callback_hint",attemptId:id,invoiceId:a.invoiceId});
  },{maxAttempts:5});
}

export async function reconcile(db:Firestore,id:string,digest:string){
  requireProviderWorker();
  check(validRevision(id) && validId(digest),400);
  return db.runTransaction(async tx=>{
    const used=await get(db,tx,"consumedChecks",digest);
    if(used){
      check(used.attemptId===id && used.kind==="payment" &&
        ["settlement_candidate","terminal_unpaid","uncertain"].includes(used.outcome));
      const attempt=await get(db,tx,"liveAttempts",id);
      const proof=await get(db,tx,"providerChecks",digest);
      check(attempt && validId(attempt.invoiceId) && attempt.mode==="live" && attempt.attemptId===id &&
        attempt.dispatch==="finished" && attempt.schemaVersion===1 && isGatewayReference(attempt.providerPaymentId));
      reservePaymentBinding(attempt as Parameters<typeof reservePaymentBinding>[0]);
      validateProof(proof,digest,attempt,"payment");
      const claim=await get(db,tx,"financialReferences",hash("bkash","checkout",attempt.providerPaymentId));
      check(claim?.attemptId===id && Number.isSafeInteger(attempt.lastCheckMs) && proof.checkedAtMs<=attempt.lastCheckMs);
      if(used.outcome==="settlement_candidate"){
        const settlement=await get(db,tx,"verifiedSettlements",attempt.invoiceId);
        check(settlement?.digest===digest && settlement.attemptId===id && proof.outcome==="completed");
        const receipt=await verifiedReceipt(db,tx,attempt.invoiceId);
        check(receipt.reference===proof.providerTransactionId && receipt.id===attempt.entryId);
      }else{
        check(proof.providerTransactionId===undefined);
        check(used.outcome==="uncertain"?proof.outcome==="unknown":
          proof.outcome==="terminal_unpaid" && attempt.state==="terminal_unpaid" &&
          attempt.providerTransactionId===null && attempt.lastCheckMs===proof.checkedAtMs);
      }
      return used.outcome as string;
    }
    const {a,i,ref}=await locked(db,tx,id);
    const p=await get(db,tx,"providerChecks",digest);
    check(a.dispatch!=="ready" && p && p.checkedAtMs>=a.updatedAtMs && p.checkedAtMs>(a.lastCheckMs??0));
    // Unknown creation can only be recovered via a provider-confirmed lookup
    // by the same unique request identity, never a callback or guessed reference.
    const recovered=!a.providerPaymentId;
    if(recovered) check(p.lookupByAttempt===true && p.attemptId===id && isGatewayReference(p.providerPaymentId) &&
      (a.state==="uncertain" || a.dispatch==="claimed"));
    const bound=recovered?{...a,state:"uncertain" as const,providerPaymentId:p.providerPaymentId}:a;
    validateProof(p,digest,bound,"payment");
    const next=evaluateProviderObservation(bound,p as ProviderObservation);
    const now=Date.now(), paid=next.state==="settlement_candidate";
    // Provider-confirmed funds must still be recorded when a dispute is open.
    // A hold blocks new collections and cancellation, never verified settlement.
    if(recovered) tx.create(db.collection("financialReferences").doc(hash("bkash","checkout",p.providerPaymentId)),{attemptId:id});
    tx.create(db.collection("consumedChecks").doc(digest),{attemptId:id,kind:"payment",outcome:next.state});
    const patch:Data={state:next.state,providerPaymentId:next.providerPaymentId,providerTransactionId:next.providerTransactionId,
      dispatch:"finished",updatedAtMs:now,lastCheckMs:p.checkedAtMs,reconcileRequested:false};
    if(paid){
      const receipt={...reservePaymentBinding(a),state:next.state,providerPaymentId:p.providerPaymentId,
        providerTransactionId:p.providerTransactionId,entryId:hash("bkash","payment",p.providerTransactionId),
        kind:"payment",mode:"live",schemaVersion:1,recordedAtMs:now,reference:p.providerTransactionId,digest};
      tx.create(db.collection("financialReferences").doc(receipt.entryId),{invoiceId:a.invoiceId,digest});
      tx.create(db.collection("verifiedSettlements").doc(a.invoiceId),receipt);
      postPair(db,tx,receipt);
      tx.update(db.collection("paymentInvoices").doc(a.invoiceId),{paymentState:"paid",settlementId:receipt.entryId});
      tx.create(db.collection("paymentInvoices").doc(a.invoiceId).collection("financialHistory").doc(receipt.entryId),
        {invoiceVersion:i.version,attemptId:id,recordedAtMs:now,action:"settled",digest});
      patch.settled=true;patch.entryId=receipt.entryId;
    }
    tx.update(ref,patch);
    if(next.state==="terminal_unpaid")tx.update(db.collection("paymentInvoices").doc(a.invoiceId),{lastUnpaidAttempt:id});
    if(paid || next.state==="terminal_unpaid")tx.delete(db.collection("paymentLocks").doc(a.invoiceId));
    audit(db,tx,{action:paid?"settled":next.state,attemptId:id,invoiceId:a.invoiceId,digest});
    return next.state;
  },{maxAttempts:5});
}

// Full refunds only. A completed refund must reference the original settlement,
// the approved case and the provider's independently checked refund identifier.
export async function postRefund(db:Firestore,id:string,digest:string){
  requireProviderWorker();
  check(validId(digest) && validId(id),400);
  return db.runTransaction(async tx=>{
    const original=await verifiedReceipt(db,tx,id);
    const [review,p,a,hold]=await Promise.all([get(db,tx,"financialCases",id),get(db,tx,"providerChecks",digest),
      get(db,tx,"verifiedSettlements",id),get(db,tx,"financialHolds",id)]);
    check(review && a && review.mode==="live" && review.invoiceId===id && review.actorUid===a.payerUid &&
      same(review,a,["invoiceVersion","payerUid","recipientUid"]) && Number.isSafeInteger(review.version) &&
      review.version>=2 && Number.isSafeInteger(review.updatedAtMs) && review.updatedAtMs>=a.recordedAtMs &&
      review.kind==="refund" && review.status==="approved" && review.entryId===original.id &&
      hold?.caseId===id && validRevision(review.requestId) && review.requestId===p?.requestId &&
      isAdmin(review.reviewerUid) && ![a.payerUid,a.recipientUid].includes(review.reviewerUid));
    check(review.version<Number.MAX_SAFE_INTEGER);
    await requireReviewer(db,tx,review.reviewerUid,review.updatedAtMs);
    validateProof(p,digest,{...a,createdAtMs:review.updatedAtMs},"refund");
    check(p.outcome==="completed" && p.providerTransactionId===original.reference && isGatewayReference(p.refundReference));
    const now=Date.now();
    const receipt={...a,entryId:hash("bkash","refund",p.refundReference),kind:"refund",
      recordedAtMs:now,reference:p.refundReference,digest};
    tx.create(db.collection("consumedChecks").doc(digest),{attemptId:a.attemptId,kind:"refund",outcome:"refunded"});
    tx.create(db.collection("financialReferences").doc(receipt.entryId),{invoiceId:id,digest});
    tx.create(db.collection("verifiedRefunds").doc(id),receipt);
    postPair(db,tx,receipt,true);
    tx.update(db.collection("paymentInvoices").doc(id),{paymentState:"refunded",refundId:receipt.entryId});
    tx.create(db.collection("paymentInvoices").doc(id).collection("financialHistory").doc(receipt.entryId),
      {invoiceVersion:a.invoiceVersion,attemptId:a.attemptId,recordedAtMs:now,action:"refunded",digest});
    tx.update(db.collection("financialCases").doc(id),{status:"refunded",approvedAtMs:review.updatedAtMs,updatedAtMs:now,version:review.version+1});
    tx.delete(db.collection("financialHolds").doc(id));
    audit(db,tx,{action:"refunded",invoiceId:id,digest});
  },{maxAttempts:5});
}
