// Public invoice metadata only. No credential or payment gateway imports.
import { validPaymentAmount } from './paymentDomain';

export type BillingScope = { purpose: 'rent' | 'service'; sourceId: string; isRecipient: boolean; expired?:boolean };
export type PublicInvoice = {
  id: string; purpose: 'rent' | 'service'; sourceId: string; period: string;
  payerUid: string; recipientUid: string; description: string; amountPaisa: number;
  financiallyLocked?:boolean;
  status: 'proposed' | 'confirmed' | 'declined' | 'withdrawn'; revision: number; version: number;
};
const UID = /^[A-Za-z0-9_-]{1,128}$/;
const ID = /^[a-f0-9]{64}$/;
const RENT = /^[A-Za-z0-9]{20}_[A-Za-z0-9_-]{1,128}$/;
const SERVICE = /^[A-Za-z0-9]{20}$/;
const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid invoice response.');
  return value as Record<string, unknown>;
}
function match(value: unknown, pattern: RegExp): value is string { return typeof value === 'string' && pattern.test(value); }
function positive(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0; }
function envelope(value: unknown) {
  const d = object(value);
  if (d.checkoutEnabled !== false) throw Error('Unexpected checkout state.');
  return d;
}
export function currentMonth(now = Date.now()) { return new Date(now + 21600000).toISOString().slice(0,7); }
function index(month: string) {
  if (!MONTH.test(month) || Number(month.slice(0,4)) < 2000) throw Error('Invalid billing month.');
  return Number(month.slice(0,4))*12 + Number(month.slice(5,7))-1;
}
export function rentHistoryQuery(sourceId: string, fromMonth: string, toMonth: string, now = Date.now()) {
  if (!RENT.test(sourceId)) throw Error('Invalid agreement reference.');
  const from = index(fromMonth), to = index(toMonth);
  if (to < from || to-from > 11 || to > index(currentMonth(now))) throw Error('Select up to 12 months ending no later than the current month.');
  return new URLSearchParams({purpose:'rent',sourceId,fromMonth,toMonth}).toString();
}
export function invoiceQuery(id: string) {
  if (!ID.test(id)) throw Error('Enter a valid 64-character invoice reference.');
  return new URLSearchParams({invoiceId:id}).toString();
}
export async function serviceInvoiceId(sourceId: string, period: 'term'|'job') {
  if (!SERVICE.test(sourceId) || (period !== 'term' && period !== 'job')) throw Error('Invalid service reference.');
  const bytes = new TextEncoder().encode(JSON.stringify(['live-invoice-v1','service',sourceId,period]));
  const digest = await globalThis.crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('');
}
function record(value: unknown, uid: string): PublicInvoice {
  const d = object(value);
  if (d.mode !== 'live' || d.currency !== 'BDT' || !match(d.id, ID) ||
      !match(d.payerUid, UID) || !match(d.recipientUid, UID) || d.payerUid === d.recipientUid ||
      (d.payerUid !== uid && d.recipientUid !== uid) ||
      !(d.purpose === 'rent' ? match(d.sourceId, RENT) && match(d.period, MONTH) : d.purpose === 'service' && match(d.sourceId, SERVICE) && (d.period === 'term' || d.period === 'job')) ||
      !validPaymentAmount(d.amountPaisa) || !positive(d.revision) || !positive(d.version) || d.version < d.revision ||
      !['proposed','confirmed','declined','withdrawn'].includes(String(d.status)) || typeof d.status !== 'string' ||
      typeof d.description !== 'string' || d.description.length > 250) throw Error('Invalid invoice record.');
  return {id:d.id,purpose:d.purpose as PublicInvoice['purpose'],sourceId:d.sourceId as string,period:d.period as string,
    payerUid:d.payerUid,recipientUid:d.recipientUid,description:d.description,amountPaisa:d.amountPaisa,
    financiallyLocked:d.financiallyLocked===true,revision:d.revision,version:d.version,status:d.status as PublicInvoice['status']};
}
export function parseInvoiceLookup(value: unknown, uid: string, id: string, scope?: BillingScope, period?: string) {
  const invoice = record(envelope(value).invoice,uid);
  if (invoice.id !== id || (scope && (invoice.sourceId !== scope.sourceId || invoice.purpose !== scope.purpose ||
      (scope.isRecipient ? invoice.recipientUid !== uid : invoice.payerUid !== uid))) || (period && invoice.period !== period)) throw Error('Invoice reference mismatch.');
  return invoice;
}
export function parseRentHistory(value: unknown, uid: string, sourceId: string, fromMonth: string, toMonth: string, scope?: BillingScope) {
  const d = envelope(value);
  if (d.retroactiveIssuanceEnabled !== false || d.sourceId !== sourceId || d.fromMonth !== fromMonth || d.toMonth !== toMonth || !Array.isArray(d.invoices) || d.invoices.length > 12) throw Error('Invalid rent history response.');
  const seen = new Set<string>();
  return d.invoices.map(raw => {
    const i = record(raw,uid);
    if (i.purpose !== 'rent' || i.sourceId !== sourceId || i.period < fromMonth || i.period > toMonth || seen.has(i.period) ||
        (scope && (scope.purpose !== 'rent' || scope.sourceId !== sourceId || (scope.isRecipient ? i.recipientUid !== uid : i.payerUid !== uid)))) throw Error('Invalid rent history record.');
    seen.add(i.period);
    return i;
  }).sort((a,b)=>b.period.localeCompare(a.period));
}

export type InvoiceDirection = 'incoming' | 'outgoing';
export type InvoiceCandidate = Pick<PublicInvoice,'id'|'purpose'|'sourceId'|'period'|'payerUid'|'recipientUid'|'description'> & {amountPaisa:number|null};
export function invoiceListQuery(direction: InvoiceDirection, cursor: string|null = null) {
  if (direction !== 'incoming' && direction !== 'outgoing') throw Error('Invalid direction.');
  if (cursor !== null && !ID.test(cursor)) throw Error('Invalid page cursor.');
  const params = new URLSearchParams({list:direction});
  if (cursor) params.set('after',cursor);
  return params.toString();
}
export function parseCapability(value:unknown) {
  const d=envelope(value);
  if (typeof d.canWrite !== 'boolean') throw Error('Invalid invoice capability.');
  return d.canWrite;
}
export function parseInvoiceList(value:unknown,uid:string,direction:InvoiceDirection) {
  const d=envelope(value);
  if (d.direction!==direction || !Array.isArray(d.invoices) || d.invoices.length>25 ||
    !(d.nextCursor===null || match(d.nextCursor,ID))) throw Error('Invalid invoice list.');
  const seen=new Set<string>();
  const invoices=d.invoices.map(raw=>{
    const i=record(raw,uid);
    if (seen.has(i.id) || (direction==='incoming'?i.recipientUid:i.payerUid)!==uid) throw Error('Invalid invoice list participant.');
    seen.add(i.id);return i;
  });
  return {invoices,nextCursor:d.nextCursor as string|null,canWrite:parseCapability(d)};
}
export function invoiceCandidateQuery(scope:BillingScope, period?:string) {
  if (!scope.isRecipient || !(scope.purpose==='rent'?RENT.test(scope.sourceId):scope.purpose==='service'&&SERVICE.test(scope.sourceId))) throw Error('Invalid invoice candidate scope.');
  if (scope.purpose==='service' && scope.expired && period!=='term') throw Error('Select the expired service term.');
  return new URLSearchParams({candidate:scope.purpose,sourceId:scope.sourceId,...(period?{period}:{})}).toString();
}
export function parseCandidate(value:unknown,uid:string,scope:BillingScope,now=Date.now(),period?:string) {
  const d=envelope(value), canWrite=parseCapability(d);
  if (d.candidate===null) return {candidate:null,canWrite};
  const c=object(d.candidate);
  if (!scope.isRecipient || c.purpose!==scope.purpose || c.sourceId!==scope.sourceId || c.recipientUid!==uid ||
    (period!==undefined && c.period!==period) ||
    (scope.purpose==='service' && scope.expired && (period!=='term' || c.period!=='term')) ||
    (c.purpose==='rent'?c.period!==(period??currentMonth(now)):c.period!=='term'&&c.period!=='job') ||
    (c.amountPaisa===null ? c.purpose!=='service'||c.period!=='job' : !validPaymentAmount(c.amountPaisa))) throw Error('Invalid invoice candidate.');
  const i=record({...c,amountPaisa:c.amountPaisa??1,mode:'live',currency:'BDT',revision:1,version:1,status:'proposed'},uid);
  const candidate:InvoiceCandidate={id:i.id,purpose:i.purpose,sourceId:i.sourceId,period:i.period,payerUid:i.payerUid,recipientUid:i.recipientUid,description:i.description,amountPaisa:c.amountPaisa as number|null};
  return {candidate,canWrite};
}
export function parseBDT(value:string) {
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) throw Error('Enter a valid BDT amount with up to two decimal places.');
  const [whole,fraction='']=value.split('.');
  const amount=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  if(!validPaymentAmount(amount)) throw Error('Amount is outside the allowed range.');
  return amount;
}
export type ClientAction='void'|'confirm'|'decline'|'withdraw'|'reissue';
export function permittedActions(i:PublicInvoice,uid:string):ClientAction[] {
  if(i.financiallyLocked)return [];
  if(i.status==='confirmed'&&i.recipientUid===uid)return ['void'];
  if(i.status==='proposed') return i.payerUid===uid?['confirm','decline']:i.recipientUid===uid?['withdraw']:[];
  if((i.status==='declined'||i.status==='withdrawn')&&i.recipientUid===uid)return ['reissue'];
  return [];
}
export function issuePayload(c:InvoiceCandidate,uid:string,amount:number,canWrite:boolean,consent:boolean) {
  if(!canWrite||!consent||c.recipientUid!==uid||!validPaymentAmount(amount)||(c.amountPaisa!==null&&c.amountPaisa!==amount))throw Error('Invoice issuance is not permitted.');
  return {action:'issue',purpose:c.purpose,sourceId:c.sourceId,period:c.period,amountPaisa:amount,consent:true};
}
export function actionPayload(i:PublicInvoice,uid:string,action:ClientAction,amount:number,canWrite:boolean,consent:boolean) {
  if(!canWrite||!consent||!permittedActions(i,uid).includes(action)||!validPaymentAmount(amount)||(action!=='reissue'&&amount!==i.amountPaisa)||
    (action==='reissue'&&!(i.purpose==='service'&&i.period==='job')&&amount!==i.amountPaisa))throw Error('Invoice action is not permitted.');
  return {action,invoiceId:i.id,expectedVersion:i.version,amountPaisa:amount,consent:true};
}
