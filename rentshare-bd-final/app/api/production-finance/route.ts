import {recoveryDecision} from "../../lib/recoveryPolicy";
import {randomUUID} from "node:crypto";
import {authenticate,authorize,check,controlsEnabled,failure,fields,result,validId,validRevision} from "../../lib/financeAccess";
import {get,invoice,validateAttempt,verifiedReceipt,audit} from "../../lib/financialRecords";
import {readSecureJson} from "../../lib/secureRequest";

const reasons=["duplicate","service_issue","incorrect_amount","unrecognized","other"];
export async function POST(request:Request) {
  try {
    check(!new URL(request.url).search,400);
    const session=await authenticate(request);
    const {db,uid}=session;
    const b=await readSecureJson(request,1500);
    const id=b.invoiceId, action=b.action;
    check(validId(id) && typeof action==="string",400);
    const opening=action==="dispute" || action==="refund";
    const deciding=["accept_refund","reject","resolve"].includes(action);
    const admin=deciding || action==="review" || action==="recover";
    const changing=opening || deciding || action==="recover";
    check(admin || opening || action==="status",400);
    fields(b,["action","invoiceId",...(opening?["reason","expectedVersion"]:deciding?["caseVersion"]:action==="recover"?["attemptId"]:[])]);
    if(changing)check(controlsEnabled(),503,"Financial review changes are disabled.");
    const data=await db.runTransaction(async tx=>{
      await authorize(tx,db,session,admin,changing);
      const i=await invoice(db,tx,id,admin?undefined:uid);
      const participant=i.payerUid===uid || i.recipientUid===uid;
      check(admin?!participant:participant,404,"Invoice unavailable.");
      const [lock,settlement,refund,existing,hold]=await Promise.all(
        ["paymentLocks","verifiedSettlements","verifiedRefunds","financialCases","financialHolds"].map(name=>get(db,tx,name,id)));
      if(settlement)await verifiedReceipt(db,tx,id);
      if(refund)await verifiedReceipt(db,tx,id,true);
      check(Boolean(settlement)===Boolean(i.paymentState) && Boolean(refund)===(i.paymentState==="refunded") &&
        Boolean(settlement)===Boolean(i.settlementId) && Boolean(refund)===Boolean(i.refundId) &&
        !(lock && settlement) && (!refund || settlement));
      let terminal=false;
      if (!lock && !settlement && validRevision(i.lastUnpaidAttempt)) {
        const prior=await get(db,tx,"liveAttempts",i.lastUnpaidAttempt);
        terminal=prior?.invoiceId===id && prior?.invoiceVersion===i.version && prior?.state==="terminal_unpaid" && prior?.mode==="live";
      }
      let attempt=null;
      if(lock){
        check(validRevision(lock.attemptId) && lock.invoiceVersion===i.version);
        const a=await get(db,tx,"liveAttempts",lock.attemptId);
        validateAttempt(a,lock.attemptId,i,id);
        check(["reserved","uncertain","redirect_ready"].includes(a.state) && Number.isSafeInteger(a.updatedAtMs));
        attempt={id:lock.attemptId,state:a.state,dispatch:a.dispatch,updatedAtMs:a.updatedAtMs,decision:recoveryDecision(a,Date.now())};
      }
      if(existing)check(existing.invoiceId===id && existing.mode==="live" && Number.isSafeInteger(existing.version) &&
        ["refund","dispute"].includes(existing.kind) && ["open","approved","refunded","rejected","resolved"].includes(existing.status) &&
        reasons.includes(existing.reason) && existing.payerUid===i.payerUid && existing.recipientUid===i.recipientUid);
      const active=existing?.status==="open" || existing?.status==="approved";
      check(Boolean(hold)===active && (!hold || hold.caseId===id) &&
        (!existing || (validRevision(existing.requestId) && existing.version>0 &&
          Number.isSafeInteger(existing.invoiceVersion) && existing.invoiceVersion<=i.version &&
          (!active || existing.invoiceVersion===i.version) &&
          [i.payerUid,i.recipientUid].includes(existing.actorUid) &&
          (existing.kind!=="refund" || (settlement && existing.entryId===settlement.entryId &&
            existing.actorUid===i.payerUid)))) && Boolean(refund)===(existing?.status==="refunded"));
      // A closed dispute must not permanently disqualify a verified payment
      // from refund review. A corrected invoice has its own support lifecycle.
      const available=!active && !refund && i.status==="confirmed";
      const canDispute=available && (!existing || existing.invoiceVersion<i.version);
      const canRequestRefund=available && !!settlement && i.payerUid===uid &&
        (canDispute || existing?.kind==="dispute");
      const now=Date.now();
      const caseRef=db.collection("financialCases").doc(id);
      const holdRef=db.collection("financialHolds").doc(id);
      if(opening){
        check(i.version===b.expectedVersion && (action==="refund"?canRequestRefund:canDispute) &&
          typeof b.reason==="string" && reasons.includes(b.reason));
        const item={mode:"live",invoiceId:id,kind:action,reason:b.reason,actorUid:uid,payerUid:i.payerUid,recipientUid:i.recipientUid,
          invoiceVersion:i.version,entryId:settlement?.entryId??null,requestId:randomUUID(),status:"open",version:(existing?.version??0)+1,updatedAtMs:now};
        if(existing){
          tx.create(caseRef.collection("history").doc(existing.requestId),existing);
          tx.set(caseRef,item);
        }else tx.create(caseRef,item);
        tx.create(holdRef,{caseId:id,createdAtMs:now});
        audit(db,tx,{...item,action:"case_opened"});
      } else if(deciding) {
        check(existing && existing.status==="open" && existing.version===b.caseVersion && hold?.caseId===id &&
          i.version===existing.invoiceVersion && !lock && !refund && existing.actorUid!==uid);
        const approve=action==="accept_refund";
        check(action==="reject" || (approve ? existing.kind==="refund" && settlement &&
          existing.entryId===settlement.entryId : existing.kind==="dispute"));
        const status=approve?"approved":action==="reject"?"rejected":"resolved";
        tx.update(caseRef,{status,reviewerUid:uid,updatedAtMs:now,version:existing.version+1});
        if(!approve)tx.delete(holdRef);
        audit(db,tx,{action,actorUid:uid,invoiceId:id,requestId:existing.requestId,caseVersion:existing.version+1});
      } else if(action==="recover"){
        check(attempt && attempt.id===b.attemptId && ["expire","reconcile"].includes(attempt.decision));
        // Only a never-dispatched reservation can be freed without provider proof.
        const release=attempt.decision==="expire";
        if(release){
          tx.delete(db.collection("paymentLocks").doc(id));
          tx.update(db.collection("paymentInvoices").doc(id),{lastUnpaidAttempt:attempt.id});
        }
        tx.update(db.collection("liveAttempts").doc(attempt.id),{state:release?"terminal_unpaid":"uncertain",
          reconcileRequested:!release,dispatch:"finished",updatedAtMs:now});
        audit(db,tx,{action:release?"unused_reservation_expired":"reconciliation_requested",actorUid:uid,invoiceId:id,attemptId:attempt.id});
      } else {
        return {invoiceId:id,version:i.version,amountPaisa:i.amountPaisa,invoiceStatus:i.status,
          state:refund?"refunded":settlement?"paid":attempt?.state??(terminal?"terminal_unpaid":"no_verified_payment"),
          attemptId:admin?attempt?.id??null:null,canRecover:admin && !!attempt && ["expire","reconcile"].includes(attempt.decision),
          canReview:controlsEnabled(),canDispute,canRequestRefund,onHold:!!hold,
          review:existing?{kind:existing.kind,status:existing.status,version:existing.version,reason:existing.reason}:null};
      }
      return {changed:true};
    },changing?{maxAttempts:5}:{readOnly:true});
    return result(data);
  }catch(e){return failure(e);}
}
