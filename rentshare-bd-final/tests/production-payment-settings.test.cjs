/* eslint-disable @typescript-eslint/no-require-imports -- Isolated CommonJS test harness. */
const {test,beforeEach,afterEach}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const root=path.join(__dirname,'..');
let db, token, revokedChecked;
const cache=new Map();
function load(file) {
  if(cache.has(file))return cache.get(file);
  const source=fs.readFileSync(path.join(root,file+'.ts'),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});
  assert.equal(compiled.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
  const mod={exports:{}};
  const localRequire=id=>id==='server-only'?{}:id==='next/server'?{NextResponse:{json:(body,options)=>Response.json(body,options)}}:
    id.endsWith('/firebaseAdmin')?{getAdminServices:()=>({adminDb:db,adminAuth:{verifyIdToken:async (value,revoked)=>{revokedChecked=revoked;if(value!=='test-token'||!token)throw Error('invalid');return token;}}})}:
    id.startsWith('.')?load(path.posix.normalize(path.posix.join(path.posix.dirname(file),id))):require(id);
  new Function('require','module','exports',compiled.outputText)(localRequire,mod,mod.exports);
  cache.set(file,mod.exports);return mod.exports;
}
const api=load('app/api/production-payment-settings/route');
function database(){
  const docs=new Map([['users/merchant-a',{role:'landlord'}],['users/merchant-b',{role:'service_provider'}]]);
  const snap=p=>({exists:docs.has(p),data:()=>structuredClone(docs.get(p))});
  function ref(p){return {p,collection:n=>ref(p+'/'+n),doc:n=>ref(p+'/'+n),get:async()=>snap(p)};}
  return {docs,collection:n=>ref(n),runTransaction:async fn=>{const writes=[];const result=await fn({get:async r=>snap(r.p),create:(r,v)=>{if(docs.has(r.p))throw Error('exists');writes.push([r.p,v]);},set:(r,v)=>writes.push([r.p,v])});for(const [p,v] of writes)docs.set(p,structuredClone(v));return result;}};
}
const names=['PAYMENT_LIVE_ENABLED','NODE_ENV','PAYMENT_PRODUCTION_ONBOARDING_ENABLED','PAYMENT_VAULT_KEYS','PAYMENT_VAULT_ACTIVE_KEY_ID','PAYMENT_VAULT_NAMESPACE','PAYMENT_CREDENTIAL_KEY'];
const old=Object.fromEntries(names.map(n=>[n,process.env[n]]));
beforeEach(()=>{db=database();token={uid:'merchant-a',email_verified:true,auth_time:Math.floor(Date.now()/1000)};revokedChecked=false;process.env.NODE_ENV='production';process.env.PAYMENT_LIVE_ENABLED='false';process.env.PAYMENT_PRODUCTION_ONBOARDING_ENABLED='true';process.env.PAYMENT_VAULT_NAMESPACE='rentshare-production-isolated-tests';process.env.PAYMENT_VAULT_KEYS=JSON.stringify({test1:'34'.repeat(32)});process.env.PAYMENT_VAULT_ACTIVE_KEY_ID='test1';delete process.env.PAYMENT_CREDENTIAL_KEY;});
afterEach(()=>{for(const n of names){if(old[n]===undefined)delete process.env[n];else process.env[n]=old[n];}});
const credentials={appKey:'fixture-app',appSecret:'fixture-secret',username:'fixture-user',password:'fixture-password'};
const body=(changes={})=>({action:'save',merchantReference:'merchant-ref',expectedRevision:null,consent:true,credentials,...changes});
function request(payload,auth=true,query=''){return new Request('https://example.invalid/api/production-payment-settings'+query,{method:payload===undefined?'GET':'POST',headers:{...(auth?{Authorization:'Bearer test-token'}:{}),...(payload!==undefined?{'Content-Type':'application/json'}:{})},...(payload!==undefined?{body:JSON.stringify(payload)}:{})});}
test('unauthenticated GET and POST denied',async()=>{assert.equal((await api.GET(request(undefined,false))).status,401);assert.equal((await api.POST(request(body(),false))).status,401);});
test('revoked token denied and revocation check requested',async()=>{token=null;assert.equal((await api.GET(request())).status,401);assert.equal(revokedChecked,true);});
test('tenant cannot access merchant settings',async()=>{db.docs.set('users/merchant-a',{role:'tenant'});assert.equal((await api.GET(request())).status,403);assert.equal((await api.POST(request(body()))).status,403);});
test('unverified and restricted users denied',async()=>{token.email_verified=false;assert.equal((await api.GET(request())).status,403);token.email_verified=true;db.docs.set('accountRestrictions/merchant-a',{disabled:true,minAuthTime:0});assert.equal((await api.POST(request(body()))).status,403);});
test('onboarding disabled by default',async()=>{delete process.env.PAYMENT_PRODUCTION_ONBOARDING_ENABLED;assert.equal((await (await api.GET(request())).json()).canConfigure,false);assert.equal((await api.POST(request(body()))).status,503);assert.equal(db.docs.size,2);});
test('local namespace and development runtime reject real credential submission',async()=>{process.env.PAYMENT_VAULT_NAMESPACE='rentshare-local-test';assert.equal((await api.POST(request(body()))).status,503);process.env.PAYMENT_VAULT_NAMESPACE='rentshare-production-test';process.env.NODE_ENV='development';assert.equal((await api.POST(request(body()))).status,503);});
test('missing keyring rejects submission',async()=>{delete process.env.PAYMENT_VAULT_KEYS;assert.equal((await api.POST(request(body()))).status,503);});
test('stale session rejected for writes',async()=>{token.auth_time-=901;assert.equal((await api.POST(request(body()))).status,403);});
test('arbitrary recipient, endpoint, or credential fields rejected',async()=>{for(const invalid of [body({ownerUid:'merchant-b'}),body({endpoint:'https://bad.invalid'}),body({credentials:{...credentials,extra:'x'}}),body({consent:false})])assert.equal((await api.POST(request(invalid))).status,400);assert.equal(db.docs.size,2);});
test('query parameters rejected',async()=>{assert.equal((await api.GET(request(undefined,true,'?uid=merchant-b'))).status,400);});
test('valid staging stores encrypted revision, never enables checkout or returns secrets',async()=>{const res=await api.POST(request(body()));assert.equal(res.status,201);const data=await res.json();assert.equal(data.enabled,false);assert.equal(data.checkoutEnabled,false);assert.equal(data.status,'pending_verification');assert.ok(!JSON.stringify(data).includes('fixture-secret'));assert.ok(!JSON.stringify([...db.docs]).includes('fixture-secret'));const get=await api.GET(request());assert.equal(get.headers.get('cache-control'),'private, no-store');const metadata=await get.json();assert.equal(metadata.revision,data.revision);assert.ok(!Object.hasOwn(metadata,'encrypted'));token.uid='merchant-b';assert.equal((await (await api.GET(request())).json()).revision,null);});
test('rapid repeat staging blocked',async()=>{assert.equal((await api.POST(request(body()))).status,201);assert.equal((await api.POST(request(body()))).status,429);});
test('stale revision rejected after cooldown and prior revision retained',async()=>{const first=await (await api.POST(request(body()))).json();db.docs.set('paymentGatewayUsage/live_onboarding_merchant-a',{lastAttemptMs:Date.now()-61000});assert.equal((await api.POST(request(body()))).status,409);assert.equal((await (await api.GET(request())).json()).revision,first.revision);});
test("merchant credential submission requires HTTPS before any write",async()=>{
  const r=new Request("http://example.invalid/api/production-payment-settings",{method:"POST",body:JSON.stringify(body()),headers:{authorization:"Bearer test-token","Content-Type":"application/json"}});
  assert.equal((await api.POST(r)).status,503);
  assert.equal(db.docs.size,2);
});
