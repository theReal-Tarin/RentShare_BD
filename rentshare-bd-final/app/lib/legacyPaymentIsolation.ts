import "server-only";

// Even a development build must not write test data to a real Firebase project.
export function legacyPaymentsIsolated(): boolean {
  const project=process.env.FIREBASE_ADMIN_PROJECT_ID;
  return process.env.NODE_ENV==="development" &&
    project==="demo-rentshare-security" &&
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID===project &&
    process.env.FIRESTORE_EMULATOR_HOST==="127.0.0.1:8187" &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST==="127.0.0.1:9099" &&
    process.env.PAYMENT_LIVE_ENABLED==="false" &&
    process.env.PAYMENT_PRODUCTION_INVOICES_ENABLED!=="true" &&
    process.env.PAYMENT_PRODUCTION_ONBOARDING_ENABLED!=="true";
}
