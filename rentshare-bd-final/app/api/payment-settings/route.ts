import { legacyPaymentsIsolated } from "../../lib/legacyPaymentIsolation";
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

import {
  PAYMENT_METHODS,
  isPaymentMethod,
} from "../../lib/paymentDomain";

import {
  encryptPaymentCredentials,
  paymentEncryptionConfigured,
} from "../../lib/paymentEncryption";

class PaymentError extends Error {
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
    error instanceof PaymentError ||
    error instanceof RequestInputError
  ) {
    return reply(
      { error: error.message },
      error.status
    );
  }

  console.error("Payment settings operation failed", {
    name: error instanceof Error
      ? error.name
      : "UnknownError",
  });

  return reply({
    error: "Unable to complete payment settings operation.",
  }, 500);
}

function eligibleRole(role: unknown) {
  return (
    role === "landlord" ||
    role === "service_provider"
  );
}

function pilotAllowed(uid: string) {
  return (
    process.env.PAYMENT_SANDBOX_ALLOWED_UIDS ?? ""
  )
    .split(",")
    .map((value) => value.trim())
    .includes(uid);
}

async function authenticate(request: Request) {
  const header = request.headers.get("authorization");

  if (!header?.startsWith("Bearer ")) {
    throw new PaymentError(
      401,
      "Please sign in first."
    );
  }

  const services = getAdminServices();

  const token = await services.adminAuth
    .verifyIdToken(header.slice(7), true)
    .catch(() => null);

  if (!token) {
    throw new PaymentError(401, "Invalid session.");
  }

  if (
    token.email_verified !== true ||
    await isAccountRestricted(
      token.uid,
      token.auth_time
    )
  ) {
    throw new PaymentError(
      403,
      "Account access restricted."
    );
  }

  const profile = await services.adminDb
    .collection("users")
    .doc(token.uid)
    .get();

  if (!eligibleRole(profile.data()?.role)) {
    throw new PaymentError(
      403,
      "Merchant account access required."
    );
  }

  return {
    ...services,
    uid: token.uid,
    authTime: token.auth_time,
  };
}

function canConfigure(uid: string) {
  return (
    process.env.PAYMENT_SETTINGS_ENABLED === "true" &&
    process.env.PAYMENT_LIVE_ENABLED !== "true" &&
    pilotAllowed(uid) &&
    paymentEncryptionConfigured()
  );
}

// ========================================
// READ OWN CONFIGURATION METADATA ONLY
// ========================================

export async function GET(request: Request) {
  // Retired sandbox endpoints must never run in a production deployment.
  if (!legacyPaymentsIsolated()) return reply({ error: "Legacy payment operations are unavailable." }, 410);
  try {
    const { adminDb, uid } =
      await authenticate(request);

    if (new URL(request.url).search) {
      throw new PaymentError(
        400,
        "Unexpected query parameters."
      );
    }

    const settings = adminDb
      .collection("paymentSettings")
      .doc(uid)
      .collection("methods");

    const records = await Promise.all(
      PAYMENT_METHODS.map(
        (method) => settings.doc(method).get()
      )
    );

    return reply({
      canConfigure: canConfigure(uid),

      liveEnabled: false,

      methods: PAYMENT_METHODS.map(
        (method, index) => {
          const data = records[index].data();

          const saved =
            data?.ownerUid === uid &&
            data?.method === method &&
            data?.mode === "sandbox";

          return {
            method,

            status: saved
              ? "unverified"
              : "not_configured",

            merchantReference: saved &&
              typeof data?.merchantReference === "string"
                ? data.merchantReference
                : "",

            updatedAtMs: saved
              ? data?.updatedAtMs ?? null
              : null,

            enabled: false,
          };
        }
      ),
    });

  } catch (error) {
    return fail(error);
  }
}

// ========================================
// SAVE OR REMOVE OWN CONFIGURATION
// ========================================

export async function POST(request: Request) {
  // Retired sandbox endpoints must never run in a production deployment.
  if (!legacyPaymentsIsolated()) return reply({ error: "Legacy payment operations are unavailable." }, 410);
  try {
    const {
      adminDb,
      uid,
      authTime,
    } = await authenticate(request);

    const body = await readSecureJson(
      request,
      12000
    );

    if (
      !isPaymentMethod(body.method) ||
      (
        body.action !== "save" &&
        body.action !== "remove"
      ) ||
      body.consent !== true
    ) {
      throw new PaymentError(
        400,
        "Invalid payment configuration."
      );
    }

    const method = body.method;
    const action = body.action;

    // Require recent authentication for
    // sensitive merchant configuration changes.

    const age = Date.now() / 1000 - authTime;

    if (
      !Number.isFinite(age) ||
      age < -60 ||
      age > 900
    ) {
      throw new PaymentError(
        403,
        "Sign out and sign in again before changing payment settings."
      );
    }

    const allowedKeys =
      action === "remove"
        ? ["action", "method", "consent"]
        : [
            "action",
            "method",
            "consent",
            "merchantReference",
            ...(method === "bkash"
              ? ["credentials"]
              : []),
          ];

    if (
      Object.keys(body).some(
        (key) => !allowedKeys.includes(key)
      )
    ) {
      throw new PaymentError(
        400,
        "Unexpected configuration fields."
      );
    }

    if (
      action === "save" &&
      !canConfigure(uid)
    ) {
      throw new PaymentError(
        403,
        "Sandbox configuration is restricted to approved pilot accounts."
      );
    }

    const settingsRef = adminDb
      .collection("paymentSettings")
      .doc(uid)
      .collection("methods")
      .doc(method);

    const credentialRef = adminDb
      .collection("paymentCredentials")
      .doc(uid)
      .collection("methods")
      .doc(method);

    let merchantReference = "";

    let encrypted:
      ReturnType<typeof encryptPaymentCredentials>
      | null = null;

    const revision = randomUUID();

    if (action === "save") {

      if (
        typeof body.merchantReference !== "string" ||
        !/^[A-Za-z0-9_-]{3,80}$/.test(
          body.merchantReference
        )
      ) {
        throw new PaymentError(
          400,
          "Enter a valid sandbox merchant reference."
        );
      }

      merchantReference = body.merchantReference;

      // No arbitrary API URLs are accepted.
      // Nagad and DBBL remain draft-only until
      // their approved schemas are implemented.

      if (method === "bkash") {

        const input = body.credentials;

        if (
          !input ||
          typeof input !== "object" ||
          Array.isArray(input)
        ) {
          throw new PaymentError(
            400,
            "Sandbox API credentials are required."
          );
        }

        const source =
          input as Record<string, unknown>;

        const fields = [
          "appKey",
          "appSecret",
          "username",
          "password",
        ];

        if (
          Object.keys(source).length !== fields.length
        ) {
          throw new PaymentError(
            400,
            "Invalid credential fields."
          );
        }

        const credentials:
          Record<string, string> = {};

        for (const field of fields) {
          const value = source[field];

          if (
            typeof value !== "string" ||
            value.length < 1 ||
            value.length > 512 ||
            value !== value.trim() ||
            /[\r\n\u0000]/.test(value)
          ) {
            throw new PaymentError(
              400,
              "Invalid sandbox API credentials."
            );
          }

          credentials[field] = value;
        }

        encrypted = encryptPaymentCredentials(
          credentials,
          uid,
          method,
          revision
        );
      }
    }

    await adminDb.runTransaction(async (tx) => {

      const [profile, restriction, current] =
        await Promise.all([
          tx.get(
            adminDb.collection("users").doc(uid)
          ),
          tx.get(
            adminDb.collection("accountRestrictions")
              .doc(uid)
          ),
          tx.get(settingsRef),
        ]);

      if (
        !eligibleRole(profile.data()?.role) ||
        sessionRestricted(
          restriction.data(),
          authTime
        )
      ) {
        throw new PaymentError(
          403,
          "Your session is restricted."
        );
      }

      if (
        current.exists &&
        (
          current.data()?.ownerUid !== uid ||
          current.data()?.mode !== "sandbox" ||
          current.data()?.status !== "unverified" ||
          current.data()?.enabled !== false
        )
      ) {
        throw new PaymentError(
          409,
          "Existing configuration requires a separate migration."
        );
      }

      if (action === "remove") {
        tx.delete(settingsRef);
        tx.delete(credentialRef);
        return;
      }

      const now = Date.now();

      tx.set(settingsRef, {
        schemaVersion: 1,
        ownerUid: uid,
        method,
        mode: "sandbox",
        merchantReference,
        revision,
        status: "unverified",
        enabled: false,
        updatedAtMs: now,
      });

      if (encrypted) {
        tx.set(credentialRef, {
          ownerUid: uid,
          method,
          mode: "sandbox",
          revision,
          encrypted,
          updatedAtMs: now,
        });
      } else {
        tx.delete(credentialRef);
      }
    });

    return reply({
      message: action === "remove"
        ? "Payment configuration removed."
        : "Sandbox configuration saved. Gateway verification is still required.",
    });

  } catch (error) {
    return fail(error);
  }
}
