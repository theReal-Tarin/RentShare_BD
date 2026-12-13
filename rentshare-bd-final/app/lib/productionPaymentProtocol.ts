// Gateway-neutral payment invariants. No network, database writes or trust in
// browser callbacks. Only a future approved server-side adapter may call this.
export type PaymentBinding = Readonly<{
  invoiceId: string; invoiceVersion: number; payerUid: string; recipientUid: string;
  merchantRevision: string; merchantReference: string; amountPaisa: number;
  currency: 'BDT'; method: 'bkash'; attemptId: string;
}>;
export type PaymentAttempt = PaymentBinding & Readonly<{
  state: 'reserved'|'redirect_ready'|'uncertain'|'settlement_candidate'|'terminal_unpaid';
  providerPaymentId: string|null; providerTransactionId: string|null;
}>;
const uid=/^[A-Za-z0-9_-]{1,128}$/;
const reference=/^[A-Za-z0-9_-]{1,128}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function valid(v:unknown,re:RegExp):v is string {return typeof v==='string'&&re.test(v);}
export function reservePaymentBinding(b:PaymentBinding):PaymentAttempt {
  if(!valid(b.invoiceId,/^[a-f0-9]{64}$/)||!Number.isSafeInteger(b.invoiceVersion)||b.invoiceVersion<1||!valid(b.payerUid,uid)||!valid(b.recipientUid,uid)||b.payerUid===b.recipientUid||!valid(b.merchantRevision,uuid)||!valid(b.attemptId,uuid)||!valid(b.merchantReference,reference)||!Number.isSafeInteger(b.amountPaisa)||b.amountPaisa<1||b.amountPaisa>100000000||b.currency!=='BDT'||b.method!=='bkash')throw Error('Invalid payment binding.');
  return {invoiceId:b.invoiceId,invoiceVersion:b.invoiceVersion,payerUid:b.payerUid,recipientUid:b.recipientUid,merchantRevision:b.merchantRevision,merchantReference:b.merchantReference,amountPaisa:b.amountPaisa,currency:b.currency,method:b.method,attemptId:b.attemptId,state:'reserved',providerPaymentId:null,providerTransactionId:null};
}
export function recordCreation(a:PaymentAttempt, outcome:{kind:'uncertain'}|{kind:'created';providerPaymentId:string}):PaymentAttempt {
  if(a.state!=='reserved')throw Error('Attempt already started; reconcile instead of creating again.');
  if(outcome.kind==='uncertain')return {...a,state:'uncertain'};
  if(outcome.kind!=='created'||!valid(outcome.providerPaymentId,reference))throw Error('Invalid provider payment reference.');
  return {...a,state:'redirect_ready',providerPaymentId:outcome.providerPaymentId};
}
// This input is NOT proof by itself. The future adapter must obtain it by an
// independent authenticated provider query, validate provider semantics, and
// bind merchant ownership. Do not pass browser or webhook data to this function.
export type ProviderObservation=Readonly<{
  invoiceId:string; invoiceVersion:number; attemptId:string; merchantRevision:string;
  merchantReference:string; recipientUid:string; amountPaisa:number; currency:string;
  providerPaymentId:string; outcome:'completed'|'terminal_unpaid'|'unknown';
  providerTransactionId?:string;
}>;
export function evaluateProviderObservation(a:PaymentAttempt,o:ProviderObservation):PaymentAttempt {
  if(!['redirect_ready','uncertain','settlement_candidate','terminal_unpaid'].includes(a.state))throw Error('Creation has not been recorded.');
  // An uncertain creation without a known payment reference requires an approved
  // provider recovery mechanism; do not attach an arbitrary reference here.
  if(!a.providerPaymentId||o.providerPaymentId!==a.providerPaymentId||o.invoiceId!==a.invoiceId||o.invoiceVersion!==a.invoiceVersion||o.attemptId!==a.attemptId||o.merchantRevision!==a.merchantRevision||o.merchantReference!==a.merchantReference||o.recipientUid!==a.recipientUid||o.amountPaisa!==a.amountPaisa||o.currency!==a.currency)throw Error('Provider observation requires review.');
  if(o.outcome==='completed'){
    if(!valid(o.providerTransactionId,reference)||a.state==='terminal_unpaid'||(a.providerTransactionId!==null&&a.providerTransactionId!==o.providerTransactionId))throw Error('Conflicting provider outcome.');
    return {...a,state:'settlement_candidate',providerTransactionId:o.providerTransactionId};
  }
  if(a.state==='settlement_candidate'||a.state==='terminal_unpaid'){
    if(a.state==='terminal_unpaid'&&o.outcome==='terminal_unpaid'&&o.providerTransactionId===undefined)return a;
    throw Error('Conflicting provider outcome.');
  }
  if(o.providerTransactionId!==undefined)throw Error('Unexpected transaction reference.');
  if(o.outcome==='terminal_unpaid')return {...a,state:'terminal_unpaid'};
  if(o.outcome==='unknown')return {...a,state:'uncertain'};
  throw Error('Unknown provider outcome.');
}
// settlement_candidate is deliberately NOT paid. A separate atomic settlement
// transaction must deduplicate provider references and post invoice + both ledgers.
