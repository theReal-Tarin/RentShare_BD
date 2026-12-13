
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

import sharp from "sharp";

import type {
  VerificationKind,
} from "./serviceVerification";

// ========================================
// CONFIGURATION
// ========================================

export const MAX_DOCUMENT_INPUT =
  2 * 1024 * 1024;

export const MAX_DOCUMENT_OUTPUT =
  350 * 1024;

export const DOCUMENT_REVIEW_PERIOD =
  7 * 24 * 60 * 60 * 1000;

const ALGORITHM = "aes-256-gcm";

const supportedTypes: Record<string, string> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

// ========================================
// TYPES
// ========================================

export type VerificationDocumentField =
  | "registration"
  | "authorization"
  | "credential";

export type EncryptedVerificationDocument = {
  version: 1;
  iv: Buffer;
  tag: Buffer;
  ciphertext: Buffer;
};

export type DocumentContext = {
  uid: string;
  reviewKind: VerificationKind;
  requestId: string;
  verificationRevision: string;
  field: VerificationDocumentField;
};

// ========================================
// ENCRYPTION KEY
// ========================================

function encryptionKey(): Buffer {
  const key =
    process.env.SERVICE_VERIFICATION_DOCUMENT_KEY;

  if (
    typeof key !== "string" ||
    !/^[a-f0-9]{64}$/i.test(key)
  ) {
    throw new Error(
      "Verification encryption is not configured."
    );
  }

  return Buffer.from(key, "hex");
}

export function documentEncryptionConfigured(): boolean {
  try {
    encryptionKey();
    return true;
  } catch {
    return false;
  }
}

// ========================================
// IMAGE PROCESSING
// ========================================

export async function prepareVerificationDocument(
  file: File
): Promise<Buffer> {

  if (
    file.size <= 0 ||
    file.size > MAX_DOCUMENT_INPUT
  ) {
    throw new Error(
      "Each document must be no larger than 2 MiB."
    );
  }

  const expectedFormat =
    supportedTypes[file.type];

  if (!expectedFormat) {
    throw new Error(
      "Only JPG, PNG and WebP documents are supported."
    );
  }

  const input =
    Buffer.from(await file.arrayBuffer());

  const metadata = await sharp(input, {
    limitInputPixels: 20_000_000,
    failOn: "error",
  })
    .metadata()
    .catch(() => {
      throw new Error(
        "The document image is invalid."
      );
    });

  if (
    metadata.format !== expectedFormat ||
    (metadata.pages ?? 1) !== 1
  ) {
    throw new Error(
      "Unsupported or invalid document image."
    );
  }

  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;

  if (
    Math.min(width, height) < 400 ||
    Math.max(width, height) < 600
  ) {
    throw new Error(
      "Use a clear document image of at least 600 × 400 pixels."
    );
  }

  for (const quality of [85, 75, 65]) {
    const output = await sharp(input, {
      limitInputPixels: 20_000_000,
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

    if (
      output.length > 0 &&
      output.length <= MAX_DOCUMENT_OUTPUT
    ) {
      return output;
    }
  }

  throw new Error(
    "The document could not be compressed safely. Use a smaller, readable image."
  );
}

// ========================================
// DOCUMENT CONTEXT
// ========================================

function additionalData(
  context: DocumentContext
): Buffer {
  return Buffer.from(
    JSON.stringify([
      "rentshare-service-verification-v1",
      context.uid,
      context.reviewKind,
      context.requestId,
      context.verificationRevision,
      context.field,
    ]),
    "utf8"
  );
}

// ========================================
// ENCRYPT DOCUMENT
// ========================================

export function encryptVerificationDocument(
  document: Buffer,
  context: DocumentContext
): EncryptedVerificationDocument {

  if (
    document.length <= 0 ||
    document.length > MAX_DOCUMENT_OUTPUT
  ) {
    throw new Error(
      "Invalid processed document size."
    );
  }

  const iv = randomBytes(12);

  const cipher = createCipheriv(
    ALGORITHM,
    encryptionKey(),
    iv
  );

  cipher.setAAD(
    additionalData(context)
  );

  const ciphertext = Buffer.concat([
    cipher.update(document),
    cipher.final(),
  ]);

  return {
    version: 1,
    iv,
    tag: cipher.getAuthTag(),
    ciphertext,
  };
}

// ========================================
// DECRYPT DOCUMENT
// ADMINISTRATOR REVIEW ONLY
// ========================================

export function decryptVerificationDocument(
  document: EncryptedVerificationDocument,
  context: DocumentContext
): Buffer {

  if (
    document.version !== 1 ||
    !Buffer.isBuffer(document.iv) ||
    !Buffer.isBuffer(document.tag) ||
    !Buffer.isBuffer(document.ciphertext) ||
    document.iv.length !== 12 ||
    document.tag.length !== 16 ||
    document.ciphertext.length <= 0 ||
    document.ciphertext.length >
      MAX_DOCUMENT_OUTPUT
  ) {
    throw new Error(
      "Invalid encrypted document."
    );
  }

  const decipher = createDecipheriv(
    ALGORITHM,
    encryptionKey(),
    document.iv
  );

  decipher.setAAD(
    additionalData(context)
  );

  decipher.setAuthTag(document.tag);

  return Buffer.concat([
    decipher.update(document.ciphertext),
    decipher.final(),
  ]);
}
