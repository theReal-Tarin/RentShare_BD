import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";

import {
  getAdminServices,
  isAccountRestricted,
} from "../../lib/firebaseAdmin";

import {
  readSecureJson,
  RequestInputError,
  sessionRestricted,
} from "../../lib/secureRequest";

class AgreementError extends Error {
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
    error instanceof AgreementError ||
    error instanceof RequestInputError
  ) {
    return reply(
      { error: error.message },
      error.status
    );
  }

  console.error("Rental agreement operation failed", {
    name: error instanceof Error
      ? error.name
      : "UnknownError",
  });

  return reply(
    { error: "Unable to complete rental agreement operation." },
    500
  );
}

function validUid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value)
  );
}

async function authenticate(request: Request) {
  const header = request.headers.get("authorization");

  if (!header?.startsWith("Bearer ")) {
    throw new AgreementError(401, "Please sign in.");
  }

  const services = getAdminServices();

  const token = await services.adminAuth
    .verifyIdToken(header.slice(7), true)
    .catch(() => null);

  if (!token || !validUid(token.uid)) {
    throw new AgreementError(401, "Invalid session.");
  }

  if (token.email_verified !== true) {
    throw new AgreementError(
      403,
      "Verify your email first."
    );
  }

  if (
    await isAccountRestricted(
      token.uid,
      token.auth_time
    )
  ) {
    throw new AgreementError(
      403,
      "Your account is restricted."
    );
  }

  if (
    process.env.RENTAL_AGREEMENTS_ENABLED !== "true"
  ) {
    throw new AgreementError(
      503,
      "Rental agreements are not enabled."
    );
  }

  const profile = await services.adminDb
    .collection("users")
    .doc(token.uid)
    .get();

  const role = profile.data()?.role;

  if (role !== "tenant" && role !== "landlord") {
    throw new AgreementError(
      403,
      "Rental account access required."
    );
  }

  return {
    ...services,
    uid: token.uid,
    authTime: token.auth_time,
    role: role as "tenant" | "landlord",
  };
}

// ========================================
// PRIVATE AGREEMENT HISTORY
// ========================================

export async function GET(request: Request) {
  try {
    const {
      adminDb,
      uid,
      role,
    } = await authenticate(request);

    const field =
      role === "landlord"
        ? "landlordId"
        : "tenantId";

    const [requests, agreements] =
      await Promise.all([

        adminDb.collection("rentalRequests")
          .where(field, "==", uid)
          .where("status", "==", "accepted")
          .limit(100)
          .get(),

        adminDb.collection("rentalAgreements")
          .where(field, "==", uid)
          .limit(100)
          .get(),
      ]);

    return reply({
      role,

      requests: requests.docs.map((item) => ({
        id: item.id,
        propertyTitle:
          String(item.data().propertyTitle ?? "")
            .slice(0, 100),
      })),

      agreements: agreements.docs.map((item) => {
        const data = item.data();

        return {
          id: item.id,
          propertyId: data.propertyId,
          propertyTitle: data.propertyTitle,
          monthlyRentPaisa: data.monthlyRentPaisa,
          currency: "BDT",
          status: data.status,
          proposedAt: data.proposedAt ?? null,
          activatedAt: data.activatedAt ?? null,
          endedAt: data.endedAt ?? null,
          endRequestedBy: data.endRequestedBy ?? null,
          endRequestedAt: data.endRequestedAt ?? null,
          endRequestId: data.endRequestId ?? null,
        };
      }),

      limited:
        requests.size >= 100 ||
        agreements.size >= 100,
    });

  } catch (error) {
    return fail(error);
  }
}

// ========================================
// PROPOSE, CONFIRM OR DECLINE AGREEMENT
// ========================================

export async function POST(request: Request) {
  try {
    const {
      adminDb,
      uid,
      authTime,
      role,
    } = await authenticate(request);

    const body = await readSecureJson(
      request,
      4000
    );

    const {
      action,
      requestId,
      consent,
      endRequestId,
    } = body;

    const responseToEnd =
      action === "confirm_end" ||
      action === "decline_end" ||
      action === "withdraw_end";

    if (
      responseToEnd
        ? (
            typeof endRequestId !== "string" ||
            !/^[a-f0-9-]{36}$/.test(endRequestId)
          )
        : endRequestId !== undefined
    ) {
      throw new AgreementError(
        400,
        "Invalid termination reference."
      );
    }

    if (
      Object.keys(body).some(
        (key) =>
          !["action", "requestId", "consent", "endRequestId"]
            .includes(key)
      ) ||
      (
        action !== "propose" &&
        action !== "confirm" &&
        action !== "decline" &&
        action !== "withdraw" &&
        action !== "request_end" &&
        action !== "confirm_end" &&
        action !== "decline_end" &&
        action !== "withdraw_end"
      ) ||
      typeof requestId !== "string" ||
      !/^[A-Za-z0-9]{20}_[A-Za-z0-9_-]{1,128}$/
        .test(requestId) ||
      consent !== true
    ) {
      throw new AgreementError(
        400,
        "Invalid agreement request or missing consent."
      );
    }

    const requestRef =
      adminDb.collection("rentalRequests")
        .doc(requestId);

    const agreementRef =
      adminDb.collection("rentalAgreements")
        .doc(requestId);

    await adminDb.runTransaction(async (tx) => {

      const [rental, agreement, profile, access] =
        await Promise.all([
          tx.get(requestRef),
          tx.get(agreementRef),
          tx.get(adminDb.collection("users").doc(uid)),
          tx.get(
            adminDb.collection("accountRestrictions")
              .doc(uid)
          ),
        ]);

      if (
        profile.data()?.role !== role ||
        sessionRestricted(access.data(), authTime)
      ) {
        throw new AgreementError(
          403,
          "Your session is restricted."
        );
      }

      const r = rental.data();
      const a = agreement.data();

      if (
        !r ||
        !validUid(r.tenantId) ||
        !validUid(r.landlordId) ||
        r.tenantId === r.landlordId ||
        typeof r.propertyId !== "string" ||
        !/^[A-Za-z0-9]{20}$/.test(r.propertyId) ||
        requestId !== `${r.propertyId}_${r.tenantId}` ||
        (
          role === "tenant"
            ? r.tenantId !== uid
            : r.landlordId !== uid
        )
      ) {
        throw new AgreementError(
          404,
          "Rental request not found."
        );
      }

      const now = Date.now();


      // ====================================
      // MUTUAL TENANCY TERMINATION
      // ====================================

      if (
        action === "request_end" ||
        action === "confirm_end" ||
        action === "decline_end" ||
        action === "withdraw_end"
      ) {

        if (
          process.env.PAYMENT_LIVE_ENABLED === "true"
        ) {
          throw new AgreementError(
            503,
            "Live tenancy settlement is not enabled."
          );
        }

        if (
          !a ||
          a.status !== "active" ||
          a.tenantId !== r.tenantId ||
          a.landlordId !== r.landlordId ||
          a.propertyId !== r.propertyId ||
          r.status !== "accepted"
        ) {
          throw new AgreementError(
            409,
            "An active tenancy is required."
          );
        }

        const pending =
          typeof a.endRequestId === "string" &&
          (
            a.endRequestedBy === r.tenantId ||
            a.endRequestedBy === r.landlordId
          );

        if (action === "request_end") {

          if (
            pending ||
            a.endRequestId != null ||
            a.endRequestedBy != null
          ) {
            throw new AgreementError(
              409,
              "A termination request already exists or requires review."
            );
          }

          tx.update(agreementRef, {
            endRequestId: randomUUID(),
            endRequestedBy: uid,
            endRequestedAt: now,
            updatedAt: now,
          });

          return;
        }

        // Prevent a stale request from confirming
        // a different termination proposal.

        if (
          !pending ||
          a.endRequestId !== endRequestId
        ) {
          throw new AgreementError(
            409,
            "Termination request has changed."
          );
        }

        if (
          action === "withdraw_end"
            ? a.endRequestedBy !== uid
            : a.endRequestedBy === uid
        ) {
          throw new AgreementError(
            403,
            "This termination action is not allowed."
          );
        }

        if (
          action === "decline_end" ||
          action === "withdraw_end"
        ) {
          tx.update(agreementRef, {
            endRequestId: null,
            endRequestedBy: null,
            endRequestedAt: null,
            lastTerminationDecision: action,
            lastTerminationDecisionAt: now,
            lastTerminationDecisionBy: uid,
            updatedAt: now,
          });

          return;
        }

        // Both parties have agreed to terminate.
        // Release only the matching occupancy record.

        const occupancyRef = adminDb
          .collection("rentalOccupancy")
          .doc(r.propertyId);

        const propertyRef = adminDb
          .collection("properties")
          .doc(r.propertyId);

        const [occupancy, property] =
          await Promise.all([
            tx.get(occupancyRef),
            tx.get(propertyRef),
          ]);

        const o = occupancy.data();

        if (
          !o ||
          o.agreementId !== requestId ||
          o.tenantId !== r.tenantId ||
          o.landlordId !== r.landlordId ||
          o.propertyId !== r.propertyId ||
          !property.exists ||
          property.data()?.ownerId !== r.landlordId
        ) {
          throw new AgreementError(
            409,
            "Occupancy requires manual review."
          );
        }

        tx.update(agreementRef, {
          status: "ended",
          endedAt: now,

          terminationRequestedBy:
            a.endRequestedBy,

          terminationConfirmedBy: uid,

          terminationReference:
            a.endRequestId,

          endRequestId: null,
          endRequestedBy: null,
          endRequestedAt: null,
          updatedAt: now,
        });

        tx.delete(occupancyRef);

        // Never automatically publish a property.
        // The landlord must do so manually.

        tx.update(propertyRef, {
          available: false,
        });

        // Historical invoices and payment records
        // are intentionally preserved.

        return;
      }

      // Pending proposals can be withdrawn or declined.

      if (
        action === "decline" ||
        action === "withdraw"
      ) {
        if (
          !a ||
          a.status !== "proposed" ||
          a.tenantId !== r.tenantId ||
          a.landlordId !== r.landlordId ||
          a.propertyId !== r.propertyId ||
          (
            action === "decline"
              ? role !== "tenant"
              : role !== "landlord"
          )
        ) {
          throw new AgreementError(
            409,
            "This proposal cannot be changed."
          );
        }

        tx.update(agreementRef, {
          status:
            action === "decline"
              ? "declined"
              : "withdrawn",
          updatedAt: now,
        });

        return;
      }

      if (r.status !== "accepted") {
        throw new AgreementError(
          409,
          "The rental request must be accepted first."
        );
      }

      if (
        (
          action === "propose" &&
          role !== "landlord"
        ) ||
        (
          action === "confirm" &&
          role !== "tenant"
        )
      ) {
        throw new AgreementError(
          403,
          "This action is not allowed."
        );
      }

      const propertyRef =
        adminDb.collection("properties")
          .doc(r.propertyId);

      // One active tenancy per rental listing.

      const occupancyRef =
        adminDb.collection("rentalOccupancy")
          .doc(r.propertyId);

      const otherUid =
        role === "tenant"
          ? r.landlordId
          : r.tenantId;

      const [
        property,
        occupancy,
        otherProfile,
        otherAccess,
      ] = await Promise.all([
        tx.get(propertyRef),
        tx.get(occupancyRef),
        tx.get(adminDb.collection("users").doc(otherUid)),
        tx.get(
          adminDb.collection("accountRestrictions")
            .doc(otherUid)
        ),
      ]);

      const p = property.data();
      const restriction = otherAccess.data();

      if (
        otherProfile.data()?.role !==
          (role === "tenant" ? "landlord" : "tenant") ||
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
        throw new AgreementError(
          403,
          "The other account is unavailable."
        );
      }

      if (
        !p ||
        p.ownerId !== r.landlordId ||
        p.moderationBlocked === true ||
        typeof p.title !== "string" ||
        p.title !== r.propertyTitle ||
        !Number.isSafeInteger(p.rent) ||
        p.rent <= 0 ||
        p.rent > 1000000
      ) {
        throw new AgreementError(
          409,
          "The rental listing is unavailable or invalid."
        );
      }

      if (occupancy.exists) {
        throw new AgreementError(
          409,
          "This rental listing already has an active tenancy."
        );
      }

      // Always retrieve rent from Firestore.
      // Never accept payment amounts from the client.

      const monthlyRentPaisa = p.rent * 100;

      if (action === "propose") {

        if (agreement.exists) {
          throw new AgreementError(
            409,
            "An agreement record already exists."
          );
        }

        tx.create(agreementRef, {
          schemaVersion: 1,
          requestId,

          propertyId: r.propertyId,
          propertyTitle: p.title,

          landlordId: r.landlordId,
          tenantId: r.tenantId,

          monthlyRentPaisa,
          currency: "BDT",

          status: "proposed",
          proposedAt: now,
          landlordConsentAt: now,
          tenantConsentAt: null,

          activatedAt: null,
          updatedAt: now,
        });

        return;
      }

      if (
        !a ||
        a.status !== "proposed" ||
        a.tenantId !== r.tenantId ||
        a.landlordId !== r.landlordId ||
        a.propertyId !== r.propertyId ||
        a.monthlyRentPaisa !== monthlyRentPaisa ||
        a.currency !== "BDT"
      ) {
        throw new AgreementError(
          409,
          "The agreement is invalid or has changed."
        );
      }

      tx.update(agreementRef, {
        status: "active",
        tenantConsentAt: now,
        activatedAt: now,
        updatedAt: now,
      });

      tx.create(agreementRef.collection("billingTerms").doc("accepted"), {
        schemaVersion: 1, purpose: "rent", sourceId: requestId,
        payerUid: r.tenantId, recipientUid: r.landlordId, propertyId: r.propertyId,
        occupancyConfirmed: true, currency: "BDT", amountPaisa: monthlyRentPaisa,
        startAtMs: now,
      });

      tx.create(occupancyRef, {
        agreementId: requestId,
        propertyId: r.propertyId,
        tenantId: r.tenantId,
        landlordId: r.landlordId,
        createdAt: now,
      });

      tx.update(propertyRef, {
        available: false,
      });
    });

    return reply({
      success: true,
      message:
        action === "propose"
          ? "Tenancy proposal created."
          : action === "confirm"
          ? "Tenancy activated successfully."
          : action === "request_end"
          ? "Termination requested. Awaiting the other party."
          : action === "confirm_end"
          ? "Tenancy ended. Historical records preserved."
          : action === "decline_end"
          ? "Termination declined. Tenancy remains active."
          : action === "withdraw_end"
          ? "Termination request withdrawn."
          : "Proposal updated.",
    });

  } catch (error) {
    return fail(error);
  }
}
