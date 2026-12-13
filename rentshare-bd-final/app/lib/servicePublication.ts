import {
  isServiceType,
  isOfficialUtility,
  getServiceDefinition,
} from "./serviceCatalog";

import {
  getServiceVerificationPolicy,
} from "./serviceVerification";

// ========================================
// PUBLICATION FEATURE SWITCH
// ========================================

export function reviewPublicationEnabled(): boolean {
  return (
    process.env.HOME_SERVICES_ENABLED === "true" &&
    process.env.SERVICE_VERIFICATION_ENABLED === "true" &&
    process.env.SERVICE_CATALOG_PUBLISH_ENABLED === "true" &&
    process.env.SERVICE_REVIEW_PUBLICATION_ENABLED === "true"
  );
}

// ========================================
// REVIEW REQUIREMENTS
// ========================================

export function requiresServiceReview(
  serviceType: unknown,
  providerKind: unknown
): boolean {

  if (
    !isServiceType(serviceType) ||
    isOfficialUtility(serviceType)
  ) {
    return false;
  }

  const definition =
    getServiceDefinition(serviceType);

  return (
    providerKind === "business" ||
    definition.review === "business" ||
    definition.review === "credentials"
  );
}

// ========================================
// PUBLICATION AUTHORIZATION
// ========================================

export function getReviewPublicationRestriction(
  uid: string,
  listing: unknown,
  businessVerification: unknown,
  credentialVerification: unknown,
  nowMs: number
): string | null {

  if (
    !listing ||
    typeof listing !== "object" ||
    Array.isArray(listing)
  ) {
    return "Invalid service listing.";
  }

  const data =
    listing as Record<string, unknown>;

  if (
    data.uid !== uid ||
    !isServiceType(data.serviceType)
  ) {
    return "Invalid service listing.";
  }

  if (isOfficialUtility(data.serviceType)) {
    return "Official utilities are managed through an administrator-controlled directory.";
  }

  if (data.moderationBlocked === true) {
    return "This service listing is restricted.";
  }

  if (data.adultConfirmed !== true) {
    return "Adult confirmation is required.";
  }

  if (!reviewPublicationEnabled()) {
    return "Reviewed service publication is currently disabled.";
  }

  const policy =
    getServiceVerificationPolicy(
      uid,
      data,
      businessVerification,
      credentialVerification,
      nowMs
    );

  if (
    policy.businessReviewRequired &&
    !policy.businessReviewed
  ) {
    return "Current business registration review is required before publication.";
  }

  if (
    policy.credentialReviewRequired &&
    !policy.credentialsReviewed
  ) {
    return "Current professional credential review is required before publication.";
  }

  if (!policy.reviewRequirementsMet) {
    return "The current listing does not meet verification requirements.";
  }

  return null;
}
