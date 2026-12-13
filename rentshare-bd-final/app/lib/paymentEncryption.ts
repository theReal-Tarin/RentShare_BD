import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

import type { PaymentMethod } from "./paymentDomain";

export function paymentEncryptionConfigured() {
  return /^[a-fA-F0-9]{64}$/.test(
    process.env.PAYMENT_CREDENTIAL_KEY ?? ""
  );
}

export function encryptPaymentCredentials(
  credentials: Record<string, string>,
  uid: string,
  method: PaymentMethod,
  revision: string
) {
  if (!paymentEncryptionConfigured()) {
    throw new Error("Payment encryption unavailable.");
  }

  const key = Buffer.from(
    process.env.PAYMENT_CREDENTIAL_KEY!,
    "hex"
  );

  const iv = randomBytes(12);

  const cipher = createCipheriv(
    "aes-256-gcm",
    key,
    iv,
    { authTagLength: 16 }
  );

  cipher.setAAD(Buffer.from(JSON.stringify([
    "rentshare-payment-v1",
    uid,
    method,
    "sandbox",
    revision,
  ])));

  const ciphertext = Buffer.concat([
    cipher.update(
      JSON.stringify(credentials),
      "utf8"
    ),
    cipher.final(),
  ]);

  return {
    version: 1,
    algorithm: "aes-256-gcm",
    iv: iv.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}


// ========================================
// SERVER-ONLY CREDENTIAL DECRYPTION
// ========================================

export function decryptPaymentCredentials(
  encrypted: unknown,
  uid: string,
  method: PaymentMethod,
  revision: string
): Record<string, string> {

  if (
    !paymentEncryptionConfigured() ||
    !encrypted ||
    typeof encrypted !== "object" ||
    Array.isArray(encrypted)
  ) {
    throw new Error("Invalid encrypted configuration.");
  }

  const data =
    encrypted as Record<string, unknown>;

  if (
    data.version !== 1 ||
    data.algorithm !== "aes-256-gcm" ||
    typeof data.iv !== "string" ||
    typeof data.tag !== "string" ||
    typeof data.ciphertext !== "string" ||
    data.iv.length > 32 ||
    data.tag.length > 32 ||
    data.ciphertext.length > 16000
  ) {
    throw new Error("Invalid credential record.");
  }

  const iv = Buffer.from(data.iv, "base64");
  const tag = Buffer.from(data.tag, "base64");

  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error("Invalid encryption metadata.");
  }

  const key = Buffer.from(
    process.env.PAYMENT_CREDENTIAL_KEY!,
    "hex"
  );

  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    iv,
    { authTagLength: 16 }
  );

  decipher.setAAD(Buffer.from(JSON.stringify([
    "rentshare-payment-v1",
    uid,
    method,
    "sandbox",
    revision,
  ])));

  decipher.setAuthTag(tag);

  const plaintext = Buffer.concat([
    decipher.update(
      Buffer.from(data.ciphertext, "base64")
    ),
    decipher.final(),
  ]);

  try {
    const result: unknown =
      JSON.parse(plaintext.toString("utf8"));

    if (
      !result ||
      typeof result !== "object" ||
      Array.isArray(result)
    ) {
      throw new Error("Invalid credential payload.");
    }

    const fields =
      result as Record<string, unknown>;

    const required = [
      "appKey",
      "appSecret",
      "username",
      "password",
    ];

    if (
      method !== "bkash" ||
      Object.keys(fields).length !== required.length
    ) {
      throw new Error("Unsupported credential schema.");
    }

    const credentials: Record<string, string> = {};

    for (const field of required) {
      const value = fields[field];

      if (
        typeof value !== "string" ||
        value.length < 1 ||
        value.length > 512 ||
        value !== value.trim() ||
        /[\r\n\u0000]/.test(value)
      ) {
        throw new Error("Invalid credential payload.");
      }

      credentials[field] = value;
    }

    return credentials;

  } finally {
    plaintext.fill(0);
  }
}
