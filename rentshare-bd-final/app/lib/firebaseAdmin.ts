
import "server-only";
import { sessionRestricted } from "./secureRequest";
import {
  cert,
  getApps,
  initializeApp,
} from "firebase-admin/app";

import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

export function getAdminServices() {
  const projectId =
    process.env.FIREBASE_ADMIN_PROJECT_ID;

  if (process.env.NODE_ENV === "production" && (
    process.env.FIRESTORE_EMULATOR_HOST !== undefined ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== undefined ||
    process.env.FIREBASE_DATABASE_EMULATOR_HOST !== undefined ||
    projectId?.startsWith("demo-") ||
    projectId !== process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
  )) {
    throw new Error("Unsafe Firebase project configuration.");
  }
  const clientEmail =
    process.env.FIREBASE_ADMIN_CLIENT_EMAIL;

  const privateKey =
    process.env.FIREBASE_ADMIN_PRIVATE_KEY
      ?.replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      "Firebase Admin configuration is missing."
    );
  }

  const app =
    getApps().find(
      (item) => item.name === "rentshare-admin"
    ) ??
    initializeApp(
      {
        projectId,
        credential: cert({
          projectId,
          clientEmail,
          privateKey,
        }),
      },
      "rentshare-admin"
    );

  return {
    adminAuth: getAuth(app),
    adminDb: getFirestore(app),
  };
}
export async function isAccountRestricted(
  uid: string,
  authTime: number
) {
  const { adminDb } = getAdminServices();

  const snapshot = await adminDb
    .collection("accountRestrictions")
    .doc(uid)
    .get();

  return sessionRestricted(snapshot.data(), authTime);
}
