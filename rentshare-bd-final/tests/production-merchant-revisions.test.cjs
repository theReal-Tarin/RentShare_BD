/* eslint-disable @typescript-eslint/no-require-imports -- Isolated CommonJS test harness. */
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const cache = new Map();
function load(name) {
  if (cache.has(name)) return cache.get(name);
  const source = readFileSync(path.join(__dirname, '../app/lib', name + '.ts'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }, reportDiagnostics: true });
  assert.equal(compiled.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
  const mod = { exports: {} };
  const localRequire = id => id === 'server-only' ? {} : id.startsWith('./') ? load(id.slice(2)) : require(id);
  new Function('require', 'module', 'exports', compiled.outputText)(localRequire, mod, mod.exports);
  cache.set(name, mod.exports);
  return mod.exports;
}
const { stageProductionMerchantRevision: stage, loadProductionMerchantRevision: read } = load('productionMerchantRevisions');
const names = ['PAYMENT_VAULT_KEYS', 'PAYMENT_VAULT_ACTIVE_KEY_ID', 'PAYMENT_VAULT_NAMESPACE', 'PAYMENT_CREDENTIAL_KEY'];
const original = Object.fromEntries(names.map(n => [n, process.env[n]]));
beforeEach(() => { delete process.env.PAYMENT_CREDENTIAL_KEY; process.env.PAYMENT_VAULT_KEYS = JSON.stringify({test1: '12'.repeat(32)}); process.env.PAYMENT_VAULT_ACTIVE_KEY_ID = 'test1'; process.env.PAYMENT_VAULT_NAMESPACE = 'isolated-revision-tests'; });
afterEach(() => { for (const n of names) { if (original[n] === undefined) delete process.env[n]; else process.env[n] = original[n]; } });
// In-memory transactional test double only; no Firebase or payment network calls.
function database(role = 'landlord') {
  const docs = new Map([['users/merchant-a', {role}], ['users/merchant-b', {role:'service_provider'}]]);
  const snap = p => ({ exists: docs.has(p), data: () => structuredClone(docs.get(p)) });
  function ref(p) { return { p, collection: n => ref(p + '/' + n), doc: n => ref(p + '/' + n), get: async () => snap(p) }; }
  return { docs, collection: n => ref(n), runTransaction: async fn => {
    const writes = []; const result = await fn({ get: async r => snap(r.p), create: (r,v) => { if(docs.has(r.p)) throw Error('exists'); writes.push([r.p,v]); }, set: (r,v) => writes.push([r.p,v]) });
    for (const [p,v] of writes) docs.set(p,structuredClone(v)); return result;
  }};
}
const session = (uid='merchant-a') => ({uid,authTime:Math.floor(Date.now()/1000),emailVerified:true});
const credentials = {appKey:'test-app',appSecret:'test-secret',username:'test-user',password:'test-password'};
const input = (expectedRevision=null, changes={}) => ({merchantReference:'merchant-ref',expectedRevision,credentials,...changes});
const currentPath = uid => `paymentSettings/${uid}/methods/bkash/liveConfig/current`;
const revisionPath = (uid,r) => `paymentCredentials/${uid}/methods/bkash/liveRevisions/${r}`;
test('new revision is encrypted and disabled pending verification', async () => { const db=database(); const r=await stage(db,session(),input()); assert.equal(r.enabled,false); assert.equal(db.docs.get(currentPath('merchant-a')).status,'pending_verification'); assert.ok(!JSON.stringify([...db.docs]).includes('test-secret')); assert.deepEqual(await read(db,'merchant-a',r.revision),credentials); });
test('rotation keeps the previous encrypted revision unchanged', async () => { const db=database(); const a=await stage(db,session(),input()); const original=structuredClone(db.docs.get(revisionPath('merchant-a',a.revision))); const next={...credentials,password:'changed'}; const b=await stage(db,session(),input(a.revision,{credentials:next})); assert.notEqual(a.revision,b.revision); assert.deepEqual(db.docs.get(revisionPath('merchant-a',a.revision)),original); assert.deepEqual(await read(db,'merchant-a',a.revision),credentials); assert.deepEqual(await read(db,'merchant-a',b.revision),next); });
test('stale revision rejected without writes',async()=>{const db=database();await stage(db,session(),input());const count=db.docs.size;await assert.rejects(stage(db,session(),input()),{status:409});assert.equal(db.docs.size,count);});
test('tenant cannot stage merchant credentials',async()=>{const db=database('tenant');await assert.rejects(stage(db,session(),input()),{status:403});assert.equal(db.docs.size,2);});
test('service provider can stage their own revision',async()=>{const db=database();const r=await stage(db,session('merchant-b'),input());assert.deepEqual(await read(db,'merchant-b',r.revision),credentials);assert.equal(db.docs.has(currentPath('merchant-a')),false);});
test('unverified and stale authentication rejected',async()=>{const db=database();await assert.rejects(stage(db,{...session(),emailVerified:false},input()),{status:403});await assert.rejects(stage(db,{...session(),authTime:1},input()),{status:403});});
test('restricted account cannot stage credentials',async()=>{const db=database();db.docs.set('accountRestrictions/merchant-a',{disabled:true,minAuthTime:0});await assert.rejects(stage(db,session(),input()),{status:403});});
test('cross-merchant copied ciphertext cannot decrypt',async()=>{const db=database();const r=await stage(db,session(),input());const copy={...db.docs.get(revisionPath('merchant-a',r.revision)),ownerUid:'merchant-b'};db.docs.set(revisionPath('merchant-b',r.revision),copy);await assert.rejects(read(db,'merchant-b',r.revision));});
test('legacy configuration stays unchanged',async()=>{const db=database();const p='paymentSettings/merchant-a/methods/bkash';db.docs.set(p,{mode:'sandbox',enabled:false});await stage(db,session(),input());assert.deepEqual(db.docs.get(p),{mode:'sandbox',enabled:false});});
test('invalid references or credentials write nothing',async()=>{const db=database();await assert.rejects(stage(db,session(),input(null,{merchantReference:'https://bad.example'})),{status:400});await assert.rejects(stage(db,session(),input(null,{credentials:{}})));assert.equal(db.docs.size,2);});
test("revocation denies historical decryption without deleting ciphertext",async()=>{
  const db=database(); const first=await stage(db,session(),input());
  const revision=revisionPath("merchant-a",first.revision), original=structuredClone(db.docs.get(revision));
  db.docs.set("paymentSettings/merchant-a/methods/bkash/revocations/"+first.revision,{action:"revoke"});
  await assert.rejects(read(db,"merchant-a",first.revision),{status:403});
  assert.deepEqual(db.docs.get(revision),original);
});
test("merchant suspension blocks rotation and decryption",async()=>{
  const db=database();const first=await stage(db,session(),input());
  db.docs.set("paymentSettings/merchant-a/methods/bkash/controls/suspension",{action:"suspend"});
  await assert.rejects(read(db,"merchant-a",first.revision),{status:403});
  await assert.rejects(stage(db,session(),input(first.revision)),{status:403});
});
