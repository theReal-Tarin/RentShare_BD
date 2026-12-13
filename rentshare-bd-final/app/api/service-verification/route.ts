
import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { sessionRestricted } from "../../lib/secureRequest";

import { randomUUID } from "node:crypto";

import {
  getAdminServices,
  isAccountRestricted,
} from "../../lib/firebaseAdmin";

import {
  canPublishServices,
} from "../../lib/roles";

import {
  getVerificationSubject,
  matchesVerificationSubject,
  getVerificationStatus,
  getServiceVerificationPolicy,
  type VerificationKind,
} from "../../lib/serviceVerification";

import {
  DOCUMENT_REVIEW_PERIOD,
  documentEncryptionConfigured,
  prepareVerificationDocument,
  encryptVerificationDocument,
  type VerificationDocumentField,
  type EncryptedVerificationDocument,
} from "../../lib/serviceVerificationDocuments";

// ========================================
// CONFIGURATION
// ========================================

const MAX_REQUEST_BYTES = 4_400_000;

const DAILY_USER_LIMIT = 4;

const DAILY_GLOBAL_LIMIT = 20;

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
    "Service verification request failed",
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
        "Unable to complete verification request.",
    },
    500
  );
}

// ========================================
// AUTHENTICATION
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

  if (
    process.env.HOME_SERVICES_ENABLED !==
      "true" ||

    process.env.SERVICE_VERIFICATION_ENABLED !==
      "true"
  ) {
    throw new ApiError(
      403,
      "Service verification is not enabled."
    );
  }

  const profile = await services.adminDb
    .collection("users")
    .doc(token.uid)
    .get();

  if (
    !profile.exists ||
    !canPublishServices(profile.data()?.role)
  ) {
    throw new ApiError(
      403,
      "Service Provider access required."
    );
  }

  return {
    ...services,
    uid: token.uid,
    authTime: token.auth_time,
  };
}

// ========================================
// PILOT ACCESS
// ========================================

function canSubmitDocuments(
  uid: string
): boolean {

  const allowed = (
    process.env.SERVICE_VERIFICATION_ALLOWED_UIDS ??
    ""
  )
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  return (
    allowed.includes(uid) &&
    documentEncryptionConfigured()
  );
}

// ========================================
// BOUNDED MULTIPART REQUEST
// ========================================

async function readForm(
  request: Request
): Promise<FormData> {

  const contentType =
    request.headers.get("content-type") ?? "";

  if (
    !/^multipart\/form-data(?:;|$)/i.test(
      contentType
    )
  ) {
    throw new ApiError(
      415,
      "Use multipart form data."
    );
  }

  const declaredLength = Number(
    request.headers.get("content-length")
  );

  if (
    declaredLength > MAX_REQUEST_BYTES
  ) {
    throw new ApiError(
      413,
      "Request is too large."
    );
  }

  const reader = request.body?.getReader();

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

    if (total > MAX_REQUEST_BYTES) {
      await reader.cancel().catch(() => {});

      throw new ApiError(
        413,
        "Request is too large."
      );
    }

    chunks.push(result.value);
  }

  const bytes =
    new Uint8Array(total);

  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return await new Response(bytes, {
      headers: {
        "Content-Type": contentType,
      },
    }).formData();
  } catch {
    throw new ApiError(
      400,
      "Invalid document submission."
    );
  }
}

// ========================================
// VALIDATE REQUEST FIELDS
// ========================================

function validateFormFields(
  form: FormData,
  allowed: string[]
) {
  for (const key of form.keys()) {
    if (
      !allowed.includes(key) ||
      form.getAll(key).length !== 1
    ) {
      throw new ApiError(
        400,
        "Unexpected or duplicate request field."
      );
    }
  }
}

function readKind(
  value: FormDataEntryValue | null
): VerificationKind {

  if (
    value === "business" ||
    value === "credential"
  ) {
    return value;
  }

  throw new ApiError(
    400,
    "Invalid verification type."
  );
}

// ========================================
// DAILY SUBMISSION QUOTA
// ========================================

type AdminDatabase =
  ReturnType<
    typeof getAdminServices
  >["adminDb"];

async function reserveSubmission(
  db: AdminDatabase,
  uid: string,
  authTime: number
) {
  const day = new Date()
    .toISOString()
    .slice(0, 10);

  const usage =
    db.collection("serviceVerificationUsage");

  const userRef =
    usage.doc(`user_${day}_${uid}`);

  const globalRef =
    usage.doc(`global_${day}`);

  await db.runTransaction(async (tx) => {
    const [user, global, profile, restriction] =
      await Promise.all([
        tx.get(userRef),
        tx.get(globalRef),
        tx.get(db.collection("users").doc(uid)),
        tx.get(db.collection("accountRestrictions").doc(uid)),
      ]);

    if (
      !canPublishServices(profile.data()?.role) ||
      sessionRestricted(restriction.data(), authTime)
    ) {
      throw new ApiError(
        403,
        "Your session is not eligible."
      );
    }

    const userCount = user.data()?.count ?? 0;
    const globalCount = global.data()?.count ?? 0;

    if (
      !Number.isSafeInteger(userCount) ||
      userCount < 0 ||
      !Number.isSafeInteger(globalCount) ||
      globalCount < 0
    ) {
      throw new ApiError(
        503,
        "Submission quota unavailable."
      );
    }

    if (
      userCount >= DAILY_USER_LIMIT ||
      globalCount >= DAILY_GLOBAL_LIMIT
    ) {
      throw new ApiError(
        429,
        "Daily submission limit reached."
      );
    }

    tx.set(userRef, {
      count: userCount + 1,
      day,
    });

    tx.set(globalRef, {
      count: globalCount + 1,
      day,
    });
  });
}

// ========================================
// EFFECTIVE PENDING EXPIRATION
// ========================================

function effectiveReview(
  data: FirebaseFirestore.DocumentData | undefined,
  now: number
) {
  if (
    data?.status === "pending" &&
    (
      !Number.isSafeInteger(data.reviewDeadlineMs) ||
      data.reviewDeadlineMs <= now
    )
  ) {
    return {
      ...data,
      status: "expired",
    };
  }

  return data;
}

// ========================================
// OWNER RESPONSE
// ========================================

function ownerReview(
  review: FirebaseFirestore.DocumentData | undefined
) {
  if (!review) {
    return null;
  }

  return {
    requestId: review.requestId ?? null,
    submittedAtMs: review.submittedAtMs ?? null,
    reviewDeadlineMs: review.reviewDeadlineMs ?? null,
    reviewedAtMs: review.reviewedAtMs ?? null,
    expiresAtMs: review.expiresAtMs ?? null,
  };
}

// ========================================
// GET: OWN VERIFICATION STATUS
// ========================================

export async function GET(
  request: Request
) {
  try {
    const {
      adminDb,
      uid,
    } = await authenticate(request);

    const [
      listingSnapshot,
      businessSnapshot,
      credentialSnapshot,
    ] = await Promise.all([

      adminDb
        .collection("serviceProviders")
        .doc(uid)
        .get(),

      adminDb
        .collection("businessVerifications")
        .doc(uid)
        .get(),

      adminDb
        .collection("serviceCredentialVerifications")
        .doc(uid)
        .get(),

    ]);

    const listing =
      listingSnapshot.data();

    const now = Date.now();

    const subject =
      getVerificationSubject(uid, listing);

    const business = effectiveReview(
      businessSnapshot.data(),
      now
    );

    const credential = effectiveReview(
      credentialSnapshot.data(),
      now
    );

    const policy =
      getServiceVerificationPolicy(
        uid,
        listing,
        business,
        credential,
        now
      );

    return reply({
      subject,
      policy,

      canSubmit:
        subject !== null &&
        listing?.moderationBlocked !== true &&
        canSubmitDocuments(uid),

      business: ownerReview(business),

      credential: ownerReview(credential),
    });

  } catch (error) {
    return handleError(error);
  }
}

// ========================================
// POST: SUBMIT OR WITHDRAW APPLICATION
// ========================================

export async function POST(
  request: Request
) {
  try {
    const {
      adminDb,
      uid,
      authTime,
    } = await authenticate(request);

    const restrictionRef =
      adminDb.collection("accountRestrictions").doc(uid);

    const form = await readForm(request);

    const action = form.get("action");

    const reviewKind =
      readKind(form.get("reviewKind"));

    const collections =
      COLLECTIONS[reviewKind];

    const listingRef = adminDb
      .collection("serviceProviders")
      .doc(uid);

    const reviewRef = adminDb
      .collection(collections.reviews)
      .doc(uid);

    const documentRef = adminDb
      .collection(collections.documents)
      .doc(uid);

    // ====================================
    // WITHDRAW APPLICATION
    // ====================================

    if (action === "withdraw") {
      validateFormFields(form, [
        "action",
        "reviewKind",
        "requestId",
      ]);

      const requestId =
        form.get("requestId");

      if (typeof requestId !== "string") {
        throw new ApiError(
          400,
          "Invalid application reference."
        );
      }

      await adminDb.runTransaction(
        async (tx) => {
          const [snapshot, restriction] =
            await Promise.all([
              tx.get(reviewRef),
              tx.get(restrictionRef),
            ]);

          if (
            sessionRestricted(
              restriction.data(),
              authTime
            )
          ) {
            throw new ApiError(
              403,
              "Your session is restricted."
            );
          }

          const current =
            snapshot.data();

          if (
            !current ||
            current.uid !== uid ||
            current.reviewKind !== reviewKind ||
            current.requestId !== requestId
          ) {
            throw new ApiError(
              404,
              "Application not found."
            );
          }

          if (current.status !== "pending") {
            throw new ApiError(
              409,
              "Only pending applications can be withdrawn."
            );
          }

          tx.update(reviewRef, {
            status: "withdrawn",
            withdrawnAtMs: Date.now(),
          });

          tx.delete(documentRef);
        }
      );

      return reply({
        message:
          "Application withdrawn and stored document record removed.",
      });
    }

    // ====================================
    // SUBMIT APPLICATION
    // ====================================

    if (action !== "submit") {
      throw new ApiError(
        400,
        "Unknown verification action."
      );
    }

    if (!canSubmitDocuments(uid)) {
      throw new ApiError(
        403,
        "Document submissions are not enabled for this account."
      );
    }

    const fields: VerificationDocumentField[] =
      reviewKind === "business"
        ? ["registration", "authorization"]
        : ["credential"];

    validateFormFields(form, [
      "action",
      "reviewKind",
      "verificationRevision",
      "consent",
      ...fields,
    ]);

    if (form.get("consent") !== "true") {
      throw new ApiError(
        400,
        "Document-review consent is required."
      );
    }

    const initialSnapshot =
      await listingRef.get();

    const initialListing =
      initialSnapshot.data();

    const subject =
      getVerificationSubject(
        uid,
        initialListing
      );

    if (
      !subject ||
      initialListing?.moderationBlocked === true
    ) {
      throw new ApiError(
        409,
        "Save an eligible service listing first."
      );
    }

    if (
      form.get("verificationRevision") !==
      subject.verificationRevision
    ) {
      throw new ApiError(
        409,
        "Your listing has changed. Refresh and try again."
      );
    }

    const policy =
      getServiceVerificationPolicy(
        uid,
        initialListing,
        null,
        null,
        Date.now()
      );

    const required =
      reviewKind === "business"
        ? policy.businessReviewRequired
        : policy.credentialReviewRequired;

    if (!required) {
      throw new ApiError(
        400,
        "This review is not required for your current service."
      );
    }

    // Check the required files before
    // reserving image-processing quota.

    const files: File[] = [];

    for (const field of fields) {
      const file = form.get(field);

      if (!(file instanceof File)) {
        throw new ApiError(
          400,
          `Missing required document: ${field}.`
        );
      }

      files.push(file);
    }

    await reserveSubmission(
      adminDb,
      uid,
      authTime
    );

    const requestId = randomUUID();

    const documents: Record<
      string,
      EncryptedVerificationDocument
    > = {};

    let previousImage: Buffer | null = null;

    // Process sequentially to limit memory usage.

    for (
      let index = 0;
      index < fields.length;
      index++
    ) {
      let image: Buffer;

      try {
        image =
          await prepareVerificationDocument(
            files[index]
          );
      } catch {
        throw new ApiError(
          400,
          "Invalid document. Use a readable JPG, PNG or WebP image within the allowed size."
        );
      }

      if (previousImage?.equals(image)) {
        throw new ApiError(
          400,
          "Submit separate supporting documents."
        );
      }

      const field = fields[index];

      documents[field] =
        encryptVerificationDocument(
          image,
          {
            uid,
            reviewKind,
            requestId,
            verificationRevision:
              subject.verificationRevision,
            field,
          }
        );

      previousImage = image;
    }

    // ====================================
    // ATOMIC APPLICATION STORAGE
    // ====================================

    await adminDb.runTransaction(
      async (tx) => {

        const [
          currentListing,
          currentReview,
          currentProfile,
          currentRestriction,
        ] = await Promise.all([

          tx.get(listingRef),

          tx.get(reviewRef),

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

        ]);

        if (
          !canPublishServices(
            currentProfile.data()?.role
          ) ||

          sessionRestricted(
            currentRestriction.data(),
            authTime
          )
        ) {
          throw new ApiError(
            403,
            "Your account is not eligible."
          );
        }

        const listing =
          currentListing.data();

        const latestSubject =
          getVerificationSubject(
            uid,
            listing
          );

        if (
          !latestSubject ||

          listing?.moderationBlocked === true ||

          !matchesVerificationSubject(
            latestSubject,
            subject
          )
        ) {
          throw new ApiError(
            409,
            "Your listing changed during submission."
          );
        }

        const now = Date.now();

        const previous = effectiveReview(
          currentReview.data(),
          now
        );

        const previousStatus =
          getVerificationStatus(
            latestSubject,
            previous,
            reviewKind,
            now
          );

        if (previousStatus === "pending") {
          throw new ApiError(
            409,
            "An application is already pending."
          );
        }

        if (previousStatus === "approved") {
          throw new ApiError(
            409,
            "Your current review is already approved."
          );
        }

        // A new verification application must not
        // retain an old publication authorization.

        if (listing?.available === true) {
          tx.update(listingRef, {
            available: false,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        tx.set(reviewRef, {
          uid,
          requestId,
          reviewKind,

          subject: latestSubject,

          status: "pending",

          consentAtMs: now,
          submittedAtMs: now,

          reviewDeadlineMs:
            now + DOCUMENT_REVIEW_PERIOD,

          reviewedAtMs: null,
          expiresAtMs: null,
        });

        tx.set(documentRef, {
          uid,
          requestId,
          reviewKind,

          verificationRevision:
            latestSubject.verificationRevision,

          createdAtMs: now,

          reviewDeadlineMs:
            now + DOCUMENT_REVIEW_PERIOD,

          documents,
        });
      }
    );

    return reply(
      {
        message:
          "Verification application submitted.",

        requestId,
        status: "pending",
      },
      201
    );

  } catch (error) {
    return handleError(error);
  }
}
