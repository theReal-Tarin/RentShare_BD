import { legacyPaymentsIsolated } from "../../lib/legacyPaymentIsolation";
import { NextResponse } from "next/server";

import { createHash } from "node:crypto";

import {
  isServiceType,
  isOfficialUtility,
  getServiceDefinition,
} from "../../lib/serviceCatalog";


import {
  getAdminServices,
} from "../../lib/firebaseAdmin";

import {
  readSecureJson,
  RequestInputError,
  sessionRestricted,
} from "../../lib/secureRequest";

import {
  validPaymentAmount,
} from "../../lib/paymentDomain";

import {
  decryptPaymentCredentials,
} from "../../lib/paymentEncryption";

function reply(data: object, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

class CheckoutError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

function validUid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value)
  );
}


type AdminDatabase =
  ReturnType<typeof getAdminServices>["adminDb"];

async function assertCurrentInvoice(
  db: AdminDatabase,
  tx: FirebaseFirestore.Transaction,
  invoiceId: string,
  data: FirebaseFirestore.DocumentData
) {
  const now = Date.now();

  function reject(): never {
    throw new CheckoutError(
      409,
      "The invoice no longer matches an eligible agreement."
    );
  }

  if (
    !validPaymentAmount(data.amountPaisa) ||
    !validUid(data.payerUid) ||
    !validUid(data.recipientUid) ||
    data.payerUid === data.recipientUid ||
    typeof data.sourceId !== "string" ||
    typeof data.period !== "string" ||
    !Number.isSafeInteger(data.confirmedAtMs) ||
    data.confirmedAtMs <= 0 ||
    data.confirmedAtMs > now
  ) {
    reject();
  }

  const expectedId = createHash("sha256")
    .update(JSON.stringify([
      "sandbox-invoice-v1",
      data.purpose,
      data.sourceId,
      data.period,
    ]))
    .digest("hex");

  if (expectedId !== invoiceId) {
    reject();
  }

  // ====================================
  // RENTAL AGREEMENT VALIDATION
  // ====================================

  if (data.purpose === "rent") {

    if (
      process.env.RENTAL_AGREEMENTS_ENABLED !== "true" ||
      !/^[A-Za-z0-9]{20}_[A-Za-z0-9_-]{1,128}$/
        .test(data.sourceId)
    ) {
      reject();
    }

    const snapshot = await tx.get(
      db.collection("rentalAgreements")
        .doc(data.sourceId)
    );

    const agreement = snapshot.data();

    const currentMonth = new Date(
      now + 21600000
    ).toISOString().slice(0, 7);

    if (
      !agreement ||
      agreement.status !== "active" ||
      agreement.currency !== "BDT" ||
      agreement.tenantId !== data.payerUid ||
      agreement.landlordId !== data.recipientUid ||
      agreement.monthlyRentPaisa !== data.amountPaisa ||
      typeof agreement.propertyId !== "string" ||
      !/^[A-Za-z0-9]{20}$/.test(agreement.propertyId) ||
      data.sourceId !==
        `${agreement.propertyId}_${data.payerUid}` ||
      !Number.isSafeInteger(agreement.activatedAt) ||
      agreement.activatedAt <= 0 ||
      agreement.activatedAt > now ||
      data.period !== currentMonth
    ) {
      return reject();
    }

    const [property, occupancy, rental] =
      await Promise.all([
        tx.get(
          db.collection("properties")
            .doc(agreement.propertyId)
        ),

        tx.get(
          db.collection("rentalOccupancy")
            .doc(agreement.propertyId)
        ),

        tx.get(
          db.collection("rentalRequests")
            .doc(data.sourceId)
        ),
      ]);

    if (
      property.data()?.ownerId !== data.recipientUid ||
      property.data()?.moderationBlocked === true ||
      property.data()?.available !== false ||
      occupancy.data()?.agreementId !== data.sourceId ||
      occupancy.data()?.tenantId !== data.payerUid ||
      occupancy.data()?.landlordId !== data.recipientUid ||
      rental.data()?.status !== "accepted" ||
      rental.data()?.tenantId !== data.payerUid ||
      rental.data()?.landlordId !== data.recipientUid ||
      rental.data()?.propertyId !== agreement.propertyId
    ) {
      reject();
    }

    return;
  }

  // ====================================
  // SERVICE ARRANGEMENT VALIDATION
  // ====================================

  if (
    data.purpose !== "service" ||
    process.env.SERVICE_HIRING_ENABLED !== "true" ||
    !/^[A-Za-z0-9]{20}$/.test(data.sourceId)
  ) {
    reject();
  }

  const snapshot = await tx.get(
    db.collection("serviceHiringRequests")
      .doc(data.sourceId)
  );

  const service = snapshot.data();

  if (
    !service ||
    service.hirerId !== data.payerUid ||
    service.providerId !== data.recipientUid ||
    !isServiceType(service.serviceType) ||
    isOfficialUtility(service.serviceType) ||
    !Number.isSafeInteger(service.startAt) ||
    service.startAt <= 0 ||
    service.startAt > now
  ) {
    return reject();
  }

  const definition = getServiceDefinition(
    service.serviceType
  );

  const mode = service.serviceMode ?? "monthly_hire";

  if (mode !== definition.mode) {
    reject();
  }

  if (
    mode === "monthly_hire" ||
    mode === "subscription"
  ) {
    const price =
      service.priceAmount ?? service.monthlyCharge;

    if (
      data.period !== "term" ||
      service.status !== "active" ||
      !Number.isSafeInteger(service.endAt) ||
      service.endAt <= now ||
      service.endAt <= service.startAt ||
      typeof price !== "number" ||
      !validPaymentAmount(price * 100) ||
      price * 100 !== data.amountPaisa
    ) {
      reject();
    }

    return;
  }

  if (
    mode !== "service_request" ||
    data.period !== "job" ||
    service.status !== "completed" ||
    !Number.isSafeInteger(service.completedAt) ||
    service.completedAt < service.startAt ||
    service.completedAt > now
  ) {
    reject();
  }
}

export async function POST(request: Request) {
  // Retired sandbox endpoints must never run in a production deployment.
  if (!legacyPaymentsIsolated()) return reply({ error: "Legacy payment operations are unavailable." }, 410);
  try {
    const header =
      request.headers.get("authorization");

    if (!header?.startsWith("Bearer ")) {
      return reply(
        { error: "Please sign in first." },
        401
      );
    }

    const { adminAuth, adminDb } =
      getAdminServices();

    const token = await adminAuth
      .verifyIdToken(header.slice(7), true)
      .catch(() => null);

    if (!token || !validUid(token.uid)) {
      return reply(
        { error: "Invalid session." },
        401
      );
    }

    if (token.email_verified !== true) {
      return reply(
        { error: "Verify your email first." },
        403
      );
    }

    if (
      process.env.PAYMENT_INVOICES_ENABLED !== "true" ||
      process.env.PAYMENT_SETTINGS_ENABLED !== "true" ||
      process.env.PAYMENT_LIVE_ENABLED !== "false"
    ) {
      return reply({
        error: "Sandbox checkout preparation is disabled.",
      }, 503);
    }

    const body = await readSecureJson(request, 2000);

    if (
      Object.keys(body).some(
        (key) =>
          !["invoiceId", "method", "action"]
            .includes(key)
      ) ||
      body.action !== "prepare" ||
      body.method !== "bkash" ||
      typeof body.invoiceId !== "string" ||
      !/^[a-f0-9]{64}$/.test(body.invoiceId)
    ) {
      return reply(
        { error: "Invalid checkout request." },
        400
      );
    }

    const uid = token.uid;

    const invoiceRef = adminDb
      .collection("paymentInvoices")
      .doc(body.invoiceId);

    const result = await adminDb.runTransaction(
      async (tx) => {

        const [invoice, profile, access] =
          await Promise.all([

            tx.get(invoiceRef),

            tx.get(
              adminDb.collection("users").doc(uid)
            ),

            tx.get(
              adminDb.collection("accountRestrictions")
                .doc(uid)
            ),
          ]);

        const role = profile.data()?.role;

        if (
          (role !== "tenant" && role !== "landlord") ||
          sessionRestricted(
            access.data(),
            token.auth_time
          )
        ) {
          throw new CheckoutError(
            403,
            "Your account is restricted."
          );
        }

        const data = invoice.data();

        if (!data || data.payerUid !== uid) {
          throw new CheckoutError(
            404,
            "Invoice not found."
          );
        }

        if (
          data.mode !== "sandbox" ||
          data.status !== "confirmed" ||
          data.currency !== "BDT" ||
          !validPaymentAmount(data.amountPaisa) ||
          !validUid(data.recipientUid) ||
          data.recipientUid === uid ||
          (
            data.purpose !== "rent" &&
            data.purpose !== "service"
          ) ||
          (
            data.purpose === "rent" &&
            role !== "tenant"
          )
        ) {
          throw new CheckoutError(
            409,
            "Invoice is not eligible for preparation."
          );
        }

        await assertCurrentInvoice(
          adminDb,
          tx,
          invoice.id,
          data
        );

        const recipientUid = data.recipientUid;

        const [
          recipient,
          recipientAccess,
          settings,
          credential,
        ] = await Promise.all([

          tx.get(
            adminDb.collection("users")
              .doc(recipientUid)
          ),

          tx.get(
            adminDb.collection("accountRestrictions")
              .doc(recipientUid)
          ),

          tx.get(
            adminDb.collection("paymentSettings")
              .doc(recipientUid)
              .collection("methods")
              .doc("bkash")
          ),

          tx.get(
            adminDb.collection("paymentCredentials")
              .doc(recipientUid)
              .collection("methods")
              .doc("bkash")
          ),
        ]);

        const restriction =
          recipientAccess.data();

        const expectedRole =
          data.purpose === "rent"
            ? "landlord"
            : "service_provider";

        const pilotAllowed = (
          process.env.PAYMENT_SANDBOX_ALLOWED_UIDS ?? ""
        )
          .split(",")
          .map((value) => value.trim())
          .includes(recipientUid);

        if (
          !pilotAllowed ||
          recipient.data()?.role !== expectedRole ||
          (
            restriction !== undefined &&
            (
              restriction.disabled !== false ||
              !Number.isSafeInteger(
                restriction.minAuthTime
              )
            )
          )
        ) {
          throw new CheckoutError(
            409,
            "Recipient is unavailable for sandbox checkout."
          );
        }

        const s = settings.data();
        const c = credential.data();

        if (
          !s ||
          !c ||
          s.ownerUid !== recipientUid ||
          c.ownerUid !== recipientUid ||
          s.method !== "bkash" ||
          c.method !== "bkash" ||
          s.mode !== "sandbox" ||
          c.mode !== "sandbox" ||
          s.status !== "unverified" ||
          s.enabled !== false ||
          typeof s.revision !== "string" ||
          c.revision !== s.revision
        ) {
          throw new CheckoutError(
            409,
            "Recipient has no valid bKash sandbox configuration."
          );
        }

        try {
          decryptPaymentCredentials(
            c.encrypted,
            recipientUid,
            "bkash",
            s.revision
          );
        } catch {
          throw new CheckoutError(
            409,
            "Recipient payment configuration is unavailable."
          );
        }

        // No gateway requests, transaction
        // creation or payment execution here.

        return {
          invoiceId: invoice.id,
          amountPaisa: data.amountPaisa,
          currency: "BDT",
          method: "bkash",
          mode: "sandbox",
          configurationReadable: true,
          merchantVerified: false,
          checkoutEnabled: false,
          paymentProcessed: false,

          message:
            "Recipient sandbox configuration is readable. Official bKash gateway verification is still required.",
        };
      }
    );

    return reply(result);

  } catch (error) {

    if (
      error instanceof CheckoutError ||
      error instanceof RequestInputError
    ) {
      return reply(
        { error: error.message },
        error.status
      );
    }

    console.error("Checkout preparation failed", {
      name: error instanceof Error
        ? error.name
        : "UnknownError",
    });

    return reply({
      error: "Unable to prepare checkout.",
    }, 500);
  }
}
