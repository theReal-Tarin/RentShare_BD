import { legacyPaymentsIsolated } from "../../lib/legacyPaymentIsolation";
import { NextResponse } from "next/server";
import { createHmac } from "node:crypto";

import {
  getAdminServices,
} from "../../lib/firebaseAdmin";

import {
  readSecureJson,
  RequestInputError,
  sessionRestricted,
} from "../../lib/secureRequest";

import {
  decryptPaymentCredentials,
} from "../../lib/paymentEncryption";

class ConnectionError extends Error {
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

function grantEndpoint() {
  const configured =
    process.env.BKASH_SANDBOX_GRANT_URL ?? "";

  let url: URL;

  try {
    url = new URL(configured);
  } catch {
    throw new ConnectionError(
      503,
      "Official bKash sandbox endpoint is not configured."
    );
  }

  if (
    url.protocol !== "https:" ||
    !url.hostname.endsWith(".sandbox.bka.sh") ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash ||
    !url.pathname.endsWith(
      "/tokenized/checkout/token/grant"
    )
  ) {
    throw new ConnectionError(
      503,
      "Invalid sandbox gateway endpoint."
    );
  }

  return url.toString();
}

export async function POST(request: Request) {
  // Retired sandbox endpoints must never run in a production deployment.
  if (!legacyPaymentsIsolated()) return reply({ error: "Legacy payment operations are unavailable." }, 410);
  try {
    const header =
      request.headers.get("authorization");

    if (!header?.startsWith("Bearer ")) {
      return reply({
        error: "Please sign in first.",
      }, 401);
    }

    const { adminAuth, adminDb } =
      getAdminServices();

    const token = await adminAuth
      .verifyIdToken(header.slice(7), true)
      .catch(() => null);

    if (
      !token ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(token.uid)
    ) {
      return reply({
        error: "Invalid session.",
      }, 401);
    }

    const uid = token.uid;

    const age =
      Date.now() / 1000 - token.auth_time;

    if (
      token.email_verified !== true ||
      !Number.isFinite(age) ||
      age < -60 ||
      age > 900
    ) {
      return reply({
        error: "Sign out and sign in again.",
      }, 403);
    }

    const allowed = (
      process.env.PAYMENT_SANDBOX_ALLOWED_UIDS ?? ""
    )
      .split(",")
      .map((value) => value.trim())
      .includes(uid);

    if (
      !allowed ||
      process.env.PAYMENT_SETTINGS_ENABLED !== "true" ||
      process.env.PAYMENT_LIVE_ENABLED !== "false" ||
      process.env.BKASH_SANDBOX_CONNECTION_ENABLED !== "true"
    ) {
      return reply({
        error: "Sandbox connection testing is disabled.",
      }, 403);
    }

    const body = await readSecureJson(request, 1000);

    if (
      Object.keys(body).length !== 1 ||
      body.consent !== true
    ) {
      return reply({
        error: "Connection consent is required.",
      }, 400);
    }

    const endpoint = grantEndpoint();

    const settingsRef = adminDb
      .collection("paymentSettings")
      .doc(uid)
      .collection("methods")
      .doc("bkash");

    const credentialsRef = adminDb
      .collection("paymentCredentials")
      .doc(uid)
      .collection("methods")
      .doc("bkash");

    const profileRef =
      adminDb.collection("users").doc(uid);

    const restrictionRef =
      adminDb.collection("accountRestrictions").doc(uid);

    // Reserve a rate-limited connection attempt.

    const configuration =
      await adminDb.runTransaction(async (tx) => {

        const [profile, restriction, settings, stored] =
          await Promise.all([
            tx.get(profileRef),
            tx.get(restrictionRef),
            tx.get(settingsRef),
            tx.get(credentialsRef),
          ]);

        const role = profile.data()?.role;

        if (
          (
            role !== "landlord" &&
            role !== "service_provider"
          ) ||
          sessionRestricted(
            restriction.data(),
            token.auth_time
          )
        ) {
          throw new ConnectionError(
            403,
            "Merchant access required."
          );
        }

        const s = settings.data();
        const c = stored.data();

        if (
          !s || !c ||
          s.ownerUid !== uid ||
          c.ownerUid !== uid ||
          s.method !== "bkash" ||
          c.method !== "bkash" ||
          s.mode !== "sandbox" ||
          c.mode !== "sandbox" ||
          s.status !== "unverified" ||
          s.enabled !== false ||
          typeof s.revision !== "string" ||
          c.revision !== s.revision
        ) {
          throw new ConnectionError(
            409,
            "Save your bKash sandbox configuration first."
          );
        }

        const credentials = decryptPaymentCredentials(
          c.encrypted,
          uid,
          "bkash",
          s.revision
        );

        const fingerprint = createHmac(
          "sha256",
          process.env.PAYMENT_CREDENTIAL_KEY!
        )
          .update(credentials.appKey)
          .digest("hex");

        const usage = adminDb.collection(
          "paymentGatewayUsage"
        );

        const userRef = usage.doc(`bkash_user_${uid}`);

        const merchantRef =
          usage.doc(`bkash_merchant_${fingerprint}`);

        const [userUsage, merchantUsage] =
          await Promise.all([
            tx.get(userRef),
            tx.get(merchantRef),
          ]);

        const now = Date.now();

        for (const record of [userUsage, merchantUsage]) {
          if (record.exists) {
            const last = record.data()?.lastAttemptMs;

            if (
              !Number.isSafeInteger(last) ||
              now - last < 3600000
            ) {
              throw new ConnectionError(
                429,
                "Wait one hour before another connection test."
              );
            }
          }
        }

        tx.set(userRef, { lastAttemptMs: now });
        tx.set(merchantRef, { lastAttemptMs: now });

        return {
          credentials,
          revision: s.revision as string,
        };
      });

    // Genuine request to the official sandbox API.
    // Never follow redirects carrying merchant secrets.

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        username: configuration.credentials.username,
        password: configuration.credentials.password,
      },
      body: JSON.stringify({
        app_key: configuration.credentials.appKey,
        app_secret: configuration.credentials.appSecret,
      }),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });

    if (!response.ok) {
      await response.body?.cancel();

      return reply({
        error: "bKash rejected the connection request.",
      }, 502);
    }

    // Limit the gateway response size.

    const reader = response.body?.getReader();

    if (!reader) {
      throw new ConnectionError(
        502,
        "Empty gateway response."
      );
    }

    const chunks: Uint8Array[] = [];
    let total = 0;

    try {
      while (true) {
        const item = await reader.read();

        if (item.done) break;

        total += item.value.byteLength;

        if (total > 65536) {
          await reader.cancel();

          throw new ConnectionError(
            502,
            "Invalid gateway response."
          );
        }

        chunks.push(item.value);
      }
    } finally {
      reader.releaseLock();
    }

    const result = JSON.parse(
      Buffer.concat(chunks).toString("utf8")
    );

    const expires = Number(result?.expires_in);

    if (
      typeof result?.id_token !== "string" ||
      result.id_token.length < 1 ||
      result.id_token.length > 16000 ||
      !Number.isSafeInteger(expires) ||
      expires <= 0 ||
      (
        result.statusCode !== undefined &&
        result.statusCode !== "0000"
      )
    ) {
      return reply({
        error: "bKash sandbox authentication failed.",
      }, 502);
    }

    // Ensure configuration did not change during
    // the external gateway request.

    await adminDb.runTransaction(async (tx) => {

      const [current, profile, restriction] =
        await Promise.all([
          tx.get(settingsRef),
          tx.get(profileRef),
          tx.get(restrictionRef),
        ]);

      if (
        current.data()?.revision !== configuration.revision ||
        current.data()?.status !== "unverified" ||
        current.data()?.enabled !== false ||
        !["landlord", "service_provider"].includes(
          profile.data()?.role
        ) ||
        sessionRestricted(
          restriction.data(),
          token.auth_time
        )
      ) {
        throw new ConnectionError(
          409,
          "Configuration or account access changed."
        );
      }

      tx.update(settingsRef, {
        sandboxAuthCheckedAtMs: Date.now(),
      });
    });

    // Tokens are never returned to the browser.

    return reply({
      connected: true,
      mode: "sandbox",
      merchantVerified: false,
      checkoutEnabled: false,
      message:
        "bKash sandbox authentication succeeded. No payment was initiated.",
    });

  } catch (error) {
    if (
      error instanceof ConnectionError ||
      error instanceof RequestInputError
    ) {
      return reply({
        error: error.message,
      }, error.status);
    }

    return reply({
      error: "Unable to connect to the bKash sandbox.",
    }, 502);
  }
}
