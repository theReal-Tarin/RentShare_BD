"use client";
import {useState, useRef} from "react";
import {auth} from "../lib/firebase";
import {formatPaymentAmount} from "../lib/paymentDomain";
import type {PublicInvoice} from "../lib/productionInvoiceClient";

export const control="rounded-xl border border-[var(--border)] px-3 py-2.5 text-sm font-medium disabled:opacity-60 focus-visible:outline-2";
const box="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm break-words";
export async function financialRequest(uid:string,url:string,body?:object){
  const user=auth.currentUser;
  if(!user||user.uid!==uid)throw Error("Sign in again.");
  const token=await user.getIdToken();
  if(user!==auth.currentUser)throw Error("Session changed.");
  const response=await fetch(url,{method:body?"POST":"GET",cache:"no-store",redirect:"error",headers:{
    Authorization:"Bearer "+token,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  if(!response.ok)throw Error(response.status===403?"Check account access and sign in again.":response.status===409?
    "The record changed or supporting evidence is missing. Refresh and review before retrying.":response.status===404?
    "No accessible record found.":"Request unavailable. Refresh to check the result before retrying.");
  const d=await response.json();
  if(user!==auth.currentUser||d?.checkoutEnabled!==false)throw Error("Refresh your session.");
  return d;
}
export function useOperation(){
  const active=useRef(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function run(fn:()=>Promise<void>){
    if(active.current)return;
    active.current=true;setBusy(true);setError("");
    try{await fn();}catch(e){setError(e instanceof Error?e.message:"Refresh before retrying.");}
    finally{active.current=false;setBusy(false);}
  }
  return {busy,run,error};
}
export function MerchantControls({uid,merchantUid,revision}:{uid:string;merchantUid:string;revision:string}){
  const {busy,run,error}=useOperation();
  const [state,setState]=useState("");
  const [enabled,setEnabled]=useState(false);
  const [canApprove,setCanApprove]=useState(false);
  const own=uid===merchantUid;
  function check(action:string){
    if(action!=="inspect"&&!window.confirm("Record this decision for the selected merchant revision? This cannot activate payments."))return;
    void run(async()=>{
      setState("");setEnabled(false);
      const d=await financialRequest(uid,"/api/production-merchant-controls",{action,merchantUid,revision});
      if(d.revision!==revision||!["suspended","revoked","review_recorded","awaiting_provider_confirmation"].includes(d.state))throw Error("Refresh merchant status.");
      setState(d.state.replaceAll("_"," "));setEnabled(d.canReview===true);setCanApprove(d.canApprove===true);
    });
  }
  return <div data-finance-panel="" className={box}>
    <button type="button" className={control} disabled={busy} onClick={()=>check("inspect")}>Check review and restrictions</button>
    {state&&<p role="status">Current revision · {state}</p>}
    {enabled&&<div className="flex flex-wrap gap-2">
      {!own&&canApprove&&state==="awaiting provider confirmation"&&<button type="button" className={control} disabled={busy} onClick={()=>check("approve_review")}>Record independent review</button>}
      {!own&&state!=="suspended"&&<button type="button" className={control} disabled={busy} onClick={()=>check("suspend")}>Suspend merchant</button>}
      {state!=="revoked"&&<button type="button" disabled={busy} className={control} onClick={()=>check("revoke")}>Revoke local credential access</button>}
    </div>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}
const states:Record<string,string>={terminal_unpaid:"Last attempt closed without payment",paid:"Verified payment",refunded:"Full refund verified",reserved:"Reserved · do not retry",redirect_ready:"Awaiting verification · do not retry",uncertain:"Outcome uncertain · do not retry. Contact support with this invoice reference.",no_verified_payment:"No verified online payment recorded"};
type Status={invoiceId:string;version:number;amountPaisa:number;invoiceStatus:string;state:string;attemptId:string|null;
  canRecover:boolean;canReview:boolean;canDispute:boolean;canRequestRefund:boolean;onHold:boolean;review:null|{kind:string;reason:string;status:string;version:number}};
export function PaymentStatus({uid,invoice,adminId}:{uid:string;invoice?:PublicInvoice;adminId?:string}){
  const id=invoice?.id??adminId;
  const {busy,run,error}=useOperation();
  const [info,setInfo]=useState<Status|null>(null);
  const [reason,setReason]=useState("incorrect_amount");
  const payer=invoice?.payerUid===uid;
  function lookup(action?:string){
    if(action&&!window.confirm("Submit this request for the selected invoice? This action does not move money."))return;
    void run(async()=>{
      setInfo(null);
      if(action&&info){
        const extra=action==="recover"?{attemptId:info.attemptId}:adminId?{caseVersion:info.review?.version}:{reason,expectedVersion:info.version};
        await financialRequest(uid,"/api/production-finance",{invoiceId:id,action,...extra});
      }
      const d=await financialRequest(uid,"/api/production-finance",{invoiceId:id,action:adminId?"review":"status"});
      if(!id||d.invoiceId!==id||typeof d.canDispute!=="boolean"||typeof d.canRequestRefund!=="boolean"||!Object.hasOwn(states,d.state)||!Number.isSafeInteger(d.amountPaisa)||
        (invoice&&(d.amountPaisa!==invoice.amountPaisa||d.version!==invoice.version)))throw Error("Reload invoices to see the latest version.");
      setInfo(d);
    });
  }
  const button=(action:string,label:string)=><button type="button" disabled={busy} className={control} onClick={()=>lookup(action)}>{label}</button>;
  return <div className="min-w-0 space-y-2 pt-2" aria-busy={busy}>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={control} disabled={busy} onClick={()=>lookup()}>{busy?"Checking…":adminId?"Review invoice":"Payment status and support"}</button>
      {payer&&!invoice?.financiallyLocked&&invoice?.status==="confirmed"&&(!info||["no_verified_payment","terminal_unpaid"].includes(info.state))&&<button type="button" className={control} disabled>{invoice.purpose==="rent"?"Pay rent":"Pay bill"} · unavailable</button>}
    </div>
    {error&&<p role="alert">{error}</p>}
    {info&&<div className={box} aria-live="polite">
      <p>{formatPaymentAmount(info.amountPaisa)} · {info.invoiceStatus} · {states[info.state]}</p>
      {info.onHold&&<p>Financial review in progress. Do not retry a payment.</p>}
      {info.review&&<p>{info.review.kind} · {info.review.reason.replaceAll("_"," ")} · {info.review.status}</p>}
      {info.canReview&&adminId&&<div className="flex flex-wrap gap-2">
        {info.canRecover&&button("recover","Review stalled attempt")}
        {info.review?.status==="open"&&!info.attemptId&&<>
          {info.review.kind==="refund"?button("accept_refund","Approve full refund review"):button("resolve","Resolve dispute")}
          {button("reject","Reject request")}
        </>}
      </div>}
      {info.canReview&&!adminId&&(info.canDispute||info.canRequestRefund)&&!info.onHold&&info.invoiceStatus==="confirmed"&&info.state!=="refunded"&&<>
        <label className="block">Reason<select className={control+" block w-full bg-[var(--surface)]"} value={reason} onChange={e=>setReason(e.target.value)}>
          <option value="incorrect_amount">Incorrect amount</option><option value="duplicate">Duplicate charge</option>
          <option value="unrecognized">Unrecognized charge</option><option value="service_issue">Service issue</option><option value="other">Other</option>
        </select></label>
        <div className="flex flex-wrap gap-2">{info.canDispute&&button("dispute","Open dispute")}{payer&&info.canRequestRefund&&info.state==="paid"&&button("refund","Request full refund")}</div>
      </>}
    </div>}
  </div>;
}
export function FinancialReview({uid}:{uid:string}){
  const [id,setId]=useState("");
  return <div data-finance-panel="" className={box}><h3 className="font-bold">Financial review</h3>
    <label className="block">Invoice reference<input className={control+" block w-full bg-transparent"} autoComplete="off" value={id} maxLength={64} onChange={e=>setId(e.target.value)}/></label>
    {id&&!/^[a-f0-9]{64}$/.test(id)&&<p role="status">Enter the full 64-character lowercase invoice reference.</p>}
    {/^[a-f0-9]{64}$/.test(id)&&<PaymentStatus key={id} uid={uid} adminId={id}/>}
  </div>;
}

type Change={action:string;version:number;revision:number;amountPaisa:number;at:number};
export function VersionHistory({uid,id}:{uid:string;id:string}){
  const [versions,setVersions]=useState<Change[]>([]);
  const [before,setBefore]=useState<number|null>(null);
  const {busy,run,error}=useOperation();
  function load(cursor:number|null){
    void run(async()=>{
      const params=new URLSearchParams({versions:id});
      if(cursor)params.set("before",String(cursor));
      const d=await financialRequest(uid,"/api/production-payment-invoices?"+params);
      if(d.id!==id||!Array.isArray(d.changes)||!d.changes.length||d.changes.length>12||
        !(d.before===null||Number.isSafeInteger(d.before))||
        d.changes.some((v:Change)=>!Number.isSafeInteger(v.version)||!Number.isSafeInteger(v.amountPaisa)||
        !Number.isSafeInteger(v.at)||!Number.isSafeInteger(v.revision)||typeof v.action!=="string"))throw Error("Reload invoice history.");
      setVersions(d.changes);setBefore(d.before);
    });
  }
  return <div className="pt-2">
    <button className={control} type="button" aria-expanded={!!versions.length} disabled={busy} onClick={()=>versions.length?setVersions([]):load(null)}>{versions.length?"Hide history":"Version history"}</button>
    {error&&<p role="alert">{error}</p>}
    {!!versions.length&&<ol className="space-y-1 p-2 text-xs" aria-live="polite">
      {versions.map(v=><li key={v.version}>v{v.version} · {v.action} · {formatPaymentAmount(v.amountPaisa)} · {new Date(v.at).toLocaleString("en-BD",{timeZone:"Asia/Dhaka"})} Dhaka</li>)}
    </ol>}
    {!!versions.length&&before&&<button className={control} type="button" disabled={busy} onClick={()=>load(before)}>Older changes</button>}
  </div>;
}
