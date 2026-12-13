/* eslint-disable @typescript-eslint/no-require-imports -- Isolated TypeScript loader. */
const {test,beforeEach,after}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {randomUUID}=require("node:crypto");
const root=path.resolve(__dirname,"../app");

// Serialized test store with buffered writes and create-only collision checks.
// This is a unit test double. It cannot access Firebase or open a socket.
function memory(replay=false){
  let rows=new Map(),tail=Promise.resolve();
  const ref=p=>({get:async()=>snap(ref(p)),firestore:{collection:col},path:p,id:p.split("/").at(-1),collection:n=>col(p+"/"+n)});
  const col=p=>({path:p,doc:(id=randomUUID().replaceAll("-","").slice(0,20))=>ref(p+"/"+id),orderBy:()=>({limit:n=>({prefix:p+"/",n,startAfter:id=>({prefix:p+"/",n,after:id})})})});
  const snap=r=>({id:r.id,ref:r,exists:rows.has(r.path),data:()=>{
    const data=structuredClone(rows.get(r.path));
    if(r.path.startsWith("serviceProviders/")&&typeof data?.updatedAt==="number"){
      const millis=data.updatedAt;data.updatedAt={toMillis:()=>millis};
    }
    return data;
  }});
  // Concurrent point reads use immutable snapshots. A commit validates the
  // read/write set on one event-loop turn. This is not a Firestore emulator.
  const stats={conflicts:0,commits:0,peak:0};
  let optimistic=false,active=0,force=false;
  async function race(fn,options){
    assert.equal(options?.maxAttempts,5);
    stats.peak=Math.max(stats.peak,++active);
    try{
      for(let n=0;n<options.maxAttempts;n++){
        const snapshot=new Map(rows),reads=new Set(),writes=new Map();
        const stage=(r,v)=>{assert(!writes.has(r.path));writes.set(r.path,structuredClone(v));};
        const result=await fn({
          async get(r){
            assert.equal(writes.size,0);assert(r.path&&!r.prefix);
            reads.add(r.path);
            return {id:r.id,ref:r,exists:snapshot.has(r.path),data:()=>structuredClone(snapshot.get(r.path))};
          },
          create(r,v){assert(!snapshot.has(r.path));stage(r,v);},
          update(r,v){assert(snapshot.has(r.path));stage(r,{...snapshot.get(r.path),...v});},
          set:stage,delete:r=>stage(r,null),
        });
        if(force||[...reads,...writes.keys()].some(k=>snapshot.get(k)!==rows.get(k))){
          stats.conflicts++;
          continue;
        }
        for(const [k,v] of writes){if(v===null)rows.delete(k);else rows.set(k,v);}
        if(writes.size)stats.commits++;
        return result;
      }
      throw Object.assign(Error("conflict budget exhausted"),{code:10});
    }finally{active--;}
  }
  return {projectId:"demo-rentshare-finance",collection:col,stats,race(enabled,exhaust=false){optimistic=enabled;force=exhaust;},runTransaction(fn,options){
    if(optimistic)return race(fn,options);
    const task=tail.then(async()=>{
      const pending=new Map();
      const stage=(r,d)=>{assert(!pending.has(r.path));pending.set(r.path,structuredClone(d));};
      const tx={get:async r=>{
        assert.equal(pending.size,0,"read after write");
        if(!r.prefix)return snap(r);
        const docs=[...rows.keys()].sort().filter(k=>k.startsWith(r.prefix)&&k.slice(r.prefix.length)>(r.after||"")).slice(0,r.n).map(k=>snap(ref(k)));
        return {docs,size:docs.length};
      },create:(r,d)=>{assert(!rows.has(r.path),"document exists");stage(r,d);},
      set:(r,d)=>stage(r,d),update:(r,d)=>{assert(rows.has(r.path));stage(r,{...rows.get(r.path),...d});},delete:r=>stage(r,null)};
      if(replay){
        await fn(tx);
        pending.clear(); // emulate SDK discarding a conflicted attempt
      }
      const value=await fn(tx);
      for(const [k,v]of pending){if(v===null)rows.delete(k);else rows.set(k,v);}
      return value;
    });
    tail=task.catch(()=>{});return task;
  },remove:async k=>rows.delete(k),replay:()=>{replay=true;},put:async(k,v)=>rows.set(k,structuredClone(v)),get:async k=>structuredClone(rows.get(k))};
}

const emulator=process.env.RENTSHARE_FINANCE_EMULATOR==="1";
let db,app,store;
if(emulator){
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,"127.0.0.1:8187");
  assert.equal(process.env.GCLOUD_PROJECT,"demo-rentshare-finance");
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;delete process.env.FIREBASE_CONFIG;
  app=require("firebase-admin/app").initializeApp({projectId:"demo-rentshare-finance"},"finance-"+randomUUID());
  store=require("firebase-admin/firestore").getFirestore(app);
  after(async()=>{await store.terminate();await require("firebase-admin/app").deleteApp(app);});
}
function loader(worker=false){
  const cache=new Map();
  function load(file){
    if(cache.has(file))return cache.get(file);
    const src=readFileSync(path.join(root,file+".ts"),"utf8");
    const built=ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
    const mod={exports:{}};cache.set(file,mod.exports);
    function local(id){
      if(id==="server-only")return {};
      if(id==="next/server")return {NextResponse:{json:(body,init)=>Response.json(body,init)}};
      if(id==="firebase-admin/firestore")return emulator?require(id):{FieldValue:{serverTimestamp:()=>Date.now()}};
      if(id.endsWith("/firebaseAdmin"))return {isAccountRestricted:async uid=>!!(await get("accountRestrictions/"+uid))?.disabled,getAdminServices:()=>({adminDb:db,adminAuth:{async verifyIdToken(uid,revoked){
        assert.equal(revoked,true);if(uid==="revoked")throw Error();
        return {uid,auth_time:uid==="stale"?1:Math.floor(Date.now()/1000),email_verified:uid!=="unverified"};
      }}})};
      if(worker&&id.endsWith("/providerGate"))return {requireProviderWorker:()=>assert(db && (db!==store||emulator))};
      if(id.startsWith("."))return load(path.posix.normalize(path.posix.join(path.posix.dirname(file),id)));
      assert(id.startsWith("node:")||id==="sharp",id);return require(id);
    }
    new Function("require","module","exports",built.outputText)(local,mod,mod.exports);
    return mod.exports;
  }
  return load;
}
const load=loader(), worker=loader(true)("lib/paymentWorker"), closed=load("lib/paymentWorker");
const invoices=load("api/production-payment-invoices/route"), controls=load("api/production-merchant-controls/route");
const status=load("api/production-finance/route"),ledger=load("api/payment-ledger/route");
const {productionInvoiceId}=load("lib/productionInvoicePolicy");
const {hash}=load("lib/financialRecords");

let payer,owner,reviewer,property,source,id,revision,merchant,session,now,put,get,issue,key;
const digest=()=>hash(randomUUID());
const call=async (api,user,body,query="")=>{
  const headers=user?{authorization:"Bearer "+user}:{};
  const response=await api[body?"POST":"GET"](new Request("https://example.invalid/api"+query,{method:body?"POST":"GET",
    headers:{...headers,"content-type":"application/json"},body:body?JSON.stringify(body):undefined}));
  assert.equal(response.headers.get("Cache-Control"),"private, no-store");
  return [response.status,await response.json()];
};
const change=async(k,patch)=>put(k,{...await get(k),...patch});
const control=(action,uid=reviewer)=>call(controls,uid,{action,revision,merchantUid:owner});
const finance=(action,user=payer,extra={})=>call(status,user,{action,invoiceId:id,...extra});
const reserve=()=>worker.reserve(db,session,id,2,key);
beforeEach(async()=>{
  db=store||memory();
  put=store?((k,v)=>store.doc(k).set(v)):db.put;
  get=store?(async k=>(await store.doc(k).get()).data()):db.get;
  now=Date.now();const token=randomUUID().replaceAll("-","");
  property=token.slice(0,20);payer="payer"+token;owner="owner"+token;reviewer="staff"+token;
  source=property+"_"+payer;revision=randomUUID();key=randomUUID();session={uid:payer,authTime:Math.floor(now/1000)};
  Object.assign(process.env,{NODE_ENV:"production",PAYMENT_PRODUCTION_INVOICES_ENABLED:"true",PAYMENT_INVOICES_ENABLED:"false",
    PAYMENT_LIVE_ENABLED:"false",PAYMENT_REVIEW_ENABLED:"true",ADMIN_ALLOWED_UIDS:reviewer+",stale",PAYMENT_REVIEWED_ARREARS_ENABLED:"false"});
  issue={purpose:"rent",sourceId:source,period:new Date(now+21600000).toISOString().slice(0,7),action:"issue",consent:true,amountPaisa:70000};
  id=productionInvoiceId(issue);
  merchant="paymentSettings/"+owner+"/methods/bkash/";
  const config={mode:"live",ownerUid:owner,method:"bkash",merchantReference:"ref"+token,revision};
  await Promise.all([
    put("users/"+payer,{role:"tenant"}),put("users/"+owner,{role:"landlord"}),put("users/outsider",{role:"tenant"}),
    put("rentalAgreements/"+source,{activatedAt:now-80000,status:"active",propertyId:property,landlordId:owner,tenantId:payer,monthlyRentPaisa:70000,propertyTitle:"A",currency:"BDT"}),
    put("rentalOccupancy/"+property,{agreementId:source,tenantId:payer,landlordId:owner}),put("properties/"+property,{ownerId:owner}),
    put(merchant+"liveConfig/current",{...config,schemaVersion:2,status:"pending_verification",enabled:false}),
    put(merchant+"liveVerification/"+revision,{...config,schemaVersion:1,status:"awaiting_provider_confirmation",checkoutEnabled:false}),
    put("paymentCredentials/"+owner+"/methods/bkash/liveRevisions/"+revision,{...config,schemaVersion:2,encrypted:{version:2}}),
  ]);
});
async function confirmed(){
  assert.equal((await call(invoices,owner,issue))[0],201);
  assert.equal((await call(invoices,payer,{action:"confirm",invoiceId:id,expectedVersion:1,amountPaisa:70000,consent:true}))[0],200);
}
async function proven(){
  const c=await get(merchant+"liveConfig/current");
  await put(merchant+"ownershipProofs/"+revision,{...c,schemaVersion:1,status:"provider_confirmed",digest:digest(),verifiedAtMs:now-1,expiresAtMs:now+600000});
}
async function ready(){
  await confirmed();await proven();
  assert.equal((await control("approve_review"))[0],200);
  // Only the isolated fixture can supply an active pointer. No application route can.
  await change(merchant+"liveConfig/current",{status:"active",enabled:true});
}
async function dispatched(unknown=false){
  await ready();const a=await reserve();await worker.claimDispatch(db,session,a);
  await worker.finishCreation(db,a,unknown?{kind:"uncertain"}:{kind:"created",providerPaymentId:randomUUID()});
  return a;
}
async function proof(a,patch={}){
  const attempt=await get("liveAttempts/"+a), d=digest();
  await put("providerChecks/"+d,{...attempt,source:"independent_provider_query",kind:"payment",digest:d,
    outcome:"completed",providerTransactionId:randomUUID(),checkedAtMs:Date.now(),...patch});
  return d;
}
async function paid(){
  const a=await dispatched(),d=await proof(a);
  await worker.reconcile(db,a,d);return {a,d};
}
test("no runtime flag opens any provider operation",async()=>{
  process.env.PAYMENT_LIVE_ENABLED="true";
  for(const method of Object.values(closed))await assert.rejects(method(db),/not authorized/);
});
test("six production legacy handlers return 410 before reading the body",async()=>{
  let n=0;
  for(const route of ["payment-settings","payment-checkout","payment-invoices","bkash-connection"]){
    for(const handle of Object.values(load("api/"+route+"/route"))){
      assert.equal((await handle(new Request("https://example.invalid/"))).status,410);n++;
    }
  }
  assert.equal(n,6);
});
test("control endpoints reject anonymous, stale, unverified, unrelated and self-approving actors",async()=>{
  for(const uid of [null,"stale","unverified","revoked",payer,owner])assert((await control("approve_review",uid))[0]>=400);
  assert.equal((await control("approve_review"))[0],409);
  assert.equal((await call(controls,reviewer,{merchantUid:owner,revision,action:"approve_review",proof:true}))[0],400);
});
test("approval is revision-bound, single-use and never activates checkout",async()=>{
  await proven();
  assert.equal((await control("approve_review"))[0],200);
  assert.equal((await control("approve_review"))[0],409);
  assert.equal((await get(merchant+"liveConfig/current")).enabled,false);
  assert.equal((await control("revoke",owner))[0],200);
  assert.equal((await control("inspect"))[1].state,"revoked");
});
test("cross-merchant proof rejected and restriction holds survive refresh",async()=>{
  await proven();await change(merchant+"ownershipProofs/"+revision,{ownerUid:"outsider"});
  assert.equal((await control("approve_review"))[0],409);
  assert.equal((await control("suspend"))[0],200);
  assert.equal((await control("inspect",owner))[1].state,"suspended");
});
test("simultaneous reservations share a key, conflicting retries cannot replace the invoice lock",async()=>{
  await ready();const [a,b]=await Promise.all([reserve(),reserve()]);assert.equal(a,b);
  await assert.rejects(worker.reserve(db,session,id,1,key));
  await assert.rejects(worker.reserve(db,session,id,2,randomUUID()));
  await assert.rejects(worker.reserve(db,{...session,uid:"outsider"},id,2,randomUUID()));
  const runs=await Promise.allSettled([worker.claimDispatch(db,session,a),worker.claimDispatch(db,session,a)]);
  assert.equal(runs.filter(r=>r.status==="fulfilled").length,1);
});
test("revision change and stale proposal block dispatch",async()=>{
  await ready();const a=await reserve();await change(merchant+"liveConfig/current",{revision:randomUUID()});
  await assert.rejects(worker.claimDispatch(db,session,a));
  await change("paymentInvoices/"+id,{version:3});await assert.rejects(worker.claimDispatch(db,session,a));
});
test("revoked and suspended merchant cannot initiate a new attempt",async()=>{
  await ready();await put(merchant+"revocations/"+revision,{actorUid:owner});await assert.rejects(reserve());
  await put(merchant+"controls/suspension",{actorUid:reviewer});await assert.rejects(reserve());
});
test("authenticated callback hints deduplicate without posting money",async()=>{
  const a=await dispatched(),d=digest(),attempt=await get("liveAttempts/"+a);
  await assert.rejects(worker.callbackHint(db,a,d));
  await put("authenticatedCallbacks/"+d,{...attempt,digest:d,merchantRevision:randomUUID()});
  await assert.rejects(worker.callbackHint(db,a,d));
  await change("authenticatedCallbacks/"+d,{merchantRevision:revision});
  await worker.callbackHint(db,a,d);await assert.rejects(worker.callbackHint(db,a,d));
  assert.equal(await get("verifiedSettlements/"+id),undefined);
});
test("partial, mismatched, callback-only and future checks fail without releasing an attempt",async()=>{
  const a=await dispatched();
  for(const patch of [{amountPaisa:1},{merchantRevision:randomUUID()},{source:"callback"},{recipientUid:"outsider"},
    {invoiceVersion:99},{currency:"USD"},{method:"other"},{providerPaymentId:"wrong"},{checkedAtMs:now+600000}]){
    await assert.rejects(worker.reconcile(db,a,await proof(a,patch)));
  }
  assert.equal((await get("paymentLocks/"+id)).attemptId,a);assert.equal(await get("verifiedSettlements/"+id),undefined);
});
test("unknown creation cannot retry or attach a callback reference",async()=>{
  const a=await dispatched(true);
  await assert.rejects(worker.reconcile(db,a,await proof(a,{providerPaymentId:"guess"})));
  await assert.rejects(worker.claimDispatch(db,session,a));
  const d=await proof(a,{providerPaymentId:randomUUID(),lookupByAttempt:true});
  await worker.reconcile(db,a,d);assert.equal((await get("paymentInvoices/"+id)).paymentState,"paid");
});
test("simultaneous reconciliation posts one paired settlement and replay never double credits",async()=>{
  const a=await dispatched(),d=await proof(a);
  await Promise.all([worker.reconcile(db,a,d),worker.reconcile(db,a,d)]);
  for(const [uid,direction] of [[owner,"incoming"],[payer,"outgoing"]]){
    const [code,page]=await call(ledger,uid);assert.equal(code,200);assert.equal(page.entries.length,1);
    assert.equal(page.entries[0].direction,direction);assert.equal(page.entries[0].amountPaisa,70000);
    assert(!JSON.stringify(page).includes("merchantRevision"));
  }
  assert.equal((await finance("status"))[1].state,"paid");assert.equal((await call(ledger,"outsider"))[1].entries.length,0);
  await assert.rejects(worker.reconcile(db,a,await proof(a)));
});
test("unique reference collision rolls back invoice, ledger and receipt",async()=>{
  const a=await dispatched(),d=await proof(a);
  const p=await get("providerChecks/"+d);
  await put("financialReferences/"+hash("bkash","payment",p.providerTransactionId),{invoiceId:"another"});
  await assert.rejects(worker.reconcile(db,a,d));
  assert.equal(await get("verifiedSettlements/"+id),undefined);assert.equal(await get("consumedChecks/"+d),undefined);
  assert.equal((await get("paymentInvoices/"+id)).paymentState,undefined);
  assert.equal((await call(ledger,payer))[1].entries.length,0);
});
test("unverified legacy row omitted and changed opposite ledger prevents receipt",async()=>{
  await put("paymentLedgers/"+owner+"/entries/legacy",{mode:"live",status:"paid"});
  assert.equal((await call(ledger,owner))[1].entries.length,0);
  await paid();const receipt=await get("verifiedSettlements/"+id);
  await change("paymentLedgers/"+payer+"/verifiedEntries/"+receipt.entryId,{amountPaisa:2});
  assert.equal((await call(ledger,owner))[0],409);assert.equal((await finance("status"))[0],409);
});
test("uncertain stale attempt remains locked after administrator recovery",async()=>{
  const a=await dispatched();await change("liveAttempts/"+a,{createdAtMs:now-311000,updatedAtMs:now-310000});
  assert.equal((await finance("recover",reviewer,{attemptId:a}))[0],200);
  assert.equal((await finance("status"))[1].state,"uncertain");
  assert.equal((await get("paymentLocks/"+id)).attemptId,a);
});
test("unused expired claim can be released without permitting a late dispatch",async()=>{
  await ready();const a=await reserve();await change("liveAttempts/"+a,{createdAtMs:now-311000,updatedAtMs:now-310000});
  assert.equal((await finance("recover",reviewer,{attemptId:a}))[0],200);
  assert.equal((await finance("status"))[1].state,"terminal_unpaid");
  await assert.rejects(worker.claimDispatch(db,session,a));assert.equal(await get("paymentLocks/"+id),undefined);
});
test("void requires recipient and no payment or dispute lock",async()=>{
  await confirmed();const body={action:"void",invoiceId:id,expectedVersion:2,amountPaisa:70000,consent:true};
  assert.equal((await call(invoices,payer,body))[0],404);
  assert.equal((await finance("dispute",payer,{reason:"incorrect_amount",expectedVersion:2}))[0],200);
  assert.equal((await call(invoices,owner,body))[0],409);
  assert.equal((await finance("resolve",reviewer,{caseVersion:1}))[0],200);
  assert.equal((await call(invoices,owner,body))[0],200);
  assert.equal((await get("paymentInvoices/"+id+"/history/2")).status,"confirmed");
});
test("no cross-participant status, malformed approval or refund without settlement",async()=>{
  await confirmed();
  assert.equal((await finance("status","outsider"))[0],404);
  assert.equal((await finance("status",owner,{amountPaisa:1}))[0],400);
  assert.equal((await finance("refund",payer,{reason:"duplicate",expectedVersion:2}))[0],409);
  assert.equal((await finance("review",owner))[0],403);
  assert.equal((await call(ledger,payer,undefined,"?after=x"))[0],400);
});
test("full refund requires another reviewer and bound provider proof, ledger reverses once",async()=>{
  const {a}=await paid();
  const extra={reason:"duplicate",expectedVersion:2};
  assert.equal((await finance("refund",owner,extra))[0],409);
  assert.equal((await finance("refund",payer,extra))[0],200);
  assert.equal((await finance("refund",payer,extra))[0],409);
  assert.equal((await finance("accept_refund",reviewer,{caseVersion:1}))[0],200);
  const review=await get("financialCases/"+id);
  const original=await get("verifiedSettlements/"+id);
  const params={kind:"refund",providerTransactionId:original.reference,requestId:review.requestId,refundReference:randomUUID()};
  await assert.rejects(worker.postRefund(db,id,await proof(a,{...params,amountPaisa:1})));
  const d=await proof(a,params);
  await worker.postRefund(db,id,d);await assert.rejects(worker.postRefund(db,id,d));
  assert.equal((await finance("status"))[1].state,"refunded");
  const page=(await call(ledger,payer))[1];assert.equal(page.entries.length,2);
  assert.equal(page.entries.find(e=>e.status==="refunded").direction,"incoming");
  await change("financialCases/"+id,{requestId:randomUUID()});
  assert.equal((await call(ledger,payer))[0],409);
});
async function arrears(service=false){
  const date=new Date(now+21600000);
  const end=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),1)-21600000;
  const start=end-45*86400000;
  const period=service?"term":new Date(end-86400000).toISOString().slice(0,7);
  if(service){
    source=property;
    await change("users/"+owner,{role:"service_provider"});
    await put("serviceHiringRequests/"+source,{hirerId:payer,providerId:owner,serviceMode:"subscription",serviceType:"isp",
      startAt:start,endAt:end,status:"active",priceAmount:670});
  }else{
    await change("rentalAgreements/"+source,{status:"ended",activatedAt:start,endedAt:end,monthlyRentPaisa:99000});
  }
  issue={...issue,period,purpose:service?"service":"rent",sourceId:source,amountPaisa:67000};
  id=productionInvoiceId(issue);
  const base=(service?"serviceHiringRequests/":"rentalAgreements/")+source;
  await put(base+"/billingTerms/accepted",{schemaVersion:1,purpose:issue.purpose,sourceId:source,payerUid:payer,
    recipientUid:owner,startAtMs:start,endAtMs:end,amountPaisa:67000,currency:"BDT",propertyId:property,
    occupancyConfirmed:true,serviceType:"isp"});
  const r={schemaVersion:1,invoiceId:id,mode:"live",payerUid:payer,recipientUid:owner,status:"verified_outstanding",currency:"BDT",
    amountPaisa:67000,sourceStartAtMs:start,periodEndAtMs:end,offPlatformReconciled:true,disputed:false,externalPaymentsPaisa:0,
    payerAcknowledgedAtMs:end,reviewedAtMs:now,reviewerUid:reviewer,expiresAtMs:now+3600000,evidenceDigest:digest()};
  const stamp="reviewedObligations/"+id+"/intake/"+r.evidenceDigest;
  await put(stamp,{record:r,invoiceId:id,digest:r.evidenceDigest,signers:[digest(),digest()],reviewerUid:reviewer,reviewedAtMs:now});
  return {base,r,stamp,review:"reviewedObligations/"+id,candidate:"?"+new URLSearchParams({candidate:issue.purpose,sourceId:source,period})};
}
test("ended rent uses archived terms only after full-period independent outstanding review",async()=>{
  const {r,review,candidate}=await arrears();
  assert.equal((await call(invoices,owner,issue))[0],409);
  await put(review,r);
  assert.equal((await call(invoices,owner,issue))[0],409);
  process.env.PAYMENT_REVIEWED_ARREARS_ENABLED="true";
  const [code,body]=await call(invoices,owner,null,candidate);
  assert.equal(code,200);assert.equal(body.candidate.amountPaisa,67000);assert(!JSON.stringify(body).includes(r.evidenceDigest));
  assert.equal((await call(invoices,owner,{...issue,amountPaisa:99000}))[0],409);
  assert.equal((await call(invoices,owner,issue))[0],201);
  assert.equal((await call(invoices,owner,issue))[0],409);
  await change(review,{disputed:true});
  assert.equal((await call(invoices,payer,{action:"confirm",invoiceId:id,amountPaisa:67000,expectedVersion:1,consent:true}))[0],409);
  assert.equal((await get("paymentInvoices/"+id)).status,"proposed");
});
test("historical review rejects missing, partial, stale, self-reviewed and externally paid charges",async()=>{
  const {r,review,base}=await arrears();
  process.env.PAYMENT_REVIEWED_ARREARS_ENABLED="true";
  assert.equal((await call(invoices,owner,issue))[0],409);
  for(const patch of [{invoiceId:digest()},{offPlatformReconciled:false},{payerAcknowledgedAtMs:1},{expiresAtMs:now-1},
    {disputed:true},{reviewerUid:owner},{status:"unknown"},{externalPaymentsPaisa:1},{amountPaisa:50000}]){
    await put(review,{...r,...patch});assert.equal((await call(invoices,owner,issue))[0],409);
  }
  await put(review,r);await change(base,{endedAt:r.periodEndAtMs-1});
  assert.equal((await call(invoices,owner,issue))[0],409);assert.equal(await get("paymentInvoices/"+id),undefined);
});
test("expired subscription accepts only independently reviewed term, no new recurring obligation",async()=>{
  const {r,review,candidate}=await arrears(true);process.env.PAYMENT_REVIEWED_ARREARS_ENABLED="true";
  assert.equal((await call(invoices,owner,issue))[0],409);
  await put(review,r);
  assert.equal((await call(invoices,owner,null,candidate))[1].candidate.id,id);
  assert.equal((await call(invoices,owner,issue))[0],201);
  assert.equal((await call(invoices,payer,{action:"confirm",invoiceId:id,amountPaisa:67000,expectedVersion:1,consent:true}))[0],200);
  assert.equal((await call(invoices,owner,issue))[0],409);
});
test("restrictions and case duplicate protection apply inside transaction",async()=>{
  await confirmed();
  await put("accountRestrictions/"+payer,{disabled:true,minAuthTime:0});
  assert.equal((await finance("status"))[0],403);
  assert.equal((await call(ledger,payer))[0],403);
  const actions=await Promise.all([1,2].map(()=>finance("dispute",owner,{reason:"other",expectedVersion:2})));
  assert.deepEqual(actions.map(x=>x[0]).sort(),[200,409]);
  assert.equal((await finance("resolve",reviewer,{caseVersion:2}))[0],409);
});
test("terminal unpaid releases lock without issuing any receipt",async()=>{
  const a=await dispatched();
  const attempt=await get("liveAttempts/"+a);
  const d=digest();delete attempt.providerTransactionId;
  await put("providerChecks/"+d,{...attempt,source:"independent_provider_query",kind:"payment",digest:d,
    outcome:"terminal_unpaid",checkedAtMs:Date.now()});
  await worker.reconcile(db,a,d);
  assert.equal(await get("verifiedSettlements/"+id),undefined);
  assert.equal(await get("paymentLocks/"+id),undefined);
  assert.equal((await finance("status"))[1].state,"terminal_unpaid");
  assert.notEqual(await worker.reserve(db,session,id,2,randomUUID()),a);
});
test("closed review switch prevents both administrative changes and customer cases",async()=>{
  await confirmed();process.env.PAYMENT_REVIEW_ENABLED="false";
  assert.equal((await control("suspend"))[0],503);
  assert.equal((await finance("dispute",owner,{reason:"other",expectedVersion:2}))[0],503);
  assert.equal((await finance("status"))[0],200);
});
test("version history remains private, numeric, paginated and append-only",async()=>{
  await confirmed();
  const request=(uid,q="")=>call(invoices,uid,null,"?versions="+id+q);
  assert.equal((await request("outsider"))[0],404);
  assert.equal((await request(payer,"&before=0"))[0],400);
  assert.equal((await request(payer,"&uid=outsider"))[0],400);
  let v=2;
  for(const action of ["void","reissue","withdraw","reissue","withdraw","reissue","withdraw","reissue","withdraw","reissue","withdraw"]){
    assert.equal((await call(invoices,owner,{action,invoiceId:id,expectedVersion:v++,amountPaisa:70000,consent:true}))[0],200);
  }
  const [code,page]=await request(payer);
  assert.equal(code,200);assert.equal(page.changes.length,12);assert.deepEqual(page.changes.slice(0,4).map(c=>c.version),[13,12,11,10]);
  assert.equal(page.before,2);assert.equal((await request(owner,"&before=2"))[1].changes[0].action,"issue");
  assert(!JSON.stringify(page).includes("actorUid"));
  await change("paymentInvoices/"+id+"/history/6",{actorUid:"outsider"});
  assert.equal((await request(payer))[0],409);
});
test("a reported dispute holds collection but cannot erase an already verified transfer",async()=>{
  const a=await dispatched();
  assert.equal((await finance("dispute",payer,{reason:"duplicate",expectedVersion:2}))[0],200);
  await worker.reconcile(db,a,await proof(a));
  const [code,record]=await finance("status");
  assert.equal(code,200);assert.equal(record.state,"paid");assert.equal(record.onHold,true);
});
test("receipt needs both the unique transaction claim and consumed verification record",async()=>{
  const {d}=await paid();await change("consumedChecks/"+d,{attemptId:randomUUID()});
  assert.equal((await call(ledger,owner))[0],409);
});
test("administrator cannot approve from expired provider evidence",async()=>{
  await proven();await change(merchant+"ownershipProofs/"+revision,{expiresAtMs:now-1});
  assert.equal((await control("approve_review"))[0],409);
});
test("changing evidence before historical confirmation requires a new proposal",async()=>{
  const {r,review}=await arrears();
  process.env.PAYMENT_REVIEWED_ARREARS_ENABLED="true";
  await put(review,r);assert.equal((await call(invoices,owner,issue))[0],201);
  await change(review,{evidenceDigest:digest()});
  assert.equal((await call(invoices,payer,{action:"confirm",invoiceId:id,expectedVersion:1,amountPaisa:67000,consent:true}))[0],409);
});
test("legacy guard requires demo project plus both local emulators and refuses production even with matching flags",()=>{
  const isolated=load("lib/legacyPaymentIsolation").legacyPaymentsIsolated;
  const env={NODE_ENV:"development",FIREBASE_ADMIN_PROJECT_ID:"demo-rentshare-security",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID:"demo-rentshare-security",FIRESTORE_EMULATOR_HOST:"127.0.0.1:8187",
    FIREBASE_AUTH_EMULATOR_HOST:"127.0.0.1:9099",PAYMENT_LIVE_ENABLED:"false",
    PAYMENT_PRODUCTION_INVOICES_ENABLED:"false",PAYMENT_PRODUCTION_ONBOARDING_ENABLED:"false"};
  const saved=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  try {
    Object.assign(process.env,env);
    assert.equal(isolated(),true);
    for(const [k,v] of Object.entries({NODE_ENV:"production",FIREBASE_ADMIN_PROJECT_ID:"other",NEXT_PUBLIC_FIREBASE_PROJECT_ID:"mismatch",
      FIRESTORE_EMULATOR_HOST:"",FIREBASE_AUTH_EMULATOR_HOST:"",PAYMENT_LIVE_ENABLED:"true",PAYMENT_PRODUCTION_INVOICES_ENABLED:"true"})){
      process.env[k]=v;assert.equal(isolated(),false);process.env[k]=env[k];
    }
  }finally{
    for(const [k,v]of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
  }
});

test("unrelated participant gets no diagnostic about an inconsistent invoice",async()=>{
  await confirmed();
  await change("paymentInvoices/"+id+"/history/2",{actorUid:owner});
  assert.equal((await finance("status","outsider"))[0],404);
  assert.equal((await finance("status"))[0],409);
});
test("wait for independent evidence before offering merchant review",async()=>{
  assert.equal((await control("inspect"))[1].canApprove,false);
  await proven();
  assert.equal((await control("inspect",owner))[1].canApprove,false);
  assert.equal((await control("inspect"))[1].canApprove,true);
});
test("a restricted reviewer invalidates the collection gate before dispatch",async()=>{
  await ready();const a=await reserve();
  await put("accountRestrictions/"+reviewer,{disabled:true,minAuthTime:0});
  await assert.rejects(worker.claimDispatch(db,session,a));
  assert.equal((await get("liveAttempts/"+a)).dispatch,"ready");
});
test("missing hold with open dispute blocks further collection or review",async()=>{
  await ready();
  assert.equal((await finance("dispute",payer,{expectedVersion:2,reason:"other"}))[0],200);
  const path="financialHolds/"+id;
  if(store)await store.doc(path).delete();else await db.remove(path);
  assert.equal((await finance("status"))[0],409);
  assert.equal((await call(invoices,owner,{action:"void",invoiceId:id,expectedVersion:2,amountPaisa:70000,consent:true}))[0],409);
  await assert.rejects(reserve());
});
test("resolved dispute permits one refund with separate identity and stale version protection",async()=>{
  await paid();
  const b={expectedVersion:2,reason:"duplicate"};
  assert.equal((await finance("dispute",owner,b))[0],200);
  const initial=await get("financialCases/"+id);
  assert.equal((await finance("resolve",reviewer,{caseVersion:1}))[0],200);
  assert.equal((await finance("status"))[1].canRequestRefund,true);
  assert.equal((await finance("status",owner))[1].canRequestRefund,false);
  assert.equal((await finance("dispute",payer,b))[0],409);
  assert.equal((await finance("refund",payer,b))[0],200);
  const request=await get("financialCases/"+id);
  assert.notEqual(request.requestId,initial.requestId);assert.equal(request.version,3);
  assert.equal((await get("financialCases/"+id+"/history/"+initial.requestId)).status,"resolved");
  assert.equal((await finance("reject",reviewer,{caseVersion:1}))[0],409);
  assert.equal((await finance("accept_refund",reviewer,{caseVersion:3}))[0],200);
});
test("financial history is required on receipt and successful verification replay",async()=>{
  const {a,d}=await paid();
  const entry=(await get("verifiedSettlements/"+id)).entryId;
  await change("paymentInvoices/"+id+"/financialHistory/"+entry,{digest:digest()});
  await assert.rejects(worker.reconcile(db,a,d));
  for(const who of [payer,owner])assert.equal((await call(ledger,who))[0],409);
});
test("corrupt prior verification outcome is never trusted",async()=>{
  const {a,d}=await paid();
  await change("consumedChecks/"+d,{outcome:"terminal_unpaid"});
  await assert.rejects(worker.reconcile(db,a,d));
});
test("competing refund and dispute requests leave exactly one active support hold",async()=>{
  await paid();
  const results=await Promise.all(["refund","dispute"].map(action=>finance(action,payer,{reason:"duplicate",expectedVersion:2})));
  assert.deepEqual(results.map(x=>x[0]).sort(),[200,409]);
  assert.equal((await get("financialHolds/"+id)).caseId,id);
  assert.equal((await get("financialCases/"+id)).version,1);
});
if(!emulator){
  test("replaying a discarded transaction does not duplicate ledger entries",async()=>{
    db.replay();
    const {a,d}=await paid();
    assert.equal(await worker.reconcile(db,a,d),"settlement_candidate");
    assert.equal((await call(ledger,payer))[1].entries.length,1);
    assert.equal((await call(ledger,owner))[1].entries.length,1);
    assert.equal((await get("paymentInvoices/"+id)).paymentState,"paid");
  });
  test("contention exhaustion returns a sanitized retry signal, never blindly resubmits",async()=>{
    for(const code of [4,10,14,"aborted","deadline-exceeded","unavailable"]){
      let calls=0;
      db.runTransaction=async()=>{calls++;throw Object.assign(Error("private diagnostic"),{code});};
      for(const api of [ledger,invoices]){
        const res=await api.GET(new Request("https://example.invalid/api",{headers:{authorization:"Bearer "+payer}}));
        assert.equal(res.status,503);assert.equal(res.headers.get("retry-after"),"5");
        assert.doesNotMatch(await res.text(),/private diagnostic/);
      }
      assert.equal(calls,2);
    }
  });
}

test("projections disable invoice correction during an attempt or hold",async()=>{
  await ready();
  const locked=async()=> (await call(invoices,owner,undefined,"?invoiceId="+id))[1].invoice.financiallyLocked;
  assert.equal(await locked(),false);
  const a=await reserve();assert.equal(await locked(),true);
  await change("liveAttempts/"+a,{createdAtMs:now-311000,updatedAtMs:now-310000});
  assert.equal((await finance("recover",reviewer,{attemptId:a}))[0],200);
  assert.equal(await locked(),false);
  assert.equal((await finance("dispute",payer,{reason:"other",expectedVersion:2}))[0],200);
  assert.equal(await locked(),true);
});

test("reservation replay rejects a missing attempt or inconsistent financial binding",async()=>{
  await ready();const a=await reserve();
  const request="paymentRequests/"+hash(payer,key);
  await change(request,{attemptId:randomUUID()});await assert.rejects(reserve());
  await change(request,{attemptId:a});await change("liveAttempts/"+a,{amountPaisa:70001});
  await assert.rejects(reserve());
  assert.equal((await get("paymentLocks/"+id)).attemptId,a);
});
test("future, malformed and expired claims cannot initiate dispatch",async()=>{
  await ready();const a=await reserve();
  for(const createdAtMs of [Date.now()+60000,String(Date.now()),Date.now()-300001]){
    await change("liveAttempts/"+a,{createdAtMs});
    await assert.rejects(worker.claimDispatch(db,session,a));
  }
  assert.equal((await get("liveAttempts/"+a)).dispatch,"ready");
});
test("replay requires the exact consumed settlement digest",async()=>{
  const {a,d}=await paid(),other=digest();
  await put("providerChecks/"+other,{...await get("providerChecks/"+d),digest:other});
  await put("consumedChecks/"+other,await get("consumedChecks/"+d));
  await assert.rejects(worker.reconcile(db,a,other));
  assert.equal(await worker.reconcile(db,a,d),"settlement_candidate");
});
if(!emulator){
  test("64 concurrent reservations, dispatch claims and proofs commit one effect per stage",async()=>{
    await ready();db.race(true);
    const wave=fn=>Array.from({length:64},fn);
    const attempts=await Promise.all(wave(reserve));
    assert.equal(new Set(attempts).size,1);
    const a=attempts[0];let handoffs=0;
    const claims=await Promise.allSettled(wave(async()=>{
      const binding=await worker.claimDispatch(db,session,a);
      assert.equal(binding.attemptId,a);
      handoffs++; // count only after commit, no gateway in this test
    }));
    assert.equal(claims.filter(r=>r.status==="fulfilled").length,1);
    assert.equal(handoffs,1);
    await worker.finishCreation(db,a,{kind:"created",providerPaymentId:randomUUID()});
    const d=await proof(a);
    const results=await Promise.all(wave(()=>worker.reconcile(db,a,d)));
    assert(results.every(r=>r==="settlement_candidate"));
    assert.equal(db.stats.peak,64);
    assert.equal(db.stats.conflicts,189);
    assert.equal(db.stats.commits,4);
    db.race(false);
    for(const uid of [payer,owner])assert.equal((await call(ledger,uid))[1].entries.length,1);
    assert.equal(await get("paymentLocks/"+id),undefined);
  });
  test("five discarded dispatch attempts produce no authorization for a network handoff",async()=>{
    await ready();const a=await reserve();
    db.race(true,true);
    await assert.rejects(worker.claimDispatch(db,session,a),{code:10});
    assert.equal(db.stats.conflicts,5);assert.equal(db.stats.commits,0);
    assert.equal((await get("liveAttempts/"+a)).dispatch,"ready");
    assert.equal((await get("paymentLocks/"+id)).attemptId,a);
    assert.equal(await get("verifiedSettlements/"+id),undefined);
  });
}

async function signedArrears(service=false) {
  const {createHash,generateKeyPairSync,sign}=require("node:crypto");
  const {importEvidence}=await import("../../audit/signed-operations.mjs");
  const {r,review,candidate}=await arrears(service);
  const evidence=generateKeyPairSync("ed25519"),auditor=generateKeyPairSync("ed25519");
  const pin=pair=>({spki:pair.publicKey.export({format:"der",type:"spki"}).toString("base64url"),validFromMs:now-1000,validUntilMs:now+7200000});
  const trust={project:"demo-rentshare-finance",evidence:pin(evidence),reviewer:{...pin(auditor),uid:reviewer},adminUids:[reviewer]};
  const records={source:Buffer.from("accepted terms"),ack:Buffer.from("acknowledgement")};
  const documentDigest=bytes=>createHash("sha256").update(bytes).digest("hex");
  const data={purpose:issue.purpose,sourceId:source,period:issue.period,payerUid:payer,recipientUid:owner,amountPaisa:r.amountPaisa,
    currency:"BDT",sourceStartAtMs:r.sourceStartAtMs,periodEndAtMs:r.periodEndAtMs,offPlatformReconciled:true,disputed:false,
    externalPaymentsPaisa:0,payerAcknowledgedAtMs:r.payerAcknowledgedAtMs,reviewedAtMs:now,reviewerUid:reviewer,
    sourceDigest:documentDigest(records.source),acknowledgementDigest:documentDigest(records.ack)};
  const batch=digest();
  function pack(change={},attributes={}){
    const bytes=Buffer.from(JSON.stringify({schema:1,project:trust.project,purpose:"arrears",batch,issuedAtMs:now,
      expiresAtMs:r.expiresAtMs,payload:{...data,...change},...attributes}));
    const body=bytes.toString("base64url");
    const signatures={evidence:sign(null,bytes,evidence.privateKey).toString("base64url"),
      reviewer:sign(null,bytes,auditor.privateKey).toString("base64url")};
    return {body,signatures};
  }
  const envelope=pack();
  const signedDigest=createHash("sha256").update(Buffer.from(envelope.body,"base64url")).digest("hex");
  return {review,candidate,trust,pack,envelope,signedDigest,ingest:(e=envelope,t=trust,documents=records)=>importEvidence(db,e,t,documents)};
}
for(const service of [false,true])test("independent signed intake, replay and customer review for "+(service?"service":"rent"),async()=>{
  const {review,candidate,ingest,signedDigest,pack}=await signedArrears(service);
  process.env.PAYMENT_REVIEWED_ARREARS_ENABLED="true";
  assert.equal(await ingest(),"imported");
  assert.equal(await ingest(),"already_imported");
  assert.equal((await get(review)).evidenceDigest,signedDigest);
  await assert.rejects(ingest(pack({sourceDigest:digest()})));
  assert.equal((await call(invoices,owner,null,candidate))[1].candidate.amountPaisa,67000);
  assert.equal((await call(invoices,owner,issue))[0],201);
  assert.equal(await get("verifiedSettlements/"+id),undefined);
  assert.equal(await get("paymentLocks/"+id),undefined);
});
test("unsigned, stale, paid, disputed, repeated-key or misbound evidence never creates a review",async()=>{
  const {ingest,trust,pack,envelope,review}=await signedArrears();
  for(const e of [pack({disputed:true}),pack({externalPaymentsPaisa:1}),pack({amountPaisa:5}),
    pack({reviewerUid:owner}),pack({sourceId:"../other"}),pack({},{expiresAtMs:now-1}),
    pack({},{project:"non-demo"}),{...envelope,signatures:{}},{...envelope,body:pack({amountPaisa:3}).body}]){
    await assert.rejects(ingest(e));
  }
  await assert.rejects(ingest(envelope,{...trust,reviewer:{...trust.evidence,uid:reviewer}}));
  await put("financialHolds/"+id,{caseId:id});await assert.rejects(ingest());
  assert.equal(await get(review),undefined);
});
test("unattested review and post-import edits fail closed",async()=>{
  process.env.PAYMENT_REVIEWED_ARREARS_ENABLED="true";
  const {r,review,stamp}=await arrears();await put(review,r);
  await put(stamp,{record:r});assert.equal((await call(invoices,owner,issue))[0],409);
  await put(stamp,{record:r,invoiceId:id,digest:r.evidenceDigest,signers:[digest(),digest()],reviewerUid:reviewer,reviewedAtMs:now});
  await change(review,{expiresAtMs:now+10000});assert.equal((await call(invoices,owner,issue))[0],409);
});

test("operator expiry is atomic, idempotent and prevents a delayed claim",async()=>{
  const {recoverLock}=await import("../../audit/recovery.mjs");
  await ready();const a=await reserve();
  assert.equal(await recoverLock(db,id),"wait");
  await change("liveAttempts/"+a,{createdAtMs:now-311000,updatedAtMs:now-310000});
  const results=await Promise.all([recoverLock(db,id),recoverLock(db,id)]);
  assert.deepEqual(results.sort(),["absent","expire"]);
  await assert.rejects(worker.claimDispatch(db,session,a));
  assert.equal((await get("paymentInvoices/"+id)).lastUnpaidAttempt,a);
  assert.equal((await get("paymentAuditLogs/recovery_"+a)).attemptId,a);
});
test("claimed stale payment queues exactly once and retains its lock",async()=>{
  const {recoverLock}=await import("../../audit/recovery.mjs");
  await ready();const a=await reserve();await worker.claimDispatch(db,session,a);
  await change("liveAttempts/"+a,{createdAtMs:now-311000,updatedAtMs:now-310000});
  assert.equal(await recoverLock(db,id),"reconcile");
  assert.equal((await get("liveAttempts/"+a)).reconcileRequested,true);
  assert.equal((await get("paymentLocks/"+id)).attemptId,a);
  assert.equal(await recoverLock(db,id),"wait");
  await assert.rejects(worker.claimDispatch(db,session,a));
  assert.equal(await get("verifiedSettlements/"+id),undefined);
});
test("another stale inconclusive observation is requeued once with a distinct audit event",async()=>{
  const {recoverLock}=await import("../../audit/recovery.mjs");
  await ready();const a=await reserve();await worker.claimDispatch(db,session,a);
  const path="liveAttempts/"+a;
  await change(path,{createdAtMs:now-620000,updatedAtMs:now-610000});
  assert.equal(await recoverLock(db,id),"reconcile");
  const previous=await get("paymentAuditLogs/recovery_"+a);
  const observed=now-320000;
  await change(path,{reconcileRequested:false,lastCheckMs:now+300000,updatedAtMs:now-310000});
  assert.equal(await recoverLock(db,id),"hold");
  await change(path,{lastCheckMs:observed});
  assert.equal(await recoverLock(db,id),"reconcile");
  assert.deepEqual(await get("paymentAuditLogs/recovery_"+a),previous);
  assert.equal((await get("paymentAuditLogs/recovery_"+a+"_"+observed)).attemptId,a);
  assert.equal((await get("paymentLocks/"+id)).attemptId,a);
  assert.equal(await recoverLock(db,id),"wait");
  assert.equal(await get("verifiedSettlements/"+id),undefined);
});
test("contradictory dispatch evidence blocks staff and operator release",async()=>{
  const {recoverLock}=await import("../../audit/recovery.mjs");
  await ready();const a=await reserve();
  await change("liveAttempts/"+a,{providerPaymentId:randomUUID()});
  await assert.rejects(worker.claimDispatch(db,session,a));
  await change("liveAttempts/"+a,{createdAtMs:now-311000,updatedAtMs:now-310000});
  assert.equal(await recoverLock(db,id),"hold");
  assert.equal((await finance("recover",reviewer,{attemptId:a}))[0],409);
  assert.equal((await get("paymentLocks/"+id)).attemptId,a);
});

async function serviceRequest(){
  Object.assign(process.env,{HOME_SERVICES_ENABLED:"true",SERVICE_HIRING_ENABLED:"true",SERVICE_CATALOG_PUBLISH_ENABLED:"false"});
  const services=load("api/home-services/route"),hiring=load("api/service-hiring/route");
  const provider="provider"+randomUUID().replaceAll("-","");
  await put("users/"+provider,{role:"service_provider",fullName:"Fixture Provider"});
  await change("users/"+payer,{fullName:"Fixture Hirer"});
  const listing={action:"save",providerKind:"individual",serviceType:"maid",businessName:null,district:"Dhaka",area:"Test area",
    priceAmount:400,daysPerWeek:5,hoursPerDay:2,experienceYears:1,serviceDetails:{},description:"Fixture cleaning service",
    adultConfirmed:true,consent:true,available:true,showProfilePhoto:false,showIdentityReview:false};
  async function invoke(api,user,body){
    const r=await api.POST(new Request("https://example.invalid/api",{method:"POST",
      headers:{"content-type":"application/json",authorization:"Bearer "+user},body:JSON.stringify(body)}));
    return {code:r.status,...await r.json()};
  }
  const save=(user,fields={})=>invoke(services,user,{...listing,...fields});
  assert.equal((await save(payer)).code,403);
  const saved=await save(provider);assert.equal(saved.code,200,saved.error);
  const raw=(await get("serviceProviders/"+provider)).updatedAt;
  const listingUpdatedAt=typeof raw==="number"?raw:raw.toMillis();
  const request=(fields={})=>invoke(hiring,payer,{action:"request",providerId:provider,listingUpdatedAt,consent:true,...fields});
  const action=(user,requestId,action,consent=true)=>invoke(hiring,user,{action,requestId,consent});
  return {request,provider,save,action,listingUpdatedAt};
}
test("service listing, request, acceptance, invoice consent and cancellation preserve agreed terms",async()=>{
  const {request,action,provider}=await serviceRequest();
  const submitted=await request();assert.equal(submitted.code,201,submitted.error);
  const sid=submitted.requestId,base="serviceHiringRequests/"+sid;
  assert.equal((await request()).code,409);
  assert.equal((await action(provider,sid,"accept")).code,200);
  assert.equal((await get(base)).status,"active");
  const terms=await get(base+"/billingTerms/accepted");assert.equal(terms.amountPaisa,40000);
  const charge={purpose:"service",sourceId:sid,period:"term",action:"issue",consent:true,amountPaisa:40000};
  const bill=productionInvoiceId(charge);
  assert.equal((await call(invoices,provider,charge))[0],201);
  assert.equal((await call(invoices,payer,{action:"confirm",invoiceId:bill,expectedVersion:1,amountPaisa:40000,consent:true}))[0],200);
  assert.equal((await action(payer,sid,"cancel")).code,200);
  assert.equal((await get(base)).status,"cancelled");
  assert.deepEqual(await get(base+"/billingTerms/accepted"),terms);
  assert.equal((await get("paymentInvoices/"+bill)).status,"confirmed");
  assert.equal(await get("verifiedSettlements/"+bill),undefined);
});
test("service role, stale listing, consent, withdrawal and rejection guards",async()=>{
  const {request,action,provider,listingUpdatedAt}=await serviceRequest();
  assert.equal((await request({listingUpdatedAt:listingUpdatedAt-1})).code,409);
  assert.equal((await request({consent:false})).code,400);
  const {requestId}=await request();
  assert.equal((await action(provider,requestId,"accept",false)).code,400);
  assert([403,404].includes((await action(payer,requestId,"accept")).code));
  assert([403,404].includes((await action("outsider",requestId,"cancel")).code));
  assert.equal((await action(payer,requestId,"withdraw")).code,200);
  const other=await request();assert.equal(other.code,201);
  assert.equal((await action(provider,other.requestId,"reject")).code,200);
  assert.equal((await get("serviceHiringRequests/"+other.requestId)).status,"rejected");
  assert.equal(await get("serviceHiringRequests/"+other.requestId+"/billingTerms/accepted"),undefined);
});
test("tenancy requires independent termination agreement and retains the original rent terms",async()=>{
  process.env.RENTAL_AGREEMENTS_ENABLED="true";
  const agreement=load("api/rental-agreements/route");
  const service=(uid,action,extra={})=>call(agreement,uid,{action,requestId:source,consent:true,...extra});
  await put("rentalRequests/"+source,{tenantId:payer,landlordId:owner,propertyId:property,propertyTitle:"Fixture",status:"accepted"});
  await put("rentalOccupancy/"+property,{propertyId:property,agreementId:source,tenantId:payer,landlordId:owner});
  await put("rentalAgreements/"+source+"/billingTerms/accepted",{startAtMs:now,amountPaisa:70000});
  await confirmed();
  assert.equal((await service(payer,"request_end"))[0],200);
  const endRequestId=(await get("rentalAgreements/"+source)).endRequestId;
  assert([403,409].includes((await service(payer,"confirm_end",{endRequestId}))[0]));
  assert.equal((await service(owner,"confirm_end",{endRequestId:randomUUID()}))[0],409);
  assert.equal((await service(owner,"confirm_end",{endRequestId}))[0],200);
  assert.equal((await get("rentalAgreements/"+source)).status,"ended");
  assert.equal(await get("rentalOccupancy/"+property),undefined);
  assert.equal((await get("properties/"+property)).available,false);
  assert.equal((await get("paymentInvoices/"+id)).status,"confirmed");
  assert.equal((await get("rentalAgreements/"+source+"/billingTerms/accepted")).amountPaisa,70000);
});

test("both source and acknowledgement bytes must match the signed historical intake",async()=>{
  const {ingest,review}=await signedArrears();
  for(const documents of [{source:Buffer.from("altered"),ack:Buffer.from("acknowledgement")},
    {source:Buffer.from("accepted terms"),ack:Buffer.from("altered")},{}]){
    await assert.rejects(ingest(undefined,undefined,documents));
  }
  assert.equal(await get(review),undefined);
});
test("missing or misbound checkout ownership blocks completed and unpaid decisions before commit",async()=>{
  const a=await dispatched();
  const attempt=await get("liveAttempts/"+a);
  const claim="financialReferences/"+hash("bkash","checkout",attempt.providerPaymentId);
  const complete=await proof(a),unpaid=digest();
  delete attempt.providerTransactionId;
  await put("providerChecks/"+unpaid,{...attempt,source:"independent_provider_query",kind:"payment",digest:unpaid,
    outcome:"terminal_unpaid",checkedAtMs:Date.now()});
  if(store)await store.doc(claim).delete();else await db.remove(claim);
  for(const wrong of [null,randomUUID()]){
    if(wrong)await put(claim,{attemptId:wrong});
    for(const d of [complete,unpaid]){
      await assert.rejects(worker.reconcile(db,a,d));
      assert.equal(await get("consumedChecks/"+d),undefined);
    }
    assert.equal((await get("paymentLocks/"+id)).attemptId,a);
    assert.equal(await get("verifiedSettlements/"+id),undefined);
    assert.equal((await get("paymentInvoices/"+id)).paymentState,undefined);
  }
  await put(claim,{attemptId:a});
  assert.equal(await worker.reconcile(db,a,complete),"settlement_candidate");
});
test("competing completion proofs post one settlement and consume exactly the winning digest",async()=>{
  const a=await dispatched(),reference=randomUUID();
  const checks=await Promise.all([1,2].map(()=>proof(a,{providerTransactionId:reference})));
  const attempts=await Promise.allSettled(checks.map(d=>worker.reconcile(db,a,d)));
  assert.equal(attempts.filter(x=>x.status==="fulfilled").length,1);
  const winner=checks[attempts.findIndex(x=>x.status==="fulfilled")];
  const loser=checks.find(d=>d!==winner);
  assert.equal((await get("verifiedSettlements/"+id)).digest,winner);
  assert.equal(await get("consumedChecks/"+loser),undefined);
  assert.equal(await worker.reconcile(db,a,winner),"settlement_candidate");
  await assert.rejects(worker.reconcile(db,a,loser));
  for(const uid of [payer,owner])assert.equal((await call(ledger,uid))[1].entries.length,1);
});
test("refund approval chronology and restrictions survive concurrent posting and replay",async()=>{
  const {a}=await paid();
  assert.equal((await finance("refund",payer,{reason:"duplicate",expectedVersion:2}))[0],200);
  assert.equal((await finance("accept_refund",reviewer,{caseVersion:1}))[0],200);
  const review=await get("financialCases/"+id),original=await get("verifiedSettlements/"+id);
  const params={kind:"refund",providerTransactionId:original.reference,requestId:review.requestId,refundReference:randomUUID()};
  await assert.rejects(worker.postRefund(db,id,await proof(a,{...params,checkedAtMs:review.updatedAtMs-1})));
  const d=await proof(a,params);
  const restriction="accountRestrictions/"+reviewer;
  for(const access of [{disabled:true,minAuthTime:0},{disabled:false,minAuthTime:Math.ceil(review.updatedAtMs/1000)}]){
    await put(restriction,access);
    await assert.rejects(worker.postRefund(db,id,d));
    assert.equal(await get("verifiedRefunds/"+id),undefined);
    assert.equal(await get("consumedChecks/"+d),undefined);
    assert.equal((await get("financialHolds/"+id)).caseId,id);
  }
  await put(restriction,{disabled:false,minAuthTime:0});
  const results=await Promise.allSettled([worker.postRefund(db,id,d),worker.postRefund(db,id,d)]);
  assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
  assert.equal((await get("financialCases/"+id)).approvedAtMs,review.updatedAtMs);
  for(const uid of [payer,owner])assert.equal((await call(ledger,uid))[1].entries.length,2);
  await change("providerChecks/"+d,{checkedAtMs:review.updatedAtMs-1});
  assert.equal((await finance("status"))[0],409);
  for(const uid of [payer,owner])assert.equal((await call(ledger,uid))[0],409);
});
test("contradictory rent end or agreement identity prevents a handoff",async()=>{
  await ready();const a=await reserve();
  const base="rentalAgreements/"+source;
  await change(base,{endedAt:Date.now()});
  await assert.rejects(worker.claimDispatch(db,session,a));
  const other=randomUUID().replaceAll("-","").slice(0,20);
  await change(base,{endedAt:null,propertyId:other});
  await put("rentalOccupancy/"+other,await get("rentalOccupancy/"+property));
  await put("properties/"+other,{ownerId:owner});
  await assert.rejects(worker.claimDispatch(db,session,a));
  assert.equal((await get("liveAttempts/"+a)).dispatch,"ready");
});
test("service payment revalidates catalog mode, terms and merchant routing at handoff",async()=>{
  source=property;
  await change("users/"+owner,{role:"service_provider"});
  const base="serviceHiringRequests/"+source;
  const active={hirerId:payer,providerId:owner,serviceMode:"subscription",serviceType:"isp",startAt:now-10000,
    endAt:now+3600000,status:"active",priceAmount:700};
  await put(base,active);
  issue={...issue,purpose:"service",period:"term",sourceId:source};
  id=productionInvoiceId(issue);
  await ready();const a=await reserve();
  for(const patch of [{priceAmount:"700"},{serviceMode:"monthly_hire"},{status:"cancelled"},{serviceType:"piped_gas"},
    {endAt:String(active.endAt)},{endAt:now-1},{providerId:"outsider"}]){
    await put(base,{...active,...patch});
    await assert.rejects(worker.claimDispatch(db,session,a));
    assert.equal((await get("liveAttempts/"+a)).dispatch,"ready");
  }
  await put(base,active);
  const binding=await worker.claimDispatch(db,session,a);
  assert.equal(binding.recipientUid,owner);
  assert.equal(binding.merchantReference,(await get(merchant+"liveConfig/current")).merchantReference);
  assert.equal(binding.merchantRevision,revision);
});

// Exercise the operator CLI against the actual emulator, including a separately
// signed acknowledgement in an isolated local inbox. No network notification.
if(emulator)test("foreground operator queues a stalled claim, delivers the hold and verifies independent receipt",async t=>{
  const {mkdtempSync,writeFileSync,mkdirSync,rmSync,readdirSync}=require("node:fs");
  const {generateKeyPairSync,sign}=require("node:crypto");
  const {spawnSync}=require("node:child_process");
  const {hash:sha256,project}=await import("../../audit/signed-operations.mjs");
  const home=mkdtempSync(path.join(require("node:os").tmpdir(),"rs-operator-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const state=path.join(home,"state"),sink=path.join(home,"sink"),pins=path.join(home,"pins.json");
  for(const dir of [state,sink])mkdirSync(dir,{mode:0o700});
  const {publicKey,privateKey}=generateKeyPairSync("ed25519");
  const write=(file,value)=>writeFileSync(file,JSON.stringify(value),{flag:"wx",mode:0o600});
  write(pins,{project,incident:{spki:publicKey.export({type:"spki",format:"der"}).toString("base64url"),
    validFromMs:now-1000,validUntilMs:now+900000}});
  function operator(mode,expected,...args){
    const result=spawnSync(process.execPath,[path.resolve(__dirname,"../../audit/operator.mjs"),mode,state,pins,sink,...args],
      {env:{HOME:home,PATH:process.env.PATH,PAYMENT_LIVE_ENABLED:"false",GCLOUD_PROJECT:project,
        FIRESTORE_EMULATOR_HOST:"127.0.0.1:8187"},encoding:"utf8",timeout:60000});
    assert.equal(result.status,expected);
    return JSON.parse(result.stdout);
  }
  await ready();
  const a=await reserve();
  await worker.claimDispatch(db,session,a);
  await change("liveAttempts/"+a,{createdAtMs:now-311000,updatedAtMs:now-310000});
  const result=operator("watch",1,"1");
  assert.equal(result.status,"HOLD");
  assert(result.last.recovery.counts.reconcile>=1);
  assert.equal(result.last.delivery.counts.pending,1);
  assert.equal((await get("liveAttempts/"+a)).reconcileRequested,true);
  assert.equal((await get("paymentLocks/"+id)).attemptId,a);
  const [file]=readdirSync(path.join(sink,"incoming"));
  const alert=readFileSync(path.join(sink,"incoming",file));
  assert(JSON.parse(alert).alerts.includes("RECOVERY_RECONCILE"));
  assert(!alert.includes(a)&&!alert.includes(id)&&!alert.includes(payer));
  const body=Buffer.from(JSON.stringify({schema:1,project,purpose:"incident",batch:file.slice(0,-5),
    issuedAtMs:now,expiresAtMs:now+600000,payload:{status:"accepted",alertDigest:sha256(alert)}}));
  write(path.join(sink,"acks",file),{body:body.toString("base64url"),signatures:{incident:sign(null,body,privateKey).toString("base64url")}});
  for(let i=0;i<2;i++)assert.deepEqual(operator("deliver",0),{status:"DELIVERED",
    counts:{published:0,acknowledged:1,pending:0,invalid:0}});
  assert.equal((await get("paymentLocks/"+id)).attemptId,a);
  assert.equal(await get("verifiedSettlements/"+id),undefined);
});

