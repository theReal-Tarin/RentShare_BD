/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS is required by this test harness. */
const { test, beforeEach, afterEach, before } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const names = ['PAYMENT_VAULT_KEYS','PAYMENT_VAULT_ACTIVE_KEY_ID','PAYMENT_VAULT_NAMESPACE','PAYMENT_CREDENTIAL_KEY'];
const original = Object.fromEntries(names.map(n => [n, process.env[n]]));
const k1 = '12'.repeat(32), k2 = '34'.repeat(32);
const credentials = {appKey:'test-app',appSecret:'test-secret',username:'test-user',password:'test-password'};
const context = {ownerUid:'merchant-a',method:'bkash',revision:'revision-a'};
let vault;
before(async () => {
  // Test-only compilation: preserve production server-only marker on disk.
  const source = readFileSync(path.join(__dirname,'../app/lib/productionPaymentVault.ts'),'utf8');
  assert.ok(source.startsWith('import "server-only";'));
  const result = ts.transpileModule(source.replace('import "server-only";', ''), {
    compilerOptions: {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},reportDiagnostics:true
  });
  assert.equal(result.diagnostics.filter(x => x.category===ts.DiagnosticCategory.Error).length,0);
  vault = await import('data:text/javascript;base64,'+Buffer.from(result.outputText).toString('base64'));
});
beforeEach(() => {
  delete process.env.PAYMENT_CREDENTIAL_KEY;
  process.env.PAYMENT_VAULT_KEYS = JSON.stringify({k1,k2});
  process.env.PAYMENT_VAULT_ACTIVE_KEY_ID = 'k1';
  process.env.PAYMENT_VAULT_NAMESPACE = 'isolated-test';
});
afterEach(() => {for(const n of names) {if(original[n]===undefined) delete process.env[n]; else process.env[n]=original[n];}});
const encrypt = () => vault.encryptProductionCredentials(credentials,context);
const decrypt = (record,ctx=context) => vault.decryptProductionCredentials(record,ctx);
const tamper = (s) => {const b=Buffer.from(s,'base64'); b[0]^=1; return b.toString('base64');};
test('valid configuration and credential round trip',()=>{assert.equal(vault.productionVaultConfigured(),true);assert.deepEqual(decrypt(encrypt()),credentials);});
test('unique IV for repeated encryption',()=>{const a=encrypt(), b=encrypt();assert.notEqual(a.iv,b.iv);assert.notEqual(a.ciphertext,b.ciphertext);});
test('merchant UID isolation',()=>{assert.throws(()=>decrypt(encrypt(),{...context,ownerUid:'merchant-b'}));});
test('credential revision isolation',()=>{assert.throws(()=>decrypt(encrypt(),{...context,revision:'revision-b'}));});
test('deployment namespace isolation',()=>{const record=encrypt();process.env.PAYMENT_VAULT_NAMESPACE='other';assert.throws(()=>decrypt(record));});
test('unsupported payment method rejected',()=>{assert.throws(()=>decrypt(encrypt(),{...context,method:'nagad'}));});
test('ciphertext tampering rejected',()=>{const r=encrypt();assert.throws(()=>decrypt({...r,ciphertext:tamper(r.ciphertext)}));});
test('authentication tag tampering rejected',()=>{const r=encrypt();assert.throws(()=>decrypt({...r,tag:tamper(r.tag)}));});
test('IV tampering rejected',()=>{const r=encrypt();assert.throws(()=>decrypt({...r,iv:tamper(r.iv)}));});
test('key ID substitution rejected',()=>{assert.throws(()=>decrypt({...encrypt(),keyId:'k2'}));});
test('rotation retains old decrypt key and uses new write key',()=>{const r=encrypt();process.env.PAYMENT_VAULT_ACTIVE_KEY_ID='k2';assert.equal(encrypt().keyId,'k2');assert.deepEqual(decrypt(r),credentials);});
test('removed historical key fails closed',()=>{const r=encrypt();process.env.PAYMENT_VAULT_KEYS=JSON.stringify({k2});process.env.PAYMENT_VAULT_ACTIVE_KEY_ID='k2';assert.throws(()=>decrypt(r));});
test('missing or malformed configuration fails closed',()=>{delete process.env.PAYMENT_VAULT_KEYS;assert.equal(vault.productionVaultConfigured(),false);assert.throws(encrypt);process.env.PAYMENT_VAULT_KEYS='{}';assert.throws(encrypt);});
test('legacy key reuse and duplicated key material rejected',()=>{process.env.PAYMENT_CREDENTIAL_KEY=k1;assert.throws(encrypt);delete process.env.PAYMENT_CREDENTIAL_KEY;process.env.PAYMENT_VAULT_KEYS=JSON.stringify({k1,k2:k1});assert.throws(encrypt);});
test('legacy envelope and malformed base64 rejected',()=>{const r=encrypt();assert.throws(()=>decrypt({...r,version:1}));assert.throws(()=>decrypt({...r,tag:r.tag+'!'}));});
test('malformed credential payload rejected',()=>{for(const v of [{...credentials,password:''},{...credentials,appKey:'x\n'},{...credentials,extra:'x'},null])assert.throws(()=>vault.encryptProductionCredentials(v,context));});
