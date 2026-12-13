import { createHash } from 'node:crypto';

type Purpose = 'rent' | 'service';

type Status =
  | 'proposed'
  | 'confirmed'
  | 'declined'
  | 'withdrawn';

export type InvoiceIdentity = {
  purpose: Purpose;
  sourceId: string;
  period: string;
};

export type InvoiceState = {
  payerUid: string;
  recipientUid: string;
  amountPaisa: number;
  status: Status;
  revision: number;
  version: number;
};

export type InvoiceAction =
  | 'confirm'
  | 'decline'
  | 'withdraw'
  | 'void'
  | 'reissue';

export function productionInvoiceId(
  identity: InvoiceIdentity
): string {
  const { purpose, sourceId, period } = identity;

  if (
    typeof sourceId !== "string" ||
    typeof period !== "string" ||
    !/^[A-Za-z0-9_-]{1,256}$/.test(sourceId) ||
    !(purpose === 'rent'
      ? /^\d{4}-(0[1-9]|1[0-2])$/.test(period)
      : purpose === 'service' &&
        (period === 'term' || period === 'job'))
  ) {
    throw new Error('Invalid invoice identity.');
  }

  return createHash('sha256')
    .update(JSON.stringify([
      'live-invoice-v1',
      purpose,
      sourceId,
      period
    ]))
    .digest('hex');
}

function validAmount(value: number): boolean {
  return Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 100000000;
}

export function transitionProductionInvoice(
  invoice: Readonly<InvoiceState>,
  actorUid: string,
  action: InvoiceAction,
  expectedVersion: number,
  amountPaisa: number
): InvoiceState {

  if (
    !/^[A-Za-z0-9_-]{1,128}$/.test(invoice.payerUid) ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(invoice.recipientUid) ||
    typeof invoice.payerUid !== "string" ||
    typeof invoice.recipientUid !== "string" ||
    invoice.payerUid === invoice.recipientUid ||
    !validAmount(invoice.amountPaisa) ||
    !validAmount(amountPaisa) ||
    !Number.isSafeInteger(invoice.revision) ||
    invoice.revision < 1 ||
    !Number.isSafeInteger(invoice.version) ||
    invoice.version < invoice.revision ||
    invoice.version >= Number.MAX_SAFE_INTEGER ||
    expectedVersion !== invoice.version
  ) {
    throw new Error('Invalid or stale invoice.');
  }

  if (action === 'void' && invoice.status === 'confirmed' &&
      actorUid === invoice.recipientUid && amountPaisa === invoice.amountPaisa) {
    return {...invoice, status:'withdrawn', version:invoice.version + 1};
  }

  if (action === 'reissue') {
    if (
      actorUid !== invoice.recipientUid ||
      !['declined', 'withdrawn'].includes(invoice.status)
    ) {
      throw new Error('Reissue not permitted.');
    }

    return {
      ...invoice,
      status: 'proposed',
      amountPaisa,
      revision: invoice.revision + 1,
      version: invoice.version + 1
    };
  }

  if (
    invoice.status !== 'proposed' ||
    amountPaisa !== invoice.amountPaisa
  ) {
    throw new Error(
      'Invoice no longer matches the proposal.'
    );
  }

  let status: Status;

  if (
    action === 'confirm' &&
    actorUid === invoice.payerUid
  ) {
    status = 'confirmed';
  } else if (
    action === 'decline' &&
    actorUid === invoice.payerUid
  ) {
    status = 'declined';
  } else if (
    action === 'withdraw' &&
    actorUid === invoice.recipientUid
  ) {
    status = 'withdrawn';
  } else {
    throw new Error('Invoice action not permitted.');
  }

  return {
    ...invoice,
    status,
    version: invoice.version + 1
  };
}
