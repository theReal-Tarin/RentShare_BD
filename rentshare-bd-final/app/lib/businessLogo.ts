
import sharp from "sharp";

// ========================================
// BUSINESS LOGO CONFIGURATION
// ========================================

export const BUSINESS_LOGO_MAX_BYTES =
  2 * 1024 * 1024;

export const BUSINESS_LOGO_OUTPUT_MAX_BYTES =
  400 * 1024;

export const BUSINESS_LOGO_MIN_SIZE = 128;

export const BUSINESS_LOGO_MAX_SIZE = 512;

export const BUSINESS_LOGO_FOLDER =
  "rentshare-bd/business-logos";

const allowedFormats: Record<string, string> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

// ========================================
// TYPES
// ========================================

export type BusinessLogo = {
  url: string;
  publicId: string;
};

// ========================================
// GENERATE SAFE STORAGE FOLDER
// ========================================

export function getBusinessLogoFolder(
  uid: string
): string {

  if (
    !/^[A-Za-z0-9_-]{1,128}$/.test(uid)
  ) {
    throw new Error(
      "Invalid account identifier."
    );
  }

  return `${BUSINESS_LOGO_FOLDER}/${uid}`;
}

// ========================================
// PREPARE BUSINESS LOGO
// ========================================

export async function prepareBusinessLogo(
  file: File
): Promise<Buffer> {

  if (
    file.size <= 0 ||
    file.size > BUSINESS_LOGO_MAX_BYTES
  ) {
    throw new Error(
      "Company logo must be smaller than or equal to 2 MB."
    );
  }

  const expectedFormat =
    allowedFormats[file.type];

  if (!expectedFormat) {
    throw new Error(
      "Only JPG, PNG and WebP images are supported."
    );
  }

  const input = Buffer.from(
    await file.arrayBuffer()
  );

  const image = sharp(input, {
    limitInputPixels: 20_000_000,
    failOn: "error",
  });

  const metadata = await image
    .metadata()
    .catch(() => {
      throw new Error(
        "The selected image is invalid or corrupted."
      );
    });

  // Confirm the actual file format.

  if (
    metadata.format !== expectedFormat
  ) {
    throw new Error(
      "The image format does not match its file type."
    );
  }

  // Prevent animated images.

  if ((metadata.pages ?? 1) > 1) {
    throw new Error(
      "Animated company logos are not supported."
    );
  }

  // Check image dimensions.

  if (
    !metadata.width ||
    !metadata.height ||
    metadata.width < BUSINESS_LOGO_MIN_SIZE ||
    metadata.height < BUSINESS_LOGO_MIN_SIZE
  ) {
    throw new Error(
      "Company logo must be at least 128 × 128 pixels."
    );
  }

  // Normalize orientation.
  // Preserve transparency.
  // Remove unnecessary image metadata.

  const output = await image
    .rotate()
    .resize({
      width: BUSINESS_LOGO_MAX_SIZE,
      height: BUSINESS_LOGO_MAX_SIZE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({
      quality: 85,
      effort: 4,
    })
    .toBuffer()
    .catch(() => {
      throw new Error(
        "Unable to process the company logo."
      );
    });

  if (
    output.length >
    BUSINESS_LOGO_OUTPUT_MAX_BYTES
  ) {
    throw new Error(
      "The processed logo is too large. Choose a simpler image."
    );
  }

  return output;
}

// ========================================
// VALIDATE LOGO OWNERSHIP
// ========================================

export function ownsBusinessLogo(
  uid: string,
  publicId: unknown
): boolean {

  if (
    typeof publicId !== "string" ||
    publicId.length > 300
  ) {
    return false;
  }

  if (
    !/^[A-Za-z0-9_-]{1,128}$/.test(uid)
  ) {
    return false;
  }

  const prefix =
    `${BUSINESS_LOGO_FOLDER}/${uid}/`;

  if (!publicId.startsWith(prefix)) {
    return false;
  }

  const imageId =
    publicId.slice(prefix.length);

  return /^[A-Za-z0-9_-]{1,100}$/
    .test(imageId);
}

// ========================================
// VALIDATE STORED LOGO
// ========================================

export function readBusinessLogo(
  uid: string,
  value: unknown
): BusinessLogo | null {

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return null;
  }

  const data =
    value as Record<string, unknown>;

  const cloudName =
    process.env.CLOUDINARY_CLOUD_NAME;

  if (
    !cloudName ||
    typeof data.url !== "string" ||
    typeof data.publicId !== "string" ||
    data.url.length > 2000 ||
    !ownsBusinessLogo(uid, data.publicId)
  ) {
    return null;
  }

  try {

    const url = new URL(data.url);

    if (
      url.protocol !== "https:" ||
      url.hostname !== "res.cloudinary.com" ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash
    ) {
      return null;
    }

    const basePath =
      `/${cloudName}/image/upload/`;

    if (
      !url.pathname.startsWith(basePath)
    ) {
      return null;
    }

    const imagePath = url.pathname
      .slice(basePath.length)
      .replace(/^v[0-9]+\//, "");

    if (
      imagePath !==
      `${data.publicId}.webp`
    ) {
      return null;
    }

    return {
      url: data.url,
      publicId: data.publicId,
    };

  } catch {
    return null;
  }
}
