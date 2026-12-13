/* eslint-disable @typescript-eslint/no-require-imports -- Isolated server render. */
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync,existsSync}=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {createElement}=require("react");
const {renderToStaticMarkup}=require("react-dom/server");
const modules=new Map();
function load(name){
  if(modules.has(name))return modules.get(name);
  const file=existsSync(name+".tsx")?name+".tsx":name+".ts";
  const source=readFileSync(file,"utf8");
  const result=ts.transpileModule(source,{fileName:file,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
  const mod={exports:{}};
  const local=id=>id.endsWith("/firebase")?{auth:{currentUser:null}}:id.startsWith(".")?load(path.resolve(path.dirname(file),id)):require(id);
  new Function("require","module","exports",result.outputText)(local,mod,mod.exports);
  modules.set(name,mod.exports);return mod.exports;
}
const component=n=>load(path.resolve(__dirname,"../app/components",n));
const ledger=component("PaymentLedger").default;
for(const [role,title] of [["landlord","Rent collection"],["service_provider","Service collections"],["tenant","Rent and service bills"]]){
  test(role+" renders private ledger navigation without legacy checkout",()=>{
    const html=renderToStaticMarkup(createElement(ledger,{uid:"isolated",role}));
    assert(html.includes(title));assert(html.includes("View invoices"));assert(html.includes("Verified transactions"));
    assert(!/sandbox|mock payment|api secret/i.test(html));
  });
}
test("no merchant credential fields before capability or administrative access",()=>{
  const settings=renderToStaticMarkup(createElement(component("ProductionMerchantPaymentSettings").default,{uid:"local"}));
  assert(!settings.includes('type="password"'));assert(settings.includes("Checkout disabled"));
  assert.equal(renderToStaticMarkup(createElement(component("ProductionMerchantReview").default,{uid:"local",active:true})),"");
});
test("payer sees only disabled checkout for approved invoice",()=>{
  for(const purpose of ["rent","service"]){
    const html=renderToStaticMarkup(createElement(component("FinancePanels").PaymentStatus,{uid:"payer",invoice:{id:"a".repeat(64),status:"confirmed",purpose,payerUid:"payer"}}));
    assert.match(html,/disabled=""[^>]*>Pay (rent|bill)/);
  }
});
test("property gallery labels controls, preserves direct image delivery and reserves layout space",()=>{
  const photos={"0":{publicId:"fixture",url:"https://example.invalid/image.png"},"1":{publicId:"fixture2",url:"https://example.invalid/image2.png"}};
  const html=renderToStaticMarkup(createElement(component("PropertyPhotos").PropertyGallery,{title:"Test apartment",photos}));
  assert(html.includes('aria-label="Enlarge photograph of Test apartment"'));
  assert(html.includes('aria-label="View photo 2"'));assert(html.includes('aria-label="Previous photo"'));
  assert(html.includes('width="960"'));assert(html.includes('height="600"'));
  assert(!html.includes("/_next/image"));
});
test("service request button requires an available listing, a version and a separate customer",()=>{
  const Button=component("ServiceArrangements").ServiceRequestButton;
  const provider={uid:"provider",serviceType:"maid",available:true,updatedAt:123,priceAmount:400,fullName:"Fixture"};
  const show=(uid,change)=>renderToStaticMarkup(createElement(Button,{uid,provider:{...provider,...change},onRequested(){}}));
  assert.equal(show("provider",{}),"");
  assert.match(show("tenant",{}),/Send hiring request/);
  assert.match(show("tenant",{available:false}),/disabled=""/);
  assert.match(show("tenant",{updatedAt:null}),/disabled=""/);
});
test("service filters expose selected state and each participant has a named region",()=>{
  for(const isProvider of [false,true]){
    const html=renderToStaticMarkup(createElement(component("ServiceArrangements").default,{uid:"fixture",isProvider,onChat(){}}));
    assert(html.includes('aria-label="Service arrangements"'));
    assert(html.includes('aria-label="Refresh arrangements"'));
    assert.equal((html.match(/aria-pressed="true"/g)||[]).length,1);
    assert.equal((html.match(/aria-pressed="false"/g)||[]).length,3);
    assert(html.includes(isProvider?"Service request management":"My service arrangements"));
  }
});
