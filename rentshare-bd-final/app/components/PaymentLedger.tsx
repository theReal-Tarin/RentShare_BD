"use client";

import {useState} from "react";
import {ArrowDownLeft,ArrowUpRight,Download,ReceiptText,RefreshCw} from "lucide-react";
import {auth} from "../lib/firebase";
import {formatPaymentAmount,validPaymentAmount,isGatewayReference} from "../lib/paymentDomain";
import PaymentInvoices from "./ProductionPaymentInvoices";
import {control,financialRequest,useOperation} from "./FinancePanels";
import type {AccountRole} from "../lib/roles";

type Entry={id:string;invoiceId:string;description:string;direction:"incoming"|"outgoing";status:"paid"|"refunded";
  method:"bkash";mode:"live";currency:"BDT";amountPaisa:number;receipt:{reference:string;paidAtMs:number}};
const validId=(x:unknown)=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
function validated(e:Entry){
  return e && validId(e.id) && validId(e.invoiceId) && e.method==="bkash" && e.mode==="live" &&
    e.currency==="BDT" && validPaymentAmount(e.amountPaisa) && typeof e.description==="string" &&
    ["incoming","outgoing"].includes(e.direction) && ["paid","refunded"].includes(e.status) &&
    isGatewayReference(e.receipt?.reference) && Number.isSafeInteger(e.receipt.paidAtMs) && e.receipt.paidAtMs>0;
}
function date(ms:number){
  return new Date(ms).toLocaleString("en-BD",{timeZone:"Asia/Dhaka"});
}
function download(e:Entry,uid:string){
  if(auth.currentUser?.uid!==uid||!validated(e))return;
  const lines=["RentShare BD",e.status==="paid"?"Verified payment record":"Verified refund record","",
    "Record ID  "+e.id,"Invoice  "+e.invoiceId,"bKash reference  "+e.receipt.reference,
    "Amount  BDT "+(e.amountPaisa/100).toFixed(2),"Direction  "+e.direction,
    "Recorded in Dhaka  "+date(e.receipt.paidAtMs),"Keep your original provider receipt."];
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob([lines.join("\n")],{type:"text/plain;charset=utf-8"}));
  link.download="RentShare-"+e.id+".txt";link.click();
  window.setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

export default function PaymentLedger({uid,role}:{uid:string;role:AccountRole}){
  const [entries,setEntries]=useState<Entry[]|null>(null);
  const [cursor,setCursor]=useState<string|null>(null);
  const {busy,error,run}=useOperation();
  function load(after?:string){
    void run(async()=>{
      setEntries(null);setCursor(null);
      const page=await financialRequest(uid,"/api/payment-ledger"+(after?"?after="+after:""));
      if(page.paymentsEnabled!==false||!Array.isArray(page.entries)||page.entries.length>10||
        !page.entries.every(validated)||(page.nextCursor!==null&&(!validId(page.nextCursor)||page.entries.at(-1)?.id!==page.nextCursor)))throw Error("Refresh your verified records.");
      setEntries(page.entries);setCursor(page.nextCursor);
    });
  }
  const title=role==="service_provider"?"Service collections":role==="landlord"?"Rent collection and service bills":"Rent and service bills";
  return <div data-finance-panel="" className="min-w-0 space-y-5 text-[var(--foreground)]">
    <header className="space-y-2"><h2 className="text-xl font-bold">{title}</h2>
      <p className="text-sm">{role==="tenant"?"Review charges before confirming.":role==="landlord"?"Open a rental agreement to issue rent invoices.":"Open a service arrangement to issue bills."} Online checkout is closed.</p>
    </header>
    <PaymentInvoices key={uid} uid={uid} initialDirection={role==="tenant"?"outgoing":"incoming"}/>
    <section className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold"><ReceiptText size={18}/>Verified transactions</h3>
        <button className={control+" inline-flex items-center gap-2"} type="button" onClick={()=>load()} disabled={busy}><RefreshCw size={15}/>{busy?"Checking…":"Load history"}</button>
      </div>
      <p className="text-xs opacity-80">Includes independently verified online payments and refunds only. Records appear in reference order.</p>
      {error&&<p role="alert">{error}</p>}
      {entries&&auth.currentUser?.uid===uid&&<div className="space-y-2" aria-live="polite">
        {!entries.length&&<p className="text-sm">No verified entries on this page.</p>}
        {entries.map(e=><article key={e.id} aria-label={e.status+" · "+e.receipt.reference} className="space-y-2 rounded-xl border border-[var(--border)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1 text-sm">{e.direction==="incoming"?<ArrowDownLeft size={16}/>:<ArrowUpRight size={16}/>}{e.direction} · {e.status}</p>
            <strong>{formatPaymentAmount(e.amountPaisa)}</strong>
          </div>
          <p className="break-words text-sm">{e.description}</p>
          <p className="break-all text-xs">Invoice {e.invoiceId}</p>
          <p className="break-all text-xs">bKash {e.receipt.reference} · {date(e.receipt.paidAtMs)} Dhaka</p>
          <button type="button" className={control+" inline-flex items-center gap-2"} aria-label={"Save record "+e.receipt.reference} onClick={()=>download(e,uid)}><Download size={16}/>Save record</button>
        </article>)}
        {cursor&&<button className={control} type="button" disabled={busy} onClick={()=>load(cursor)}>Next page</button>}
      </div>}
    </section>
  </div>;
}
