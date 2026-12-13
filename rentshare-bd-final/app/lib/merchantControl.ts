import "server-only";
import { randomUUID } from "node:crypto";
import { FinanceError, authorize, check, controlsEnabled, fields, validId, validRevision, validUser, type Session } from "./financeAccess";

export const methodRef = (db:FirebaseFirestore.Firestore,uid:string) =>
  db.collection("paymentSettings").doc(uid).collection("methods").doc("bkash");

// Ownership evidence is a server-only projection of an independently validated
// provider response. No endpoint in this release can create this projection.
export async function ownership(tx:FirebaseFirestore.Transaction, db:FirebaseFirestore.Firestore,
    uid:string, revision:string, merchantReference:string, now:number) {
  const proof=(await tx.get(methodRef(db,uid).collection("ownershipProofs").doc(revision))).data();
  check(proof && proof.mode==="live" && proof.schemaVersion===1 && proof.ownerUid===uid &&
    proof.merchantReference===merchantReference && proof.revision===revision && proof.method==="bkash" &&
    proof.status==="provider_confirmed" && validId(proof.digest) &&
    Number.isSafeInteger(proof.verifiedAtMs) && proof.verifiedAtMs>0 && proof.verifiedAtMs<=now &&
    Number.isSafeInteger(proof.expiresAtMs) && proof.expiresAtMs>now,409,"Independent ownership evidence required.");
  return proof.digest as string;
}
export async function merchantControl(db:FirebaseFirestore.Firestore,s:Session,b:Record<string,unknown>){
  const owner=b.merchantUid, revision=b.revision, action=b.action;
  fields(b,["action","merchantUid","revision"]);
  check(validUser(owner) && validRevision(revision) && typeof action==="string" &&
    ["inspect","approve_review","suspend","revoke"].includes(action),400,"Invalid review request.");
  const own=s.uid===owner;
  check(!own || action==="inspect" || action==="revoke",403,"Independent review required.");
  const method=methodRef(db,owner);
  return db.runTransaction(async tx=>{
    const role=await authorize(tx,db,s,!own,action!=="inspect");
    check(!own || ["landlord","service_provider"].includes(role),403);
    const approval=method.collection("reviewDecisions").doc(revision);
    const block=method.collection("controls").doc("suspension");
    const revoked=method.collection("revocations").doc(revision);
    const [current,review,decision,stop,denied,profile,restriction]=await Promise.all([
      tx.get(method.collection("liveConfig").doc("current")),tx.get(method.collection("liveVerification").doc(revision)),
      tx.get(approval),tx.get(block),tx.get(revoked),tx.get(db.collection("users").doc(owner)),
      tx.get(db.collection("accountRestrictions").doc(owner))
    ]);
    const c=current.data(), r=review.data();
    check(c && c.ownerUid===owner && c.schemaVersion===2 && c.mode==="live" && c.method==="bkash" &&
      c.revision===revision && ((c.enabled===false && c.status==="pending_verification") ||
        (c.enabled===true && c.status==="active" && action!=="approve_review")) &&
      typeof c.merchantReference==="string" && /^[A-Za-z0-9_-]{3,80}$/.test(c.merchantReference),409,"Refresh the merchant revision.");
    const state=denied.exists?"revoked":stop.exists?"suspended":decision.exists?"review_recorded":"awaiting_provider_confirmation";
    if(action==="inspect"){
      let canApprove=false;
      if(!own && controlsEnabled() && state==="awaiting_provider_confirmation" && c.enabled===false){
        try {
          await ownership(tx,db,owner,revision,c.merchantReference,Date.now());
          canApprove=true;
        } catch (error) {
          if (!(error instanceof FinanceError)) throw error;
        }
      }
      return {state,revision,canReview:controlsEnabled(),canApprove};
    }
    check(controlsEnabled(),503,"Review changes are disabled.");
    const now=Date.now();
    const event={ownerUid:owner,actorUid:s.uid,revision,method:"bkash",mode:"live",action,createdAtMs:now};
    if(action==="revoke"){
      check(!denied.exists);
      tx.create(revoked,event);
    }else if(action==="suspend"){
      check(!stop.exists);
      tx.create(block,event);
    }else{
      const a=restriction.data();
      check(!stop.exists && !denied.exists && !decision.exists && (!a || (a.disabled===false && Number.isSafeInteger(a.minAuthTime))) &&
        ["landlord","service_provider"].includes(profile.data()?.role) &&
        r && r.schemaVersion===1 && r.ownerUid===owner && r.revision===revision && r.method==="bkash" &&
        r.checkoutEnabled===false && r.mode==="live" && r.status==="awaiting_provider_confirmation" &&
        r.merchantReference===c.merchantReference);
      const digest=await ownership(tx,db,owner,revision,c.merchantReference,now);
      tx.create(approval,{...event,digest,merchantReference:c.merchantReference});
    }
    tx.create(db.collection("paymentAuditLogs").doc(randomUUID()),event);
    return {state:action==="revoke"?"revoked":action==="suspend"?"suspended":"review_recorded",revision,canReview:true};
  },action==="inspect"?{readOnly:true}:{maxAttempts:5});
}
