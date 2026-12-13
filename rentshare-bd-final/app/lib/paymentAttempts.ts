import "server-only";

import { randomUUID } from "node:crypto";

import {
  getAdminServices,
} from "./firebaseAdmin";

import {
  isPaymentMethod,
  validPaymentAmount,
  isGatewayReference,
  type PaymentMethod,
} from "./paymentDomain";

type AdminDatabase =
  ReturnType<typeof getAdminServices>["adminDb"];

type AttemptInput = {
  invoiceId: string;
  payerUid: string;
  recipientUid: string;
  method: PaymentMethod;
  merchantRevision: string;
};

function validUid(value: string) {
  return /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

// ========================================
// RESERVE ONE CHECKOUT ATTEMPT
// ========================================

// Future gateway adapters must call this inside
// the same Firestore transaction that validates
// account access and underlying agreement terms.
//
// Never make external gateway requests inside
// a Firestore transaction.

export async function reserveSandboxAttempt(
  db: AdminDatabase,
  tx: FirebaseFirestore.Transaction,
  input: AttemptInput
) {

  if (
    process.env.PAYMENT_SANDBOX_CHECKOUT_ENABLED !== "true" ||
    process.env.PAYMENT_LIVE_ENABLED !== "false"
  ) {
    throw new Error("Sandbox checkout is disabled.");
  }

  if (
    !/^[a-f0-9]{64}$/.test(input.invoiceId) ||
    !validUid(input.payerUid) ||
    !validUid(input.recipientUid) ||
    input.payerUid === input.recipientUid ||
    !isPaymentMethod(input.method) ||
    !/^[a-f0-9-]{36}$/.test(input.merchantRevision)
  ) {
    throw new Error("Invalid checkout attempt.");
  }

  const allowed = (
    process.env.PAYMENT_SANDBOX_ALLOWED_UIDS ?? ""
  )
    .split(",")
    .map((value) => value.trim());

  if (
    !allowed.includes(input.payerUid) ||
    !allowed.includes(input.recipientUid)
  ) {
    throw new Error("Sandbox participant not authorized.");
  }

  const invoiceRef = db
    .collection("paymentInvoices")
    .doc(input.invoiceId);

  const paymentRef = db
    .collection("paymentTransactions")
    .doc(input.invoiceId);

  const settingsRef = db
    .collection("paymentSettings")
    .doc(input.recipientUid)
    .collection("methods")
    .doc(input.method);

  const credentialsRef = db
    .collection("paymentCredentials")
    .doc(input.recipientUid)
    .collection("methods")
    .doc(input.method);

  const [
    invoice,
    existing,
    settings,
    credentials,
  ] = await Promise.all([
    tx.get(invoiceRef),
    tx.get(paymentRef),
    tx.get(settingsRef),
    tx.get(credentialsRef),
  ]);

  const i = invoice.data();
  const s = settings.data();
  const c = credentials.data();

  if (
    !i ||
    i.status !== "confirmed" ||
    i.mode !== "sandbox" ||
    i.currency !== "BDT" ||
    i.payerUid !== input.payerUid ||
    i.recipientUid !== input.recipientUid ||
    !validPaymentAmount(i.amountPaisa) ||
    (
      i.purpose !== "rent" &&
      i.purpose !== "service"
    )
  ) {
    throw new Error("Invoice is not eligible.");
  }

  if (existing.exists) {
    throw new Error(
      "A payment attempt already exists. Reconciliation is required."
    );
  }

  if (
    !s || !c ||
    s.ownerUid !== input.recipientUid ||
    c.ownerUid !== input.recipientUid ||
    s.method !== input.method ||
    c.method !== input.method ||
    s.mode !== "sandbox" ||
    c.mode !== "sandbox" ||
    s.revision !== input.merchantRevision ||
    c.revision !== input.merchantRevision ||
    s.status !== "verified" ||
    s.enabled !== true
  ) {
    throw new Error(
      "Verified merchant configuration is required."
    );
  }

  const attemptId = randomUUID();
  const now = Date.now();

  const attempt = {
    schemaVersion: 1,

    invoiceId: invoice.id,
    attemptId,

    payerUid: input.payerUid,
    recipientUid: input.recipientUid,

    purpose: i.purpose,
    method: input.method,

    merchantRevision:
      input.merchantRevision,

    amountPaisa: i.amountPaisa,
    currency: "BDT",
    mode: "sandbox",

    status: "creating",

    providerPaymentId: null,
    providerTransactionId: null,

    createdAtMs: now,
    updatedAtMs: now,
  };

  tx.create(paymentRef, attempt);

  return attempt;
}

// ========================================
// RECORD GATEWAY CREATION OUTCOME
// ========================================

// Server-only adapter input.
// Never pass raw browser callback data here.

type CreateOutcome =
  | {
      kind: "created";
      providerPaymentId: string;
    }
  | {
      kind: "uncertain";
    };

export async function recordSandboxCreateOutcome(
  db: AdminDatabase,
  invoiceId: string,
  attemptId: string,
  outcome: CreateOutcome
) {

  if (
    !/^[a-f0-9]{64}$/.test(invoiceId) ||
    !/^[a-f0-9-]{36}$/.test(attemptId) ||
    (
      outcome.kind !== "created" &&
      outcome.kind !== "uncertain"
    )
  ) {
    throw new Error("Invalid attempt outcome.");
  }

  if (
    outcome.kind === "created" &&
    !isGatewayReference(outcome.providerPaymentId)
  ) {
    throw new Error("Invalid provider reference.");
  }

  const ref = db
    .collection("paymentTransactions")
    .doc(invoiceId);

  await db.runTransaction(async (tx) => {

    const snapshot = await tx.get(ref);
    const p = snapshot.data();

    if (
      !p ||
      p.invoiceId !== invoiceId ||
      p.attemptId !== attemptId ||
      p.mode !== "sandbox"
    ) {
      throw new Error("Payment attempt not found.");
    }

    // Safely accept identical repeated outcomes.

    if (
      outcome.kind === "created" &&
      p.status === "processing" &&
      p.providerPaymentId ===
        outcome.providerPaymentId
    ) {
      return;
    }

    if (
      outcome.kind === "uncertain" &&
      p.status === "uncertain"
    ) {
      return;
    }

    if (
      p.status !== "creating" ||
      p.providerPaymentId !== null
    ) {
      throw new Error(
        "Payment requires reconciliation."
      );
    }

    if (outcome.kind === "created") {

      tx.update(ref, {
        status: "processing",
        providerPaymentId:
          outcome.providerPaymentId,
        updatedAtMs: Date.now(),
      });

    } else {

      // An interrupted request may have reached
      // the provider. Never retry automatically.

      tx.update(ref, {
        status: "uncertain",
        updatedAtMs: Date.now(),
      });
    }
  });
}
