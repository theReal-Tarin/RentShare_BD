/* eslint-disable @typescript-eslint/no-require-imports -- Test-only isolated module loading. */
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),ts=require("typescript");
const root=path.resolve(__dirname,"../app");
const read=f=>fs.readFileSync(path.join(root,f),"utf8");
function load(file,env={}){
  const mod={exports:{}};
  const code=ts.transpileModule(read("lib/"+file+".ts"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const local=id=>id==="./secureRequest"?load("secureRequest"):id==="server-only"||id.startsWith("firebase-admin/")?{}:require(id);
  new Function("module","exports","require","process",code)(mod,mod.exports,local,{env});
  return mod.exports;
}
const secure=load("secureRequest");
test("production bootstrap refuses local project, emulator routing and project drift before opening Firebase",()=>{
  const base={NODE_ENV:"production",FIREBASE_ADMIN_PROJECT_ID:"isolated",NEXT_PUBLIC_FIREBASE_PROJECT_ID:"isolated"};
  for(const overrides of [{FIRESTORE_EMULATOR_HOST:"127.0.0.1:8187"},{FIREBASE_AUTH_EMULATOR_HOST:"127.0.0.1:9099"},
    {NEXT_PUBLIC_FIREBASE_PROJECT_ID:"other"},{NEXT_PUBLIC_FIREBASE_PROJECT_ID:"demo-local",FIREBASE_ADMIN_PROJECT_ID:"demo-local"}]){
    assert.throws(()=>load("firebaseAdmin",{...base,...overrides}).getAdminServices(),/Unsafe Firebase/);
  }
});
test("session validation rejects malformed timestamps even without restriction rows",()=>{
  const now=Math.floor(Date.now()/1000);
  for(const t of [NaN,Infinity,-1,0,1.5,now+90])assert.equal(secure.sessionRestricted(undefined,t),true);
  assert.equal(secure.sessionRestricted({disabled:false,minAuthTime:-1},now),true);
  assert.equal(secure.sessionRestricted(undefined,now),false);
});
test("invalid UTF-8, lengths, JSON types, and oversized requests fail closed",async()=>{
  const request=(body,length)=>new Request("https://example.invalid/",{method:"POST",body,headers:{"Content-Type":"application/json",...(length?{"content-length":length}:{})}});
  for(const req of [request(Buffer.from([123,34,255,34,58,49,125])),request("{}","2.0"),request("{}","3"),request("[]"),request("false"),request("null")]){
    await assert.rejects(secure.readSecureJson(req),{status:400});
  }
  await assert.rejects(secure.readSecureJson(request('{"value":500}'),5),{status:413});
  assert.deepEqual(await secure.readSecureJson(request("{}","2")),{});
});
test("active client dependency graph excludes test paths, legacy payments and private server modules",()=>{
  const visited=new Set();
  function walk(f){
    if(visited.has(f))return;
    visited.add(f);
    assert.doesNotMatch(f,/\/(PaymentInvoices|PaymentSettings|WalletPanel|paymentWorker|firebaseAdmin|productionPaymentVault)\.tsx?$/);
    const code=fs.readFileSync(f,"utf8");
    assert.doesNotMatch(code,/\/api\/(?:payment-checkout|payment-invoices|payment-settings|bkash-connection)|firebase-admin\/|PAYMENT_VAULT_KEYS|FIREBASE_ADMIN_PRIVATE_KEY|connectAuthEmulator/);
    for(const {fileName:n} of ts.preProcessFile(code,true,true).importedFiles){
      if(!n.startsWith(".")&&!n.startsWith("@/"))continue;
      const base=n.startsWith("@/")?path.resolve(root,"..",n.slice(2)):path.resolve(path.dirname(f),n);
      const target=[".ts",".tsx","/index.ts","/index.tsx"].map(s=>base+s).find(v=>fs.existsSync(v));
      if(target)walk(target);
    }
  }
  walk(path.join(root,"page.tsx"));
  for(const file of ["PaymentLedger","ProductionMerchantPaymentSettings","ProductionMerchantReview","ProductionPaymentInvoices","FinancePanels"]){
    assert(visited.has(path.join(root,"components",file+".tsx")),file+" must be reachable");
  }
});
function contrast(a,b){
  const luminance=hex=>hex.match(/../g).reduce((sum,part,n)=>{
    const c=parseInt(part,16)/255;
    return sum+[0.2126,0.7152,0.0722][n]*(c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
  },0);
  const pair=[luminance(a),luminance(b)].sort((x,y)=>x-y);
  return (pair[1]+0.05)/(pair[0]+0.05);
}
for(const theme of ["light","dark"])test(theme+" finance text, error and focus colors pass base contrast thresholds",()=>{
  const css=read("globals.css");
  const vars=Object.fromEntries([...css.matchAll(/(:root|\[data-theme="dark"\])\s*\{([^}]+)\}/g)]
    .filter(m=>m[1]===(theme==="light"?":root":'[data-theme="dark"]'))
    .flatMap(m=>[...m[2].matchAll(/--([\w-]+):\s*#([0-9a-f]{6})/gi)].map(x=>[x[1],x[2]])));
  for(const bg of ["surface","background"])for(const fg of ["foreground","finance-error","accent"]){
    const ratio=contrast(vars[fg],vars[bg]);assert(ratio>=(fg==="accent"?3:4.5),fg+" on "+bg+" "+ratio);
  }
  assert.match(css,/\[data-finance-panel\][^{}]*:focus-visible/);
  assert.match(css,/min-block-size:44px/);
});
