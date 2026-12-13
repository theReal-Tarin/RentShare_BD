/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS test loader. */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
function load(name) {
  const src=fs.readFileSync(path.join(__dirname,'../app/lib',name+'.ts'),'utf8');
  const output=ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});
  assert.equal(output.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
  const mod={exports:{}};
  new Function('require','module','exports',output.outputText)(id=>{assert.equal(id,'./paymentDomain');return load('paymentDomain');},mod,mod.exports);
  return mod.exports;
}
const c=load('productionInvoiceClient');
const src='a'.repeat(20)+'_tenant', id='b'.repeat(64);
const i={id,purpose:'rent',sourceId:src,period:'2026-11',payerUid:'tenant',recipientUid:'landlord',description:'Rent',amountPaisa:100000,revision:1,version:2,status:'confirmed',currency:'BDT',mode:'live'};
const body={invoice:i,checkoutEnabled:false};
const hist={invoices:[i],sourceId:src,fromMonth:'2026-10',toMonth:'2026-12',checkoutEnabled:false,retroactiveIssuanceEnabled:false};
const parse=(h=hist)=>c.parseRentHistory(h,'tenant',src,'2026-10','2026-12');
test('lookup accepts only public participant metadata',()=>{const r=c.parseInvoiceLookup({...body,invoice:{...i,secret:'hidden'}},'tenant',id);assert.equal(r.status,'confirmed');assert.equal(r.secret,undefined);assert.throws(()=>c.parseInvoiceLookup(body,'other',id));});
test('sandbox, paid, malformed and enabled checkout rejected',()=>{for(const invoice of [{...i,mode:'sandbox'},{...i,status:'paid'},{...i,amountPaisa:0},{...i,version:0},{...i,description:42}])assert.throws(()=>c.parseInvoiceLookup({...body,invoice},'tenant',id));assert.throws(()=>c.parseInvoiceLookup({...body,checkoutEnabled:true},'tenant',id));});
test('wrong invoice or scope rejected',()=>{assert.throws(()=>c.parseInvoiceLookup(body,'tenant','c'.repeat(64)));assert.throws(()=>c.parseInvoiceLookup(body,'tenant',id,{purpose:'rent',sourceId:src,isRecipient:true}));});
test('history sorts and missing records remain empty',()=>{assert.equal(parse({...hist,invoices:[i,{...i,id:'c'.repeat(64),period:'2026-12'}]})[0].period,'2026-12');assert.deepEqual(parse({...hist,invoices:[]}),[]);});
test('history rejects wrong source, range, duplicates and enabled issuance',()=>{for(const h of [{...hist,sourceId:'wrong'},{...hist,toMonth:'2027-01'},{...hist,invoices:[i,i]},{...hist,invoices:[{...i,period:'2026-09'}]},{...hist,retroactiveIssuanceEnabled:true}])assert.throws(()=>parse(h));});
test('query validation uses Dhaka month and limits range',()=>{const now=Date.parse('2026-12-31T18:30:00Z');assert.equal(c.currentMonth(now),'2027-01');assert.ok(c.rentHistoryQuery(src,'2026-02','2027-01',now));for(const [a,b] of [['2026-01','2027-01'],['2027-01','2026-12'],['2027-02','2027-02'],['2026-13','2027-01']])assert.throws(()=>c.rentHistoryQuery(src,a,b,now));assert.throws(()=>c.invoiceQuery('a/b'));});
test('service identity matches server hash for both periods',async()=>{const s='s'.repeat(20);for(const p of ['term','job'])assert.equal(await c.serviceInvoiceId(s,p),createHash('sha256').update(JSON.stringify(['live-invoice-v1','service',s,p])).digest('hex'));await assert.rejects(c.serviceInvoiceId('bad','job'));});

test('list pages validate direction cursor and duplicate metadata',()=>{const b={direction:'outgoing',invoices:[i],nextCursor:id,canWrite:false,checkoutEnabled:false};assert.equal(c.parseInvoiceList(b,'tenant','outgoing').nextCursor,id);assert.throws(()=>c.parseInvoiceList({...b,invoices:[i,i]},'tenant','outgoing'));assert.throws(()=>c.parseInvoiceList(b,'landlord','outgoing'));assert.throws(()=>c.invoiceListQuery('outgoing','bad'));});
test('candidate enforces current period and recipient, fixed amount immutable',()=>{const scope={purpose:'rent',sourceId:src,isRecipient:true};const d={candidate:{...i,period:'2026-12'},canWrite:true,checkoutEnabled:false};const {candidate}=c.parseCandidate(d,'landlord',scope,Date.parse('2026-12-12T00:00:00Z'));assert.equal(c.issuePayload(candidate,'landlord',100000,true,true).amountPaisa,100000);assert.throws(()=>c.issuePayload(candidate,'landlord',1,true,true));assert.throws(()=>c.issuePayload(candidate,'landlord',100000,false,true));assert.throws(()=>c.parseCandidate(d,'tenant',scope,Date.parse('2026-12-12T00:00:00Z')));});
test('BDT parser rejects ambiguous amounts and uses exact integer paisa',()=>{assert.equal(c.parseBDT('123.45'),12345);for(const v of ['1.001','-1','0','1e3','1,000','1000000.01'])assert.throws(()=>c.parseBDT(v));});
test('action payload requires current version, participant, permission and consent',()=>{const proposed={...i,status:'proposed'};assert.deepEqual(c.permittedActions(proposed,'tenant'),['confirm','decline']);assert.equal(c.actionPayload(proposed,'tenant','confirm',100000,true,true).expectedVersion,2);for(const [u,a,m,w,k] of [['other','confirm',100000,true,true],['tenant','confirm',1,true,true],['tenant','confirm',100000,false,true],['tenant','confirm',100000,true,false]])assert.throws(()=>c.actionPayload(proposed,u,a,m,w,k));assert.throws(()=>c.actionPayload({...i,status:'declined'},'landlord','reissue',1,true,true));});
