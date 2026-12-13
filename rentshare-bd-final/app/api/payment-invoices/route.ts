import { legacyPaymentsIsolated } from "../../lib/legacyPaymentIsolation";
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";

import {
  getAdminServices,
  isAccountRestricted,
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
  isServiceType,
  isOfficialUtility,
  getServiceDefinition,
} from "../../lib/serviceCatalog";

type Data = FirebaseFirestore.DocumentData;

type Terms = {
  purpose: "rent" | "service";
  sourceId: string;
  period: string;
  payerUid: string;
  recipientUid: string;
  description: string;
  amountPaisa: number | null;
};

class InvoiceError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

function reply(data: object, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function fail(error: unknown) {
  if (
    error instanceof InvoiceError ||
    error instanceof RequestInputError
  ) {
    return reply(
      { error: error.message },
      error.status
    );
  }

  console.error("Invoice operation failed", {
    name: error instanceof Error
      ? error.name
      : "UnknownError",
  });

  return reply({
    error: "Unable to complete invoice operation.",
  }, 500);
}

function validUid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value)
  );
}

function dhakaMonth(now: number) {
  return new Date(
    now + 21600000
  ).toISOString().slice(0, 7);
}

function validTime(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

function readTerms(
  purpose: "rent" | "service",
  id: string,
  data: Data | undefined,
  now: number
): Terms | null {

  if (!data) return null;

  // ====================================
  // MONTHLY RENT INVOICE
  // ====================================

  if (purpose === "rent") {

    if (
      data.status !== "active" ||
      data.currency !== "BDT" ||
      !validUid(data.tenantId) ||
      !validUid(data.landlordId) ||
      data.tenantId === data.landlordId ||
      typeof data.propertyId !== "string" ||
      !/^[A-Za-z0-9]{20}$/.test(data.propertyId) ||
      id !== `${data.propertyId}_${data.tenantId}` ||
      !validPaymentAmount(data.monthlyRentPaisa) ||
      !validTime(data.activatedAt) ||
      data.activatedAt > now ||
      typeof data.propertyTitle !== "string"
    ) {
      return null;
    }

    return {
      purpose,
      sourceId: id,
      period: dhakaMonth(now),
      payerUid: data.tenantId,
      recipientUid: data.landlordId,
      description:
        `${data.propertyTitle.slice(0, 100)} - monthly rent`,
      amountPaisa: data.monthlyRentPaisa,
    };
  }

  // ====================================
  // SERVICE INVOICE
  // ====================================

  if (
    !/^[A-Za-z0-9]{20}$/.test(id) ||
    !validUid(data.hirerId) ||
    !validUid(data.providerId) ||
    data.hirerId === data.providerId ||
    !isServiceType(data.serviceType) ||
    isOfficialUtility(data.serviceType) ||
    !validTime(data.startAt) ||
    data.startAt > now
  ) {
    return null;
  }

  const mode =
    data.serviceMode ?? "monthly_hire";

  const definition =
    getServiceDefinition(data.serviceType);

  if (mode !== definition.mode) {
    return null;
  }

  let amountPaisa: number | null = null;
  let period: string;

  if (
    mode === "monthly_hire" ||
    mode === "subscription"
  ) {

    if (
      data.status !== "active" ||
      !validTime(data.endAt) ||
      data.endAt <= now ||
      data.endAt <= data.startAt
    ) {
      return null;
    }

    const price =
      data.priceAmount ?? data.monthlyCharge;

    if (
      typeof price !== "number" ||
      !validPaymentAmount(price * 100)
    ) {
      return null;
    }

    amountPaisa = price * 100;
    period = "term";

  } else if (mode === "service_request") {

    // On-demand invoices are issued only
    // after the customer completes the job.

    if (
      data.status !== "completed" ||
      !validTime(data.completedAt) ||
      data.completedAt < data.startAt ||
      data.completedAt > now
    ) {
      return null;
    }

    // Final charge requires customer consent.
    // This supports quantity and quotation jobs.

    period = "job";

  } else {
    return null;
  }

  return {
    purpose,
    sourceId: id,
    period,
    payerUid: data.hirerId,
    recipientUid: data.providerId,
    description: definition.label + " service",
    amountPaisa,
  };
}

function invoiceId(terms: Terms) {
  return createHash("sha256")
    .update(JSON.stringify([
      "sandbox-invoice-v1",
      terms.purpose,
      terms.sourceId,
      terms.period,
    ]))
    .digest("hex");
}

function publicInvoice(id: string, data: Data) {
  return {
    id,
    purpose: data.purpose,
    sourceId: data.sourceId,
    period: data.period,
    description: data.description,
    payerName: data.payerName,
    recipientName: data.recipientName,
    payerUid: data.payerUid,
    recipientUid: data.recipientUid,
    amountPaisa: data.amountPaisa,
    currency: "BDT",
    mode: "sandbox",
    status: data.status,
    createdAtMs: data.createdAtMs,
  };
}

async function authenticate(request: Request) {
  const header = request.headers.get("authorization");

  if (!header?.startsWith("Bearer ")) {
    throw new InvoiceError(401, "Please sign in.");
  }

  const services = getAdminServices();

  const token = await services.adminAuth
    .verifyIdToken(header.slice(7), true)
    .catch(() => null);

  if (!token || !validUid(token.uid)) {
    throw new InvoiceError(401, "Invalid session.");
  }

  if (
    token.email_verified !== true ||
    await isAccountRestricted(
      token.uid,
      token.auth_time
    )
  ) {
    throw new InvoiceError(403, "Account restricted.");
  }

  if (
    process.env.PAYMENT_INVOICES_ENABLED !== "true" ||
    process.env.PAYMENT_LIVE_ENABLED === "true"
  ) {
    throw new InvoiceError(
      503,
      "Sandbox invoice operations are unavailable."
    );
  }

  const profile = await services.adminDb
    .collection("users")
    .doc(token.uid)
    .get();

  const role = profile.data()?.role;

  if (
    role !== "tenant" &&
    role !== "landlord" &&
    role !== "service_provider"
  ) {
    throw new InvoiceError(
      403,
      "Complete your profile first."
    );
  }

  return {
    ...services,
    uid: token.uid,
    authTime: token.auth_time,
    role,
  };
}

// ========================================
// PRIVATE INVOICE HISTORY
// ========================================

export async function GET(request: Request) {
  // Retired sandbox endpoints must never run in a production deployment.
  if (!legacyPaymentsIsolated()) return reply({ error: "Legacy payment operations are unavailable." }, 410);
  try {
    const {
      adminDb,
      uid,
      role,
      authTime,
    } = await authenticate(request);

    const query = new URL(request.url).searchParams;
    const invoices = adminDb.collection("paymentInvoices");

    // Scoped billing is separate from the general invoice history.
    if ([...query.keys()].length > 0) {
      const purpose = query.get("purpose");
      const sourceId = query.get("sourceId");

      if (
        [...query.keys()].some(k => k !== "purpose" && k !== "sourceId") ||
        query.getAll("purpose").length !== 1 ||
        query.getAll("sourceId").length !== 1 ||
        (purpose !== "rent" && purpose !== "service") ||
        !sourceId ||
        !(purpose === "rent"
          ? /^[A-Za-z0-9]{20}_[A-Za-z0-9_-]{1,128}$/
          : /^[A-Za-z0-9]{20}$/).test(sourceId)
      ) {
        throw new InvoiceError(400, "Invalid billing reference.");
      }

      const source = await adminDb.collection(
        purpose === "rent" ? "rentalAgreements" : "serviceHiringRequests"
      ).doc(sourceId).get();

      const d = source.data();
      const payerUid = purpose === "rent" ? d?.tenantId : d?.hirerId;
      const recipientUid = purpose === "rent" ? d?.landlordId : d?.providerId;
      const isPayer = uid === payerUid && (
        role === "tenant" || (purpose === "service" && role === "landlord")
      );
      const isRecipient = uid === recipientUid && (
        purpose === "rent" ? role === "landlord" : role === "service_provider"
      );

      if (!d || (!isPayer && !isRecipient)) {
        throw new InvoiceError(404, "Agreement not found.");
      }

      const terms = readTerms(purpose, sourceId, d, Date.now());
      if (!terms || terms.payerUid !== payerUid || terms.recipientUid !== recipientUid) {
        throw new InvoiceError(409, "No eligible current billing period. Check the agreement status.");
      }

      const current = await invoices.doc(invoiceId(terms)).get();
      const i = current.data();
      if (current.exists && (
        !i || i.mode !== "sandbox" || i.currency !== "BDT" ||
        i.purpose !== purpose || i.sourceId !== sourceId ||
        i.period !== terms.period || i.payerUid !== payerUid ||
        i.recipientUid !== recipientUid || !validPaymentAmount(i.amountPaisa) ||
        (terms.amountPaisa !== null && terms.amountPaisa !== i.amountPaisa) ||
        !["proposed", "confirmed", "declined", "withdrawn", "paid"].includes(i.status)
      )) {
        throw new InvoiceError(409, "Current invoice requires review.");
      }

      if (await isAccountRestricted(uid, authTime)) {
        throw new InvoiceError(403, "Account restricted.");
      }

      return reply({
        role,
        invoices: i ? [publicInvoice(current.id, i)] : [],
        candidates: !current.exists && isRecipient ? [terms] : [],
        limited: false,
        mode: "sandbox",
        checkoutEnabled: false,
      });
    }

    const [outgoing, incoming] = await Promise.all([
      invoices.where("payerUid", "==", uid)
        .limit(51).get(),

      invoices.where("recipientUid", "==", uid)
        .limit(51).get(),
    ]);

    const history = [
      ...outgoing.docs,
      ...incoming.docs,
    ]
      .filter((item) => {
        const data = item.data();

        return (
          data.mode === "sandbox" &&
          validPaymentAmount(data.amountPaisa)
        );
      })
      .map((item) =>
        publicInvoice(item.id, item.data())
      )
      .sort((a, b) =>
        b.createdAtMs - a.createdAtMs
      );

    const candidates: Terms[] = [];
    let sourceLimited = false;

    // Only recipients may issue invoices.

    if (role === "landlord") {

      const snapshot = await adminDb
        .collection("rentalAgreements")
        .where("landlordId", "==", uid)
        .limit(51)
        .get();

      sourceLimited = snapshot.size > 50;

      for (const item of snapshot.docs.slice(0, 50)) {
        const terms = readTerms(
          "rent",
          item.id,
          item.data(),
          Date.now()
        );

        if (terms) candidates.push(terms);
      }
    }

    if (role === "service_provider") {

      const snapshot = await adminDb
        .collection("serviceHiringRequests")
        .where("providerId", "==", uid)
        .limit(51)
        .get();

      sourceLimited = snapshot.size > 50;

      for (const item of snapshot.docs.slice(0, 50)) {
        const terms = readTerms(
          "service",
          item.id,
          item.data(),
          Date.now()
        );

        if (terms) candidates.push(terms);
      }
    }

    const available = candidates.filter(
      (terms) =>
        !history.some(
          (entry) =>
            entry.id === invoiceId(terms)
        )
    );

    return reply({
      role,
      invoices: history.slice(0, 100),
      candidates: available,
      limited:
        sourceLimited ||
        outgoing.size > 50 ||
        incoming.size > 50,
      mode: "sandbox",
      checkoutEnabled: false,
    });

  } catch (error) {
    return fail(error);
  }
}

// ========================================
// ISSUE, CONFIRM OR DECLINE INVOICE
// ========================================

export async function POST(request: Request) {
  // Retired sandbox endpoints must never run in a production deployment.
  if (!legacyPaymentsIsolated()) return reply({ error: "Legacy payment operations are unavailable." }, 410);
  try {
    const {
      adminDb,
      uid,
      authTime,
      role,
    } = await authenticate(request);

    const body = await readSecureJson(request, 4000);

    const action = body.action;

    if (
      body.consent !== true ||
      (
        action !== "issue" &&
        action !== "confirm" &&
        action !== "decline" &&
        action !== "withdraw"
      )
    ) {
      throw new InvoiceError(
        400,
        "Invalid invoice action."
      );
    }

    const keys = action === "issue"
      ? [
          "action", "purpose", "sourceId",
          "period", "amountPaisa", "consent",
        ]
      : [
          "action", "invoiceId",
          "amountPaisa", "consent",
        ];

    if (
      Object.keys(body).some(
        (key) => !keys.includes(key)
      ) ||
      !validPaymentAmount(body.amountPaisa)
    ) {
      throw new InvoiceError(
        400,
        "Invalid invoice fields or amount."
      );
    }

    const expectedAmount = body.amountPaisa;
    const invoices =
      adminDb.collection("paymentInvoices");

    await adminDb.runTransaction(async (tx) => {

      const [profile, restriction] =
        await Promise.all([
          tx.get(
            adminDb.collection("users").doc(uid)
          ),
          tx.get(
            adminDb.collection("accountRestrictions")
              .doc(uid)
          ),
        ]);

      if (
        profile.data()?.role !== role ||
        sessionRestricted(
          restriction.data(),
          authTime
        )
      ) {
        throw new InvoiceError(
          403,
          "Your session is restricted."
        );
      }

      let purpose: "rent" | "service";
      let sourceId: string;
      let period: string;
      let existing: Data | undefined;

      if (action === "issue") {

        if (
          (body.purpose !== "rent" &&
            body.purpose !== "service") ||
          typeof body.sourceId !== "string" ||
          typeof body.period !== "string"
        ) {
          throw new InvoiceError(
            400,
            "Invalid invoice source."
          );
        }

        purpose = body.purpose;
        sourceId = body.sourceId;
        period = body.period;

        if (
          (purpose === "rent" &&
            role !== "landlord") ||
          (purpose === "service" &&
            role !== "service_provider")
        ) {
          throw new InvoiceError(
            403,
            "Only the recipient can issue an invoice."
          );
        }

      } else {

        if (
          typeof body.invoiceId !== "string" ||
          !/^[a-f0-9]{64}$/.test(body.invoiceId)
        ) {
          throw new InvoiceError(
            400,
            "Invalid invoice reference."
          );
        }

        const snapshot = await tx.get(
          invoices.doc(body.invoiceId)
        );

        existing = snapshot.data();

        if (
          !existing ||
          existing.mode !== "sandbox" ||
          (
            action === "withdraw"
              ? existing.recipientUid !== uid
              : existing.payerUid !== uid
          )
        ) {
          throw new InvoiceError(
            404,
            "Invoice not found."
          );
        }

        if (
          existing.status !== "proposed" ||
          existing.amountPaisa !== expectedAmount
        ) {
          throw new InvoiceError(
            409,
            "Invoice is no longer available or has changed."
          );
        }

        if (
          action === "decline" ||
          action === "withdraw"
        ) {
          tx.update(snapshot.ref, {
            status: action === "decline"
              ? "declined"
              : "withdrawn",
            updatedAtMs: Date.now(),
          });

          return;
        }

        purpose = existing.purpose;
        sourceId = existing.sourceId;
        period = existing.period;
      }

      if (
        purpose !== "rent" &&
        purpose !== "service"
      ) {
        throw new InvoiceError(
          400,
          "Invalid payment purpose."
        );
      }

      const validSource =
        purpose === "rent"
          ? /^[A-Za-z0-9]{20}_[A-Za-z0-9_-]{1,128}$/
            .test(sourceId)
          : /^[A-Za-z0-9]{20}$/.test(sourceId);

      if (!validSource) {
        throw new InvoiceError(
          400,
          "Invalid agreement reference."
        );
      }

      const sourceRef = adminDb
        .collection(
          purpose === "rent"
            ? "rentalAgreements"
            : "serviceHiringRequests"
        )
        .doc(sourceId);

      const source = await tx.get(sourceRef);

      const terms = readTerms(
        purpose,
        sourceId,
        source.data(),
        Date.now()
      );

      if (
        !terms ||
        terms.period !== period ||
        (
          action === "issue"
            ? terms.recipientUid !== uid
            : terms.payerUid !== uid
        )
      ) {
        throw new InvoiceError(
          409,
          "The agreement is not eligible for this invoice."
        );
      }

      // Fixed monthly amounts come only
      // from the confirmed agreement.

      if (
        terms.amountPaisa !== null &&
        terms.amountPaisa !== expectedAmount
      ) {
        throw new InvoiceError(
          409,
          "The agreed amount has changed."
        );
      }

      const ref = invoices.doc(invoiceId(terms));

      const [
        current,
        payer,
        recipient,
        payerAccess,
        recipientAccess,
      ] = await Promise.all([
        tx.get(ref),

        tx.get(
          adminDb.collection("users")
            .doc(terms.payerUid)
        ),

        tx.get(
          adminDb.collection("users")
            .doc(terms.recipientUid)
        ),

        tx.get(
          adminDb.collection("accountRestrictions")
            .doc(terms.payerUid)
        ),

        tx.get(
          adminDb.collection("accountRestrictions")
            .doc(terms.recipientUid)
        ),
      ]);

      const payerRole = payer.data()?.role;
      const recipientRole = recipient.data()?.role;

      const rolesValid =
        purpose === "rent"
          ? payerRole === "tenant" &&
            recipientRole === "landlord"
          : (
              payerRole === "tenant" ||
              payerRole === "landlord"
            ) &&
            recipientRole === "service_provider";

      if (
        !rolesValid ||
        [payerAccess.data(), recipientAccess.data()]
          .some((access) =>
            access !== undefined &&
            (
              access.disabled !== false ||
              !Number.isSafeInteger(access.minAuthTime)
            )
          )
      ) {
        throw new InvoiceError(
          403,
          "A payment participant is unavailable."
        );
      }

      if (purpose === "rent") {

        const propertyId = source.data()?.propertyId;

        const [occupancy, property] = await Promise.all([
          tx.get(
            adminDb.collection("rentalOccupancy")
              .doc(propertyId)
          ),

          tx.get(
            adminDb.collection("properties")
              .doc(propertyId)
          ),
        ]);

        if (
          occupancy.data()?.agreementId !== sourceId ||
          occupancy.data()?.tenantId !== terms.payerUid ||
          occupancy.data()?.landlordId !== terms.recipientUid ||
          property.data()?.ownerId !== terms.recipientUid ||
          property.data()?.moderationBlocked === true
        ) {
          throw new InvoiceError(
            409,
            "Tenancy occupancy cannot be verified."
          );
        }
      }

      const now = Date.now();

      if (action === "issue") {

        if (current.exists) {
          throw new InvoiceError(
            409,
            "An invoice already exists for this billing period."
          );
        }

        tx.create(ref, {
          schemaVersion: 1,
          ...terms,

          amountPaisa: expectedAmount,

          payerName:
            String(payer.data()?.fullName ?? "")
              .slice(0, 80),

          recipientName:
            String(recipient.data()?.fullName ?? "")
              .slice(0, 80),

          currency: "BDT",
          mode: "sandbox",
          status: "proposed",

          issuedAtMs: now,
          confirmedAtMs: null,
          createdAtMs: now,
          updatedAtMs: now,
        });

        return;
      }

      if (
        body.invoiceId !== ref.id ||
        current.data()?.status !== "proposed" ||
        current.data()?.amountPaisa !== expectedAmount ||
        current.data()?.payerUid !== terms.payerUid ||
        current.data()?.recipientUid !== terms.recipientUid
      ) {
        throw new InvoiceError(
          409,
          "Invoice no longer matches the agreement."
        );
      }

      tx.update(ref, {
        status: "confirmed",
        confirmedAtMs: now,
        updatedAtMs: now,
      });
    });

    return reply({
      message:
        action === "issue"
          ? "Sandbox invoice issued."
          : action === "confirm"
          ? "Invoice confirmed. No payment processed."
          : "Invoice updated.",
    });

  } catch (error) {
    return fail(error);
  }
}
