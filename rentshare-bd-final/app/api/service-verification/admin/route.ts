
import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";

import {
  randomUUID,
  createHash,
} from "node:crypto";

import {
  getAdminServices,
  isAccountRestricted,
} from "../../../lib/firebaseAdmin";

import {
  canPublishServices,
} from "../../../lib/roles";

import {
  getVerificationSubject,
  matchesVerificationSubject,
  type VerificationKind,
} from "../../../lib/serviceVerification";

import {
  decryptVerificationDocument,
  documentEncryptionConfigured,
  type VerificationDocumentField,
} from "../../../lib/serviceVerificationDocuments";

// ========================================
// CONFIGURATION
// ========================================

const DAY = 24 * 60 * 60 * 1000;

const VIEW_TOKEN_LIFETIME =
  10 * 60 * 1000;

const COLLECTIONS = {
  business: {
    reviews: "businessVerifications",
    documents: "businessVerificationDocuments",
  },

  credential: {
    reviews: "serviceCredentialVerifications",
    documents: "serviceCredentialDocuments",
  },
} as const;

const KINDS: VerificationKind[] = [
  "business",
  "credential",
];

class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

function reply(
  data: unknown,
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

  console.error(
    "Verification administration failed",
    {
      name:
        error instanceof Error
          ? error.name
          : "UnknownError",
    }
  );

  return reply(
    {
      error:
        "Unable to complete administrator request.",
    },
    500
  );
}

// ========================================
// ADMINISTRATOR AUTHENTICATION
// ========================================

async function authenticate(
  request: Request
) {
  const header =
    request.headers.get("authorization");

  if (!header?.startsWith("Bearer ")) {
    throw new ApiError(
      401,
      "Please sign in."
    );
  }

  const services = getAdminServices();

  const token = await services.adminAuth
    .verifyIdToken(header.slice(7), true)
    .catch(() => {
      throw new ApiError(
        401,
        "Invalid session."
      );
    });

  if (token.email_verified !== true) {
    throw new ApiError(
      403,
      "Verify your email first."
    );
  }

  const administrators = (
    process.env.ADMIN_ALLOWED_UIDS ?? ""
  )
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  if (!administrators.includes(token.uid)) {
    throw new ApiError(
      403,
      "Administrator access required."
    );
  }

  if (
    await isAccountRestricted(
      token.uid,
      token.auth_time
    )
  ) {
    throw new ApiError(
      403,
      "Your account is restricted."
    );
  }

  return {
    ...services,
    adminUid: token.uid,
    authTime: token.auth_time,
  };
}


function assertReviewAdminSession(
  restriction: FirebaseFirestore.DocumentData | undefined,
  authTime: number
) {

  if (!restriction) return;

  if (
    restriction.disabled !== false ||
    !Number.isSafeInteger(restriction.minAuthTime) ||
    authTime <= restriction.minAuthTime
  ) {
    throw new ApiError(
      403,
      "Administrator session restricted. Sign in again."
    );
  }
}

function reviewEnabled() {
  return (
    process.env.HOME_SERVICES_ENABLED === "true" &&
    process.env.SERVICE_VERIFICATION_ENABLED === "true" &&
    documentEncryptionConfigured()
  );
}

function readKind(
  value: unknown
): VerificationKind {

  if (
    value === "business" ||
    value === "credential"
  ) {
    return value;
  }

  throw new ApiError(
    400,
    "Invalid review type."
  );
}

function validUid(
  value: unknown
): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value)
  );
}

function validRequestId(
  value: unknown
): value is string {
  return (
    typeof value === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)
  );
}

function hashToken(
  value: string
) {
  return createHash("sha256")
    .update(value)
    .digest("hex");
}

// ========================================
// BOUNDED JSON INPUT
// ========================================

async function readBody(
  request: Request
): Promise<Record<string, unknown>> {

  const reader =
    request.body?.getReader();

  if (!reader) {
    throw new ApiError(
      400,
      "Missing request body."
    );
  }

  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const result = await reader.read();

    if (result.done) {
      break;
    }

    total += result.value.byteLength;

    if (total > 8192) {
      await reader.cancel().catch(() => {});

      throw new ApiError(
        413,
        "Request is too large."
      );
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
    throw new ApiError(
      400,
      "Invalid request."
    );
  }
}

function allowedFields(
  body: Record<string, unknown>,
  keys: string[]
) {
  if (
    Object.keys(body).some(
      (key) => !keys.includes(key)
    )
  ) {
    throw new ApiError(
      400,
      "Unexpected request field."
    );
  }
}

// ========================================
// GET: ADMIN REVIEW QUEUE
// ========================================

export async function GET(
  request: Request
) {
  try {
    const {
      adminDb,
      adminUid,
    } = await authenticate(request);

    const status =
      new URL(request.url)
        .searchParams.get("status") ??
      "pending";

    if (
      status !== "pending" &&
      status !== "approved"
    ) {
      throw new ApiError(
        400,
        "Invalid review filter."
      );
    }

    const groups = await Promise.all(
      KINDS.map(async (reviewKind) => {

        const snapshot = await adminDb
          .collection(
            COLLECTIONS[reviewKind].reviews
          )
          .where("status", "==", status)
          .limit(25)
          .get();

        return snapshot.docs.map((item) => {
          const data = item.data();

          return {
            uid: item.id,
            requestId: data.requestId,
            reviewKind,
            status: data.status,
            subject: data.subject ?? null,
            submittedAtMs:
              data.submittedAtMs ?? null,
            reviewDeadlineMs:
              data.reviewDeadlineMs ?? null,
            expiresAtMs:
              data.expiresAtMs ?? null,
            selfReview:
              item.id === adminUid,
          };
        });
      })
    );

    return reply({
      enabled: reviewEnabled(),

      reviews: groups.flat().sort(
        (a, b) =>
          (b.submittedAtMs ?? 0) -
          (a.submittedAtMs ?? 0)
      ),
    });

  } catch (error) {
    return handleError(error);
  }
}

// ========================================
// POST: ADMIN REVIEW ACTIONS
// ========================================

export async function POST(
  request: Request
) {
  try {
    const {
      adminDb,
      adminAuth,
      adminUid,
      authTime,
    } = await authenticate(request);

    const adminRestrictionRef =
      adminDb
        .collection("accountRestrictions")
        .doc(adminUid);

    const body =
      await readBody(request);

    // ====================================
    // REMOVE EXPIRED DOCUMENT RECORDS
    // ====================================

    if (body.action === "cleanup") {
      allowedFields(body, ["action"]);

      let removed = 0;

      for (const kind of KINDS) {

        const collections =
          COLLECTIONS[kind];

        const snapshot = await adminDb
          .collection(collections.documents)
          .where(
            "reviewDeadlineMs",
            "<=",
            Date.now()
          )
          .limit(20)
          .get();

        for (const item of snapshot.docs) {

          const reviewRef = adminDb
            .collection(collections.reviews)
            .doc(item.id);

          const deleted =
            await adminDb.runTransaction(
              async (tx) => {

                const [stored, review] =
                  await Promise.all([
                    tx.get(item.ref),
                    tx.get(reviewRef),
                  ]);

                const document =
                  stored.data();

                const current =
                  review.data();

                const now = Date.now();

                if (
                  !document ||
                  typeof document.reviewDeadlineMs !==
                    "number" ||
                  document.reviewDeadlineMs > now
                ) {
                  return false;
                }

                if (
                  current?.status === "pending" &&
                  current.requestId ===
                    document.requestId
                ) {
                  tx.update(reviewRef, {
                    status: "expired",
                    expiredAtMs: now,
                    viewTokenHash: null,
                    viewedBy: null,
                    viewTokenExpiresAtMs: null,
                  });
                }

                tx.delete(item.ref);

                return true;
              }
            );

          if (deleted) {
            removed++;
          }
        }
      }

      return reply({
        message:
          `${removed} expired document record(s) removed.`,
      });
    }

    // ====================================
    // VALIDATE TARGET
    // ====================================

    const uid = body.uid;
    const requestId = body.requestId;

    const reviewKind =
      readKind(body.reviewKind);

    if (
      !validUid(uid) ||
      !validRequestId(requestId)
    ) {
      throw new ApiError(
        400,
        "Invalid application reference."
      );
    }

    if (uid === adminUid) {
      throw new ApiError(
        403,
        "You cannot review your own application."
      );
    }

    const collections =
      COLLECTIONS[reviewKind];

    const reviewRef = adminDb
      .collection(collections.reviews)
      .doc(uid);

    const documentRef = adminDb
      .collection(collections.documents)
      .doc(uid);

    const listingRef = adminDb
      .collection("serviceProviders")
      .doc(uid);

    // ====================================
    // REVOKE APPROVAL
    // ====================================

    if (body.action === "revoke") {
      allowedFields(body, [
        "action",
        "uid",
        "requestId",
        "reviewKind",
      ]);

      await adminDb.runTransaction(
        async (tx) => {
          const [
            snapshot,
            listingSnapshot,
            adminRestrictionSnapshot,
          ] = await Promise.all([
            tx.get(reviewRef),
            tx.get(listingRef),
            tx.get(adminRestrictionRef),
          ]);

          assertReviewAdminSession(
            adminRestrictionSnapshot.data(),
            authTime
          );

          const review =
            snapshot.data();

          if (
            !review ||
            review.uid !== uid ||
            review.reviewKind !== reviewKind ||
            review.requestId !== requestId ||
            review.status !== "approved"
          ) {
            throw new ApiError(
              409,
              "Approval is no longer current."
            );
          }

          if (
            listingSnapshot.exists &&
            listingSnapshot.data()?.available === true
          ) {

            tx.update(listingRef, {

              available: false,

              updatedAt:
                FieldValue.serverTimestamp(),
            });
          }

          tx.update(reviewRef, {
            status: "revoked",
            revokedAtMs: Date.now(),
            revokedBy: adminUid,
            viewTokenHash: null,
            viewedBy: null,
            viewTokenExpiresAtMs: null,
          });
        }
      );

      return reply({
        message:
          "Approval revoked. The service listing is unpublished.",
      });
    }

    // ====================================
    // VIEW OR DECIDE
    // ====================================

    if (
      body.action !== "view" &&
      body.action !== "decide"
    ) {
      throw new ApiError(
        400,
        "Unknown administrator action."
      );
    }

    if (!reviewEnabled()) {
      throw new ApiError(
        403,
        "Document review is disabled."
      );
    }

    if (body.action === "view") {
      allowedFields(body, [
        "action",
        "uid",
        "requestId",
        "reviewKind",
      ]);
    } else {
      allowedFields(body, [
        "action",
        "uid",
        "requestId",
        "reviewKind",
        "decision",
        "viewToken",
        "confirmReviewed",
        "validityDays",
      ]);

      if (
        body.decision !== "approved" &&
        body.decision !== "rejected"
      ) {
        throw new ApiError(
          400,
          "Invalid review decision."
        );
      }

      if (
        body.confirmReviewed !== true ||
        !validRequestId(body.viewToken)
      ) {
        throw new ApiError(
          400,
          "Document review confirmation is required."
        );
      }

      if (
        body.decision === "approved" &&
        (
          typeof body.validityDays !== "number" ||
          !Number.isInteger(body.validityDays) ||
          body.validityDays < 1 ||
          body.validityDays > 90
        )
      ) {
        throw new ApiError(
          400,
          "Approval validity must be between 1 and 90 days."
        );
      }
    }

    const account =
      await adminAuth.getUser(uid);

    if (
      account.disabled ||
      !account.emailVerified
    ) {
      throw new ApiError(
        403,
        "Applicant account is not eligible."
      );
    }

    // ====================================
    // ATOMIC REVIEW VALIDATION
    // ====================================

    const result =
      await adminDb.runTransaction(
        async (tx) => {

          const [
            reviewSnapshot,
            documentSnapshot,
            listingSnapshot,
            profileSnapshot,
            restrictionSnapshot,
            adminRestrictionSnapshot,
          ] = await Promise.all([

            tx.get(reviewRef),

            tx.get(documentRef),

            tx.get(listingRef),

            tx.get(
              adminDb
                .collection("users")
                .doc(uid)
            ),

            tx.get(
              adminDb
                .collection("accountRestrictions")
                .doc(uid)
            ),

            tx.get(adminRestrictionRef),

          ]);

          assertReviewAdminSession(
            adminRestrictionSnapshot.data(),
            authTime
          );

          const review =
            reviewSnapshot.data();

          const document =
            documentSnapshot.data();

          const listing =
            listingSnapshot.data();

          const subject =
            getVerificationSubject(
              uid,
              listing
            );

          const now = Date.now();

          if (
            !canPublishServices(
              profileSnapshot.data()?.role
            ) ||
            restrictionSnapshot.data()?.disabled ===
              true ||
            listing?.moderationBlocked === true
          ) {
            throw new ApiError(
              403,
              "Applicant is restricted."
            );
          }

          if (
            !review ||
            review.uid !== uid ||
            review.reviewKind !== reviewKind ||
            review.requestId !== requestId ||
            review.status !== "pending"
          ) {
            throw new ApiError(
              409,
              "Application is no longer pending."
            );
          }

          if (
            !subject ||
            !matchesVerificationSubject(
              subject,
              review.subject
            )
          ) {
            throw new ApiError(
              409,
              "The provider identity has changed."
            );
          }

          if (
            !Number.isSafeInteger(
              review.reviewDeadlineMs
            ) ||
            review.reviewDeadlineMs <= now
          ) {
            throw new ApiError(
              409,
              "Application has expired."
            );
          }

          if (
            !document ||
            document.uid !== uid ||
            document.requestId !== requestId ||
            document.reviewKind !== reviewKind ||
            document.verificationRevision !==
              subject.verificationRevision
          ) {
            throw new ApiError(
              409,
              "Matching documents are unavailable."
            );
          }

          // ==============================
          // VIEW DOCUMENTS
          // ==============================

          if (body.action === "view") {

            const fields:
              VerificationDocumentField[] =

              reviewKind === "business"
                ? ["registration", "authorization"]
                : ["credential"];

            const images = fields.map(
              (field) => {

                const image =
                  decryptVerificationDocument(
                    document.documents[field],
                    {
                      uid,
                      reviewKind,
                      requestId,

                      verificationRevision:
                        subject.verificationRevision,

                      field,
                    }
                  );

                return {
                  field,

                  dataUrl:
                    "data:image/jpeg;base64," +
                    image.toString("base64"),
                };
              }
            );

            const viewToken =
              randomUUID();

            tx.update(reviewRef, {

              viewedBy: adminUid,

              viewedAtMs: now,

              viewTokenHash:
                hashToken(viewToken),

              viewTokenExpiresAtMs:
                now + VIEW_TOKEN_LIFETIME,

            });

            return {
              images,
              viewToken,

              message:
                "Documents available for private review.",
            };
          }

          // ==============================
          // VALIDATE REVIEW SESSION
          // ==============================

          if (
            review.viewedBy !== adminUid ||
            review.viewTokenHash !==
              hashToken(body.viewToken as string) ||
            !Number.isSafeInteger(
              review.viewTokenExpiresAtMs
            ) ||
            review.viewTokenExpiresAtMs <= now
          ) {
            throw new ApiError(
              409,
              "Review session expired. Open the documents again."
            );
          }

          const approved =
            body.decision === "approved";

          // A review decision never publishes
          // a service listing automatically.

          if (
            listingSnapshot.exists &&
            listing?.available === true
          ) {

            tx.update(listingRef, {

              available: false,

              updatedAt:
                FieldValue.serverTimestamp(),
            });
          }

          tx.update(reviewRef, {

            status:
              approved
                ? "approved"
                : "rejected",

            reviewedBy: adminUid,

            reviewedAtMs: now,

            expiresAtMs:
              approved
                ? now +
                  (body.validityDays as number) * DAY
                : null,

            viewTokenHash: null,

            viewedBy: null,

            viewTokenExpiresAtMs: null,

          });

          // Documents are no longer needed
          // after a final review decision.

          tx.delete(documentRef);

          return {
            message:
              approved

                ? "Application approved. Stored document record removed. The provider must republish the listing."

                : "Application rejected. Stored document record removed. The listing is unpublished.",
          };
        }
      );

    return reply(result);

  } catch (error) {
    return handleError(error);
  }
}
