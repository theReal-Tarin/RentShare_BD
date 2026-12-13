/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS isolated test harness. */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../app/lib/productionMerchantSettingsClient.ts'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});
assert.equal(compiled.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
const mod={exports:{}};
new Function('module','exports',compiled.outputText)(mod,mod.exports);
const {parseMerchantSettings:parse,canSubmitMerchantSettings:can,merchantSettingsBody:body,assertMerchantSaved:saved}=mod.exports;
const rev='12345678-1234-1234-1234-123456789abc';
const blank={method:'bkash',canConfigure:false,enabled:false,checkoutEnabled:false,revision:null,merchantReference:'',status:'not_configured'};
const ready={...blank,canConfigure:true,revision:rev,merchantReference:'merchant-abc',status:'pending_verification'};
function form(){const f=new FormData();for(const [k,v] of Object.entries({merchantReference:'merchant-abc',consent:'yes',appKey:'fixture-key',appSecret:'fixture-secret',username:'fixture-user',password:'fixture-password'}))f.set(k,v);return f;}
test('valid disabled status parses',()=>assert.deepEqual(parse(blank),blank));
test('unexpected response fails closed',()=>{for(const d of [null,{}, {...blank,enabled:true},{...blank,checkoutEnabled:true},{...ready,revision:null},{...ready,method:'nagad'}])assert.throws(()=>parse(d));});
test('only public response fields retained',()=>assert.deepEqual(parse({...blank,secret:'unexpected'}),blank));
test('requires both HTTPS and server permission',()=>{assert.equal(can(blank,'https:'),false);assert.equal(can(ready,'http:'),false);assert.equal(can(ready,'https:'),true);assert.equal(can(null,'https:'),false);});
test('disabled or insecure submissions rejected',()=>{assert.throws(()=>body(blank,'https:',form()));assert.throws(()=>body(ready,'http:',form()));});
test('exact POST schema and revision preserved',()=>{const result=body(ready,'https:',form());assert.deepEqual(Object.keys(result).sort(),['action','consent','credentials','expectedRevision','merchantReference']);assert.equal(result.expectedRevision,rev);assert.equal(result.credentials.appSecret,'fixture-secret');assert.equal(result.consent,true);});
test('first configuration sends null revision',()=>assert.equal(body({...blank,canConfigure:true},'https:',form()).expectedRevision,null));
test('invalid reference consent and secrets rejected',()=>{for(const [k,v] of [['merchantReference','https://bad.invalid'],['consent','no'],['password',''],['appKey',' leading']]){const f=form();f.set(k,v);assert.throws(()=>body(ready,'https:',f));}});
test('save result must explicitly disable checkout',()=>{saved({revision:rev,status:'pending_verification',enabled:false,checkoutEnabled:false});assert.throws(()=>saved({revision:rev,status:'pending_verification',enabled:true,checkoutEnabled:false}));assert.throws(()=>saved({}));});
