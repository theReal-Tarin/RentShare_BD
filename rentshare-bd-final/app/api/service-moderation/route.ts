import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";

import {
  getAdminServices,
  isAccountRestricted,
} from "../../lib/firebaseAdmin";

import {
  canHireServices,
  canPublishServices,
} from "../../lib/roles";

import {
  isServiceType,
  isOfficialUtility,
  getServiceDefinition,
} from "../../lib/serviceCatalog";

import {
  requiresServiceReview,
  getReviewPublicationRestriction,
} from "../../lib/servicePublication";

const REPORTS = "serviceReports";
const AUDIT = "serviceModerationAudit";
const USAGE = "serviceReportUsage";

const CATEGORIES = [
  "Misleading details",
  "Suspicious payment request",
  "Inappropriate content",
  "False business or credential claim",
  "Unsafe service",
  "Other",
];

class ApiError extends Error {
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

function handleError(error: unknown) {
  if (error instanceof ApiError) {
    return reply(
      { error: error.message },
      error.status
    );
  }

  console.error("Service moderation error", {
    name: error instanceof Error
      ? error.name
      : "UnknownError",
  });

  return reply({
    error: "Unable to complete moderation request.",
  }, 500);
}

function adminUIDs() {
  return (process.env.ADMIN_ALLOWED_UIDS ?? "")
    .split(",")
    .map((uid) => uid.trim())
    .filter(Boolean);
}

function validUid(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(value)
  ) {
    throw new ApiError(400, "Invalid provider reference.");
  }

  return value;
}

function validReportId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[a-f0-9]{64}$/.test(value)
  ) {
    throw new ApiError(400, "Invalid report reference.");
  }

  return value;
}

function timestampMs(value: unknown): number | null {
  if (
    value &&
    typeof value === "object" &&
    "toMillis" in value &&
    typeof value.toMillis === "function"
  ) {
    const result = value.toMillis();

    return Number.isSafeInteger(result)
      ? result
      : null;
  }

  return null;
}

function validVersion(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value <= 0
  ) {
    throw new ApiError(
      400,
      "Refresh the listing before continuing."
    );
  }

  return value;
}

function onlyKeys(
  data: Record<string, unknown>,
  allowed: string[]
) {
  if (
    Object.keys(data).some(
      (key) => !allowed.includes(key)
    )
  ) {
    throw new ApiError(400, "Unexpected request field.");
  }
}

async function readBody(request: Request) {
  if (
    !/^application\/json(?:;|$)/i.test(
      request.headers.get("content-type") ?? ""
    )
  ) {
    throw new ApiError(415, "Use a JSON request.");
  }

  const reader = request.body?.getReader();

  if (!reader) {
    throw new ApiError(400, "Missing request body.");
  }

  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const result = await reader.read();

    if (result.done) break;

    total += result.value.byteLength;

    if (total > 4000) {
      await reader.cancel().catch(() => {});
      throw new ApiError(413, "Request is too large.");
    }

    chunks.push(result.value);
  }

  try {
    const parsed: unknown = JSON.parse(
      Buffer.concat(chunks).toString("utf8")
    );

    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      throw new Error("Invalid body");
    }

    return parsed as Record<string, unknown>;

  } catch {
    throw new ApiError(400, "Invalid request.");
  }
}

async function authenticate(request: Request) {
  const header =
    request.headers.get("authorization");

  if (!header?.startsWith("Bearer ")) {
    throw new ApiError(401, "Please sign in first.");
  }

  const services = getAdminServices();

  const token = await services.adminAuth
    .verifyIdToken(header.slice(7), true)
    .catch(() => {
      throw new ApiError(401, "Invalid session.");
    });

  if (token.email_verified !== true) {
    throw new ApiError(403, "Verify your email first.");
  }

  if (
    await isAccountRestricted(
      token.uid,
      token.auth_time
    )
  ) {
    throw new ApiError(403, "Your account is restricted.");
  }

  return {
    ...services,
    uid: token.uid,
    authTime: token.auth_time,
    isAdmin: adminUIDs().includes(token.uid),
  };
}

function accountBlocked(
  data: FirebaseFirestore.DocumentData | undefined,
  authTime?: number
) {
  if (!data) return false;

  return (
    data.disabled !== false ||
    typeof data.minAuthTime !== "number" ||
    (
      authTime !== undefined &&
      authTime <= data.minAuthTime
    )
  );
}

function safeString(
  value: unknown,
  maximum: number
) {
  return typeof value === "string"
    ? value.slice(0, maximum)
    : "";
}

function listingSummary(
  id: string,
  data: FirebaseFirestore.DocumentData
) {
  const business = data.providerKind === "business";

  return {
    id,

    name: safeString(
      business ? data.businessName : data.fullName,
      100
    ),

    serviceType:
      safeString(data.serviceType, 50),

    serviceLabel:
      isServiceType(data.serviceType)
        ? getServiceDefinition(data.serviceType).label
        : "Unknown service",

    providerKind:
      business ? "business" : "individual",

    district: safeString(data.district, 40),

    area: safeString(data.area, 80),

    description:
      safeString(data.description, 500),

    available: data.available === true,

    blocked: data.moderationBlocked === true,

    updatedAt: timestampMs(data.updatedAt),
  };
}

// ========================================
// ADMINISTRATOR REVIEW DASHBOARD
// ========================================


const SAFETY_REASONS = [
  "Safety concern",
  "Suspected fraud",
  "Harassment or abuse",
  "Unauthorized service",
  "Other policy violation",
];

function validArrangementId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9]{20}$/.test(value)
  ) {
    throw new ApiError(
      400,
      "Invalid arrangement reference."
    );
  }

  return value;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isSafeInteger(value)
      ? value
      : null;
}

function arrangementStatus(
  data: FirebaseFirestore.DocumentData,
  now: number
): string {

  if (data.status === "pending") {

    if (
      !Number.isSafeInteger(data.requestExpiresAt) ||
      data.requestExpiresAt <= now
    ) {
      return "request_expired";
    }
  }

  if (data.status === "active") {

    if (
      !Number.isSafeInteger(data.startAt) ||
      data.startAt <= 0 ||
      data.startAt > now
    ) {
      return "invalid";
    }

    const mode =
      data.serviceMode ?? "monthly_hire";

    if (mode === "service_request") {

      if (data.endAt !== null) {
        return "invalid";
      }

    } else if (
      mode === "monthly_hire" ||
      mode === "subscription"
    ) {

      if (
        !Number.isSafeInteger(data.endAt) ||
        data.endAt <= data.startAt
      ) {
        return "invalid";
      }

      if (data.endAt <= now) {
        return "expired";
      }

    } else {
      return "invalid";
    }
  }

  return safeString(data.status, 40);
}

function safetySummary(
  id: string,
  data: FirebaseFirestore.DocumentData
) {

  return {
    id,

    hirerId:
      safeString(data.hirerId, 128),

    providerId:
      safeString(data.providerId, 128),

    hirerName:
      safeString(data.hirerName, 100),

    providerName:
      safeString(data.providerName, 100),

    serviceLabel:
      isServiceType(data.serviceType)
        ? getServiceDefinition(data.serviceType).label
        : "Unknown service",

    serviceMode:
      safeString(
        data.serviceMode ?? "monthly_hire",
        40
      ),

    status:
      arrangementStatus(data, Date.now()),

    updatedAt:
      numberOrNull(data.updatedAt),

    createdAt:
      numberOrNull(data.createdAt),

    startAt:
      numberOrNull(data.startAt),

    endAt:
      numberOrNull(data.endAt),

    cancelledBy:
      safeString(data.cancelledBy, 40),
  };
}

export async function GET(request: Request) {
  try {
    const {
      adminDb,
      isAdmin,
    } = await authenticate(request);

    if (!isAdmin) {
      throw new ApiError(
        403,
        "Administrator access required."
      );
    }


    const params =
      new URL(request.url).searchParams;

    const view = params.get("view");

    if (view === "arrangements") {

      const selectedId =
        params.get("arrangementId");

      const collection =
        adminDb.collection("serviceHiringRequests");

      const records = selectedId

        ? await collection
            .doc(validArrangementId(selectedId))
            .get()
            .then((doc) => doc.exists ? [doc] : [])

        : (
            await collection
              .orderBy("createdAt", "desc")
              .limit(50)
              .get()
          ).docs;

      return reply({

        arrangements: records.map((item) =>
          safetySummary(item.id, item.data()!)
        ),
      });
    }

    if (view === "audit") {

      const snapshot =
        await adminDb
          .collection(AUDIT)
          .orderBy("createdAt", "desc")
          .limit(50)
          .get();

      return reply({

        audit: snapshot.docs.map((item) => {

          const data = item.data();

          return {
            id: item.id,

            action:
              safeString(data.action, 60),

            administratorId:
              safeString(data.administratorId, 128),

            providerId:
              safeString(data.providerId, 128),

            arrangementId:
              safeString(data.arrangementId, 40),

            reportId:
              safeString(data.reportId, 64),

            reason:
              safeString(data.reason, 100),

            previousStatus:
              safeString(data.previousStatus, 40),

            createdAt:
              timestampMs(data.createdAt),
          };
        }),
      });
    }

    const selected =
      new URL(request.url)
        .searchParams.get("providerId");

    const listingCollection =
      adminDb.collection("serviceProviders");

    const [listings, reports] = await Promise.all([

      selected

        ? listingCollection
            .doc(validUid(selected))
            .get()
            .then((doc) => doc.exists ? [doc] : [])

        : listingCollection
            .orderBy("updatedAt", "desc")
            .limit(50)
            .get()
            .then((snapshot) => snapshot.docs),

      adminDb.collection(REPORTS)
        .where("status", "==", "open")
        .limit(50)
        .get(),
    ]);

    return reply({

      listings: listings.map((item) =>
        listingSummary(item.id, item.data()!)
      ),

      reports: reports.docs.map((item) => {

        const data = item.data();

        return {
          id: item.id,

          providerId: data.providerId,

          name: data.name,

          serviceLabel: data.serviceLabel,

          category: data.category,

          listingUpdatedAt:
            data.listingUpdatedAt,

          status: data.status,

          createdAt:
            timestampMs(data.createdAt),
        };
      }),
    });

  } catch (error) {
    return handleError(error);
  }
}

// ========================================
// REPORTING AND MODERATION ACTIONS
// ========================================

export async function POST(request: Request) {
  try {
    const {
      adminDb,
      uid,
      authTime,
      isAdmin,
    } = await authenticate(request);

    const body = await readBody(request);

    const action = body.action;

    // ====================================
    // CUSTOMER REPORTS A SERVICE LISTING
    // ====================================

    if (action === "report-service") {

      onlyKeys(body, [
        "action",
        "providerId",
        "listingUpdatedAt",
        "category",
      ]);

      if (
        process.env.HOME_SERVICES_ENABLED !== "true"
      ) {
        throw new ApiError(
          503,
          "Home services is unavailable."
        );
      }

      const providerId =
        validUid(body.providerId);

      const version =
        validVersion(body.listingUpdatedAt);

      const category = body.category;

      if (
        typeof category !== "string" ||
        !CATEGORIES.includes(category) ||
        providerId === uid
      ) {
        throw new ApiError(
          400,
          "Invalid service report."
        );
      }

      const reportId = createHash("sha256")
        .update(JSON.stringify([
          uid,
          providerId,
          version,
        ]))
        .digest("hex");

      const reportRef =
        adminDb.collection(REPORTS).doc(reportId);

      const day = new Date()
        .toISOString()
        .slice(0, 10);

      const usage =
        adminDb.collection(USAGE);

      const userQuota =
        usage.doc(`user_${day}_${uid}`);

      const globalQuota =
        usage.doc(`global_${day}`);

      await adminDb.runTransaction(async (tx) => {

        const [
          reporter,
          reporterRestriction,
          provider,
          providerRestriction,
          listingSnapshot,
          previous,
          userUsage,
          globalUsage,
        ] = await Promise.all([

          tx.get(adminDb.collection("users").doc(uid)),

          tx.get(
            adminDb.collection("accountRestrictions").doc(uid)
          ),

          tx.get(
            adminDb.collection("users").doc(providerId)
          ),

          tx.get(
            adminDb.collection("accountRestrictions").doc(providerId)
          ),

          tx.get(
            adminDb.collection("serviceProviders").doc(providerId)
          ),

          tx.get(reportRef),

          tx.get(userQuota),

          tx.get(globalQuota),
        ]);

        if (
          !canHireServices(reporter.data()?.role) ||
          accountBlocked(
            reporterRestriction.data(),
            authTime
          )
        ) {
          throw new ApiError(
            403,
            "Customer access required."
          );
        }

        const listing = listingSnapshot.data();

        if (
          !listing ||
          listing.uid !== providerId ||
          listing.available !== true ||
          listing.adultConfirmed !== true ||
          listing.moderationBlocked === true ||
          !canPublishServices(provider.data()?.role) ||
          accountBlocked(providerRestriction.data()) ||
          !isServiceType(listing.serviceType) ||
          isOfficialUtility(listing.serviceType)
        ) {
          throw new ApiError(
            409,
            "This service listing is unavailable."
          );
        }

        if (
          timestampMs(listing.updatedAt) !== version
        ) {
          throw new ApiError(
            409,
            "The listing changed. Refresh before reporting."
          );
        }

        const legacy =
          ["maid", "cook", "both"].includes(
            listing.serviceType
          );

        const kind =
          listing.providerKind === undefined && legacy
            ? "individual"
            : listing.providerKind;

        const definition =
          getServiceDefinition(listing.serviceType);

        if (
          (
            kind !== "individual" &&
            kind !== "business"
          ) ||
          (
            definition.providerKind !== "either" &&
            definition.providerKind !== kind
          ) ||
          (
            !legacy &&
            process.env.SERVICE_CATALOG_PUBLISH_ENABLED !== "true"
          )
        ) {
          throw new ApiError(
            403,
            "This listing is not publicly eligible."
          );
        }

        if (
          requiresServiceReview(
            listing.serviceType,
            kind
          )
        ) {
          const [business, credential] =
            await Promise.all([
              tx.get(
                adminDb.collection("businessVerifications")
                  .doc(providerId)
              ),
              tx.get(
                adminDb.collection("serviceCredentialVerifications")
                  .doc(providerId)
              ),
            ]);

          if (
            getReviewPublicationRestriction(
              providerId,
              listing,
              business.data(),
              credential.data(),
              Date.now()
            )
          ) {
            throw new ApiError(
              403,
              "This listing is not publicly eligible."
            );
          }
        }

        if (previous.exists) {
          throw new ApiError(
            409,
            "You have already reported this listing version."
          );
        }

        const userCount =
          userUsage.data()?.count ?? 0;

        const globalCount =
          globalUsage.data()?.count ?? 0;

        if (
          !Number.isSafeInteger(userCount) ||
          !Number.isSafeInteger(globalCount) ||
          userCount < 0 ||
          globalCount < 0 ||
          userCount >= 5 ||
          globalCount >= 50
        ) {
          throw new ApiError(
            429,
            "Daily reporting limit reached."
          );
        }

        const summary =
          listingSummary(providerId, listing);

        tx.create(reportRef, {

          providerId,

          reporterId: uid,

          name: summary.name,

          serviceLabel: summary.serviceLabel,

          serviceType: listing.serviceType,

          listingUpdatedAt: version,

          category,

          status: "open",

          createdAt:
            FieldValue.serverTimestamp(),
        });

        tx.set(userQuota, {
          day,
          count: userCount + 1,
        });

        tx.set(globalQuota, {
          day,
          count: globalCount + 1,
        });
      });

      return reply({
        message: "Service report submitted for review.",
      }, 201);
    }

    // ====================================
    // ADMINISTRATOR ACTIONS ONLY
    // ====================================

    if (!isAdmin) {
      throw new ApiError(
        403,
        "Administrator access required."
      );
    }

    const adminRestriction =
      adminDb.collection("accountRestrictions").doc(uid);

    const auditRef =
      adminDb.collection(AUDIT).doc();


    // ====================================
    // ADMINISTRATOR SAFETY CANCELLATION
    // ====================================

    if (action === "cancel-arrangement") {

      onlyKeys(body, [
        "action",
        "arrangementId",
        "updatedAt",
        "reason",
        "consent",
      ]);

      if (body.consent !== true) {
        throw new ApiError(
          400,
          "Safety intervention confirmation is required."
        );
      }

      const arrangementId =
        validArrangementId(body.arrangementId);

      const version =
        validVersion(body.updatedAt);

      const reason = body.reason;

      if (
        typeof reason !== "string" ||
        !SAFETY_REASONS.includes(reason)
      ) {
        throw new ApiError(
          400,
          "Select a valid safety reason."
        );
      }

      const arrangementRef =
        adminDb
          .collection("serviceHiringRequests")
          .doc(arrangementId);

      const chatRef =
        adminDb
          .collection("conversations")
          .doc(`service_${arrangementId}`);

      await adminDb.runTransaction(async (tx) => {

        const [
          arrangementSnapshot,
          chatSnapshot,
          restrictionSnapshot,
        ] = await Promise.all([

          tx.get(arrangementRef),

          tx.get(chatRef),

          tx.get(adminRestriction),
        ]);

        if (
          accountBlocked(
            restrictionSnapshot.data(),
            authTime
          )
        ) {
          throw new ApiError(
            403,
            "Administrator session restricted."
          );
        }

        const arrangement =
          arrangementSnapshot.data();

        if (!arrangement) {
          throw new ApiError(
            404,
            "Service arrangement not found."
          );
        }

        const hirerId =
          validUid(arrangement.hirerId);

        const providerId =
          validUid(arrangement.providerId);

        if (
          hirerId === providerId ||
          uid === hirerId ||
          uid === providerId
        ) {
          throw new ApiError(
            403,
            "You cannot intervene in your own arrangement."
          );
        }

        if (
          arrangement.updatedAt !== version
        ) {
          throw new ApiError(
            409,
            "The arrangement changed. Refresh and review it again."
          );
        }

        const now = Date.now();

        if (
          arrangementStatus(
            arrangement,
            now
          ) !== "active"
        ) {
          throw new ApiError(
            409,
            "Only currently active arrangements can be cancelled."
          );
        }

        const chat = chatSnapshot.data();

        if (chat) {

          if (
            chat.kind !== "service" ||
            chat.referenceId !== arrangementId ||
            !Array.isArray(chat.members) ||
            chat.members.length !== 2 ||
            !chat.members.includes(hirerId) ||
            !chat.members.includes(providerId) ||
            chat.initiatorId !== hirerId ||
            chat.recipientId !== providerId
          ) {
            throw new ApiError(
              409,
              "The linked conversation requires review."
            );
          }
        }

        // Change arrangement and conversation
        // state together. Preserve all history.

        tx.update(arrangementRef, {

          status: "cancelled",

          cancelledBy: "administrator",

          cancelledAt: now,

          updatedAt: now,

          moderationReason: reason,
        });

        if (chat && chat.status !== "closed") {

          tx.update(chatRef, {

            status: "closed",

            closedAt:
              FieldValue.serverTimestamp(),
          });
        }

        tx.create(auditRef, {

          action,

          administratorId: uid,

          arrangementId,

          providerId,

          previousStatus: "active",

          reason,

          createdAt:
            FieldValue.serverTimestamp(),
        });

        // No wallet, salary or household
        // expense documents are modified.
      });

      return reply({

        message:
          "Arrangement cancelled for safety. Existing conversation history and financial records were preserved.",
      });
    }

    // ====================================
    // SUSPEND OR RESTORE SERVICE LISTING
    // ====================================

    if (
      action === "block-service" ||
      action === "unblock-service"
    ) {

      onlyKeys(body, [
        "action",
        "providerId",
        "listingUpdatedAt",
        "consent",
      ]);

      if (body.consent !== true) {
        throw new ApiError(
          400,
          "Moderation confirmation is required."
        );
      }

      const providerId =
        validUid(body.providerId);

      const version =
        validVersion(body.listingUpdatedAt);

      if (providerId === uid) {
        throw new ApiError(
          403,
          "You cannot moderate your own listing."
        );
      }

      const ref =
        adminDb.collection("serviceProviders")
          .doc(providerId);

      await adminDb.runTransaction(async (tx) => {

        const [listingSnapshot, restriction] =
          await Promise.all([
            tx.get(ref),
            tx.get(adminRestriction),
          ]);

        if (
          accountBlocked(
            restriction.data(),
            authTime
          )
        ) {
          throw new ApiError(
            403,
            "Administrator session restricted."
          );
        }

        const listing =
          listingSnapshot.data();

        if (
          !listing ||
          listing.uid !== providerId
        ) {
          throw new ApiError(
            404,
            "Service listing not found."
          );
        }

        if (
          timestampMs(listing.updatedAt) !== version
        ) {
          throw new ApiError(
            409,
            "The listing changed. Refresh and review it again."
          );
        }

        const blocked =
          action === "block-service";

        if (
          (listing.moderationBlocked === true) === blocked
        ) {
          throw new ApiError(
            409,
            "The listing already has this moderation status."
          );
        }

        tx.update(ref, {

          moderationBlocked: blocked,

          // Restoration never publishes automatically.

          available: false,

          moderatedBy: uid,

          moderatedAt:
            FieldValue.serverTimestamp(),

          updatedAt:
            FieldValue.serverTimestamp(),
        });

        tx.create(auditRef, {

          action,

          administratorId: uid,

          providerId,

          previousAvailable:
            listing.available === true,

          previousBlocked:
            listing.moderationBlocked === true,

          listingUpdatedAt: version,

          createdAt:
            FieldValue.serverTimestamp(),
        });
      });

      return reply({

        message:

          action === "block-service"

            ? "Service listing suspended and hidden."

            : "Suspension removed. The provider must republish through the normal eligibility checks.",
      });
    }

    // ====================================
    // RESOLVE OR DISMISS SERVICE REPORT
    // ====================================

    if (
      action === "resolve-report" ||
      action === "dismiss-report"
    ) {

      onlyKeys(body, [
        "action",
        "reportId",
        "consent",
      ]);

      if (body.consent !== true) {
        throw new ApiError(
          400,
          "Review confirmation is required."
        );
      }

      const reportId =
        validReportId(body.reportId);

      const ref =
        adminDb.collection(REPORTS).doc(reportId);

      await adminDb.runTransaction(async (tx) => {

        const [snapshot, restriction] =
          await Promise.all([
            tx.get(ref),
            tx.get(adminRestriction),
          ]);

        if (
          accountBlocked(
            restriction.data(),
            authTime
          )
        ) {
          throw new ApiError(
            403,
            "Administrator session restricted."
          );
        }

        const report = snapshot.data();

        if (!report || report.status !== "open") {
          throw new ApiError(
            409,
            "This report is no longer open."
          );
        }

        if (
          report.providerId === uid ||
          report.reporterId === uid
        ) {
          throw new ApiError(
            403,
            "You cannot review a report involving yourself."
          );
        }

        tx.update(ref, {

          status:
            action === "resolve-report"
              ? "resolved"
              : "dismissed",

          reviewedBy: uid,

          reviewedAt:
            FieldValue.serverTimestamp(),
        });

        tx.create(auditRef, {

          action,

          administratorId: uid,

          providerId: report.providerId,

          reportId,

          createdAt:
            FieldValue.serverTimestamp(),
        });
      });

      return reply({
        message: "Service report reviewed.",
      });
    }

    throw new ApiError(
      400,
      "Unknown moderation action."
    );

  } catch (error) {
    return handleError(error);
  }
}
