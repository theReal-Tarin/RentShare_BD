
import {
  isServiceType,
  isOfficialUtility,
  getServiceDefinition,
  getReviewRequirement,
  type ServiceType,
} from "./serviceCatalog";

// ========================================
// VERIFICATION TYPES
// ========================================

export type VerificationKind =
  | "business"
  | "credential";

export type VerificationStatus =
  | "unverified"
  | "pending"
  | "approved"
  | "rejected"
  | "withdrawn"
  | "revoked"
  | "expired"
  | "stale";

export type VerificationProviderKind =
  | "individual"
  | "business";

// ========================================
// VERIFICATION SUBJECT
// ========================================

export type VerificationSubject = {
  uid: string;

  verificationRevision: string;

  providerKind: VerificationProviderKind;

  serviceType: ServiceType;

  fullName: string;

  businessName: string | null;

  district: string;

  area: string;
};

// ========================================
// VERIFICATION POLICY
// ========================================

export type ServiceVerificationPolicy = {
  businessReviewRequired: boolean;

  credentialReviewRequired: boolean;

  businessReviewStatus: VerificationStatus;

  credentialReviewStatus: VerificationStatus;

  businessReviewed: boolean;

  credentialsReviewed: boolean;

  reviewRequirementsMet: boolean;
};

// ========================================
// SAFE DATA READING
// ========================================

function asRecord(
  value: unknown
): Record<string, unknown> {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return {};
  }

  return value as Record<string, unknown>;
}

function validText(
  value: unknown,
  minimum: number,
  maximum: number
): value is string {

  return (
    typeof value === "string" &&

    value.trim().length >= minimum &&

    value.length <= maximum
  );
}

function validTimestamp(
  value: unknown
): value is number {

  return (
    typeof value === "number" &&

    Number.isSafeInteger(value) &&

    value > 0
  );
}

// ========================================
// READ THE CURRENT VERIFICATION SUBJECT
// ========================================

export function getVerificationSubject(
  uid: string,
  listing: unknown
): VerificationSubject | null {

  const data = asRecord(listing);

  if (
    !/^[A-Za-z0-9_-]{1,128}$/.test(uid) ||

    data.uid !== uid ||

    !isServiceType(data.serviceType) ||

    isOfficialUtility(data.serviceType)
  ) {
    return null;
  }

  if (
    data.providerKind !== "individual" &&

    data.providerKind !== "business"
  ) {
    return null;
  }

  const definition =
    getServiceDefinition(data.serviceType);

  if (
    definition.providerKind !== "either" &&

    definition.providerKind !== data.providerKind
  ) {
    return null;
  }

  // Every verification application must be
  // bound to a server-generated identity revision.
  //
  // Changing the listing identity will generate
  // a new revision in the submission backend.

  if (
    typeof data.verificationRevision !== "string" ||

    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
      data.verificationRevision
    )
  ) {
    return null;
  }

  if (
    !validText(data.fullName, 2, 80) ||

    !validText(data.district, 2, 40) ||

    !validText(data.area, 2, 80)
  ) {
    return null;
  }

  let businessName: string | null = null;

  if (data.providerKind === "business") {

    if (
      !validText(data.businessName, 2, 100)
    ) {
      return null;
    }

    businessName = data.businessName;
  }

  return {

    uid,

    verificationRevision:
      data.verificationRevision,

    providerKind:
      data.providerKind,

    serviceType:
      data.serviceType,

    fullName:
      data.fullName,

    businessName,

    district:
      data.district,

    area:
      data.area,

  };
}

// ========================================
// COMPARE VERIFICATION SUBJECTS
// ========================================

export function matchesVerificationSubject(
  subject: VerificationSubject,
  storedSubject: unknown
): boolean {

  const stored = asRecord(storedSubject);

  return (

    stored.uid ===
      subject.uid &&

    stored.verificationRevision ===
      subject.verificationRevision &&

    stored.providerKind ===
      subject.providerKind &&

    stored.serviceType ===
      subject.serviceType &&

    stored.fullName ===
      subject.fullName &&

    stored.businessName ===
      subject.businessName &&

    stored.district ===
      subject.district &&

    stored.area ===
      subject.area

  );
}

// ========================================
// READ VERIFICATION STATUS
// ========================================

export function getVerificationStatus(
  subject: VerificationSubject | null,

  verification: unknown,

  kind: VerificationKind,

  nowMs: number
): VerificationStatus {

  const data = asRecord(verification);

  if (
    !subject ||
    !validTimestamp(nowMs)
  ) {
    return "unverified";
  }

  if (
    data.uid !== subject.uid ||

    data.reviewKind !== kind
  ) {
    return "unverified";
  }

  if (
    !matchesVerificationSubject(
      subject,
      data.subject
    )
  ) {
    return "stale";
  }

  // A business review must never be reused
  // for an individual provider.

  if (
    kind === "business" &&

    subject.providerKind !== "business"
  ) {
    return "unverified";
  }

  switch (data.status) {

    case "pending":
      return "pending";

    case "rejected":
      return "rejected";

    case "withdrawn":
      return "withdrawn";

    case "revoked":
      return "revoked";

    case "expired":
      return "expired";

    case "approved": {

      if (
        !validTimestamp(data.reviewedAtMs) ||

        !validTimestamp(data.expiresAtMs) ||

        data.reviewedAtMs > nowMs ||

        data.expiresAtMs <= data.reviewedAtMs
      ) {
        return "unverified";
      }

      if (
        data.expiresAtMs <= nowMs
      ) {
        return "expired";
      }

      return "approved";
    }

    default:
      return "unverified";
  }
}

// ========================================
// SERVICE VERIFICATION REQUIREMENTS
// ========================================

export function getServiceVerificationPolicy(
  uid: string,

  listing: unknown,

  businessVerification: unknown,

  credentialVerification: unknown,

  nowMs: number
): ServiceVerificationPolicy {

  const data = asRecord(listing);

  const denied: ServiceVerificationPolicy = {

    businessReviewRequired: false,

    credentialReviewRequired: false,

    businessReviewStatus: "unverified",

    credentialReviewStatus: "unverified",

    businessReviewed: false,

    credentialsReviewed: false,

    reviewRequirementsMet: false,

  };

  if (
    data.uid !== uid ||

    !isServiceType(data.serviceType) ||

    isOfficialUtility(data.serviceType)
  ) {
    return denied;
  }

  if (
    data.providerKind !== "individual" &&

    data.providerKind !== "business"
  ) {
    return denied;
  }

  const definition =
    getServiceDefinition(data.serviceType);

  if (
    definition.providerKind !== "either" &&

    definition.providerKind !== data.providerKind
  ) {
    return denied;
  }

  const requirement =
    getReviewRequirement(data.serviceType);

  // ======================================
  // DETERMINE REQUIRED REVIEWS
  // ======================================

  const businessReviewRequired =

    data.providerKind === "business" ||

    requirement === "business";

  const credentialReviewRequired =

    requirement === "credentials";

  const subject =
    getVerificationSubject(
      uid,
      data
    );

  // ======================================
  // CHECK CURRENT REVIEW STATUS
  // ======================================

  const businessReviewStatus =
    getVerificationStatus(

      subject,

      businessVerification,

      "business",

      nowMs
    );

  const credentialReviewStatus =
    getVerificationStatus(

      subject,

      credentialVerification,

      "credential",

      nowMs
    );

  // ======================================
  // APPROVED BADGES
  // ======================================

  const restricted =

    data.moderationBlocked === true;

  const businessReviewed =

    !restricted &&

    data.providerKind === "business" &&

    businessReviewStatus === "approved";

  const credentialsReviewed =

    !restricted &&

    credentialReviewRequired &&

    credentialReviewStatus === "approved";

  // ======================================
  // REVIEW REQUIREMENTS MET
  // ======================================

  const reviewRequirementsMet =

    subject !== null &&

    !restricted &&

    validTimestamp(nowMs) &&

    (
      !businessReviewRequired ||

      businessReviewed
    ) &&

    (
      !credentialReviewRequired ||

      credentialsReviewed
    );

  return {

    businessReviewRequired,

    credentialReviewRequired,

    businessReviewStatus,

    credentialReviewStatus,

    businessReviewed,

    credentialsReviewed,

    reviewRequirementsMet,

  };
}
