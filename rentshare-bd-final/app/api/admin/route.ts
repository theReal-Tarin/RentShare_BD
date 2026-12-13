
import { NextResponse } from "next/server";
import { readSecureJson, RequestInputError } from "../../lib/secureRequest";
import { FieldValue } from "firebase-admin/firestore";

import {
  getAdminServices,
  isAccountRestricted,
} from "../../lib/firebaseAdmin";

// =========================================
// CONFIGURATION
// =========================================

const reportCategories = [
  "Misleading details",
  "Suspicious payment request",
  "Inappropriate content",
  "Duplicate listing",
  "Other",
];

class ApiError extends Error {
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

function adminUIDs() {
  return (process.env.ADMIN_ALLOWED_UIDS ?? "")
    .split(",")
    .map((uid) => uid.trim())
    .filter(Boolean);
}

// =========================================
// AUTHENTICATION AND AUTHORIZATION
// =========================================

async function authenticate(request: Request) {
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
        "Invalid session. Sign in again."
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
      "Account restricted. Please contact support."
    );
  }

  return {
    ...services,
    uid: token.uid,
    isAdmin: adminUIDs().includes(token.uid),
  };
}

// =========================================
// ERROR HANDLING
// =========================================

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

  console.error("Admin API diagnostic:", {
    name:
      error instanceof Error
        ? error.name
        : "UnknownError",

    code:
      (error as { code?: string })?.code,
  });

  return reply(
    { error: "Unable to complete request." },
    500
  );
}

// =========================================
// GET: ADMINISTRATOR DASHBOARD
// =========================================

export async function GET(request: Request) {
  try {
    const {
      adminAuth,
      adminDb,
      isAdmin,
    } = await authenticate(request);

    if (!isAdmin) {
      return reply({
        allowed: false,
      });
    }

    const [
      usersCount,
      propertiesCount,
      availableCount,
      roommatesCount,
      reportsCount,
      usersSnapshot,
      propertiesSnapshot,
      reportsSnapshot,
    ] = await Promise.all([

      adminDb
        .collection("users")
        .count()
        .get(),

      adminDb
        .collection("properties")
        .count()
        .get(),

      adminDb
        .collection("properties")
        .where("available", "==", true)
        .count()
        .get(),

      adminDb
        .collection("roommateProfiles")
        .where("active", "==", true)
        .count()
        .get(),

      adminDb
        .collection("propertyReports")
        .where("status", "==", "open")
        .count()
        .get(),

      adminDb
        .collection("users")
        .orderBy("createdAt", "desc")
        .limit(50)
        .get(),

      adminDb
        .collection("properties")
        .orderBy("createdAt", "desc")
        .limit(50)
        .get(),

      adminDb
        .collection("propertyReports")
        .orderBy("createdAt", "desc")
        .limit(50)
        .get(),

    ]);

    const authRecords =
      usersSnapshot.empty
        ? []
        : (
            await adminAuth.getUsers(
              usersSnapshot.docs.map(
                (item) => ({
                  uid: item.id,
                })
              )
            )
          ).users;

    const authMap = new Map(
      authRecords.map(
        (user) => [user.uid, user]
      )
    );

    return reply({
      allowed: true,

      // Real application statistics

      stats: {
        users:
          usersCount.data().count,

        properties:
          propertiesCount.data().count,

        available:
          availableCount.data().count,

        roommates:
          roommatesCount.data().count,

        reports:
          reportsCount.data().count,
      },

      // Registered user information

      users: usersSnapshot.docs.map((item) => {
        const data = item.data();
        const account = authMap.get(item.id);

        return {
          id: item.id,
          name: data.fullName,
          role: data.role,

          disabled:
            account?.disabled ?? null,

          verified:
            account?.emailVerified ?? false,

          protected:
            adminUIDs().includes(item.id),
        };
      }),

      // Property management

      properties: propertiesSnapshot.docs.map(
        (item) => {
          const data = item.data();

          return {
            id: item.id,
            title: data.title,
            district: data.district,
            area: data.area,
            rent: data.rent,

            available:
              data.available === true,

            blocked:
              data.moderationBlocked === true,
          };
        }
      ),

      // Safety reports

      reports: reportsSnapshot.docs.map(
        (item) => {
          const data = item.data();

          return {
            id: item.id,
            propertyId: data.propertyId,
            title: data.title,
            category: data.category,
            status: data.status,
          };
        }
      ),

    });

  } catch (error) {
    return handleError(error);
  }
}

// =========================================
// POST: REPORTS AND ADMINISTRATOR ACTIONS
// =========================================

export async function POST(request: Request) {
  try {
    const {
      adminAuth,
      adminDb,
      uid,
      isAdmin,
    } = await authenticate(request);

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

    const id =
      typeof body.id === "string"
        ? body.id
        : "";

    if (
      !id ||
      id.length > 300 ||
      id.includes("/") ||
      id === "." ||
      id === ".."
    ) {
      throw new ApiError(
        400,
        "Invalid record ID."
      );
    }

    // =====================================
    // REPORT A PROPERTY
    // =====================================

    if (action === "report-property") {
      if (
        !/^[A-Za-z0-9]{20}$/.test(id) ||
        typeof body.category !== "string" ||
        !reportCategories.includes(body.category)
      ) {
        throw new ApiError(
          400,
          "Invalid report."
        );
      }

      const profile = await adminDb
        .collection("users")
        .doc(uid)
        .get();

      if (!profile.exists) {
        throw new ApiError(
          403,
          "Complete your profile first."
        );
      }

      const propertyRef = adminDb
        .collection("properties")
        .doc(id);

      const reportRef = adminDb
        .collection("propertyReports")
        .doc(`${id}_${uid}`);

      await adminDb.runTransaction(async (tx) => {
        const property = await tx.get(propertyRef);
        const existing = await tx.get(reportRef);

        if (
          !property.exists ||
          property.data()?.available !== true ||
          property.data()?.moderationBlocked === true
        ) {
          throw new ApiError(
            404,
            "This listing is no longer available."
          );
        }

        if (property.data()?.ownerId === uid) {
          throw new ApiError(
            400,
            "You cannot report your own listing."
          );
        }

        if (existing.exists) {
          throw new ApiError(
            409,
            "You already reported this listing."
          );
        }

        tx.create(reportRef, {
          propertyId: id,
          title: property.data()?.title,
          reporterId: uid,
          category: body.category,
          status: "open",
          createdAt: FieldValue.serverTimestamp(),
        });
      });

      return reply({
        message:
          "Report submitted for review.",
      });
    }

    // =====================================
    // REQUIRE ADMINISTRATOR ACCESS
    // =====================================

    if (!isAdmin) {
      throw new ApiError(
        403,
        "Administrator access required."
      );
    }

    // =====================================
    // BLOCK OR UNBLOCK PROPERTY
    // =====================================

    if (
      action === "block-property" ||
      action === "unblock-property"
    ) {
      const ref = adminDb
        .collection("properties")
        .doc(id);

      await adminDb.runTransaction(async (tx) => {
        const snapshot = await tx.get(ref);

        if (!snapshot.exists) {
          throw new ApiError(
            404,
            "Property not found."
          );
        }

        if (
          action === "unblock-property" &&
          snapshot.data()?.moderationBlocked !== true
        ) {
          throw new ApiError(
            400,
            "This property is not blocked."
          );
        }

        tx.update(ref, {
          moderationBlocked:
            action === "block-property",

          available: false,

          moderatedBy: uid,

          moderatedAt:
            FieldValue.serverTimestamp(),
        });
      });

      return reply({
        message:
          action === "block-property"
            ? "Property blocked and hidden."
            : "Block removed. The owner may republish.",
      });
    }

    // =====================================
    // DISABLE OR ENABLE USER ACCOUNT
    // =====================================

    if (
      action === "disable-user" ||
      action === "enable-user"
    ) {

      // Protect all authorized administrators.

      if (adminUIDs().includes(id)) {
        throw new ApiError(
          403,
          "Administrator accounts are protected."
        );
      }

      const profile = await adminDb
        .collection("users")
        .doc(id)
        .get();

      if (!profile.exists) {
        throw new ApiError(
          404,
          "User profile not found."
        );
      }

      const restrictionRef = adminDb
        .collection("accountRestrictions")
        .doc(id);

      const disabled =
        action === "disable-user";

      if (disabled) {

        // Restrict direct Firestore access first.

        await restrictionRef.set({
          disabled: true,

          minAuthTime:
            Math.floor(Date.now() / 1000),

          updatedBy: uid,

          updatedAt:
            FieldValue.serverTimestamp(),
        });

        // Prevent new Firebase sign-ins.

        await adminAuth.updateUser(id, {
          disabled: true,
        });

        // Revoke existing refresh tokens.

        await adminAuth.revokeRefreshTokens(id);

      } else {

        // Restore Firebase authentication.

        await adminAuth.updateUser(id, {
          disabled: false,
        });

        // Invalidate previous sessions.

        await adminAuth.revokeRefreshTokens(id);

        // Permit new authenticated sessions.

        await restrictionRef.set({
          disabled: false,

          minAuthTime:
            Math.floor(Date.now() / 1000),

          updatedBy: uid,

          updatedAt:
            FieldValue.serverTimestamp(),
        });
      }

      return reply({
        message: disabled
          ? "Account disabled and database access restricted."
          : "Account enabled. The user must sign in again.",
      });
    }

    // =====================================
    // RESOLVE OR DISMISS SAFETY REPORT
    // =====================================

    if (
      action === "resolve-report" ||
      action === "dismiss-report"
    ) {
      const ref = adminDb
        .collection("propertyReports")
        .doc(id);

      await adminDb.runTransaction(async (tx) => {
        const report = await tx.get(ref);

        if (!report.exists) {
          throw new ApiError(
            404,
            "Report not found."
          );
        }

        if (report.data()?.status !== "open") {
          throw new ApiError(
            409,
            "This report was already reviewed."
          );
        }

        tx.update(ref, {
          status:
            action === "resolve-report"
              ? "resolved"
              : "dismissed",

          reviewedBy: uid,

          reviewedAt:
            FieldValue.serverTimestamp(),
        });
      });

      return reply({
        message:
          "Report reviewed.",
      });
    }

    // =====================================
    // UNKNOWN ACTION
    // =====================================

    throw new ApiError(
      400,
      "Unknown admin action."
    );

  } catch (error) {
    return handleError(error);
  }
}
