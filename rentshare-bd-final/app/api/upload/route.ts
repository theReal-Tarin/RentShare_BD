
import { NextResponse } from "next/server";
import { sessionRestricted } from "../../lib/secureRequest";
import { randomUUID } from "node:crypto";

import type { UploadApiResponse } from "cloudinary";
import type { DocumentData } from "firebase-admin/firestore";

import sharp from "sharp";

import { getCloudinary } from "../../lib/cloudinary";

import {
  getAdminServices,
  isAccountRestricted,
} from "../../lib/firebaseAdmin";

import {
  BUSINESS_LOGO_MAX_BYTES,
  getBusinessLogoFolder,
  prepareBusinessLogo,
  ownsBusinessLogo,
  readBusinessLogo,
} from "../../lib/businessLogo";

// ========================================
// TYPES AND CONFIGURATION
// ========================================

type Photo = {
  url: string;
  publicId: string;
};

type ImageKind =
  | "profile"
  | "property"
  | "business_logo";

const MAX_REQUEST_BYTES = 2300000;

const MAX_IMAGE_BYTES =
  2 * 1024 * 1024;

const DAILY_USER_LIMIT = 10;

const DAILY_GLOBAL_LIMIT = 50;

const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

// ========================================
// ERROR HANDLING
// ========================================

class UploadError extends Error {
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

function fail(
  message: string,
  status: number
) {
  return reply(
    { error: message },
    status
  );
}

// ========================================
// BOUNDED MULTIPART REQUEST
// ========================================

async function readUploadForm(
  request: Request
): Promise<FormData> {

  const contentType =
    request.headers.get("content-type");

  if (
    !contentType ||
    !/^multipart\/form-data\s*;/i.test(
      contentType
    )
  ) {
    throw new UploadError(
      400,
      "Invalid upload request."
    );
  }

  const length = Number(
    request.headers.get("content-length") ?? 0
  );

  if (length > MAX_REQUEST_BYTES) {
    throw new UploadError(
      413,
      "Upload is too large."
    );
  }

  const reader =
    request.body?.getReader();

  if (!reader) {
    throw new UploadError(
      400,
      "Invalid upload request."
    );
  }

  const chunks: Uint8Array[] = [];

  let total = 0;

  try {

    while (true) {

      const {
        done,
        value,
      } = await reader.read();

      if (done) {
        break;
      }

      total += value.byteLength;

      if (total > MAX_REQUEST_BYTES) {

        await reader.cancel()
          .catch(() => undefined);

        throw new UploadError(
          413,
          "Upload is too large."
        );
      }

      chunks.push(value);
    }

  } finally {

    reader.releaseLock();

  }

  const bytes = new Uint8Array(total);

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

    throw new UploadError(
      400,
      "Invalid upload request."
    );

  }
}

// ========================================
// READ EXISTING IMAGE REFERENCE
// ========================================

function readStoredPhoto(
  value: unknown
): Photo | null {

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return null;
  }

  const data =
    value as Record<string, unknown>;

  if (
    typeof data.url !== "string" ||
    typeof data.publicId !== "string"
  ) {
    return null;
  }

  return {
    url: data.url,
    publicId: data.publicId,
  };
}

// ========================================
// CLOUDINARY IMAGE OWNERSHIP
// ========================================

function canDeleteImage(
  kind: ImageKind,
  uid: string,
  publicId: unknown
): boolean {

  if (kind === "business_logo") {
    return ownsBusinessLogo(
      uid,
      publicId
    );
  }

  if (typeof publicId !== "string") {
    return false;
  }

  const prefix =
    `rentshare-bd/${kind}/`;

  if (!publicId.startsWith(prefix)) {
    return false;
  }

  const imageId =
    publicId.slice(prefix.length);

  return /^[A-Za-z0-9_-]{1,100}$/
    .test(imageId);
}

// ========================================
// PROFILE AND PROPERTY IMAGE OPTIMIZATION
// ========================================

async function prepareRegularImage(
  file: File,
  kind: "profile" | "property"
): Promise<Buffer> {

  try {

    const buffer = Buffer.from(
      await file.arrayBuffer()
    );

    const image = sharp(buffer, {
      limitInputPixels: 20_000_000,
    });

    const metadata =
      await image.metadata();

    if (
      ![
        "jpeg",
        "png",
        "webp",
      ].includes(
        metadata.format ?? ""
      ) ||

      (metadata.pages ?? 1) > 1
    ) {
      throw new UploadError(
        400,
        "Unsupported image content."
      );
    }

    const size =
      kind === "profile"
        ? 512
        : 1600;

    return await image
      .rotate()
      .resize(size, size, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({
        background: "#ffffff",
      })
      .jpeg({
        quality: 82,
      })
      .toBuffer();

  } catch (error) {

    if (error instanceof UploadError) {
      throw error;
    }

    throw new UploadError(
      400,
      "Invalid or excessively large image."
    );

  }
}

// ========================================
// MAIN UPLOAD API
// ========================================

export async function POST(
  request: Request
) {

  try {

    // ====================================
    // AUTHENTICATION
    // ====================================

    const header =
      request.headers.get(
        "authorization"
      );

    if (!header?.startsWith("Bearer ")) {
      return fail(
        "Please sign in first.",
        401
      );
    }

    const {
      adminAuth,
      adminDb,
    } = getAdminServices();

    const token = await adminAuth
      .verifyIdToken(
        header.slice(7),
        true
      )
      .catch(() => null);

    if (!token) {
      return fail(
        "Invalid session.",
        401
      );
    }

    if (token.email_verified !== true) {
      return fail(
        "Verify your email first.",
        403
      );
    }

    const uid = token.uid;

    const restrictionRef =
      adminDb.collection("accountRestrictions").doc(uid);

    // ====================================
    // ACCOUNT RESTRICTION
    // ====================================

    if (
      await isAccountRestricted(
        token.uid,
        token.auth_time
      )
    ) {
      return fail(
        "Account restricted. Please contact support.",
        403
      );
    }

    // ====================================
    // READ MULTIPART FORM
    // ====================================

    const form =
      await readUploadForm(request);

    const kind = form.get("kind");

    const action =
      form.get("action") ?? "upload";

    if (
      kind !== "profile" &&
      kind !== "property" &&
      kind !== "business_logo"
    ) {
      return fail(
        "Invalid image category.",
        400
      );
    }

    if (
      action !== "upload" &&
      action !== "remove"
    ) {
      return fail(
        "Invalid action.",
        400
      );
    }

    if (
      form.getAll("kind").length !== 1 ||
      form.getAll("action").length > 1
    ) {
      return fail(
        "Invalid upload request fields.",
        400
      );
    }

    // ====================================
    // LOAD USER PROFILE
    // ====================================

    const profileRef = adminDb
      .collection("users")
      .doc(uid);

    const profile =
      await profileRef.get();

    if (!profile.exists) {
      return fail(
        "Complete your profile first.",
        403
      );
    }

    const role =
      profile.data()?.role;

    // ====================================
    // PROPERTY PHOTO PERMISSIONS
    // ====================================

    const propertyId =
      String(
        form.get("propertyId") ?? ""
      );

    const slot =
      String(
        form.get("slot") ?? "0"
      );

    if (kind === "property") {

      if (role !== "landlord") {
        return fail(
          "Landlord access required.",
          403
        );
      }

      if (
        !/^[A-Za-z0-9]{20}$/
          .test(propertyId) ||

        !/^[0-4]$/
          .test(slot)
      ) {
        return fail(
          "Invalid property or photo slot.",
          400
        );
      }

    }

    // ====================================
    // BUSINESS LOGO PERMISSIONS
    // ====================================

    if (kind === "business_logo") {

      if (role !== "service_provider") {
        return fail(
          "Service Provider access required.",
          403
        );
      }

      if (
        action === "upload" &&

        process.env.HOME_SERVICES_ENABLED
          !== "true"
      ) {
        return fail(
          "Business services are currently unavailable.",
          503
        );
      }

      if (
        !/^[A-Za-z0-9_-]{1,128}$/
          .test(uid)
      ) {
        return fail(
          "Invalid account identifier.",
          400
        );
      }

    }

    // ====================================
    // SELECT DATABASE DOCUMENT
    // ====================================

    const targetRef =

      kind === "profile"

        ? profileRef

        : kind === "property"

        ? adminDb
            .collection("properties")
            .doc(propertyId)

        : adminDb
            .collection("serviceProviders")
            .doc(uid);

    // ====================================
    // VALIDATE TARGET OWNERSHIP
    // ====================================

    function validateTarget(
      data: DocumentData | undefined
    ) {

      if (!data) {

        throw new UploadError(
          404,

          kind === "business_logo"

            ? "Save your business service listing before uploading a company logo."

            : "Record not found."
        );

      }

      // ----------------------------------
      // PROPERTY OWNERSHIP
      // ----------------------------------

      if (kind === "property") {

        if (data.ownerId !== uid) {

          throw new UploadError(
            403,
            "You do not own this property."
          );

        }

        if (
          action === "upload" &&
          data.moderationBlocked === true
        ) {

          throw new UploadError(
            403,
            "This property is blocked."
          );

        }

      }

      // ----------------------------------
      // BUSINESS LISTING OWNERSHIP
      // ----------------------------------

      if (kind === "business_logo") {

        if (data.uid !== uid) {

          throw new UploadError(
            403,
            "You do not own this service listing."
          );

        }

        if (action === "upload") {

          if (
            data.providerKind !== "business"
          ) {

            throw new UploadError(
              403,
              "Company logos are available only for Business Providers."
            );

          }

          if (
            typeof data.businessName
              !== "string" ||

            data.businessName.trim().length < 2
          ) {

            throw new UploadError(
              400,
              "Save a valid business name first."
            );

          }

          if (
            data.moderationBlocked === true
          ) {

            throw new UploadError(
              403,
              "This service listing is restricted."
            );

          }

        }

      }

    }

    const target =
      await targetRef.get();

    const initialTarget =
      target.data();

    validateTarget(initialTarget);

    // Remember the current business identity
    // so that a logo cannot be attached to a
    // different listing during an upload.

    const initialBusinessName =
      initialTarget?.businessName;

    const initialServiceType =
      initialTarget?.serviceType;

    // ====================================
    // CLOUDINARY CONFIGURATION
    // ====================================

    const cloudinary =
      getCloudinary();

    async function destroyImage(
      publicId: string
    ) {

      try {

        const result =
          await cloudinary.uploader.destroy(
            publicId,
            {
              resource_type: "image",
              invalidate: true,
            }
          );

        if (
          result.result !== "ok" &&
          result.result !== "not found"
        ) {

          console.error(
            "Cloud image cleanup incomplete."
          );

        }

      } catch {

        console.error(
          "Cloud image cleanup failed."
        );

      }

    }

    let photo: Photo | null = null;

    // ====================================
    // VALIDATE AND UPLOAD IMAGE
    // ====================================

    if (action === "upload") {

      const file =
        form.get("file");

      if (
        !(file instanceof File) ||
        form.getAll("file").length !== 1
      ) {
        return fail(
          "Select exactly one image.",
          400
        );
      }

      const maxBytes =

        kind === "business_logo"

          ? BUSINESS_LOGO_MAX_BYTES

          : MAX_IMAGE_BYTES;

      if (
        file.size === 0 ||
        file.size > maxBytes
      ) {
        return fail(
          "Image must be smaller than or equal to 2 MB.",
          400
        );
      }

      if (
        !ALLOWED_IMAGE_TYPES.includes(
          file.type
        )
      ) {
        return fail(
          "Only JPG, PNG and WebP are supported.",
          400
        );
      }

      // ==================================
      // SHARED DAILY UPLOAD QUOTAS
      // ==================================

      // Existing UTC-based daily quota.

      const day = new Date()
        .toISOString()
        .slice(0, 10);

      const userUsage = adminDb
        .collection("imageUsage")
        .doc(`user_${day}_${uid}`);

      const globalUsage = adminDb
        .collection("imageUsage")
        .doc(`global_${day}`);

      await adminDb.runTransaction(
        async (tx) => {

          const [
            userDoc, globalDoc, restrictionDoc, ] = await Promise.all([

            tx.get(userUsage),

            tx.get(globalUsage),
            tx.get(restrictionRef),

          ]);

          if (
            sessionRestricted(
              restrictionDoc.data(),
              token.auth_time
            )
          ) {
            throw new UploadError(
              403,
              "Your session is restricted."
            );
          }

          const userCount = userDoc.data()?.count ?? 0;

          const globalCount =
            globalDoc.data()?.count ?? 0;

          if (
            !Number.isSafeInteger(userCount) ||
            userCount < 0 ||

            !Number.isSafeInteger(globalCount) ||
            globalCount < 0
          ) {

            throw new UploadError(
              503,
              "Image upload quota is currently unavailable."
            );

          }

          if (
            userCount >= DAILY_USER_LIMIT ||

            globalCount >= DAILY_GLOBAL_LIMIT
          ) {

            throw new UploadError(
              429,
              "Daily image upload limit reached."
            );

          }

          tx.set(userUsage, {

            day,

            count: userCount + 1,

          });

          tx.set(globalUsage, {

            day,

            count: globalCount + 1,

          });

        }
      );

      // ==================================
      // IMAGE OPTIMIZATION
      // ==================================

      let optimized: Buffer;

      if (kind === "business_logo") {

        try {

          optimized =
            await prepareBusinessLogo(file);

        } catch (error) {

          return fail(

            error instanceof Error

              ? error.message

              : "Invalid company logo.",

            400
          );

        }

      } else {

        optimized =
          await prepareRegularImage(
            file,
            kind
          );

      }

      // ==================================
      // GENERATE UNIQUE CLOUDINARY ID
      // ==================================

      const publicId =

        kind === "business_logo"

          ? `${getBusinessLogoFolder(uid)}/${randomUUID()}`

          : `rentshare-bd/${kind}/${randomUUID()}`;

      // ==================================
      // UPLOAD TO CLOUDINARY
      // ==================================

      const result =
        await new Promise<UploadApiResponse>(
          (resolve, reject) => {

            cloudinary.uploader
              .upload_stream(
                {
                  resource_type: "image",

                  public_id: publicId,

                  overwrite: false,

                  ...(kind === "business_logo"

                    ? { format: "webp" }

                    : {}),

                },

                (error, result) => {

                  if (error || !result) {

                    reject(
                      new Error(
                        "Image upload failed."
                      )
                    );

                  } else {

                    resolve(result);

                  }

                }
              )
              .end(optimized);

          }
        );

      // ==================================
      // VALIDATE UPLOAD RESPONSE
      // ==================================

      if (
        result.public_id !== publicId
      ) {

        throw new Error(
          "Unexpected image storage identifier."
        );

      }

      const uploadedPhoto: Photo = {

        url: result.secure_url,

        publicId: result.public_id,

      };

      // Business logos require a matching
      // Cloudinary account, folder and owner.

      if (kind === "business_logo") {

        const validatedLogo =
          readBusinessLogo(
            uid,
            uploadedPhoto
          );

        if (!validatedLogo) {

          await destroyImage(publicId);

          throw new UploadError(
            500,
            "Unable to verify the uploaded company logo."
          );

        }

        photo = validatedLogo;

      } else {

        photo = uploadedPhoto;

      }

    }

    // ====================================
    // SAVE OR REMOVE IMAGE REFERENCE
    // ====================================

    let previous: Photo | null = null;

    try {

      previous =
        await adminDb.runTransaction(
          async (tx): Promise<Photo | null> => {

            const [snapshot, restrictionSnapshot] =
              await Promise.all([
                tx.get(targetRef),
                tx.get(restrictionRef),
              ]);

            if (
              sessionRestricted(
                restrictionSnapshot.data(),
                token.auth_time
              )
            ) {
              throw new UploadError(
                403,
                "Your session is restricted."
              );
            }

            const data =
              snapshot.data();

            validateTarget(data);

            // Recheck account role for property
            // and business logo operations.

            if (kind !== "profile") {

              const currentProfile =
                await tx.get(profileRef);

              const currentRole =
                currentProfile.data()?.role;

              if (
                kind === "property" &&
                currentRole !== "landlord"
              ) {

                throw new UploadError(
                  403,
                  "Landlord access required."
                );

              }

              if (
                kind === "business_logo" &&
                currentRole !== "service_provider"
              ) {

                throw new UploadError(
                  403,
                  "Service Provider access required."
                );

              }

            }

            // ==============================
            // PERSONAL PROFILE PHOTOGRAPH
            // ==============================

            if (kind === "profile") {

              const oldPhoto =
                readStoredPhoto(
                  data?.profilePhoto
                );

              tx.update(targetRef, {

                profilePhoto: photo,

              });

              return oldPhoto;

            }

            // ==============================
            // PROPERTY PHOTOGRAPHS
            // ==============================

            if (kind === "property") {

              const slots:
                Record<string, Photo> = {

                  ...(data?.photoSlots ?? {}),

                };

              const oldPhoto =
                readStoredPhoto(
                  slots[slot]
                );

              if (photo) {

                slots[slot] = photo;

              } else {

                delete slots[slot];

              }

              tx.update(targetRef, {

                photoSlots: slots,

              });

              return oldPhoto;

            }

            // ==============================
            // BUSINESS COMPANY LOGO
            // ==============================

            if (
              action === "upload" &&

              (
                data?.businessName
                  !== initialBusinessName ||

                data?.serviceType
                  !== initialServiceType
              )
            ) {

              throw new UploadError(
                409,
                "Your business listing changed during the upload. Refresh and try again."
              );

            }

            const oldLogo =
              readStoredPhoto(
                data?.businessLogo
              );

           tx.update(targetRef, {

  businessLogo: photo,

  businessLogoBusinessName:
    photo
      ? data?.businessName ?? null
      : null,

  businessLogoServiceType:
    photo
      ? data?.serviceType ?? null
      : null,

  showBusinessLogo: false,

});

            return oldLogo;

          }
        );

    } catch (error) {

      // When validation definitely rejected
      // the transaction, remove the new image.

      if (
        error instanceof UploadError &&
        photo &&
        canDeleteImage(
          kind,
          uid,
          photo.publicId
        )
      ) {

        await destroyImage(
          photo.publicId
        );

      }

      // For unexpected database errors,
      // the transaction outcome may be
      // uncertain. Avoid deleting an image
      // that could already be referenced.

      throw error;

    }

    // ====================================
    // CLEAN UP REPLACED OR REMOVED IMAGE
    // ====================================

    if (
      previous &&

      previous.publicId !==
        photo?.publicId &&

      canDeleteImage(
        kind,
        uid,
        previous.publicId
      )
    ) {

      await destroyImage(
        previous.publicId
      );

    }

    // ====================================
    // SUCCESS RESPONSE
    // ====================================

    if (kind === "business_logo") {

      return reply({

        photo,

        businessLogo: photo,

        showBusinessLogo: false,

        message:

          action === "remove"

            ? "Company logo removed."

            : "Company logo saved successfully.",

      });

    }

    // Preserve existing profile and
    // property photo API response.

    return reply({

      photo,

      message:

        action === "remove"

          ? "Image removed."

          : "Image saved successfully.",

    });

  } catch (error) {

    if (error instanceof UploadError) {

      return fail(
        error.message,
        error.status
      );

    }

    console.error(
      "Image upload diagnostic:",
      {

        name:

          error instanceof Error

            ? error.name

            : "UnknownError",

        code:

          (
            error as {
              code?: string;
            }
          )?.code,

      }
    );

    return fail(
      "Unable to process image. Check server configuration.",
      500
    );

  }

}
