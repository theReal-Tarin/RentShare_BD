"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { MerchantControls, FinancialReview } from "./FinancePanels";
import { ShieldCheck } from "lucide-react";
import { auth } from "../lib/firebase";
const ENDPOINT="/api/production-merchant-review";
type Case = {merchantUid:string; role:string; method:"bkash"; revision:string; merchantReference:string; status:"awaiting_provider_confirmation"; createdAtMs:number; accountRestricted:boolean; checkoutEnabled:false};
async function call(uid:string, signal:AbortSignal, merchantUid?:string) {
  const user=auth.currentUser;
  if (!user || user.uid!==uid) throw new Error("Sign in again.");
  const token=await user.getIdToken();
  if (auth.currentUser!==user || signal.aborted) throw new Error("Session changed.");
  const response=await fetch(ENDPOINT,{method:merchantUid===undefined?"GET":"POST",headers:{Authorization:`Bearer ${token}`, ...(merchantUid===undefined?{}:{"Content-Type":"application/json"})},cache:"no-store",redirect:"error",signal,...(merchantUid===undefined?{}:{body:JSON.stringify({action:"lookup",merchantUid})})});
  const data=await response.json();
  if (auth.currentUser!==user || signal.aborted) throw new Error("Session changed.");
  if (!response.ok) throw new Error(response.status===404?"No current merchant verification case found.":response.status===403?"Access denied. Sign in again or use a different administrator.":response.status===409?"Case inconsistent. Contact support.":"Unable to review merchant case.");
  return data;
}
export default function ProductionMerchantReview({uid,active}:{uid:string;active:boolean}) {
  const [capability,setCapability]=useState<{allowed:boolean;recentAuthentication:boolean}|null>(null);
  const [merchantUid,setMerchantUid]=useState("");
  const [record,setRecord]=useState<Case|null>(null);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>{
    if(!active)return;
    const controller=new AbortController();
    void call(uid,controller.signal).then(d=>{
      if(!controller.signal.aborted)setCapability(d?.allowed===true && typeof d.recentAuthentication==="boolean" && d.checkoutEnabled===false?{allowed:true,recentAuthentication:d.recentAuthentication}:null);
    }).catch(()=>{if(!controller.signal.aborted)setCapability(null);});
    return ()=>{controller.abort();pending.current?.abort();};
  },[uid,active]);
  async function lookup(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busy || !active || !capability?.recentAuthentication || !/^[A-Za-z0-9_-]{1,128}$/.test(merchantUid))return;
    pending.current?.abort();const controller=new AbortController();pending.current=controller;
    setBusy(true);setRecord(null);setMessage("");
    try {
      const d=await call(uid,controller.signal,merchantUid);
      if(d?.merchantUid!==merchantUid || !["landlord","service_provider"].includes(d.role) || d.method!=="bkash" || d.status!=="awaiting_provider_confirmation" || d.checkoutEnabled!==false || typeof d.revision!=="string" || typeof d.merchantReference!=="string" || !Number.isSafeInteger(d.createdAtMs) || typeof d.accountRestricted!=="boolean")throw new Error("Unexpected case response.");
      if(!controller.signal.aborted)setRecord({merchantUid:d.merchantUid,role:d.role,method:d.method,revision:d.revision,merchantReference:d.merchantReference,status:d.status,createdAtMs:d.createdAtMs,accountRestricted:d.accountRestricted,checkoutEnabled:false});
    } catch(error){if(!controller.signal.aborted)setMessage(error instanceof Error?error.message:"Lookup failed.");}
    finally {if(!controller.signal.aborted)setBusy(false);}
  }
  if(!active || !capability?.allowed)return null;
  return <section data-finance-panel="" className="rs-feature-card space-y-4">
    <div className="flex items-start gap-3"><div className="rs-feature-icon"><ShieldCheck size={22}/></div><div><h3 className="font-bold">Merchant verification review</h3><p className="text-sm opacity-70">Check a current bKash case. Recording a review requires independent provider confirmation.</p></div></div>
    {!capability.recentAuthentication?<p role="status" className="text-sm">Sign out and sign in again to review a case.</p>:<form onSubmit={lookup} className="space-y-3"><label className="block text-sm">Merchant Firebase UID<input className="mt-2 w-full rounded-xl border border-[var(--border)] bg-transparent p-3" value={merchantUid} maxLength={128} autoComplete="off" disabled={busy} onChange={e=>{setMerchantUid(e.target.value);setRecord(null);setMessage("");}}/></label><button className="rounded-xl border border-[var(--border)] px-4 py-3 text-sm font-semibold disabled:opacity-50" disabled={busy || !/^[A-Za-z0-9_-]{1,128}$/.test(merchantUid)} type="submit">{busy?"Looking up…":"Look up current case"}</button></form>}
    {message && <p role="alert" className="text-sm text-red-500">{message}</p>}
    {record && <div className="space-y-2 rounded-xl border border-[var(--border)] p-4 text-sm break-words"><p className="font-semibold">Awaiting provider confirmation</p><p>Merchant: {record.merchantUid} ({record.role})</p><p>Reference: {record.merchantReference}</p><p>Revision: {record.revision}</p><p>Created: {new Date(record.createdAtMs).toLocaleString()}</p><p>Account restriction flag: {record.accountRestricted?"Restricted":"No disabled flag detected"}</p><p>Checkout disabled.</p><MerchantControls key={record.revision} uid={uid} merchantUid={record.merchantUid} revision={record.revision}/></div>}
    <p className="text-xs opacity-70">Never request or display merchant API secrets in this review panel.</p>
    {capability.recentAuthentication && <FinancialReview key={uid} uid={uid}/>}
  </section>;
}
