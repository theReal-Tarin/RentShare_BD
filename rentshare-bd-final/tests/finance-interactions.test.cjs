/* eslint-disable @typescript-eslint/no-require-imports -- Isolated TSX component contract tests. */
// Exercise real handler closures and public response parsers. No browser, network,
// SDK or provider. The hook and transport doubles do not establish browser acceptance.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),ts=require("typescript");
const {randomUUID}=require("node:crypto");
const id="a".repeat(64),src="P".repeat(20)+"_tenant";
const record={id,purpose:"rent",status:"confirmed",sourceId:src,payerUid:"tenant",recipientUid:"landlord",
  mode:"live",description:"Test rent",amountPaisa:12678,currency:"BDT",version:2,revision:1,period:"2026-01"};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function harness(who,fixture){
  const calls=[],saved=[],modules=new Map(),auth={currentUser:{uid:who,getIdToken:async()=>"unit-only"}};
  let cursor=0,values=[],view;
  const hooks={
    useState(initial){
      const i=cursor++;
      if(!(i in values))values[i]=typeof initial==="function"?initial():initial;
      return [values[i],v=>{values[i]=typeof v==="function"?v(values[i]):v;}];
    },
    useRef(v){return this.useState({current:v})[0];},
    useEffect(cb){const i=cursor++;if(!(i in values)){values[i]=true;cb();}}
  };
  hooks.useRef=hooks.useRef.bind(hooks);
  const transport=async(url,init)=>{
    assert.equal(init.headers.Authorization,"Bearer unit-only");
    assert.equal(init.cache,"no-store");assert.equal(init.redirect,"error");
    assert.match(url,/^\/api\//);
    const body=init.body&&JSON.parse(init.body);
    calls.push({url,body});
    return Response.json({checkoutEnabled:false,...await fixture(url,body)});
  };
  function load(file){
    if(modules.has(file))return modules.get(file);
    const name=fs.existsSync(file+".tsx")?file+".tsx":file+".ts";
    const code=ts.transpileModule(fs.readFileSync(name,"utf8"),{fileName:name,compilerOptions:{
      jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
    const mod={exports:{}};modules.set(file,mod.exports);
    const local=n=>n==="react"?hooks:n.endsWith("/firebase")?{auth}:n.startsWith(".")?load(path.resolve(path.dirname(file),n)):require(n);
    const doc={createElement:()=>({click(){saved.push({filename:this.download,url:this.href});}})};
    const win={confirm:()=>true,location:{protocol:"https:"},setTimeout:()=>0};
    new Function("require","module","exports","fetch","window","document",code)(local,mod,mod.exports,transport,win,doc);
    return mod.exports;
  }
  function mount(name,props,key="default"){
    const component=load(path.resolve(__dirname,"../app/components/"+name))[key];
    function render(){
      cursor=0;view=component({uid:who,...props});
      if(typeof view.type==="function"){cursor=0;view=view.type(view.props);}
      return view;
    }
    return render;
  }
  const flatten=node=>Array.isArray(node)?node.flatMap(flatten):node&&typeof node==="object"?[node,...flatten(node.props?.children)]:[];
  const text=n=>Array.isArray(n)?n.map(text).join(""):typeof n==="string"||typeof n==="number"?String(n):n?.props?text(n.props.children):"";
  const find=(render,type,match)=>flatten(render()).find(n=>n.type===type&&match.test(text(n)));
  async function click(render,match){
    const button=find(render,"button",match);assert(button,"button missing "+match+" "+text(view));
    assert(!button.props.disabled);await button.props.onClick();await tick();return text(render());
  }
  return {mount,click,find,text,calls,saved,auth};
}
test("payer triggers status, selects reason and requests full refund once",async()=>{
  let review=null;
  const h=harness("tenant",(_,b)=>{
    if(b.action==="refund"){review={kind:"refund",status:"open",reason:b.reason,version:1};return {changed:true};}
    return {invoiceId:id,version:2,amountPaisa:12678,state:"paid",invoiceStatus:"confirmed",canReview:true,canDispute:!review,canRequestRefund:!review,onHold:!!review,review};
  });
  const panel=h.mount("FinancePanels",{invoice:record},"PaymentStatus");
  assert.match(await h.click(panel,/Payment status/),/Verified payment/);
  h.find(panel,"select",/Duplicate/).props.onChange({target:{value:"duplicate"}});
  const send=h.find(panel,"button",/Request full refund/).props.onClick;
  send();send();await tick();
  assert.deepEqual(h.calls.map(c=>c.body.action),["status","refund","status"]);
  assert.deepEqual(h.calls[1].body,{action:"refund",invoiceId:id,reason:"duplicate",expectedVersion:2});
  assert.match(h.text(panel()),/duplicate.*open/);
  assert(!h.find(panel,"button",/Request full refund/));
});
test("participant sees the uncertain hold, no refund or retry, and a versioned dispute",async()=>{
  const h=harness("landlord",()=>({invoiceId:id,version:2,amountPaisa:12678,state:"uncertain",invoiceStatus:"confirmed",
    canReview:true,canDispute:true,canRequestRefund:false,onHold:false,review:null}));
  const panel=h.mount("FinancePanels",{invoice:record},"PaymentStatus");
  assert.match(await h.click(panel,/Payment status/),/do not retry/);
  assert(!h.find(panel,"button",/refund|Recover|Pay rent/));
  await h.click(panel,/Open dispute/);assert.equal(h.calls[1].body.expectedVersion,2);
});
test("administrator resolution submits case version and no participant action",async()=>{
  const h=harness("staff",()=>({invoiceId:id,amountPaisa:12678,state:"paid",invoiceStatus:"confirmed",attemptId:null,
    canReview:true,canDispute:false,canRequestRefund:false,onHold:true,review:{kind:"dispute",reason:"other",status:"open",version:5}}));
  const panel=h.mount("FinancePanels",{adminId:id},"PaymentStatus");
  await h.click(panel,/Review invoice/);
  assert(!h.find(panel,"button",/Request full refund|Approve full refund/));
  await h.click(panel,/Resolve dispute/);
  assert.deepEqual(h.calls[1].body,{action:"resolve",invoiceId:id,caseVersion:5});
});
test("review controls never offer approval on unproven merchant and owner cannot suspend",async()=>{
  const revision=randomUUID();
  for(const who of ["provider","staff"]){
    const h=harness(who,()=>({revision,state:"awaiting_provider_confirmation",canReview:true,canApprove:false}));
    const panel=h.mount("FinancePanels",{merchantUid:"provider",revision},"MerchantControls");
    await h.click(panel,/Check review/);
    assert(!h.find(panel,"button",/independent review/));
    assert.equal(!!h.find(panel,"button",/Suspend/),who==="staff");
    await h.click(panel,/Revoke/);assert.equal(h.calls.at(-1).body.action,"revoke");
  }
});
for(const status of ["paid","refunded"])test(status+" history downloads only selected private record and rejects stale session",async()=>{
  const entry={...record,id:"b".repeat(64),invoiceId:id,direction:status==="paid"?"outgoing":"incoming",status,
    method:"bkash",receipt:{reference:"unit_record",paidAtMs:1700000000000},unrelated:"internal-value"};
  const h=harness("tenant",()=>({paymentsEnabled:false,entries:[entry],nextCursor:null}));
  const panel=h.mount("PaymentLedger",{role:"tenant"});
  await h.click(panel,/Load history/);
  const save=h.find(panel,"button",/Save record/).props.onClick;
  save();assert.equal(h.saved.length,1);
  const {filename,url}=h.saved[0];
  assert.equal(filename,"RentShare-"+entry.id+".txt");
  const text=await require("node:buffer").resolveObjectURL(url).text();
  URL.revokeObjectURL(url);
  assert(text.includes(status==="paid"?"Verified payment record":"Verified refund record"));
  assert.match(text,/BDT 126\.78/);assert(text.includes(id));assert(!text.includes("internal-value"));
  h.auth.currentUser=null;save();assert.equal(h.saved.length,1);
  assert(!h.find(panel,"button",/Save record/));
});
test("sandbox entries and session swaps never yield a receipt button",async()=>{
  for(const swap of [true,false]){
    const h=harness("tenant",()=>{
      if(swap)h.auth.currentUser={uid:"other"};
      return {paymentsEnabled:false,entries:[{...record,mode:"sandbox"}],nextCursor:null};
    });
    const panel=h.mount("PaymentLedger",{role:"tenant"});
    assert.match(await h.click(panel,/Load history/),/Refresh/);
    assert(!h.find(panel,"button",/Save record/));
  }
});
test("invoice list, confirm and reload use the displayed version and amount",async()=>{
  let row={...record,status:"proposed",version:1};
  const h=harness("tenant",(url,body)=>{
    if(body){row=record;return {invoice:row};}
    return url.includes("list=")?{direction:"outgoing",invoices:[row],nextCursor:null,canWrite:true}:{canWrite:true};
  });
  const panel=h.mount("ProductionPaymentInvoices",{});
  assert.match(await h.click(panel,/View invoices/),/Awaiting payer/);
  assert.match(await h.click(panel,/^confirm$/),/Charge confirmed/);
  assert.deepEqual(h.calls.find(c=>c.body).body,{invoiceId:id,amountPaisa:12678,action:"confirm",consent:true,expectedVersion:1});
});
test("version history opens in Dhaka time and closes without a second request",async()=>{
  const h=harness("tenant",()=>({id,changes:[{version:2,revision:1,amountPaisa:12678,at:1700000000000,action:"confirm"}],before:null}));
  const panel=h.mount("FinancePanels",{id},"VersionHistory");
  assert.match(await h.click(panel,/Version history/),/v2.*Dhaka/);
  assert.doesNotMatch(await h.click(panel,/Hide history/),/v2/);assert.equal(h.calls.length,1);
});
