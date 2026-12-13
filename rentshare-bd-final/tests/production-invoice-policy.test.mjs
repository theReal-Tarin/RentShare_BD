import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import {
  productionInvoiceId,
  transitionProductionInvoice as move
} from '../app/lib/productionInvoicePolicy.ts';

const key = {
  purpose: 'rent',
  sourceId: 'property_tenant',
  period: '2026-12'
};

const initial = Object.freeze({
  payerUid: 'tenant',
  recipientUid: 'landlord',
  amountPaisa: 100000,
  status: 'proposed',
  revision: 1,
  version: 1
});

test('canonical identity stable and separate from legacy sandbox', () => {
  assert.equal(
    productionInvoiceId(key),
    productionInvoiceId({...key})
  );

  assert.notEqual(
    productionInvoiceId(key),
    createHash('sha256')
      .update(JSON.stringify([
        'sandbox-invoice-v1',
        key.purpose,
        key.sourceId,
        key.period
      ]))
      .digest('hex')
  );
});

test('different periods and sources are separate', () => {
  assert.notEqual(
    productionInvoiceId(key),
    productionInvoiceId({...key, period:'2027-01'})
  );

  assert.notEqual(
    productionInvoiceId(key),
    productionInvoiceId({...key, sourceId:'other'})
  );
});

test('invalid periods and unsafe source rejected', () => {
  for (const invalid of [
    {...key, period:'2026-13'},
    {...key, sourceId:'a/b'},
    {...key, purpose:'service'},
    {...key, purpose:'unknown'}
  ]) {
    assert.throws(() => productionInvoiceId(invalid));
  }

  assert.ok(productionInvoiceId({
    purpose:'service',
    sourceId:'job1',
    period:'job'
  }));
});

test('payer confirms without marking paid', () => {
  assert.deepEqual(
    move(initial,'tenant','confirm',1,100000),
    {...initial, status:'confirmed', version:2}
  );
});

test('unauthorized actions rejected', () => {
  for (const [actor, action] of [
    ['landlord','confirm'],
    ['tenant','withdraw'],
    ['third-party','decline'],
    ['tenant','reissue'],
    ['tenant','paid']
  ]) {
    assert.throws(
      () => move(initial,actor,action,1,100000)
    );
  }
});

test('stale version and altered amount rejected', () => {
  assert.throws(
    () => move(initial,'tenant','confirm',0,100000)
  );
  assert.throws(
    () => move(initial,'tenant','confirm',1,100001)
  );
});

test('declined proposal may be reissued by recipient', () => {
  const declined =
    move(initial,'tenant','decline',1,100000);

  const next =
    move(declined,'landlord','reissue',2,110000);

  assert.deepEqual(next,{
    ...initial,
    amountPaisa:110000,
    revision:2,
    version:3
  });

  assert.equal(declined.status,'declined');

  assert.throws(
    () => move(next,'tenant','confirm',1,100000)
  );
});

test('withdrawn proposal may be reissued by recipient', () => {
  const withdrawn =
    move(initial,'landlord','withdraw',1,100000);

  assert.equal(
    move(withdrawn,'landlord','reissue',2,100000)
      .revision,
    2
  );
});

test('confirmed or open invoice cannot be reissued or withdrawn', () => {
  assert.throws(
    () => move(initial,'landlord','reissue',1,100000)
  );

  const confirmed =
    move(initial,'tenant','confirm',1,100000);

  assert.throws(
    () => move(confirmed,'landlord','reissue',2,100000)
  );
  assert.throws(
    () => move(confirmed,'landlord','withdraw',2,100000)
  );
});

test('invalid amount or corrupt identity fails closed', () => {
  for (const amount of [
    0,-1,1.5,100000001,NaN
  ]) {
    assert.throws(
      () => move(initial,'tenant','confirm',1,amount)
    );
  }

  assert.throws(
    () => move(
      {...initial,recipientUid:'tenant'},
      'tenant','confirm',1,100000
    )
  );

  assert.throws(
    () => move(
      {...initial,revision:0},
      'tenant','confirm',1,100000
    )
  );
});
