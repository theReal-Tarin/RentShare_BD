import "server-only";

import { createHash } from "node:crypto";

import {
  getAdminServices,
} from "./firebaseAdmin";

import {
  isPaymentMethod,
  isGatewayReference,
  validPaymentAmount,
  type PaymentMethod,
} from "./paymentDomain";

type AdminDatabase =
  ReturnType<typeof getAdminServices>["adminDb"];

// Construct this object only after a trusted
// gateway adapter has independently verified
// the completed provider transaction.
//
// Never construct it from a browser request
// or an unverified payment callback.

type VerifiedSandboxPayment = {
  invoiceId: string;
  method: PaymentMethod;
  mode: "sandbox";

  attemptId: string;
  merchantRevision: string;

  providerPaymentId: string;
  providerTransactionId: string;

  amountPaisa: number;
  currency: "BDT";
  providerStatus: "completed";
};

function validUid(
  value: unknown
): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value)
  );
}

export async function recordVerifiedSandboxPayment(
  db: AdminDatabase,
  verified: VerifiedSandboxPayment
) {

  if (
    !/^[a-f0-9]{64}$/.test(verified.invoiceId) ||
    !isPaymentMethod(verified.method) ||
    verified.mode !== "sandbox" ||
    verified.currency !== "BDT" ||
    verified.providerStatus !== "completed" ||
    !validPaymentAmount(verified.amountPaisa) ||
    !isGatewayReference(verified.providerPaymentId) ||
    !isGatewayReference(verified.providerTransactionId) ||
    !/^[a-f0-9-]{36}$/.test(
      verified.merchantRevision
    )
  ) {
    throw new Error("Invalid settlement evidence.");
  }

  const invoiceRef = db
    .collection("paymentInvoices")
    .doc(verified.invoiceId);

  // One canonical payment record per invoice.

  const paymentRef = db
    .collection("paymentTransactions")
    .doc(verified.invoiceId);

  // Prevent a provider transaction from
  // being credited against two invoices.

  const eventId = createHash("sha256")
    .update(JSON.stringify([
      "sandbox-payment-event-v1",
      verified.method,
      verified.providerTransactionId,
    ]))
    .digest("hex");

  const eventRef = db
    .collection("paymentEvents")
    .doc(eventId);

  return db.runTransaction(async (tx) => {

    const [invoice, payment, event] =
      await Promise.all([
        tx.get(invoiceRef),
        tx.get(paymentRef),
        tx.get(eventRef),
      ]);

    const i = invoice.data();
    const p = payment.data();
    const e = event.data();

    if (
      !i || !p ||
      i.mode !== "sandbox" ||
      p.mode !== "sandbox" ||
      i.currency !== "BDT" ||
      p.currency !== "BDT" ||
      !validUid(i.payerUid) ||
      !validUid(i.recipientUid) ||
      i.payerUid === i.recipientUid ||
      (
        i.purpose !== "rent" &&
        i.purpose !== "service"
      ) ||
      typeof i.description !== "string" ||
      !i.description.trim() ||
      i.description.length > 150 ||
      !validPaymentAmount(i.amountPaisa) ||
      i.amountPaisa !== verified.amountPaisa ||
      p.amountPaisa !== i.amountPaisa ||
      p.invoiceId !== invoice.id ||
      p.payerUid !== i.payerUid ||
      p.recipientUid !== i.recipientUid ||
      p.method !== verified.method ||
      typeof verified.attemptId !== "string" ||
      !verified.attemptId ||
      p.attemptId !== verified.attemptId ||
      p.merchantRevision !== verified.merchantRevision ||
      p.providerPaymentId !== verified.providerPaymentId
    ) {
      throw new Error(
        "Payment evidence does not match its invoice."
      );
    }

    // Handle repeated verified callbacks safely.

    if (p.status === "paid") {

      if (
        i.status !== "paid" ||
        p.providerTransactionId !==
          verified.providerTransactionId ||
        e?.invoiceId !== invoice.id ||
        e?.method !== verified.method ||
        e?.providerTransactionId !==
          verified.providerTransactionId
      ) {
        throw new Error(
          "Existing settlement requires reconciliation."
        );
      }

      return {
        invoiceId: invoice.id,
        alreadyRecorded: true,
      };
    }

    if (event.exists) {
      throw new Error(
        "Gateway transaction already recorded."
      );
    }

    // Settlement requires an existing,
    // server-created checkout attempt.
    // This function cannot create one.

    if (
      i.status !== "confirmed" ||
      (
        p.status !== "processing" &&
        p.status !== "uncertain"
      )
    ) {
      throw new Error(
        "Payment is not eligible for settlement."
      );
    }

    const now = Date.now();

    const payerLedgerRef = db
      .collection("paymentLedgers")
      .doc(i.payerUid)
      .collection("entries")
      .doc(invoice.id);

    const recipientLedgerRef = db
      .collection("paymentLedgers")
      .doc(i.recipientUid)
      .collection("entries")
      .doc(invoice.id);

    const ledgerData = {
      schemaVersion: 1,
      invoiceId: invoice.id,

      purpose: i.purpose,
      description: i.description,

      method: verified.method,
      mode: "sandbox",

      amountPaisa: i.amountPaisa,
      currency: "BDT",

      status: "paid",

      providerTransactionId:
        verified.providerTransactionId,

      createdAtMs: now,
      paidAtMs: now,
    };

    // All five writes are atomic.

    tx.update(paymentRef, {
      status: "paid",

      providerTransactionId:
        verified.providerTransactionId,

      verifiedAtMs: now,
      paidAtMs: now,
      updatedAtMs: now,
    });

    tx.update(invoiceRef, {
      status: "paid",
      paymentTransactionId: paymentRef.id,
      paidAtMs: now,
      updatedAtMs: now,
    });

    tx.create(payerLedgerRef, {
      ...ledgerData,
      ownerUid: i.payerUid,
      direction: "outgoing",
    });

    tx.create(recipientLedgerRef, {
      ...ledgerData,
      ownerUid: i.recipientUid,
      direction: "incoming",
    });

    tx.create(eventRef, {
      invoiceId: invoice.id,
      paymentTransactionId: paymentRef.id,
      method: verified.method,
      mode: "sandbox",

      providerTransactionId:
        verified.providerTransactionId,

      recordedAtMs: now,
    });

    return {
      invoiceId: invoice.id,
      alreadyRecorded: false,
    };
  });
}
