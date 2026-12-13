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
const { stageProductionMerchantRevision: stage } = load('productionMerchantRevisions');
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
const reviewPath = (uid,r) => `paymentSettings/${uid}/methods/bkash/liveVerification/${r}`;
test('staging creates exactly one pending provider review with matching revision', async()=>{
  const db=database(); const r=await stage(db,session(),input());
  const review=db.docs.get(reviewPath('merchant-a',r.revision));
  assert.deepEqual(review,{schemaVersion:1,ownerUid:'merchant-a',method:'bkash',mode:'live',revision:r.revision,merchantReference:'merchant-ref',status:'awaiting_provider_confirmation',checkoutEnabled:false,createdAtMs:db.docs.get(currentPath('merchant-a')).updatedAtMs});
  assert.ok(db.docs.has(revisionPath('merchant-a',r.revision)));
  assert.equal(db.docs.get(currentPath('merchant-a')).enabled,false);
});
test('credential replacement creates a new case without altering the previous case',async()=>{
  const db=database();const a=await stage(db,session(),input());const previous=structuredClone(db.docs.get(reviewPath('merchant-a',a.revision)));
  const b=await stage(db,session(),input(a.revision,{merchantReference:'new-ref'}));
  assert.deepEqual(db.docs.get(reviewPath('merchant-a',a.revision)),previous);
  assert.equal(db.docs.get(reviewPath('merchant-a',b.revision)).merchantReference,'new-ref');
  assert.equal(db.docs.get(currentPath('merchant-a')).revision,b.revision);
});
test('stale revision creates no additional verification case',async()=>{
  const db=database();await stage(db,session(),input());const before=structuredClone(db.docs);
  await assert.rejects(stage(db,session(),input()),{status:409});assert.deepEqual(db.docs,before);
});
test('tenant and restricted account create no review case',async()=>{
  const db=database('tenant'); const before=structuredClone(db.docs);
  await assert.rejects(stage(db,session(),input()),{status:403});assert.deepEqual(db.docs,before);
  db.docs.set('users/merchant-a',{role:'landlord'});db.docs.set('accountRestrictions/merchant-a',{disabled:true,minAuthTime:0});const blocked=structuredClone(db.docs);
  await assert.rejects(stage(db,session(),input()),{status:403});assert.deepEqual(db.docs,blocked);
});
test('review case is isolated by merchant and contains no API secrets',async()=>{
  const db=database();const a=await stage(db,session('merchant-b'),input());
  assert.equal(db.docs.has(reviewPath('merchant-a',a.revision)),false);
  const review=JSON.stringify(db.docs.get(reviewPath('merchant-b',a.revision)));
  for(const secret of Object.values(credentials))assert.ok(!review.includes(secret));
});
test('caller cannot self-approve case or activate checkout',async()=>{
  const db=database();const a=await stage(db,session(),input(null,{status:'verified',checkoutEnabled:true,ownerUid:'merchant-b'}));
  const review=db.docs.get(reviewPath('merchant-a',a.revision));
  assert.equal(review.status,'awaiting_provider_confirmation');assert.equal(review.checkoutEnabled,false);
  assert.equal(db.docs.get(currentPath('merchant-a')).enabled,false);
});
