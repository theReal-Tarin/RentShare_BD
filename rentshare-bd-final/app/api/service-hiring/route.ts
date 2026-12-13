import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { createHash } from "node:crypto";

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

import {
  readServiceDetails,
} from "../../lib/serviceDetails";

// ========================================
// CONFIGURATION
// ========================================

const REQUESTS = "serviceHiringRequests";
const PAIRS = "serviceHiringPairs";
const USAGE = "serviceHiringUsage";

const DAY = 86400000;
const REQUEST_LIFETIME = 7 * DAY;
const DHAKA_OFFSET = 6 * 60 * 60 * 1000;

const DAILY_USER_LIMIT = 10;
const DAILY_GLOBAL_LIMIT = 100;

const MAX_BODY_BYTES = 4000;

type ArrangementMode =
  | "monthly_hire"
  | "service_request"
  | "subscription";

type DocumentData =
  FirebaseFirestore.DocumentData;

type AdminDatabase =
  ReturnType<typeof getAdminServices>["adminDb"];

type Transaction =
  FirebaseFirestore.Transaction;

const TERMINAL_STATUSES = [
  "rejected",
  "withdrawn",
  "cancelled",
  "request_expired",
  "expired",
  "completed",
];

// ========================================
// ERROR HANDLING
// ========================================

class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

function reply(
  data: object,
  status = 200
) {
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

  console.error("Service arrangement API error", {
    name:
      error instanceof Error
        ? error.name
        : "UnknownError",
  });

  return reply({
    error:
      "Unable to complete the service request.",
  }, 500);
}

// ========================================
// AUTHENTICATION
// ========================================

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

  if (
    process.env.HOME_SERVICES_ENABLED !== "true" ||
    process.env.SERVICE_HIRING_ENABLED !== "true"
  ) {
    throw new ApiError(
      503,
      "Service arrangements are currently unavailable."
    );
  }

  const snapshot = await services.adminDb
    .collection("users")
    .doc(token.uid)
    .get();

  const profile = snapshot.data();

  if (
    !profile ||
    (
      !canHireServices(profile.role) &&
      !canPublishServices(profile.role)
    )
  ) {
    throw new ApiError(403, "Invalid account role.");
  }

  return {
    ...services,
    uid: token.uid,
    authTime: token.auth_time,
    profile,
  };
}

// ========================================
// INPUT VALIDATION
// ========================================

function validUid(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(value)
  ) {
    throw new ApiError(400, "Invalid account reference.");
  }

  return value;
}

function validRequestId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9]{20}$/.test(value)
  ) {
    throw new ApiError(400, "Invalid request reference.");
  }

  return value;
}

function onlyKeys(
  body: Record<string, unknown>,
  allowed: string[]
) {
  if (
    Object.keys(body).some(
      (key) => !allowed.includes(key)
    )
  ) {
    throw new ApiError(400, "Unexpected request field.");
  }
}

function validInteger(
  value: unknown,
  min: number,
  max: number
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}

function safeText(
  value: unknown,
  max: number
): string {
  if (typeof value !== "string") {
    throw new ApiError(409, "Invalid stored service information.");
  }

  const text = value.trim();

  const normalized = text.replace(
    /[০-৯]/g,
    (digit) =>
      String("০১২৩৪৫৬৭৮৯".indexOf(digit))
  );

  if (
    text.length < 2 ||
    text.length > max ||
    /@/.test(normalized) ||
    /[0-9]{7,}/.test(
      normalized.replace(/[\s-]/g, "")
    )
  ) {
    throw new ApiError(409, "Invalid stored service information.");
  }

  return text;
}

// ========================================
// BOUNDED JSON REQUEST
// ========================================

async function readBody(
  request: Request
): Promise<Record<string, unknown>> {

  if (
    !/^application\/json(?:;|$)/i.test(
      request.headers.get("content-type") ?? ""
    )
  ) {
    throw new ApiError(415, "Use a JSON request.");
  }

  if (
    Number(request.headers.get("content-length")) >
    MAX_BODY_BYTES
  ) {
    throw new ApiError(413, "Request is too large.");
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

    if (total > MAX_BODY_BYTES) {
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
      throw new Error("Invalid object");
    }

    return parsed as Record<string, unknown>;

  } catch {
    throw new ApiError(400, "Invalid request.");
  }
}

// ========================================
// ACCOUNT AUTHORIZATION
// ========================================

async function readAccount(
  db: AdminDatabase,
  tx: Transaction,
  uid: string,
  role: "hirer" | "provider",
  authTime?: number
) {

  const [profile, restriction] = await Promise.all([
    tx.get(db.collection("users").doc(uid)),
    tx.get(db.collection("accountRestrictions").doc(uid)),
  ]);

  const data = profile.data();
  const access = restriction.data();

  const validRole =
    role === "hirer"
      ? canHireServices(data?.role)
      : canPublishServices(data?.role);

  if (
    !data ||
    !validRole ||
    (
      access !== undefined &&
      (
        access.disabled !== false ||
        !Number.isSafeInteger(access.minAuthTime)
      )
    )
  ) {
    throw new ApiError(
      403,
      "An account in this arrangement is unavailable."
    );
  }

  if (
    authTime !== undefined &&
    (
      !Number.isFinite(authTime) ||
      (
        access !== undefined &&
        authTime <= access.minAuthTime
      )
    )
  ) {
    throw new ApiError(
      403,
      "Please sign in again."
    );
  }

  return data;
}

// ========================================
// UNIQUE CUSTOMER-PROVIDER PAIR
// ========================================

function pairId(
  hirerId: string,
  providerId: string
) {
  return createHash("sha256")
    .update(JSON.stringify([hirerId, providerId]))
    .digest("hex");
}

// ========================================
// AGREEMENT EXPIRY
// ========================================

function nextMonthBoundary(now: number) {
  const local = new Date(now + DHAKA_OFFSET);

  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const day = local.getUTCDate();

  const lastDay = new Date(
    Date.UTC(year, month + 2, 0)
  ).getUTCDate();

  return Date.UTC(
    year,
    month + 1,
    Math.min(day, lastDay)
  ) - DHAKA_OFFSET;
}

function arrangementMode(
  data: DocumentData
): ArrangementMode {

  if (
    data.serviceMode === "monthly_hire" ||
    data.serviceMode === "service_request" ||
    data.serviceMode === "subscription"
  ) {
    return data.serviceMode;
  }

  // Compatibility with original hiring records.

  return "monthly_hire";
}

function effectiveStatus(
  data: DocumentData,
  now: number
): string {

  if (
    data.status === "pending" &&
    (
      !Number.isSafeInteger(data.requestExpiresAt) ||
      now >= data.requestExpiresAt
    )
  ) {
    return "request_expired";
  }

  if (
    data.status === "active" &&
    arrangementMode(data) !== "service_request" &&
    (
      !Number.isSafeInteger(data.endAt) ||
      now >= data.endAt
    )
  ) {
    return "expired";
  }

  return data.status;
}

// ========================================
// CURRENT SERVICE TERMS AND ELIGIBILITY
// ========================================

async function readEligibleService(
  db: AdminDatabase,
  tx: Transaction,
  providerId: string,
  expectedUpdatedAt: number
) {

  const snapshot = await tx.get(
    db.collection("serviceProviders").doc(providerId)
  );

  const service = snapshot.data();

  if (
    !service ||
    service.uid !== providerId ||
    service.available !== true ||
    service.adultConfirmed !== true ||
    service.moderationBlocked === true ||
    !isServiceType(service.serviceType) ||
    isOfficialUtility(service.serviceType)
  ) {
    throw new ApiError(409, "This service is unavailable.");
  }

  if (
    typeof service.updatedAt?.toMillis !== "function" ||
    service.updatedAt.toMillis() !== expectedUpdatedAt
  ) {
    throw new ApiError(
      409,
      "The listing has changed. Refresh and review the current terms."
    );
  }

  const definition =
    getServiceDefinition(service.serviceType);

  const legacy =
    ["maid", "cook", "both"].includes(
      service.serviceType
    );

  const providerKind =
    service.providerKind === undefined && legacy
      ? "individual"
      : service.providerKind;

  if (
    (
      providerKind !== "individual" &&
      providerKind !== "business"
    ) ||
    (
      definition.providerKind !== "either" &&
      definition.providerKind !== providerKind
    )
  ) {
    throw new ApiError(409, "Invalid provider category.");
  }

  if (
    !legacy &&
    process.env.SERVICE_CATALOG_PUBLISH_ENABLED !== "true"
  ) {
    throw new ApiError(403, "This service category is not enabled.");
  }

  // Apply the same review controls as the marketplace.

  if (
    requiresServiceReview(
      service.serviceType,
      providerKind
    )
  ) {

    const [business, credential] = await Promise.all([
      tx.get(
        db.collection("businessVerifications")
          .doc(providerId)
      ),

      tx.get(
        db.collection("serviceCredentialVerifications")
          .doc(providerId)
      ),
    ]);

    const restriction =
      getReviewPublicationRestriction(
        providerId,
        service,
        business.data(),
        credential.data(),
        Date.now()
      );

    if (restriction) {
      throw new ApiError(
        403,
        "The required provider approvals are unavailable."
      );
    }
  }

  const mode = definition.mode;

  if (
    mode !== "monthly_hire" &&
    mode !== "service_request" &&
    mode !== "subscription"
  ) {
    throw new ApiError(403, "This service cannot be requested.");
  }

  const unit = definition.pricingUnit;

  let priceAmount: number | null = null;

  if (unit !== "quotation") {
    const amount =
      service.priceAmount ??
      service.monthlyCharge;

    if (
      !validInteger(
        amount,
        unit === "monthly" ? 100 : 1,
        unit === "monthly" ? 100000 : 1000000
      )
    ) {
      throw new ApiError(409, "Invalid listed service price.");
    }

    priceAmount = amount;
  }

  let daysPerWeek: number | null = null;
  let hoursPerDay: number | null = null;

  if (mode === "monthly_hire") {
    if (
      !validInteger(service.daysPerWeek, 1, 7) ||
      !validInteger(service.hoursPerDay, 1, 12)
    ) {
      throw new ApiError(409, "Invalid working schedule.");
    }

    daysPerWeek = service.daysPerWeek;
    hoursPerDay = service.hoursPerDay;
  }

  return {
    serviceType: service.serviceType,

    serviceMode: mode,

    providerKind,

    providerName:
      providerKind === "business"
        ? safeText(service.businessName, 100)
        : safeText(service.fullName, 80),

    district: safeText(service.district, 40),

    area: safeText(service.area, 80),

    pricingUnit: unit,

    priceAmount,

    monthlyCharge:
      unit === "monthly" ? priceAmount : null,

    daysPerWeek,

    hoursPerDay,

    serviceDetails: readServiceDetails(
      service.serviceType,
      service.serviceDetails
    ),

    verificationRevision:
      typeof service.verificationRevision === "string"
        ? service.verificationRevision
        : null,
  };
}

// ========================================
// DAILY NEW-REQUEST QUOTA
// ========================================

async function readQuota(
  db: AdminDatabase,
  tx: Transaction,
  uid: string,
  now: number
) {

  const day = new Date(now)
    .toISOString()
    .slice(0, 10);

  const collection = db.collection(USAGE);

  const userRef =
    collection.doc(`user_${day}_${uid}`);

  const globalRef =
    collection.doc(`global_${day}`);

  const [user, global] = await Promise.all([
    tx.get(userRef),
    tx.get(globalRef),
  ]);

  const userCount = user.data()?.count ?? 0;
  const globalCount = global.data()?.count ?? 0;

  if (
    !validInteger(userCount, 0, Number.MAX_SAFE_INTEGER) ||
    !validInteger(globalCount, 0, Number.MAX_SAFE_INTEGER)
  ) {
    throw new ApiError(503, "Request quota unavailable.");
  }

  if (
    userCount >= DAILY_USER_LIMIT ||
    globalCount >= DAILY_GLOBAL_LIMIT
  ) {
    throw new ApiError(429, "Daily service request limit reached.");
  }

  return {
    userRef,
    globalRef,
    userCount,
    globalCount,
    day,
  };
}

// ========================================
// SERVICE CONVERSATION HELPERS
// ========================================

function serviceConversationId(
  requestId: string
): string {
  return `service_${requestId}`;
}

function matchesServiceConversation(
  chat: DocumentData,
  requestId: string,
  hiring: DocumentData
): boolean {

  return (
    chat.kind === "service" &&

    chat.referenceId === requestId &&

    Array.isArray(chat.members) &&

    chat.members.length === 2 &&

    chat.members.includes(hiring.hirerId) &&

    chat.members.includes(hiring.providerId) &&

    chat.initiatorId === hiring.hirerId &&

    chat.recipientId === hiring.providerId
  );
}

async function closeServiceConversation(
  db: AdminDatabase,
  tx: Transaction,
  requestId: string,
  hiring: DocumentData
) {

  const ref = db
    .collection("conversations")
    .doc(serviceConversationId(requestId));

  const snapshot = await tx.get(ref);

  const chat = snapshot.data();

  if (!chat) return;

  if (
    !matchesServiceConversation(
      chat,
      requestId,
      hiring
    )
  ) {
    throw new ApiError(
      409,
      "Service conversation requires administrator review."
    );
  }

  if (chat.status !== "closed") {

    tx.update(ref, {
      status: "closed",

      closedAt:
        FieldValue.serverTimestamp(),
    });
  }
}

// ========================================
// SAFE PARTICIPANT RESPONSE
// ========================================

function publicRequest(
  id: string,
  data: DocumentData,
  tenantUid: string | null
) {

  return {
    id,

    hirerId: data.hirerId,
    hirerName: data.hirerName,

    providerId: data.providerId,
    providerName: data.providerName,

    providerKind:
      data.providerKind ?? "individual",

    serviceType: data.serviceType,

    serviceMode:
      arrangementMode(data),

    district: data.district,
    area: data.area,

    pricingUnit:
      data.pricingUnit ?? "monthly",

    priceAmount:
      data.priceAmount ??
      data.monthlyCharge ??
      null,

    monthlyCharge:
      data.monthlyCharge ?? null,

    daysPerWeek:
      data.daysPerWeek ?? null,

    hoursPerDay:
      data.hoursPerDay ?? null,

    serviceDetails:
      data.serviceDetails ?? {},

    listingUpdatedAt:
      data.listingUpdatedAt ?? null,

    renewalOf:
      typeof data.renewalOf === "string"
        ? data.renewalOf
        : null,

    canRecordHouseholdExpense:
      tenantUid !== null &&
      tenantUid === data.hirerId,

    householdExpenseRecorded:
      tenantUid !== null &&
      tenantUid === data.hirerId &&
      data.householdExpenseRecorded === true,

    status: effectiveStatus(data, Date.now()),

    createdAt: data.createdAt,

    updatedAt: data.updatedAt,

    requestExpiresAt: data.requestExpiresAt,

    startAt: data.startAt ?? null,

    endAt: data.endAt ?? null,

    completedAt: data.completedAt ?? null,

    cancelledAt: data.cancelledAt ?? null,

    cancelledBy: data.cancelledBy ?? null,
  };
}

// ========================================
// GET: OWN SERVICE ARRANGEMENTS
// ========================================

export async function GET(request: Request) {
  try {

    const {
      adminDb,
      uid,
      profile,
    } = await authenticate(request);

    const participantField =
      canPublishServices(profile.role)
        ? "providerId"
        : "hirerId";

    const snapshot = await adminDb
      .collection(REQUESTS)
      .where(participantField, "==", uid)
      .limit(50)
      .get();

    const requests = snapshot.docs
      .map((item) =>
        publicRequest(
          item.id,
          item.data(),
          profile.role === "tenant"
            ? uid
            : null
        )
      )
      .sort((a, b) =>
        b.createdAt - a.createdAt
      );

    return reply({
      requests,

      messagingEnabled:
        process.env.SERVICE_MESSAGING_ENABLED === "true",
    });

  } catch (error) {
    return handleError(error);
  }
}

// ========================================
// POST: SERVICE ARRANGEMENT OPERATIONS
// ========================================

export async function POST(request: Request) {
  try {

    const {
      adminDb,
      uid,
      authTime,
      profile,
    } = await authenticate(request);

    const body = await readBody(request);

    const collection =
      adminDb.collection(REQUESTS);

    // ====================================
    // CREATE A NEW REQUEST
    // ====================================

    if (
      body.action === "request" ||
      body.action === "renew"
    ) {

      const isRenewal =
        body.action === "renew";

      onlyKeys(body, [
        "action",
        "providerId",
        "listingUpdatedAt",
        "consent",

        ...(isRenewal
          ? ["previousRequestId"]
          : []),
      ]);

      const previousRequestId =
        isRenewal

          ? validRequestId(body.previousRequestId)

          : null;

      if (!canHireServices(profile.role)) {
        throw new ApiError(
          403,
          "Only tenants and landlords can request services."
        );
      }

      if (body.consent !== true) {
        throw new ApiError(
          400,
          "Service request confirmation is required."
        );
      }

      const providerId =
        validUid(body.providerId);

      if (providerId === uid) {
        throw new ApiError(
          400,
          "You cannot request your own service."
        );
      }

      const listingUpdatedAt =
        body.listingUpdatedAt;

      if (
        !validInteger(
          listingUpdatedAt,
          1,
          Number.MAX_SAFE_INTEGER
        )
      ) {
        throw new ApiError(
          400,
          "Refresh the service listing first."
        );
      }

      const hiringRef = collection.doc();

      const pairRef = adminDb
        .collection(PAIRS)
        .doc(pairId(uid, providerId));

      await adminDb.runTransaction(async (tx) => {

        const pair = await tx.get(pairRef);

        if (isRenewal && !pair.exists) {
          throw new ApiError(
            409,
            "The original arrangement is unavailable."
          );
        }

        if (pair.exists) {

          const previousId = validRequestId(
            pair.data()?.currentRequestId
          );

          const previous = (
            await tx.get(collection.doc(previousId))
          ).data();

          if (
            !previous ||
            previous.hirerId !== uid ||
            previous.providerId !== providerId
          ) {
            throw new ApiError(
              409,
              "Previous arrangement requires review."
            );
          }

          const previousStatus =
            effectiveStatus(
              previous,
              Date.now()
            );

          if (isRenewal) {

            const previousMode =
              arrangementMode(previous);

            if (
              previousId !== previousRequestId ||
              previousStatus !== "expired" ||
              (
                previousMode !== "monthly_hire" &&
                previousMode !== "subscription"
              )
            ) {
              throw new ApiError(
                409,
                "Only the latest expired recurring arrangement can be renewed."
              );
            }

            if (
              previous.listingUpdatedAt !==
              listingUpdatedAt
            ) {
              throw new ApiError(
                409,
                "Service terms have changed. Submit a new request from the marketplace."
              );
            }
          }

          if (
            !TERMINAL_STATUSES.includes(
              previousStatus
            )
          ) {
            throw new ApiError(
              409,
              "You already have a pending or active arrangement with this provider."
            );
          }
        }

        const hirer = await readAccount(
          adminDb,
          tx,
          uid,
          "hirer",
          authTime
        );

        await readAccount(
          adminDb,
          tx,
          providerId,
          "provider"
        );

        const terms = await readEligibleService(
          adminDb,
          tx,
          providerId,
          listingUpdatedAt
        );

        if (isRenewal) {

          const original = (
            await tx.get(
              collection.doc(previousRequestId!)
            )
          ).data();

          if (
            !original ||
            original.serviceType !== terms.serviceType ||
            arrangementMode(original) !== terms.serviceMode ||
            (
              original.schemaVersion === 2 &&
              original.verificationRevision !==
                terms.verificationRevision
            )
          ) {
            throw new ApiError(
              409,
              "The service identity has changed. Create a new marketplace request."
            );
          }
        }

        const now = Date.now();

        const quota = await readQuota(
          adminDb,
          tx,
          uid,
          now
        );

        // All database reads finish before writes.

        tx.create(hiringRef, {
          schemaVersion: 2,

          hirerId: uid,

          hirerName: safeText(hirer.fullName, 80),

          providerId,

          ...terms,

          listingUpdatedAt,

          renewalOf: previousRequestId,

          status: "pending",

          createdAt: now,

          updatedAt: now,

          consentAt: now,

          requestExpiresAt:
            now + REQUEST_LIFETIME,

          startAt: null,

          endAt: null,

          completedAt: null,

          cancelledAt: null,

          cancelledBy: null,
        });

        tx.set(pairRef, {
          hirerId: uid,
          providerId,
          currentRequestId: hiringRef.id,
        });

        tx.set(quota.userRef, {
          day: quota.day,
          count: quota.userCount + 1,
        });

        tx.set(quota.globalRef, {
          day: quota.day,
          count: quota.globalCount + 1,
        });
      });

      return reply({
        message: isRenewal

          ? "Your renewal request has been sent. Provider acceptance is required."

          : "Your service request has been sent.",

        requestId: hiringRef.id,
      }, 201);
    }

    // ====================================
    // OPEN PRIVATE SERVICE CONVERSATION
    // ====================================

    if (body.action === "open_chat") {

      onlyKeys(body, [
        "action",
        "requestId",
      ]);

      if (
        process.env.SERVICE_MESSAGING_ENABLED !== "true"
      ) {
        throw new ApiError(
          503,
          "Service messaging is currently unavailable."
        );
      }

      const requestId =
        validRequestId(body.requestId);

      const conversationId =
        serviceConversationId(requestId);

      const chatRef = adminDb
        .collection("conversations")
        .doc(conversationId);

      await adminDb.runTransaction(async (tx) => {

        const snapshot = await tx.get(
          collection.doc(requestId)
        );

        const hiring = snapshot.data();

        if (!hiring) {
          throw new ApiError(
            404,
            "Service arrangement not found."
          );
        }

        const hirerId =
          validUid(hiring.hirerId);

        const providerId =
          validUid(hiring.providerId);

        if (hirerId === providerId) {
          throw new ApiError(
            409,
            "Invalid conversation participants."
          );
        }

        const isHirer =
          uid === hirerId &&
          canHireServices(profile.role);

        const isProvider =
          uid === providerId &&
          canPublishServices(profile.role);

        if (!isHirer && !isProvider) {
          throw new ApiError(
            403,
            "You cannot access this conversation."
          );
        }

        await readAccount(
          adminDb,
          tx,
          uid,
          isHirer ? "hirer" : "provider",
          authTime
        );

        const chatSnapshot =
          await tx.get(chatRef);

        const existing =
          chatSnapshot.data();

        const status =
          effectiveStatus(
            hiring,
            Date.now()
          );

        // Reuse existing conversations without
        // overwriting their history or reopening
        // conversations that have been closed.

        if (existing) {

          if (
            !matchesServiceConversation(
              existing,
              requestId,
              hiring
            )
          ) {
            throw new ApiError(
              409,
              "Invalid service conversation."
            );
          }

          if (
            status !== "active" &&
            existing.status !== "closed"
          ) {

            tx.update(chatRef, {
              status: "closed",

              closedAt:
                FieldValue.serverTimestamp(),
            });
          }

          return;
        }

        // New conversations require an accepted
        // and currently active arrangement.

        if (status !== "active") {
          throw new ApiError(
            409,
            "An active accepted service arrangement is required."
          );
        }

        if (
          !Number.isSafeInteger(hiring.startAt) ||
          hiring.startAt <= 0
        ) {
          throw new ApiError(
            409,
            "Invalid arrangement start date."
          );
        }

        if (
          !isServiceType(hiring.serviceType) ||
          isOfficialUtility(hiring.serviceType)
        ) {
          throw new ApiError(
            409,
            "Invalid service arrangement."
          );
        }

        // Both participants must remain eligible
        // when a conversation is first created.

        await readAccount(
          adminDb,
          tx,
          hirerId,
          "hirer"
        );

        await readAccount(
          adminDb,
          tx,
          providerId,
          "provider"
        );

        const definition =
          getServiceDefinition(
            hiring.serviceType
          );

        const mode =
          arrangementMode(hiring);

        const endAtMs =
          mode === "service_request"
            ? null
            : hiring.endAt;

        if (
          mode !== "service_request" &&
          (
            !Number.isSafeInteger(endAtMs) ||
            endAtMs <= Date.now()
          )
        ) {
          throw new ApiError(
            409,
            "This arrangement has expired."
          );
        }

        // Never trust client-supplied names,
        // participants, labels or chat status.

        tx.create(chatRef, {

          kind: "service",

          members: [
            hirerId,
            providerId,
          ],

          initiatorId: hirerId,

          recipientId: providerId,

          referenceId: requestId,

          label:
            `${definition.label} service`,

          status: "active",

          endAtMs,

          createdAt:
            FieldValue.serverTimestamp(),
        });
      });

      return reply({
        conversationId,
        message: "Service conversation opened.",
      });
    }


    // ====================================
    // RECORD SHARED SERVICE EXPENSE
    // ====================================

    if (body.action === "record_expense") {

      onlyKeys(body, [
        "action",
        "requestId",
        "householdId",
        "amountPaisa",
        "date",
        "expenseStatus",
        "consent",
      ]);

      if (profile.role !== "tenant") {
        throw new ApiError(
          403,
          "Only tenants can record household expenses."
        );
      }

      if (body.consent !== true) {
        throw new ApiError(
          400,
          "Expense confirmation is required."
        );
      }

      const requestId =
        validRequestId(body.requestId);

      const householdId =
        body.householdId;

      if (
        typeof householdId !== "string" ||
        !/^[A-Za-z0-9_-]{1,300}$/.test(householdId)
      ) {
        throw new ApiError(
          400,
          "Select a valid household."
        );
      }

      const amountPaisa =
        body.amountPaisa;

      if (
        !validInteger(
          amountPaisa,
          1,
          100000000
        )
      ) {
        throw new ApiError(
          400,
          "Enter a valid expense amount."
        );
      }

      const date = body.date;

      if (
        typeof date !== "string" ||
        !/^20(?:2[0-9]|3[0-5])-[0-9]{2}-[0-9]{2}$/.test(date)
      ) {
        throw new ApiError(
          400,
          "Enter a valid expense date."
        );
      }

      const parsedDate =
        new Date(date + "T00:00:00Z");

      if (
        !Number.isFinite(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== date
      ) {
        throw new ApiError(
          400,
          "Invalid calendar date."
        );
      }

      const expenseStatus =
        body.expenseStatus;

      if (
        expenseStatus !== "due" &&
        expenseStatus !== "paid"
      ) {
        throw new ApiError(
          400,
          "Invalid expense status."
        );
      }

      const requestRef =
        collection.doc(requestId);

      const householdRef =
        adminDb
          .collection("households")
          .doc(householdId);

      const expenseRef =
        householdRef
          .collection("expenses")
          .doc(`service_${requestId}`);

      await adminDb.runTransaction(async (tx) => {

        const account = await readAccount(
          adminDb,
          tx,
          uid,
          "hirer",
          authTime
        );

        if (account.role !== "tenant") {
          throw new ApiError(
            403,
            "Tenant access is required."
          );
        }

        const [
          requestSnapshot,
          householdSnapshot,
          expenseSnapshot,
        ] = await Promise.all([
          tx.get(requestRef),
          tx.get(householdRef),
          tx.get(expenseRef),
        ]);

        const hiring =
          requestSnapshot.data();

        const household =
          householdSnapshot.data();

        if (
          !hiring ||
          hiring.hirerId !== uid
        ) {
          throw new ApiError(
            403,
            "You cannot record this arrangement."
          );
        }

        if (
          !household ||
          !Array.isArray(household.members) ||
          household.members.length !== 2 ||
          household.members[0] === household.members[1] ||
          !household.members.includes(uid)
        ) {
          throw new ApiError(
            403,
            "You are not a member of this household."
          );
        }

        const now = Date.now();

        const status =
          effectiveStatus(hiring, now);

        if (
          ![
            "active",
            "completed",
            "expired",
          ].includes(status) ||
          !Number.isSafeInteger(hiring.startAt) ||
          hiring.startAt <= 0 ||
          hiring.startAt > now
        ) {
          throw new ApiError(
            409,
            "An accepted service arrangement is required."
          );
        }

        if (
          hiring.householdExpenseRecorded === true ||
          expenseSnapshot.exists
        ) {
          throw new ApiError(
            409,
            "An expense has already been recorded for this arrangement."
          );
        }

        if (
          !isServiceType(hiring.serviceType) ||
          isOfficialUtility(hiring.serviceType)
        ) {
          throw new ApiError(
            409,
            "Invalid service type."
          );
        }

        const definition =
          getServiceDefinition(
            hiring.serviceType
          );

        const category =
          hiring.serviceType === "isp"

            ? "Internet"

            : [
                "plumber",
                "electrician",
                "ac_repair",
                "appliance_repair",
                "carpenter",
                "painter",
                "pest_control",
                "locksmith",
                "gas_technician",
                "water_purifier",
              ].includes(hiring.serviceType)

            ? "Maintenance"

            : "Other";

        // Reuse the existing household expense schema.

        tx.create(expenseRef, {

          title: `${definition.label} service`,

          category,

          amountPaisa,

          date,

          month: date.slice(0, 7),

          recordedBy: uid,

          status: expenseStatus,

          createdAt:
            FieldValue.serverTimestamp(),
        });

        // Prevent duplicate linked expenses.
        // Household details remain private.

        tx.update(requestRef, {

          householdExpenseRecorded: true,

          householdExpenseRecordedAt: now,
        });
      });

      return reply({
        message:
          "Service expense recorded. No payment was processed.",
      }, 201);
    }

    // ====================================
    // MANAGE AN EXISTING REQUEST
    // ====================================

    const action = body.action;

    if (
      action !== "accept" &&
      action !== "reject" &&
      action !== "withdraw" &&
      action !== "cancel" &&
      action !== "complete"
    ) {
      throw new ApiError(400, "Unknown service action.");
    }

    onlyKeys(body, [
      "action",
      "requestId",
      "consent",
    ]);

    if (body.consent !== true) {
      throw new ApiError(
        400,
        "Action confirmation is required."
      );
    }

    const requestId =
      validRequestId(body.requestId);

    const ref = collection.doc(requestId);

    await adminDb.runTransaction(async (tx) => {

      const snapshot = await tx.get(ref);
      const hiring = snapshot.data();

      if (!hiring) {
        throw new ApiError(
          404,
          "Service request not found."
        );
      }

      const isHirer =
        hiring.hirerId === uid &&
        canHireServices(profile.role);

      const isProvider =
        hiring.providerId === uid &&
        canPublishServices(profile.role);

      if (!isHirer && !isProvider) {
        throw new ApiError(
          403,
          "You cannot manage this arrangement."
        );
      }

      await readAccount(
        adminDb,
        tx,
        uid,
        isHirer ? "hirer" : "provider",
        authTime
      );

      const now = Date.now();

      const status =
        effectiveStatus(hiring, now);

      const mode =
        arrangementMode(hiring);

      // ==================================
      // ACCEPT REQUEST
      // ==================================

      if (action === "accept") {

        if (!isProvider) {
          throw new ApiError(
            403,
            "Only the requested provider can accept."
          );
        }

        if (status !== "pending") {
          throw new ApiError(
            409,
            "This request is no longer pending."
          );
        }

        const hirerId =
          validUid(hiring.hirerId);

        await readAccount(
          adminDb,
          tx,
          hirerId,
          "hirer"
        );

        if (
          !validInteger(
            hiring.listingUpdatedAt,
            1,
            Number.MAX_SAFE_INTEGER
          )
        ) {
          throw new ApiError(
            409,
            "Invalid original listing reference."
          );
        }

        const terms = await readEligibleService(
          adminDb,
          tx,
          uid,
          hiring.listingUpdatedAt
        );

        if (
          terms.serviceType !== hiring.serviceType ||
          terms.serviceMode !== mode ||
          (
            hiring.schemaVersion === 2 &&
            terms.verificationRevision !==
              hiring.verificationRevision
          )
        ) {
          throw new ApiError(
            409,
            "Service identity or terms have changed."
          );
        }

        const pair = await tx.get(
          adminDb
            .collection(PAIRS)
            .doc(pairId(hirerId, uid))
        );

        if (
          pair.data()?.currentRequestId !== requestId
        ) {
          throw new ApiError(
            409,
            "This request is no longer current."
          );
        }

        const acceptedAt = Date.now();

        if (
          effectiveStatus(hiring, acceptedAt) !== "pending"
        ) {
          throw new ApiError(409, "This request has expired.");
        }

        if (mode === "monthly_hire" || mode === "subscription") {
          const agreed = hiring.priceAmount ?? hiring.monthlyCharge;
          if (!Number.isSafeInteger(agreed) || agreed <= 0 || agreed !== terms.priceAmount) {
            throw new ApiError(409, "Service price changed. Request the service again.");
          }
          tx.create(ref.collection("billingTerms").doc("accepted"), {
            schemaVersion: 1, purpose: "service", sourceId: requestId,
            payerUid: hirerId, recipientUid: uid, serviceType: hiring.serviceType,
            currency: "BDT", amountPaisa: agreed * 100, startAtMs: acceptedAt,
            endAtMs: nextMonthBoundary(acceptedAt),
          });
        }

        tx.update(ref, {
          status: "active",

          startAt: acceptedAt,

          endAt:
            mode === "service_request"
              ? null
              : nextMonthBoundary(acceptedAt),

          acceptedAt,

          updatedAt: acceptedAt,
        });

        return;
      }

      // ==================================
      // REJECT REQUEST
      // ==================================

      if (action === "reject") {

        if (!isProvider || status !== "pending") {
          throw new ApiError(
            409,
            "This request cannot be rejected."
          );
        }

        tx.update(ref, {
          status: "rejected",
          rejectedAt: now,
          updatedAt: now,
        });

        return;
      }

      // ==================================
      // WITHDRAW REQUEST
      // ==================================

      if (action === "withdraw") {

        if (!isHirer || status !== "pending") {
          throw new ApiError(
            409,
            "This request cannot be withdrawn."
          );
        }

        tx.update(ref, {
          status: "withdrawn",
          withdrawnAt: now,
          updatedAt: now,
        });

        return;
      }

      // ==================================
      // COMPLETE ON-DEMAND SERVICE
      // ==================================

      if (action === "complete") {

        if (
          !isHirer ||
          mode !== "service_request" ||
          status !== "active"
        ) {
          throw new ApiError(
            409,
            "Only the customer can confirm completion of an active on-demand service."
          );
        }

        await closeServiceConversation(
          adminDb,
          tx,
          requestId,
          hiring
        );

        tx.update(ref, {
          status: "completed",
          completedAt: now,
          updatedAt: now,
        });

        return;
      }

      // ==================================
      // CANCEL ACTIVE ARRANGEMENT
      // ==================================

      if (action === "cancel") {

        if (status !== "active") {
          throw new ApiError(
            409,
            "This arrangement is not active."
          );
        }

        await closeServiceConversation(
          adminDb,
          tx,
          requestId,
          hiring
        );

        tx.update(ref, {
          status: "cancelled",

          cancelledAt: now,

          cancelledBy:
            isProvider
              ? "provider"
              : "hirer",

          updatedAt: now,
        });
      }
    });

    const messages = {
      accept:
        "Service arrangement activated.",

      reject:
        "Service request declined.",

      withdraw:
        "Service request withdrawn.",

      cancel:
        "Service arrangement cancelled in RentShare BD.",

      complete:
        "Service completion confirmed.",
    };

    return reply({
      message: messages[action],
    });

  } catch (error) {
    return handleError(error);
  }
}
