"use client";

import { useState, useRef, type FormEvent } from 'react';
import { Receipt, LockKeyhole } from 'lucide-react';
import { PaymentStatus, VersionHistory } from './FinancePanels';
import { auth } from '../lib/firebase';
import { formatPaymentAmount } from '../lib/paymentDomain';
import { currentMonth, invoiceQuery, rentHistoryQuery, parseInvoiceLookup, parseRentHistory, serviceInvoiceId, type BillingScope, type PublicInvoice, invoiceListQuery, parseInvoiceList, parseCapability, invoiceCandidateQuery, parseCandidate, parseBDT, permittedActions, issuePayload, actionPayload, type InvoiceDirection, type InvoiceCandidate, type ClientAction } from '../lib/productionInvoiceClient';

async function lookup(uid: string, query: string, missingAllowed = false): Promise<unknown> {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) throw Error('Please sign in again.');
  const token = await user.getIdToken();
  if (auth.currentUser !== user) throw Error('Session changed.');
  const response = await fetch('/api/production-payment-invoices?' + query, {
    method: 'GET', headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', redirect:'error'
  });
  if (auth.currentUser !== user) throw Error('Session changed.');
  if (missingAllowed && response.status === 404) return null;
  if (!response.ok) throw Error(response.status === 401 || response.status === 403 ? 'Please sign in again or check account access.' : response.status === 404 ? 'No accessible invoice found.' : 'Unable to load invoices. Try again or contact support.');
  const result: unknown = await response.json();
  if (auth.currentUser !== user) throw Error('Session changed.');
  return result;
}
async function mutate(uid:string,body:object) {
  const user=auth.currentUser;
  if(!user||user.uid!==uid) throw Error('Please sign in again.');
  const token=await user.getIdToken();
  if(auth.currentUser!==user) throw Error('Session changed.');
  const response=await fetch('/api/production-payment-invoices',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',redirect:'error'});
  if(auth.currentUser!==user) throw Error('Session changed.');
  if(!response.ok) throw Error(response.status===409?'Invoice or agreement changed. Reload before trying again.':response.status===503?'Operation unavailable. Reload invoices to check the result before retrying.':'Invoice operation could not be confirmed. Reload before retrying.');
  const result:unknown=await response.json();
  if(auth.currentUser!==user)throw Error('Session changed.');
  return result;
}
const statuses = { proposed:'Awaiting payer confirmation', confirmed:'Charge confirmed', declined:'Declined', withdrawn:'Withdrawn' } as const;
const field = 'min-w-0 max-w-full w-full rounded-xl border border-[var(--border)] bg-transparent px-3 py-2 text-sm';

type Props={uid:string;scope?:BillingScope;initialDirection?:InvoiceDirection};
function InvoicePanel({uid,scope,initialDirection}:Props) {
  const running=useRef(false);
  const [opened,setOpened] = useState(false);
  const [reference,setReference] = useState('');
  const [from,setFrom] = useState(currentMonth);
  const [to,setTo] = useState(currentMonth);
  const [records,setRecords] = useState<PublicInvoice[]|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [canWrite,setCanWrite]=useState(false);
  const [candidate,setCandidate]=useState<InvoiceCandidate|null>(null);
  const [amount,setAmount]=useState('');
  const [direction,setDirection]=useState<InvoiceDirection>(initialDirection??'outgoing');
  const [cursor,setCursor]=useState<string|null>(null);
  const [lookupMode,setLookupMode]=useState(false);
  const [notice,setNotice]=useState('');
  function clear(){setRecords(null);setCandidate(null);setCanWrite(false);setCursor(null);setNotice('');setError('');setAmount('');}
  async function refresh(after:string|null=null) {
    const user=auth.currentUser;
    if(!user||user.uid!==uid)throw Error('Please sign in again.');
    const allowed=parseCapability(await lookup(uid,''));
    let next:PublicInvoice[];
    let pageCursor:string|null=null;
    if(scope?.purpose==='rent'){
      next=parseRentHistory(await lookup(uid,rentHistoryQuery(scope.sourceId,from,to)),uid,scope.sourceId,from,to,scope);
    }else if(scope?.purpose==='service'){
      const values=await Promise.all((['term','job'] as const).map(async period=>{
        const id=await serviceInvoiceId(scope.sourceId,period);
        const data=await lookup(uid,invoiceQuery(id),true);
        return data===null?null:parseInvoiceLookup(data,uid,id,scope,period);
      }));
      next=values.filter((v):v is PublicInvoice=>v!==null);
    }else if(lookupMode){
      const id=reference.trim();next=[parseInvoiceLookup(await lookup(uid,invoiceQuery(id)),uid,id)];
    }else{
      const page=parseInvoiceList(await lookup(uid,invoiceListQuery(direction,after)),uid,direction);
      next=page.invoices;pageCursor=page.nextCursor;
    }
    let c:InvoiceCandidate|null=null;
    if(scope?.isRecipient&&allowed){
      const period = scope.purpose==='rent' ? (from===to?from:undefined) : scope.expired?'term':undefined;
      if(scope.purpose!=='rent'||period){
        const result=parseCandidate(await lookup(uid,invoiceCandidateQuery(scope,period)),uid,scope,undefined,period);
        if(result.canWrite)c=result.candidate;
      }
    }
    if(auth.currentUser!==user)throw Error('Session changed.');
    setCanWrite(allowed);setRecords(next);setCursor(pageCursor);setCandidate(c);
    setAmount(c?.amountPaisa!=null?(c.amountPaisa/100).toFixed(2):'');
  }
  async function loadPage(after:string|null=null){
    if(running.current)return;
    running.current=true;
    setBusy(true);clear();
    try{await refresh(after);}catch(e){setError(e instanceof Error?e.message:'Unable to load invoices.');}finally{running.current=false;setBusy(false);}
  }
  async function change(i?:PublicInvoice,action?:ClientAction){
    if(running.current||!canWrite)return;
    running.current=true;
    setError('');setNotice('');
    try{
      let body:object;
      let expectedId:string;
      if(i&&action){
        const proposed=action==='reissue'&&i.purpose==='service'&&i.period==='job'?window.prompt('Corrected final service charge (BDT)',(i.amountPaisa/100).toFixed(2)):null;
        if(action==='reissue'&&i.purpose==='service'&&i.period==='job'&&proposed===null)return;
        const paisa=proposed===null?i.amountPaisa:parseBDT(proposed);
        if(!window.confirm(`${action} invoice for ${formatPaymentAmount(paisa)}? This does not transfer money.`))return;
        body=actionPayload(i,uid,action,paisa,canWrite,true);expectedId=i.id;
      }else if(candidate){
        const paisa=parseBDT(amount);
        if(!window.confirm(`Issue invoice for ${formatPaymentAmount(paisa)}? Confirm the customer has not already paid this charge.`))return;
        body=issuePayload(candidate,uid,paisa,canWrite,true);expectedId=candidate.id;
      }else return;
      setBusy(true);
      const saved=parseInvoiceLookup(await mutate(uid,body),uid,expectedId,scope);
      clear();
      setNotice(`Invoice ${saved.status}. No payment processed.`);
      await refresh();
    }catch(e){clear();setError(e instanceof Error?e.message:'Unable to confirm the operation. Reload before retrying.');}finally{running.current=false;setBusy(false);}
  }
  async function load(e: FormEvent<HTMLFormElement>) { e.preventDefault(); await loadPage(); }
  const historicalPeriod = scope?.purpose==='rent'
    ? (from===to && from<currentMonth() ? from : null)
    : scope?.expired ? 'the expired service term' : null;
  const label = scope?.purpose === 'rent' ? 'Rent invoices' : scope?.purpose === 'service' ? 'Service invoices' :'Your invoices';
  return <section data-finance-panel="" aria-busy={busy} className="min-w-0 space-y-3 rounded-2xl border border-[var(--border)] p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="flex items-center gap-2 font-semibold"><Receipt size={18}/>{label}</h3>
      <button type="button" aria-expanded={opened} disabled={busy} className="rounded-xl border border-[var(--border)] px-3 py-2 text-sm disabled:opacity-50" onClick={()=>{setOpened(!opened);clear();setReference('');setLookupMode(false);if(!opened&&!lookupMode)void loadPage();}}>{opened?'Close':'View invoices'}</button>
    </div>
    <p className="flex items-center gap-2 text-xs opacity-75"><LockKeyhole size={14}/>Online payment collection is not available yet.</p>
    {opened && <form className="space-y-3" onSubmit={load}>
      {scope?.purpose==='rent' ? <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="space-y-1 text-sm"><span>From month</span><input type="month" min="2000-01" max={currentMonth()} value={from} disabled={busy} required className={field} onChange={e=>{setFrom(e.target.value);clear();}}/></label>
        <label className="space-y-1 text-sm"><span>To month</span><input type="month" min={from} max={currentMonth()} value={to} disabled={busy} required className={field} onChange={e=>{setTo(e.target.value);clear();}}/></label>
      </div> : !scope ? <div className="space-y-2">
        <label className="block text-sm"><input type="checkbox" checked={lookupMode} disabled={busy} onChange={e=>{setLookupMode(e.target.checked);clear();}}/> Find by invoice reference</label>
        {lookupMode?<label className="block space-y-1 text-sm"><span>Invoice reference</span><input value={reference} onChange={e=>{setReference(e.target.value);clear();}} disabled={busy} maxLength={64} required className={field} autoComplete="off" placeholder="64-character invoice ID"/></label>:<label className="block space-y-1 text-sm"><span>Direction</span><select className={field} disabled={busy} value={direction} onChange={e=>{setDirection(e.target.value==='incoming'?'incoming':'outgoing');clear();}}><option value="outgoing">Invoices received</option><option value="incoming">Invoices issued</option></select></label>}
      </div> : <p className="text-sm opacity-75">View existing invoices for this arrangement.</p>}
      {scope?.purpose==="rent"&&scope.isRecipient&&<p className="text-xs">Select one month to check eligibility. Past charges require verified outstanding evidence.</p>}
      <button type="submit" disabled={busy} className="rounded-xl border border-[var(--border)] px-4 py-2 text-sm font-semibold disabled:opacity-50">{busy?'Loading…':'Load invoices'}</button>
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {error && <p role="alert" className="text-sm text-[var(--finance-error)]">{error}</p>}
      {records!==null && auth.currentUser?.uid===uid && <div aria-live="polite" className="space-y-3">
        {records.length===0 && <p className="text-sm opacity-75">No accessible invoices found. Missing records do not establish that money is owed or that payment was made.</p>}
        {scope?.isRecipient && historicalPeriod && records.length===0 && !candidate && (
          <p className="rounded-lg bg-[var(--surface)] p-3 text-sm">
            No new invoice is available for {historicalPeriod}. Past charges require a review of the agreed terms,
            the payer’s acknowledgement and any payments made outside RentShare BD.
          </p>
        )}
        {records.some(i=>i.status==="confirmed"&&!i.financiallyLocked)&&<p className="rounded-lg bg-[var(--surface)] p-3 text-sm">Confirmed charges on this page without a recorded settlement, active attempt or hold · <strong>{formatPaymentAmount(records.filter(i=>i.status==="confirmed"&&!i.financiallyLocked).reduce((sum,i)=>sum+i.amountPaisa,0))}</strong><br/>Check off-platform payments and open payment reviews separately before treating any amount as outstanding.</p>}
        {records.map(i=><article key={i.id+"-"+i.version} aria-label={i.description+" · "+i.period} className="space-y-1 rounded-xl border border-[var(--border)] p-3">
          <p className="break-words text-sm font-semibold">{i.description}</p>
          <p className="text-xs opacity-75">{i.period==='term'?'Service term':i.period==='job'?'Completed service':i.period} · Revision {i.revision}</p>
          <p className="text-lg font-bold">{formatPaymentAmount(i.amountPaisa)}</p>
          <p className="text-sm">{statuses[i.status]}</p>
          <p className="text-xs break-all opacity-70">Reference: {i.id}</p>
          <VersionHistory uid={uid} id={i.id}/>
          {i.status==="confirmed"&&<PaymentStatus uid={uid} invoice={i}/>}
          {canWrite&&permittedActions(i,uid).map(action=><button key={action} type="button" disabled={busy} className="mr-2 mt-2 rounded-xl border border-[var(--border)] px-3 py-2 text-sm capitalize disabled:opacity-50" onClick={()=>void change(i,action)}>{action==='void'?'Cancel confirmed invoice':action}</button>)}
        </article>)}
      </div>}
      {cursor&&<button type="button" disabled={busy} className="rounded-xl border border-[var(--border)] px-3 py-2 text-sm" onClick={()=>void loadPage(cursor)}>Next page</button>}
      {!scope&&!lookupMode&&records!==null&&<p className="text-xs opacity-70">Invoices appear in reference order. Load invoices again to return to the first page.</p>}
      {candidate&&canWrite&&<div className="space-y-2 rounded-xl border border-[var(--border)] p-3">
        {historicalPeriod && <p className="text-sm">Review the agreed amount for {historicalPeriod} and check for any recent payments before issuing.</p>}
        <p className="font-semibold">Issue invoice — {candidate.period}</p><p className="text-sm">{candidate.description}</p>
        <label className="block text-sm">Amount (BDT)<input className={field} value={amount} readOnly={candidate.amountPaisa!==null} disabled={busy} inputMode="decimal" onChange={e=>setAmount(e.target.value)}/></label>
        <button type="button" disabled={busy} className="rounded-xl border border-[var(--border)] px-3 py-2 text-sm" onClick={()=>void change()}>Issue for payer review</button>
      </div>}
      <p className="text-xs opacity-70">{canWrite?'Invoice actions do not transfer money.':'Invoice operations are currently read-only.'} No payment can be initiated here.</p>
    </form>}
  </section>;
}
export default function ProductionPaymentInvoices(props:Props) {
  return <InvoicePanel key={`${props.uid}:${props.scope?.purpose??'lookup'}:${props.scope?.sourceId??''}:${props.scope?.isRecipient??''}:${props.scope?.expired===true}`} {...props}/>;
}
