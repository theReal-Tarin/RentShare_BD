/* eslint-disable @typescript-eslint/no-require-imports -- Isolated CommonJS test harness. */
const {test,beforeEach,afterEach}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const root=path.join(__dirname,'..');
let db, token, checked, reads;
const cache=new Map();
function load(file) {
  if(cache.has(file))return cache.get(file);
  const source=fs.readFileSync(path.join(root,file+'.ts'),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});
  assert.equal(compiled.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
  const mod={exports:{}};
  const localRequire=id=>id==='server-only'?{}:id==='next/server'?{NextResponse:{json:(body,options)=>Response.json(body,options)}}:
    id.endsWith('/firebaseAdmin')?{getAdminServices:()=>({adminDb:db,adminAuth:{verifyIdToken:async (value,revoked)=>{checked=revoked;if(value!=='fixture-token'||!token)throw Error('invalid');return token;}}})}:
    id.startsWith('.')?load(path.posix.normalize(path.posix.join(path.posix.dirname(file),id))):require(id);
  new Function('require','module','exports',compiled.outputText)(localRequire,mod,mod.exports);
  cache.set(file,mod.exports);return mod.exports;
}
const api=load('app/api/production-merchant-review/route');
const rev='12345678-1234-1234-1234-123456789abc';
const base='paymentSettings/merchant-a/methods/bkash';
const current=base+'/liveConfig/current';
const review=base+'/liveVerification/'+rev;
const original=process.env.ADMIN_ALLOWED_UIDS;
beforeEach(()=>{
  reads=[];checked=false;
  token={uid:'review-admin',email_verified:true,auth_time:Math.floor(Date.now()/1000)};
  process.env.ADMIN_ALLOWED_UIDS='review-admin';
  const common={ownerUid:'merchant-a',method:'bkash',mode:'live',revision:rev,merchantReference:'merchant-ref'};
  const docs=new Map([['users/merchant-a',{role:'landlord'}],[current,{...common,schemaVersion:2,status:'pending_verification',enabled:false,unexpected:'do-not-return'}],[review,{...common,schemaVersion:1,status:'awaiting_provider_confirmation',checkoutEnabled:false,createdAtMs:Date.now(),unexpected:'do-not-return'}]]);
  const snap=p=>{reads.push(p);return {exists:docs.has(p),data:()=>structuredClone(docs.get(p))};};
  function ref(p){return {p,collection:n=>ref(p+'/'+n),doc:n=>ref(p+'/'+n),get:async()=>snap(p)};}
  db={docs,collection:n=>ref(n),runTransaction:async fn=>fn({get:async r=>snap(r.p)})};
});
afterEach(()=>{if(original===undefined)delete process.env.ADMIN_ALLOWED_UIDS;else process.env.ADMIN_ALLOWED_UIDS=original;});
function req(body,auth=true,query=''){return new Request('https://example.invalid/api/production-merchant-review'+query,{method:body===undefined?'GET':'POST',headers:{...(auth?{Authorization:'Bearer fixture-token'}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});}
const lookup={action:'lookup',merchantUid:'merchant-a'};
test('unauthenticated and revoked sessions rejected',async()=>{assert.equal((await api.GET(req(undefined,false))).status,401);token=null;assert.equal((await api.POST(req(lookup))).status,401);assert.equal(checked,true);});
test('non-admin and empty allowlist denied without merchant reads',async()=>{token.uid='merchant-a';assert.equal((await api.POST(req(lookup))).status,403);token.uid='review-admin';delete process.env.ADMIN_ALLOWED_UIDS;assert.equal((await api.GET(req())).status,403);assert.equal(reads.length,0);});
test('unverified and restricted administrators denied',async()=>{token.email_verified=false;assert.equal((await api.GET(req())).status,403);token.email_verified=true;db.docs.set('accountRestrictions/review-admin',{disabled:true,minAuthTime:0});assert.equal((await api.POST(req(lookup))).status,403);});
test('stale auth allows capability check but denies lookup',async()=>{token.auth_time-=901;assert.equal((await (await api.GET(req())).json()).recentAuthentication,false);assert.equal((await api.POST(req(lookup))).status,403);});
test('capability reads no merchant records',async()=>{const r=await api.GET(req());assert.equal(r.status,200);assert.deepEqual(await r.json(),{allowed:true,recentAuthentication:true,checkoutEnabled:false});assert.deepEqual(reads,['accountRestrictions/review-admin']);});
test('invalid lookup, extra fields, approval and query parameters rejected',async()=>{for(const b of [{action:'approve',merchantUid:'merchant-a'},{...lookup,enabled:true},{...lookup,merchantUid:'a/b'}])assert.equal((await api.POST(req(b))).status,400);assert.equal((await api.GET(req(undefined,true,'?uid=merchant-a'))).status,400);});
test('self review denied',async()=>{assert.equal((await api.POST(req({...lookup,merchantUid:'review-admin'}))).status,403);});
test('matched current case returns only metadata, no writes or credential reads',async()=>{const before=structuredClone(db.docs);const r=await api.POST(req(lookup));assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');const data=await r.json();assert.equal(data.revision,rev);assert.equal(data.checkoutEnabled,false);assert.equal(data.status,'awaiting_provider_confirmation');assert.equal(Object.keys(data).length,9);assert.ok(!JSON.stringify(data).includes('do-not-return'));assert.ok(!reads.some(p=>p.startsWith('paymentCredentials/')));assert.deepEqual(db.docs,before);});
test('no current configuration or tenant target denied',async()=>{db.docs.delete(current);assert.equal((await api.POST(req(lookup))).status,404);db.docs.set('users/merchant-a',{role:'tenant'});assert.equal((await api.POST(req(lookup))).status,404);});
test('missing, mismatched or already enabled case fails closed',async()=>{const saved=db.docs.get(review);db.docs.delete(review);assert.equal((await api.POST(req(lookup))).status,409);db.docs.set(review,{...saved,merchantReference:'different'});assert.equal((await api.POST(req(lookup))).status,409);db.docs.set(review,{...saved,checkoutEnabled:true});assert.equal((await api.POST(req(lookup))).status,409);});
test('disabled merchant flagged, never approved',async()=>{db.docs.set('accountRestrictions/merchant-a',{disabled:true,minAuthTime:0});const d=await (await api.POST(req(lookup))).json();assert.equal(d.accountRestricted,true);assert.equal(d.checkoutEnabled,false);});
