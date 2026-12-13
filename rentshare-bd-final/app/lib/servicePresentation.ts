
type UnknownRecord = Record<string, unknown>;

export type ServicePresentation = {
  photoUrl: string | null;
  identityReviewed: boolean;
};

function asRecord(
  value: unknown
): UnknownRecord {
  if (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  ) {
    return value as UnknownRecord;
  }

  return {};
}

// ========================================
// VALIDATE PROFILE PHOTO URL
// ========================================

function safeProfilePhotoUrl(
  value: unknown
): string | null {
  const cloudName =
    process.env.CLOUDINARY_CLOUD_NAME;

  if (
    !cloudName ||
    typeof value !== "string" ||
    value.length > 2000
  ) {
    return null;
  }

  try {
    const url = new URL(value);

    if (
      url.protocol !== "https:" ||
      url.hostname !== "res.cloudinary.com" ||
      url.username ||
      url.password ||
      url.port
    ) {
      return null;
    }

    if (
      !url.pathname.startsWith(
        `/${cloudName}/image/upload/`
      )
    ) {
      return null;
    }

    if (
      !url.pathname.includes(
        "/rentshare-bd/profile/"
      )
    ) {
      return null;
    }

    return url.toString();

  } catch {
    return null;
  }
}

// ========================================
// SAFE PROVIDER PRESENTATION
// SERVER-SIDE USE ONLY
// ========================================

export function getServicePresentation(
  userData: unknown,
  listingData: unknown,
  identityData: unknown
): ServicePresentation {
  const user = asRecord(userData);

  const listing = asRecord(listingData);

  const identity = asRecord(identityData);

  // Only dedicated service provider accounts.

  if (user.role !== "service_provider") {
    return {
      photoUrl: null,
      identityReviewed: false,
    };
  }

  // Profile photograph requires explicit consent.

  const profilePhoto =
    asRecord(user.profilePhoto);

  const photoUrl =
    listing.showProfilePhoto === true
      ? safeProfilePhotoUrl(
          profilePhoto.url
        )
      : null;

  // Read current identity-review status.
  // Never read or return NID document images.

  const identityReviewed =
    listing.showIdentityReview === true &&
    identity.method === "nid-document" &&
    identity.status === "approved";

  return {
    photoUrl,
    identityReviewed,
  };
}
