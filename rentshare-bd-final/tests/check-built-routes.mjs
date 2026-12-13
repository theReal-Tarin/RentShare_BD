import {createRequire} from "node:module";
import assert from "node:assert/strict";
const req=createRequire(import.meta.url);
assert.equal(process.env.NODE_ENV,"production");
const retired=["payment-settings","payment-invoices","payment-checkout","bkash-connection"];
const privateRoutes=["payment-ledger","production-merchant-controls","production-merchant-review","production-payment-settings","production-payment-invoices","production-finance"];
let checked=0;
for(const name of [...retired,...privateRoutes]){
  const {routeModule}=req("../.next/server/app/api/"+name+"/route.js");
  await routeModule.ensureUserland();
  const expected=retired.includes(name)?410:401;
  for(const method of ["GET","POST"]){
    const fn=routeModule.userland[method];
    if(!fn)continue;
    const response=await fn(new Request("https://example.invalid/api/"+name,{method}));
    assert.equal(response.status,expected,name+" "+method);
    assert.equal(response.headers.get("cache-control"),"private, no-store");
    console.log(name,method,response.status);
    checked++;
  }
}
assert.equal(checked,15);

const {readdirSync,readFileSync}=req("node:fs");
const {join}=req("node:path");
const staticRoot=join(process.cwd(),".next/static");
const chunks=readdirSync(staticRoot,{recursive:true}).filter(x=>x.endsWith(".js"));
assert(chunks.length>0);
for(const f of chunks){
  const source=readFileSync(join(staticRoot,f),"utf8");
  assert.doesNotMatch(source.match(/\/api\/(?:payment-checkout|payment-invoices|payment-settings|bkash-connection)|PAYMENT_VAULT_KEYS|FIREBASE_ADMIN_PRIVATE_KEY|-----BEGIN (?:RSA )?PRIVATE KEY-----|demo-rentshare-browser/)?.[0]??"",/./,"Retired URL or server-only sentinel present in "+f);
}
console.log("Browser bundles checked for selected private markers and retired URLs",chunks.length);

// Ensure the deployable output contains compiled utility, custom theme,
// responsive and accessible styles whichever production builder was used.
const css=readdirSync(staticRoot,{recursive:true}).filter(x=>x.endsWith(".css"))
  .map(x=>readFileSync(join(staticRoot,x),"utf8")).join("\n");
for(const selector of [".min-h-screen",".text-xl",".size-11","data-theme","rs-feature-card",
  "prefers-reduced-motion","lg\\:","rs-nav-button","dark\\:","finance-error","#service-arrangements","focus-visible"]){
  assert(css.includes(selector),"Missing compiled style "+selector);
}
assert(!css.includes('@import "tailwindcss"'));
console.log("Compiled style checks passed for both themes, utilities, responsive layout and motion preferences");
