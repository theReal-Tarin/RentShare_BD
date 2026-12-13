/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS test loader. */
const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const rows = new Map();
let writes = 0;
const doc = p => ({ firestore:db, path: p, id: p.split("/").at(-1), collection: n => col(p+'/'+n) });
const col = p => ({ doc: id => doc(p+'/'+id), where(field,op,value) {
  assert.equal(op,'=='); const q={path:p,field,value,after:null,max:26,query:true,where(k,op,v){assert.equal(k,"mode");assert.equal(op,"==");this.mode=v;return this;},orderBy(name){assert.equal(name,'__name__');return this;},limit(n){this.max=n;return this;},startAfter(id){this.after=id;return this;}};return q;
} });
const db = { collection: col, async runTransaction(fn) {
  const pending = []; let writing = false;
  const result = await fn({
    async get(ref) { assert.equal(writing,false,'Reads must precede writes'); if(ref.query){const docs=[...rows.entries()].filter(([p,d])=>p.startsWith(ref.path+'/')&&p.split('/').length===2&&d[ref.field]===ref.value&&d.mode===ref.mode&&(!ref.after||p.split('/')[1]>ref.after)).sort(([a],[b])=>a.localeCompare(b)).slice(0,ref.max).map(([p,d])=>({id:p.split('/')[1],ref:doc(p),data:()=>structuredClone(d)}));return {docs,size:docs.length};} const d=rows.get(ref.path); return {exists:d!==undefined,data:()=>structuredClone(d)}; },
    create(ref,d) { writing=true; assert.ok(!rows.has(ref.path)); pending.push([ref.path,structuredClone(d)]); },
    update(ref,d) { writing=true; assert.ok(rows.has(ref.path)); pending.push([ref.path,{...rows.get(ref.path),...structuredClone(d)}]); }
  });
  for (const [p,d] of pending) rows.set(p,d);
  writes += pending.length;
  return result;
}};
const now = () => Math.floor(Date.now()/1000);
const admin = { getAdminServices: () => ({adminDb:db, adminAuth:{async verifyIdToken(id,revoked){assert.equal(revoked,true); if(id==='revoked')throw Error(); return {uid:id,email_verified:id!=='unverified',auth_time:now()};}}}) };
const services = {isServiceType:v=>['broadband','job','utility'].includes(v),isOfficialUtility:v=>v==='utility',getServiceDefinition:v=>({mode:v==='broadband'?'subscription':'service_request',label:v})};
const cache = new Map();
function load(file) {
  if(cache.has(file))return cache.get(file);
  const result=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});
  assert.equal(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
  const mod={exports:{}};cache.set(file,mod.exports);
  const localRequire=id=>{
    if(id==='next/server')return {NextResponse:{json:(d,o)=>Response.json(d,o)}};
    if(id==='server-only')return {};
    if(id==='node:crypto')return require(id);
    if(id.endsWith('/firebaseAdmin'))return admin;
    if(id.endsWith('/serviceCatalog'))return services;
    if(id.startsWith('.'))return load(path.resolve(path.dirname(file),id+'.ts'));
    throw Error('Unexpected import '+id);
  };
  new Function('require','module','exports',result.outputText)(localRequire,mod,mod.exports);
  return mod.exports;
}
const api=load(path.join(root,'app/api/production-payment-invoices/route.ts'));
const {productionInvoiceId}=load(path.join(root,'app/lib/productionInvoicePolicy.ts'));
const property='P'.repeat(20), source=property+'_tenant', service='S'.repeat(20);
const period=new Date(Date.now()+21600000).toISOString().slice(0,7);
const rent={purpose:'rent',sourceId:source,period};
const iid=productionInvoiceId(rent), ref='paymentInvoices/'+iid;
const issue={action:'issue',...rent,amountPaisa:100000,consent:true};
const act=(action,version,amountPaisa=100000)=>({action,invoiceId:iid,expectedVersion:version,amountPaisa,consent:true});
const envKeys=['PAYMENT_LIVE_ENABLED','NODE_ENV','PAYMENT_PRODUCTION_INVOICES_ENABLED','PAYMENT_INVOICES_ENABLED'];
const previous=Object.fromEntries(envKeys.map(k=>[k,process.env[k]]));
after(()=>{for(const k of envKeys){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}});
beforeEach(()=>{
  rows.clear();writes=0;process.env.PAYMENT_LIVE_ENABLED='false';process.env.NODE_ENV='production';process.env.PAYMENT_PRODUCTION_INVOICES_ENABLED='true';process.env.PAYMENT_INVOICES_ENABLED='false';
  for(const [id,role] of [['tenant','tenant'],['landlord','landlord'],['provider','service_provider'],['other','landlord'],['unverified','tenant']])rows.set('users/'+id,{role});
  rows.set('rentalAgreements/'+source,{status:'active',currency:'BDT',tenantId:'tenant',landlordId:'landlord',propertyId:property,monthlyRentPaisa:100000,activatedAt:Date.now()-60000,propertyTitle:'Flat'});
  rows.set('rentalOccupancy/'+property,{agreementId:source,tenantId:'tenant',landlordId:'landlord'});
  rows.set('properties/'+property,{ownerId:'landlord'});
  rows.set('serviceHiringRequests/'+service,{status:'active',serviceType:'broadband',serviceMode:'subscription',startAt:Date.now()-60000,endAt:Date.now()+600000,hirerId:'tenant',providerId:'provider',priceAmount:800});
});
async function call(uid,body,query=''){
  const request=new Request('http://localhost/api/production-payment-invoices'+query,{method:body?'POST':'GET',headers:{...(uid?{Authorization:'Bearer '+uid}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const r=await api[body?'POST':'GET'](request);assert.equal(r.headers.get('cache-control'),'private, no-store');return [r.status,await r.json()];
}
test('authentication and verified email required',async()=>{assert.equal((await call(null,issue))[0],401);assert.equal((await call('revoked'))[0],401);assert.equal((await call('unverified'))[0],403);assert.equal(writes,0);});
test('writes off by default; legacy invoices and development block writes',async()=>{delete process.env.PAYMENT_PRODUCTION_INVOICES_ENABLED;assert.equal((await call('landlord',issue))[0],503);process.env.PAYMENT_PRODUCTION_INVOICES_ENABLED='true';process.env.PAYMENT_INVOICES_ENABLED='true';assert.equal((await call('landlord',issue))[0],503);process.env.PAYMENT_INVOICES_ENABLED='false';process.env.NODE_ENV='development';assert.equal((await call('landlord',issue))[0],503);assert.equal(writes,0);});
test('rent invoice and history created; never paid',async()=>{const [s,b]=await call('landlord',issue);assert.equal(s,201);assert.equal(b.invoice.status,'proposed');assert.equal(b.checkoutEnabled,false);assert.equal(rows.get(ref).recipientUid,'landlord');assert.equal(rows.get(ref+'/history/1').actorUid,'landlord');assert.equal(writes,2);});
test('duplicate issue and invalid amount or actor rejected',async()=>{assert.equal((await call('landlord',{...issue,amountPaisa:1}))[0],409);assert.equal((await call('other',issue))[0],409);assert.equal((await call('tenant',issue))[0],409);assert.equal(writes,0);assert.equal((await call('landlord',issue))[0],201);assert.equal((await call('landlord',issue))[0],409);assert.equal(writes,2);});
test('only participants read invoice; reject query and secret fields',async()=>{await call('landlord',issue);assert.equal((await call('tenant',null,'?invoiceId='+iid))[0],200);assert.equal((await call('other',null,'?invoiceId='+iid))[0],404);assert.equal((await call('tenant',null,'?uid=landlord'))[0],400);assert.equal((await call('tenant',{...act('confirm',1),recipientUid:'other'}))[0],400);assert.equal(writes,2);});
test('confirmation checks amount and expected version, does not mark paid',async()=>{await call('landlord',issue);assert.equal((await call('landlord',act('confirm',1)))[0],404);assert.equal((await call('tenant',act('confirm',1,1)))[0],409);assert.equal((await call('tenant',act('confirm',2)))[0],409);const [s,b]=await call('tenant',act('confirm',1));assert.equal(s,200);assert.equal(b.invoice.status,'confirmed');assert.equal(rows.get(ref+'/history/1').status,'proposed');assert.equal(rows.get(ref+'/history/2').status,'confirmed');assert.equal((await call('landlord',act('reissue',2)))[0],409);assert.equal(writes,4);});
test('decline then reissue keeps immutable history and fixed rent amount',async()=>{await call('landlord',issue);assert.equal((await call('tenant',act('decline',1)))[0],200);assert.equal((await call('landlord',act('reissue',2,120000)))[0],409);const [s,b]=await call('landlord',act('reissue',2));assert.equal(s,200);assert.equal(b.invoice.revision,2);assert.equal(b.invoice.version,3);assert.equal(rows.get(ref+'/history/2').status,'declined');assert.equal((await call('tenant',act('confirm',1)))[0],409);assert.equal(writes,6);});
test('withdraw allowed after expiry; reissue requires eligible agreement',async()=>{await call('landlord',issue);rows.get('rentalAgreements/'+source).status='ended';assert.equal((await call('landlord',act('withdraw',1)))[0],200);assert.equal((await call('landlord',act('reissue',2)))[0],409);assert.equal(writes,4);});
test('occupancy and source generation checked',async()=>{rows.get('rentalOccupancy/'+property).landlordId='other';assert.equal((await call('landlord',issue))[0],409);rows.get('rentalOccupancy/'+property).landlordId='landlord';await call('landlord',issue);rows.get('rentalAgreements/'+source).activatedAt+=1;assert.equal((await call('tenant',act('confirm',1)))[0],409);assert.equal(writes,2);});
test('restricted participant and history mismatch fail closed',async()=>{rows.set('accountRestrictions/tenant',{disabled:true,minAuthTime:0});assert.equal((await call('landlord',issue))[0],403);rows.delete('accountRestrictions/tenant');await call('landlord',issue);rows.delete(ref+'/history/1');assert.equal((await call('tenant',act('confirm',1)))[0],409);assert.equal(writes,2);});
test('subscription uses fixed price; variable completed job requires payer consent',async()=>{const b={action:'issue',purpose:'service',sourceId:service,period:'term',amountPaisa:80000,consent:true};assert.equal((await call('provider',{...b,amountPaisa:1}))[0],409);assert.equal((await call('provider',b))[0],201);rows.set('serviceHiringRequests/'+service,{status:'completed',serviceType:'job',serviceMode:'service_request',startAt:Date.now()-60000,completedAt:Date.now()-1000,hirerId:'tenant',providerId:'provider'});const [s,r]=await call('provider',{...b,period:'job',amountPaisa:50000});assert.equal(s,201);assert.equal(r.invoice.status,'proposed');assert.equal((await call('tenant',{action:'confirm',invoiceId:r.invoice.id,expectedVersion:1,amountPaisa:50001,consent:true}))[0],409);assert.equal((await call('tenant',{action:'confirm',invoiceId:r.invoice.id,expectedVersion:1,amountPaisa:50000,consent:true}))[0],200);});
test('no future or past rent and no official utility billing',async()=>{assert.equal((await call('landlord',{...issue,period:'1900-01'}))[0],409);rows.get('serviceHiringRequests/'+service).serviceType='utility';assert.equal((await call('provider',{action:'issue',purpose:'service',sourceId:service,period:'term',amountPaisa:80000,consent:true}))[0],409);assert.equal(writes,0);});

// Historical read fixtures model invoices issued in earlier months, never retroactive writes.
const previousMonth = new Date(Date.UTC(Number(period.slice(0,4)), Number(period.slice(5,7))-2, 1)).toISOString().slice(0,7);
const historyQuery = (from=previousMonth,to=period,src=source) => '?'+new URLSearchParams({purpose:'rent',sourceId:src,fromMonth:from,toMonth:to});
async function seedHistorical(status='confirmed') {
  assert.equal((await call('landlord',issue))[0],201);
  const older={...rows.get(ref),period:previousMonth,status,version:2};
  const oldId=productionInvoiceId({...rent,period:previousMonth});
  const oldRef='paymentInvoices/'+oldId;
  rows.set(oldRef,older);
  rows.set(oldRef+'/history/1',{...older,version:1,status:'proposed',actorUid:'landlord',action:'issue'});
  rows.set(oldRef+'/history/2',{...older,actorUid:'tenant',action:'confirm'});
  return oldRef;
}
test('history lists only existing participant invoices newest first even after tenancy ends',async()=>{
  await seedHistorical();
  rows.get('rentalAgreements/'+source).status='ended';
  rows.delete('rentalOccupancy/'+property);
  for(const user of ['tenant','landlord']){
    const [s,b]=await call(user,null,historyQuery());
    assert.equal(s,200);assert.deepEqual(b.invoices.map(i=>i.period),[period,previousMonth]);
    assert.equal(b.invoices[1].status,'confirmed');assert.equal(b.checkoutEnabled,false);
    assert.equal(b.retroactiveIssuanceEnabled,false);
  }
  assert.equal(writes,2);
});
test('missing historical months do not create invoices or obligations',async()=>{
  const [s,b]=await call('tenant',null,historyQuery());
  assert.equal(s,200);assert.deepEqual(b.invoices,[]);assert.equal(writes,0);
});
test('unrelated accounts cannot discover invoice existence',async()=>{
  await seedHistorical();const [s,b]=await call('other',null,historyQuery());
  assert.equal(s,200);assert.deepEqual(b.invoices,[]);assert.equal(writes,2);
});
test('invalid, future, reversed, oversized and mixed history queries rejected',async()=>{
  for(const q of [historyQuery('2026-13'),historyQuery(period,previousMonth),historyQuery('2000-01'),historyQuery(period,'9999-12'),historyQuery()+'&invoiceId='+iid,historyQuery()+'&fromMonth='+period,historyQuery(previousMonth,period,'a/b')])assert.equal((await call('tenant',null,q))[0],400);
  assert.equal(writes,0);
});
test('history excludes sandbox records and returns no unknown metadata',async()=>{
  const oldRef=await seedHistorical();rows.get(oldRef).mode='sandbox';rows.get(ref).privateSecret='not-public';
  const [s,b]=await call('tenant',null,historyQuery());assert.equal(s,200);assert.equal(b.invoices.length,1);assert.ok(!JSON.stringify(b).includes('not-public'));assert.equal(writes,2);
});
test('missing or inconsistent historical snapshot fails closed',async()=>{
  const oldRef=await seedHistorical();rows.get(oldRef+'/history/2').amountPaisa=1;
  assert.equal((await call('tenant',null,historyQuery()))[0],409);
  rows.delete(oldRef+'/history/2');assert.equal((await call('tenant',null,historyQuery()))[0],409);assert.equal(writes,2);
});
test('historical read requires verified and unrestricted session even with writes disabled',async()=>{
  await seedHistorical();delete process.env.PAYMENT_PRODUCTION_INVOICES_ENABLED;
  assert.equal((await call('tenant',null,historyQuery()))[0],200);
  assert.equal((await call(null,null,historyQuery()))[0],401);assert.equal((await call('unverified',null,historyQuery()))[0],403);
  rows.set('accountRestrictions/tenant',{disabled:true,minAuthTime:0});assert.equal((await call('tenant',null,historyQuery()))[0],403);assert.equal(writes,2);
});

const candidateQuery='?'+new URLSearchParams({candidate:'rent',sourceId:source});
test('candidate reads authoritative fixed amount, only owner, no writes',async()=>{
 const [s,b]=await call('landlord',null,candidateQuery);assert.equal(s,200);assert.equal(b.candidate.id,iid);assert.equal(b.candidate.amountPaisa,100000);assert.equal(b.canWrite,true);assert.equal((await call('other',null,candidateQuery))[1].candidate,null);assert.equal((await call('tenant',null,candidateQuery))[0],404);assert.equal(writes,0);
});
test('candidate respects occupancy and duplicates, disabled flag and restrictions',async()=>{
 delete process.env.PAYMENT_PRODUCTION_INVOICES_ENABLED;assert.equal((await call('landlord',null,candidateQuery))[1].canWrite,false);
 process.env.PAYMENT_PRODUCTION_INVOICES_ENABLED='true'; rows.set('accountRestrictions/tenant',{disabled:true,minAuthTime:0});assert.equal((await call('landlord',null,candidateQuery))[1].candidate,null);rows.delete('accountRestrictions/tenant');
 rows.get('rentalOccupancy/'+property).landlordId='other';assert.equal((await call('landlord',null,candidateQuery))[1].candidate,null);rows.get('rentalOccupancy/'+property).landlordId='landlord';await call('landlord',issue);assert.equal((await call('landlord',null,candidateQuery))[1].candidate,null);assert.equal(writes,2);
});
test('list isolates participant and direction, excludes legacy, no writes',async()=>{
 await call('landlord',issue);rows.set('paymentInvoices/'+'a'.repeat(64),{mode:'sandbox',payerUid:'tenant',recipientUid:'landlord'});rows.get(ref).privateSecret='hidden';
 for(const [u,d] of [['tenant','outgoing'],['landlord','incoming']]){const [s,b]=await call(u,null,'?list='+d);assert.equal(s,200);assert.deepEqual(b.invoices.map(i=>i.id),[iid]);assert.ok(!JSON.stringify(b).includes('hidden'));}
 assert.deepEqual((await call('other',null,'?list=incoming'))[1].invoices,[]);assert.deepEqual((await call('tenant',null,'?list=incoming'))[1].invoices,[]);assert.equal(writes,2);
});
test('list never exposes a sandbox cursor, and paginates live rows exactly once',async()=>{
 await call('landlord',issue);
 for(let n=0;n<30;n++)rows.set('paymentInvoices/'+n.toString(16).padStart(64,'0'),{mode:'sandbox',payerUid:'tenant',recipientUid:'landlord'});
 const [s,b]=await call('tenant',null,'?list=outgoing');assert.equal(s,200);assert.equal(b.nextCursor,null);assert.deepEqual(b.invoices.map(i=>i.id),[iid]);
 const ids=[iid];
 for(let n=0;n<30;n++){
   const sourceId=String(n).padStart(20,'0')+'_tenant';
   const id=productionInvoiceId({...rent,sourceId});ids.push(id);
   for(const suffix of ['', '/history/1'])rows.set('paymentInvoices/'+id+suffix,{...rows.get(ref+suffix),sourceId});
 }
 const page=(await call('tenant',null,'?list=outgoing'))[1];
 assert.equal(page.invoices.length,25);assert.equal(page.nextCursor,ids.sort()[24]);
 const [t,c]=await call('tenant',null,'?list=outgoing&after='+page.nextCursor);assert.equal(t,200);assert.equal(c.nextCursor,null);
 assert.deepEqual([...page.invoices,...c.invoices].map(i=>i.id),ids);
});
test('list and direct lookup reject inconsistent history and malformed queries',async()=>{
 await call('landlord',issue);rows.get(ref+'/history/1').description='changed';assert.equal((await call('tenant',null,'?list=outgoing'))[0],409);assert.equal((await call('tenant',null,'?invoiceId='+iid))[0],409);
 for(const q of ['?list=all','?list=outgoing&after=x','?list=outgoing&list=incoming','?list=outgoing&uid=other','?candidate=rent&sourceId='+source+'&list=outgoing'])assert.equal((await call('tenant',null,q))[0],400);
});

test('a proposal by a landlord cannot substantiate a confirmed historical invoice',async()=>{
  const oldRef=await seedHistorical();
  Object.assign(rows.get(oldRef+'/history/2'),{actorUid:'landlord',action:'issue'});
  assert.equal((await call('tenant',null,historyQuery()))[0],409);
});
test('missing live switch disables writes',async()=>{
  delete process.env.PAYMENT_LIVE_ENABLED;
  assert.equal((await call('landlord',issue))[0],503);
});
