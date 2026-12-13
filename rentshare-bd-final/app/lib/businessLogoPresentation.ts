
import {
  readBusinessLogo,
} from "./businessLogo";

import {
  isServiceType,
  isOfficialUtility,
} from "./serviceCatalog";

// ========================================
// TYPES
// ========================================

export type BusinessLogoPresentation = {
  businessLogoUrl: string | null;
  hasStoredBusinessLogo: boolean;
  showBusinessLogo: boolean;
};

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

// ========================================
// VALIDATE CURRENT BUSINESS LOGO
// ========================================

export function getCurrentBusinessLogo(
  uid: string,
  listing: unknown
) {

  const data = asRecord(listing);

  if (
    data.uid !== uid ||

    data.providerKind !== "business" ||

    typeof data.businessName !== "string" ||

    data.businessName.trim().length < 2 ||

    !isServiceType(data.serviceType) ||

    isOfficialUtility(data.serviceType)
  ) {
    return null;
  }

  // The logo must belong to the current
  // saved business name and service category.

  if (
    data.businessLogoBusinessName !==
      data.businessName ||

    data.businessLogoServiceType !==
      data.serviceType
  ) {
    return null;
  }

  return readBusinessLogo(
    uid,
    data.businessLogo
  );
}

// ========================================
// OWNER-ONLY LOGO PRESENTATION
// ========================================

export function getOwnBusinessLogoPresentation(
  uid: string,
  listing: unknown
): BusinessLogoPresentation {

  const data = asRecord(listing);

  const logo =
    getCurrentBusinessLogo(
      uid,
      data
    );

  // Consent must refer to the exact image.
  // Replacing a logo invalidates old consent.

  const consentValid =
    logo !== null &&

    data.showBusinessLogo === true &&

    data.businessLogoConsentPublicId ===
      logo.publicId;

  return {

    businessLogoUrl:
      logo?.url ?? null,

    hasStoredBusinessLogo:
      data.businessLogo != null,

    showBusinessLogo:
      consentValid,

  };
}

// ========================================
// PUBLIC MARKETPLACE LOGO
// ========================================

export function getPublicBusinessLogoUrl(
  uid: string,
  listing: unknown,
  businessPublicationApproved = false
): string | null {

  const data = asRecord(listing);

  // This argument must come from trusted
  // server-side publication checks.
  //
  // Never use a value supplied by the client.

  if (
    businessPublicationApproved !== true ||

    data.available !== true ||

    data.moderationBlocked === true
  ) {
    return null;
  }

  const presentation =
    getOwnBusinessLogoPresentation(
      uid,
      data
    );

  if (!presentation.showBusinessLogo) {
    return null;
  }

  return presentation.businessLogoUrl;
}
