
import { NextResponse } from "next/server";
import { readSecureJson, readSecureForm, RequestInputError, sessionRestricted } from "../../lib/secureRequest";
import { FieldValue } from "firebase-admin/firestore";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import sharp from "sharp";
import { createHash } from "node:crypto";

import {
  getAdminServices,
  isAccountRestricted,
} from "../../lib/firebaseAdmin";


// ========================================
// CONFIGURATION
// ========================================

const METHOD = "nid-document";

const MAX_INPUT = 1536 * 1024;
const MAX_OUTPUT = 400 * 1024;

const REVIEW_WINDOW =
  7 * 24 * 60 * 60 * 1000;

const COOLDOWN =
  24 * 60 * 60 * 1000;

const HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
};

class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

type EncryptedImage = {
  ciphertext: Buffer;
  iv: Buffer;
  tag: Buffer;
};

function reply(data: object, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: HEADERS,
  });
}

function envList(value?: string) {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function uploadAllowed(uid: string) {
  return (
    process.env.IDENTITY_DOCUMENTS_ENABLED === "true" &&
    envList(
      process.env.IDENTITY_UPLOAD_ALLOWED_UIDS
    ).includes(uid)
  );
}

function validUID(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    !value.includes("/") &&
    value !== "." &&
    value !== ".."
  );
}

function encryptionKey() {
  const key =
    process.env.IDENTITY_DOCUMENT_KEY ?? "";

  if (!/^[a-fA-F0-9]{64}$/.test(key)) {
    throw new ApiError(
      503,
      "Identity document storage is not configured."
    );
  }

  return Buffer.from(key, "hex");
}

// ========================================
// AUTHENTICATION
// ========================================

async function authenticate(request: Request) {
  const header =
    request.headers.get("authorization");

  if (!header?.startsWith("Bearer ")) {
    throw new ApiError(
      401,
      "Please sign in first."
    );
  }

  const services = getAdminServices();

  const token = await services.adminAuth
    .verifyIdToken(header.slice(7), true)
    .catch(() => {
      throw new ApiError(
        401,
        "Invalid session. Please sign in again."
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

  const profile = await services.adminDb
    .collection("users")
    .doc(token.uid)
    .get();

  if (!profile.exists) {
    throw new ApiError(
      403,
      "Complete your profile first."
    );
  }

  return {
    ...services,
    uid: token.uid,
    authTime: token.auth_time,
    profile: profile.data()!,
    isAdmin: envList(
      process.env.ADMIN_ALLOWED_UIDS
    ).includes(token.uid),
  };
}

// ========================================
// IMAGE VALIDATION
// ========================================

async function prepareImage(
  file: FormDataEntryValue | null
) {
  if (!(file instanceof File)) {
    throw new ApiError(
      400,
      "Both NID images are required."
    );
  }

  if (
    file.size === 0 ||
    file.size > MAX_INPUT
  ) {
    throw new ApiError(
      400,
      "Each image must be at most 1.5 MiB."
    );
  }

  const allowed = [
    "image/jpeg",
    "image/png",
    "image/webp",
  ];

  if (!allowed.includes(file.type)) {
    throw new ApiError(
      400,
      "Only JPG, PNG and WebP images are allowed."
    );
  }

  const input = Buffer.from(
    await file.arrayBuffer()
  );

  try {
    const metadata = await sharp(input, {
      limitInputPixels: 20000000,
      failOn: "error",
    }).metadata();

    if (
      !metadata.format ||
      !["jpeg", "png", "webp"].includes(
        metadata.format
      ) ||
      (metadata.pages ?? 1) > 1 ||
      !metadata.width ||
      !metadata.height
    ) {
      throw new ApiError(
        400,
        "Invalid or unsupported image."
      );
    }

    if (
      Math.max(
        metadata.width,
        metadata.height
      ) < 800 ||
      Math.min(
        metadata.width,
        metadata.height
      ) < 450
    ) {
      throw new ApiError(
        400,
        "Image resolution is too low. Please submit a clearer image."
      );
    }

    // Resize, remove metadata and encode
    // as a standard JPEG image.

    for (const quality of [85, 75, 65]) {
      const output = await sharp(input, {
        limitInputPixels: 20000000,
        failOn: "error",
      })
        .rotate()
        .resize({
          width: 1800,
          height: 1800,
          fit: "inside",
          withoutEnlargement: true,
        })
        .flatten({
          background: "#ffffff",
        })
        .jpeg({ quality })
        .toBuffer();

      if (output.length <= MAX_OUTPUT) {
        return output;
      }
    }

    throw new ApiError(
      400,
      "Image could not be compressed sufficiently. Please use a smaller clear image."
    );

  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }

    throw new ApiError(
      400,
      "Unable to process the image. Please select a valid photograph."
    );
  }
}

// ========================================
// AES-256-GCM ENCRYPTION
// ========================================

function encryptImage(
  image: Buffer,
  context: string
): EncryptedImage {
  const iv = randomBytes(12);

  const cipher = createCipheriv(
    "aes-256-gcm",
    encryptionKey(),
    iv,
    { authTagLength: 16 }
  );

  cipher.setAAD(
    Buffer.from(context, "utf8")
  );

  const ciphertext = Buffer.concat([
    cipher.update(image),
    cipher.final(),
  ]);

  return {
    ciphertext,
    iv,
    tag: cipher.getAuthTag(),
  };
}

function decryptImage(
  image: EncryptedImage,
  context: string
) {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(image.iv),
    { authTagLength: 16 }
  );

  decipher.setAAD(
    Buffer.from(context, "utf8")
  );

  decipher.setAuthTag(
    Buffer.from(image.tag)
  );

  return Buffer.concat([
    decipher.update(
      Buffer.from(image.ciphertext)
    ),
    decipher.final(),
  ]);
}

// ========================================
// PUBLIC STATUS
// ========================================

function currentStatus(
  data: FirebaseFirestore.DocumentData | undefined
) {
  // Old request-only approvals are not
  // treated as document-based verification.

  if (!data || data.method !== METHOD) {
    return "unverified";
  }

  if (
    data.status === "pending" &&
    data.expiresAt <= Date.now()
  ) {
    return "expired";
  }

  return data.status;
}

function handleError(error: unknown) {
  if (
    error instanceof ApiError ||
    error instanceof RequestInputError
  ) {
    return reply(
      { error: error.message },
      error.status
    );
  }

  // Never log uploaded images or NID data.

  console.error("Identity API error", {
    name:
      error instanceof Error
        ? error.name
        : "UnknownError",
    code:
      (error as { code?: string })?.code,
  });

  return reply({
    error:
      "Unable to complete identity verification.",
  }, 500);
}

// ========================================
// GET: STATUS OR ADMIN QUEUE
// ========================================

export async function GET(request: Request) {
  try {
    const {
      adminDb,
      uid,
      isAdmin,
    } = await authenticate(request);

    const view = new URL(
      request.url
    ).searchParams.get("view");

    const records =
      adminDb.collection(
        "identityVerifications"
      );

    if (view === "admin") {
      if (!isAdmin) {
        throw new ApiError(
          403,
          "Administrator access required."
        );
      }

      const snapshot = await records
        .where("method", "==", METHOD)
        .limit(50)
        .get();

      const requests = snapshot.docs.map(
        (item) => {
          const data = item.data();

          return {
            uid: item.id,
            fullName: data.fullName,
            status: currentStatus(data),

            submittedAt:
              data.submittedAt?.toMillis() ??
              null,

            updatedAt:
              data.updatedAt?.toMillis() ??
              null,

            expiresAt:
              data.expiresAt ?? null,
          };
        }
      );

      requests.sort(
        (a, b) =>
          (b.updatedAt ?? 0) -
          (a.updatedAt ?? 0)
      );

      return reply({
        allowed: true,
        requests,
      });
    }

    const snapshot =
      await records.doc(uid).get();

    const data = snapshot.data();

    const status =
      currentStatus(data);

    return reply({
      status,
      reviewed: status === "approved",
      isAdmin,
      canSubmit: uploadAllowed(uid),

      expiresAt:
        status === "pending"
          ? data?.expiresAt ?? null
          : null,
    });

  } catch (error) {
    return handleError(error);
  }
}

// ========================================
// POST: UPLOAD AND REVIEW OPERATIONS
// ========================================

export async function POST(request: Request) {
  try {
    const {
      adminDb,
      uid,
      authTime,
      profile,
      isAdmin,
    } = await authenticate(request);

    const restrictionRef =
      adminDb.collection("accountRestrictions").doc(uid);

    const records =
      adminDb.collection(
        "identityVerifications"
      );

    const vault =
      adminDb.collection(
        "identityDocuments"
      );

    const contentType =
      request.headers.get("content-type") ?? "";

    // ====================================
    // SUBMIT FRONT AND BACK IMAGES
    // ====================================

    if (
      contentType.includes(
        "multipart/form-data"
      )
    ) {
      if (!uploadAllowed(uid)) {
        throw new ApiError(
          403,
          "Document uploads are restricted to approved pilot accounts."
        );
      }

      const length = Number(
        request.headers.get("content-length")
      );

      if (
        Number.isFinite(length) &&
        length > 3400000
      ) {
        throw new ApiError(
          413,
          "Upload is too large."
        );
      }

      // Validate configuration before
      // processing sensitive images.

      encryptionKey();

      const recordRef = records.doc(uid);
      const documentRef = vault.doc(uid);

      const existing =
        (await recordRef.get()).data();

      function checkSubmission(
        previous:
          | FirebaseFirestore.DocumentData
          | undefined
      ) {
        const status =
          currentStatus(previous);

        if (
          status === "pending" ||
          status === "approved"
        ) {
          throw new ApiError(
            409,
            "You already have an active or approved verification."
          );
        }

        if (
          previous?.method === METHOD &&
          previous.updatedAt &&
          Date.now() -
            previous.updatedAt.toMillis() <
            COOLDOWN
        ) {
          throw new ApiError(
            429,
            "Please wait 24 hours before resubmitting."
          );
        }
      }

      checkSubmission(existing);

      const form = await readSecureForm(request, 3400000);

      const allowedFields = [
        "front",
        "back",
        "consent",
      ];

      for (const field of form.keys()) {
        if (!allowedFields.includes(field)) {
          throw new ApiError(
            400,
            "Unexpected upload field."
          );
        }
      }

      if (
        form.getAll("consent").length !== 1 ||
        form.get("consent") !== "yes" ||
        form.getAll("front").length !== 1 ||
        form.getAll("back").length !== 1
      ) {
        throw new ApiError(
          400,
          "Both documents and consent are required."
        );
      }

      const front = await prepareImage(
        form.get("front")
      );

      const back = await prepareImage(
        form.get("back")
      );

      if (front.equals(back)) {
        throw new ApiError(
          400,
          "Please upload different front and back images."
        );
      }

      const requestId = randomUUID();

      const encryptedFront = encryptImage(
        front,
        `${uid}:${requestId}:front`
      );

      const encryptedBack = encryptImage(
        back,
        `${uid}:${requestId}:back`
      );

      const expiresAt =
        Date.now() + REVIEW_WINDOW;

      // Save metadata and encrypted images
      // together in one atomic transaction.

      await adminDb.runTransaction(
        async (tx) => {

          const accessSnapshot =
            await tx.get(restrictionRef);

          if (
            sessionRestricted(
              accessSnapshot.data(),
              authTime
            )
          ) {
            throw new ApiError(
              403,
              "Your session is restricted."
            );
          }

          const previous =
            await tx.get(recordRef);

          checkSubmission(previous.data());

          tx.set(recordRef, {
            uid,
            requestId,
            fullName: String(
              profile.fullName ?? ""
            ).slice(0, 80),

            method: METHOD,
            status: "pending",

            consentAt:
              FieldValue.serverTimestamp(),

            submittedAt:
              FieldValue.serverTimestamp(),

            updatedAt:
              FieldValue.serverTimestamp(),

            expiresAt,

            reviewedBy: null,
            reviewedAt: null,
          });

          tx.set(documentRef, {
            uid,
            requestId,
            expiresAt,

            front: encryptedFront,
            back: encryptedBack,

            createdAt:
              FieldValue.serverTimestamp(),
          });
        }
      );

      return reply({
        status: "pending",
        message:
          "Both documents were submitted for private administrator review.",
      });
    }

    // ====================================
    // JSON OPERATIONS
    // ====================================

    const body = await readSecureJson(request, 8000);

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      throw new ApiError(
        400,
        "Invalid request."
      );
    }

    const action = body.action;

    // ====================================
    // USER WITHDRAWS THEIR DOCUMENTS
    // ====================================

    if (action === "withdraw") {
      const recordRef = records.doc(uid);
      const documentRef = vault.doc(uid);

      await adminDb.runTransaction(
        async (tx) => {

          const accessSnapshot =
            await tx.get(restrictionRef);

          if (
            sessionRestricted(
              accessSnapshot.data(),
              authTime
            )
          ) {
            throw new ApiError(
              403,
              "Your session is restricted."
            );
          }

          const snapshot =
            await tx.get(recordRef);

          const data = snapshot.data();

          if (
            data?.method !== METHOD ||
            data?.status !== "pending"
          ) {
            throw new ApiError(
              409,
              "No pending verification to withdraw."
            );
          }

          tx.update(recordRef, {
            status: "withdrawn",

            updatedAt:
              FieldValue.serverTimestamp(),

            expiresAt:
              FieldValue.delete(),

            viewToken:
              FieldValue.delete(),

            viewedBy:
              FieldValue.delete(),
          });

          tx.delete(documentRef);
        }
      );

      return reply({
        status: "withdrawn",
        message:
          "Your request was withdrawn and its stored images deleted.",
      });
    }

    // All remaining actions are admin-only.

    if (!isAdmin) {
      throw new ApiError(
        403,
        "Administrator access required."
      );
    }

    // ====================================
    // DELETE EXPIRED DOCUMENTS
    // ====================================

    if (action === "cleanup") {
      const expired = await vault
        .where("expiresAt", "<=", Date.now())
        .select("requestId", "expiresAt")
        .limit(20)
        .get();

      let removed = 0;

      for (const item of expired.docs) {
        const recordRef =
          records.doc(item.id);

        const documentRef =
          vault.doc(item.id);

        const deleted =
          await adminDb.runTransaction(
            async (tx) => {

          const accessSnapshot =
            await tx.get(restrictionRef);

          if (
            sessionRestricted(
              accessSnapshot.data(),
              authTime
            )
          ) {
            throw new ApiError(
              403,
              "Your session is restricted."
            );
          }

              const documentSnapshot =
                await tx.get(documentRef);

              const recordSnapshot =
                await tx.get(recordRef);

              const documentData =
                documentSnapshot.data();

              const recordData =
                recordSnapshot.data();

              if (
                !documentData ||
                documentData.expiresAt >
                  Date.now()
              ) {
                return false;
              }

              if (
                recordData?.method === METHOD &&
                recordData.requestId ===
                  documentData.requestId &&
                recordData.status === "pending"
              ) {
                tx.update(recordRef, {
                  status: "expired",

                  updatedAt:
                    FieldValue.serverTimestamp(),

                  expiresAt:
                    FieldValue.delete(),

                  viewToken:
                    FieldValue.delete(),

                  viewedBy:
                    FieldValue.delete(),
                });
              }

              tx.delete(documentRef);

              return true;
            }
          );

        if (deleted) removed++;
      }

      return reply({
        removed,
        message:
          `${removed} expired document record(s) deleted.`,
      });
    }

    const targetUid = body.targetUid;

    if (!validUID(targetUid)) {
      throw new ApiError(
        400,
        "Invalid applicant."
      );
    }

    if (targetUid === uid) {
      throw new ApiError(
        403,
        "You cannot review your own request."
      );
    }

    const recordRef =
      records.doc(targetUid);

    const documentRef =
      vault.doc(targetUid);

    // ====================================
    // ADMIN VIEWS PRIVATE DOCUMENTS
    // ====================================

    if (action === "view") {
      const result =
        await adminDb.runTransaction(
          async (tx) => {

          const accessSnapshot =
            await tx.get(restrictionRef);

          if (
            sessionRestricted(
              accessSnapshot.data(),
              authTime
            )
          ) {
            throw new ApiError(
              403,
              "Your session is restricted."
            );
          }

            const recordSnapshot =
              await tx.get(recordRef);

            const documentSnapshot =
              await tx.get(documentRef);

            const record =
              recordSnapshot.data();

            const documents =
              documentSnapshot.data();

            if (
              !record ||
              currentStatus(record) !==
                "pending" ||
              !documents ||
              documents.requestId !==
                record.requestId ||
              documents.expiresAt <=
                Date.now()
            ) {
              throw new ApiError(
                404,
                "Pending documents are unavailable or expired."
              );
            }

            const context =
              `${targetUid}:${record.requestId}`;

            const front = decryptImage(
              documents.front,
              `${context}:front`
            );

            const back = decryptImage(
              documents.back,
              `${context}:back`
            );

            const viewToken =
              randomUUID();

            tx.update(recordRef, {
              viewedBy: uid,
              viewToken: createHash("sha256")
                .update(viewToken)
                .digest("hex"),

              viewedAt:
                FieldValue.serverTimestamp(),
            });

            return {
              front:
                `data:image/jpeg;base64,${front.toString("base64")}`,

              back:
                `data:image/jpeg;base64,${back.toString("base64")}`,

              viewToken,
            };
          }
        );

      return reply(result);
    }

    // ====================================
    // APPROVE OR REJECT
    // ====================================

    if (
      action === "approve" ||
      action === "reject"
    ) {
      if (
        body.confirmReviewed !== true ||
        typeof body.viewToken !== "string"
      ) {
        throw new ApiError(
          400,
          "View both documents and confirm your review first."
        );
      }

      const nextStatus =
        action === "approve"
          ? "approved"
          : "rejected";

      await adminDb.runTransaction(
        async (tx) => {

          const accessSnapshot =
            await tx.get(restrictionRef);

          if (
            sessionRestricted(
              accessSnapshot.data(),
              authTime
            )
          ) {
            throw new ApiError(
              403,
              "Your session is restricted."
            );
          }

          const recordSnapshot =
            await tx.get(recordRef);

          const documentSnapshot =
            await tx.get(documentRef);

          const targetProfile =
            await tx.get(
              adminDb
                .collection("users")
                .doc(targetUid)
            );

          const record =
            recordSnapshot.data();

          const documents =
            documentSnapshot.data();

          if (
            !targetProfile.exists ||
            !record ||
            currentStatus(record) !==
              "pending" ||
            !documents ||
            documents.requestId !==
              record.requestId ||
            documents.expiresAt <=
              Date.now()
          ) {
            throw new ApiError(
              409,
              "This request no longer has valid pending documents."
            );
          }

          if (
            record.viewedBy !== uid ||
            typeof record.viewedAt?.toMillis !== "function" ||
            record.viewedAt.toMillis() > Date.now() ||
            Date.now() - record.viewedAt.toMillis() >= 600000 ||
            record.viewToken !== createHash("sha256")
              .update(body.viewToken as string)
              .digest("hex")
          ) {
            throw new ApiError(
              403,
              "Open the documents again before reviewing."
            );
          }

          tx.update(recordRef, {
            status: nextStatus,
            reviewedBy: uid,

            reviewedAt:
              FieldValue.serverTimestamp(),

            updatedAt:
              FieldValue.serverTimestamp(),

            expiresAt:
              FieldValue.delete(),

            viewToken:
              FieldValue.delete(),

            viewedBy:
              FieldValue.delete(),
          });

          // Delete both encrypted images
          // atomically with the decision.

          tx.delete(documentRef);
        }
      );

      return reply({
        status: nextStatus,

        message:
          action === "approve"
            ? "Identity review approved. Stored documents deleted."
            : "Identity review rejected. Stored documents deleted.",
      });
    }

    // ====================================
    // REVOKE APPROVED VERIFICATION
    // ====================================

    if (action === "revoke") {
      await adminDb.runTransaction(
        async (tx) => {

          const accessSnapshot =
            await tx.get(restrictionRef);

          if (
            sessionRestricted(
              accessSnapshot.data(),
              authTime
            )
          ) {
            throw new ApiError(
              403,
              "Your session is restricted."
            );
          }

          const snapshot =
            await tx.get(recordRef);

          if (
            currentStatus(snapshot.data()) !==
              "approved"
          ) {
            throw new ApiError(
              409,
              "Only approved verification can be revoked."
            );
          }

          tx.update(recordRef, {
            status: "revoked",
            reviewedBy: uid,

            reviewedAt:
              FieldValue.serverTimestamp(),

            updatedAt:
              FieldValue.serverTimestamp(),
          });

          tx.delete(documentRef);
        }
      );

      return reply({
        status: "revoked",
        message:
          "Verification revoked. The blue badge has been removed.",
      });
    }

    throw new ApiError(
      400,
      "Unknown verification action."
    );

  } catch (error) {
    return handleError(error);
  }
}
