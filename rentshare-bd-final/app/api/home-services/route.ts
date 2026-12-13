
import {
  randomUUID as createVerificationRevision,
} from "node:crypto";

import {
  getVerificationSubject,
  matchesVerificationSubject,
} from "../../lib/serviceVerification";

import {
  reviewPublicationEnabled,
  requiresServiceReview,
  getReviewPublicationRestriction,
} from "../../lib/servicePublication";

import {
  getServiceVerificationPolicy,
} from "../../lib/serviceVerification";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import {
  getCurrentBusinessLogo,
  getOwnBusinessLogoPresentation,
  getPublicBusinessLogoUrl,
} from "../../lib/businessLogoPresentation";
import {
  getAdminServices,
  isAccountRestricted,
} from "../../lib/firebaseAdmin";

import {
  canPublishServices,
  canHireServices,
} from "../../lib/roles";

import {
  getServicePresentation,
} from "../../lib/servicePresentation";

import {
  isServiceType,
  getServiceDefinition,
  isOfficialUtility,
  type ServiceType,
} from "../../lib/serviceCatalog";

import {
  validateServiceDetails,
  readServiceDetails,
} from "../../lib/serviceDetails";

// ========================================
// CONFIGURATION
// ========================================

const COLLECTION = "serviceProviders";

type ListingProviderKind =
  | "individual"
  | "business";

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

// ========================================
// LEGACY LISTING COMPATIBILITY
// ========================================

function isLegacyService(
  type: unknown
): boolean {
  return (
    type === "maid" ||
    type === "cook" ||
    type === "both"
  );
}

function expandedPublicationEnabled() {
  return (
    process.env.SERVICE_CATALOG_PUBLISH_ENABLED
      === "true"
  );
}

// ========================================
// AUTHENTICATION
// ========================================

async function authenticate(request: Request) {
  const header =
    request.headers.get("authorization");

  if (!header?.startsWith("Bearer ")) {
    throw new ApiError(
      401,
      "Please sign in first."
    );
  }

  const services = getAdminServices();

  const token = await services.adminAuth
    .verifyIdToken(header.slice(7), true)
    .catch(() => {
      throw new ApiError(
        401,
        "Invalid session. Please sign in again."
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
      "Your account is restricted."
    );
  }

  if (
    process.env.HOME_SERVICES_ENABLED !== "true"
  ) {
    throw new ApiError(
      503,
      "Home services is currently unavailable."
    );
  }

  const snapshot = await services.adminDb
    .collection("users")
    .doc(token.uid)
    .get();

  const profile = snapshot.data();

  if (!profile) {
    throw new ApiError(
      403,
      "Complete your profile first."
    );
  }

  if (
    !canPublishServices(profile.role) &&
    !canHireServices(profile.role)
  ) {
    throw new ApiError(
      403,
      "Invalid account role."
    );
  }

  return {
    ...services,
    uid: token.uid,
    authTime: token.auth_time,
    profile,
  };
}

// ========================================
// INPUT VALIDATION
// ========================================

function cleanText(
  value: unknown,
  label: string,
  minimum: number,
  maximum: number
): string {
  if (typeof value !== "string") {
    throw new ApiError(
      400,
      `Please enter ${label}.`
    );
  }

  const text = value.trim();

  if (
    text.length < minimum ||
    text.length > maximum
  ) {
    throw new ApiError(
      400,
      `${label} must contain ${minimum}-${maximum} characters.`
    );
  }

  return text;
}

function integer(
  value: unknown,
  label: string,
  minimum: number,
  maximum: number
): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new ApiError(
      400,
      `${label} must be between ${minimum} and ${maximum}.`
    );
  }

  return value;
}

function optionalBoolean(
  value: unknown,
  label: string
): boolean {
  if (value === undefined) {
    return false;
  }

  if (typeof value !== "boolean") {
    throw new ApiError(
      400,
      `Invalid ${label} setting.`
    );
  }

  return value;
}

// ========================================
// PRIVATE CONTACT INFORMATION FILTER
// ========================================

function containsContactInformation(
  value: string
): boolean {
  const normalized = value.replace(
    /[০-৯]/g,
    (digit) =>
      String("০১২৩৪৫৬৭৮৯".indexOf(digit))
  );

  return (
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
      .test(normalized) ||

    /(?:\+?88[\s-]*)?01[3-9](?:[\s-]*[0-9]){8}/
      .test(normalized) ||

    /[0-9]{10,}/
      .test(normalized.replace(/[\s-]/g, ""))
  );
}

// ========================================
// PROVIDER KIND VALIDATION
// ========================================

function validateProviderKind(
  value: unknown,
  serviceType: ServiceType
): ListingProviderKind {
  const definition =
    getServiceDefinition(serviceType);

  const kind =
    value === undefined &&
    isLegacyService(serviceType)
      ? "individual"
      : value;

  if (
    kind !== "individual" &&
    kind !== "business"
  ) {
    throw new ApiError(
      400,
      "Select Individual Provider or Business Provider."
    );
  }

  if (
    definition.providerKind === "individual" &&
    kind !== "individual"
  ) {
    throw new ApiError(
      400,
      "This category requires an individual provider."
    );
  }

  if (
    definition.providerKind === "business" &&
    kind !== "business"
  ) {
    throw new ApiError(
      400,
      "This category requires a business provider."
    );
  }

  if (isOfficialUtility(serviceType)) {
    throw new ApiError(
      403,
      "Official utility information is managed through the controlled directory."
    );
  }

  return kind;
}

// ========================================
// PUBLICATION REQUIREMENTS
// ========================================

type ReviewPresentation = {
  policy: ReturnType<
    typeof getServiceVerificationPolicy
  >;
  restriction: string | null;
};

function readReviewPresentation(
  uid: string,
  listing: unknown,
  businessReview: unknown,
  credentialReview: unknown
): ReviewPresentation {

  const now = Date.now();

  return {
    policy: getServiceVerificationPolicy(
      uid,
      listing,
      businessReview,
      credentialReview,
      now
    ),

    restriction: getReviewPublicationRestriction(
      uid,
      listing,
      businessReview,
      credentialReview,
      now
    ),
  };
}

function publicationRestriction(
  serviceType: ServiceType,
  providerKind: ListingProviderKind,
  review?: ReviewPresentation
): string | null {

  if (
    requiresServiceReview(
      serviceType,
      providerKind
    ) &&
    review
  ) {
    return review.restriction;
  }

  return basePublicationRestriction(
    serviceType,
    providerKind
  );
}

function basePublicationRestriction(
  serviceType: ServiceType,
  providerKind: ListingProviderKind
): string | null {
  const definition =
    getServiceDefinition(serviceType);

  if (isOfficialUtility(serviceType)) {
    return "Official utilities cannot be self-published.";
  }

  if (providerKind === "business") {
    return "Business review is required before publication. You can save an unpublished draft.";
  }

  if (definition.review !== "standard") {
    return "Additional credential review is required before publication. You can save an unpublished draft.";
  }

  if (
    !isLegacyService(serviceType) &&
    !expandedPublicationEnabled()
  ) {
    return "This category is currently in pilot development. You can save an unpublished draft.";
  }

  return null;
}

// ========================================
// SERVICE LISTING VALIDATION
// ========================================

function validateService(
  body: Record<string, unknown>
) {
  const allowedKeys = [
    "action",
    "serviceType",
    "providerKind",
    "businessName",
    "district",
    "area",
    "priceAmount",
    "monthlyCharge",
    "experienceYears",
    "daysPerWeek",
    "hoursPerDay",
    "description",
    "available",
    "adultConfirmed",
    "consent",
    "showProfilePhoto",
    "showIdentityReview",
    "serviceDetails",
  ];

  if (
    Object.keys(body).some(
      (key) => !allowedKeys.includes(key)
    )
  ) {
    throw new ApiError(
      400,
      "Unexpected service listing field."
    );
  }

  if (
    body.adultConfirmed !== true ||
    body.consent !== true
  ) {
    throw new ApiError(
      400,
      "Adult confirmation and publishing consent are required."
    );
  }

  if (!isServiceType(body.serviceType)) {
    throw new ApiError(
      400,
      "Select a valid service category."
    );
  }

  const serviceType = body.serviceType;

  if (isOfficialUtility(serviceType)) {
    throw new ApiError(
      403,
      "Official utility listings cannot be created by ordinary provider accounts."
    );
  }

  const definition =
    getServiceDefinition(serviceType);

  const providerKind =
    validateProviderKind(
      body.providerKind,
      serviceType
    );

  // ======================================
  // BUSINESS NAME
  // ======================================

  const businessName =
    providerKind === "business"
      ? cleanText(
          body.businessName,
          "Business name",
          2,
          100
        )
      : null;

  // ======================================
  // LOCATION AND DESCRIPTION
  // ======================================

  const district = cleanText(
    body.district,
    "District",
    2,
    40
  );

  const area = cleanText(
    body.area,
    "Area",
    2,
    80
  );

  const description = cleanText(
    body.description,
    "Description",
    10,
    500
  );

  const publicText = [
    district,
    area,
    description,
    businessName ?? "",
  ];

  if (
    publicText.some(
      containsContactInformation
    )
  ) {
    throw new ApiError(
      400,
      "Do not include private contact information or identity numbers in service listings."
    );
  }

  // ======================================
  // CATEGORY-BASED PRICING
  // ======================================

  const pricingUnit =
    definition.pricingUnit;

  if (
    body.priceAmount !== undefined &&
    body.monthlyCharge !== undefined
  ) {
    throw new ApiError(
      400,
      "Provide only one service price."
    );
  }

  if (
    !isLegacyService(serviceType) &&
    body.monthlyCharge !== undefined
  ) {
    throw new ApiError(
      400,
      "Use the category-specific service price."
    );
  }

  const submittedPrice =
    body.priceAmount !== undefined
      ? body.priceAmount
      : body.monthlyCharge;

  let priceAmount: number | null = null;

  if (pricingUnit === "quotation") {
    if (
      submittedPrice !== undefined &&
      submittedPrice !== null
    ) {
      throw new ApiError(
        400,
        "Quotation-based services do not have a fixed price."
      );
    }
  } else {
    priceAmount = integer(
      submittedPrice,
      "Service price",
      pricingUnit === "monthly" ? 100 : 1,
      pricingUnit === "monthly"
        ? 100000
        : 1000000
    );
  }

  // ======================================
  // EXPERIENCE AND WORKING SCHEDULE
  // ======================================

  const experienceYears =
    integer(
      body.experienceYears ?? 0,
      "Experience",
      0,
      60
    );

  let daysPerWeek: number | null = null;

  let hoursPerDay: number | null = null;

  // Working schedules apply to
  // monthly individual employment.

  if (definition.mode === "monthly_hire") {
    daysPerWeek = integer(
      body.daysPerWeek,
      "Working days per week",
      1,
      7
    );

    hoursPerDay = integer(
      body.hoursPerDay,
      "Working hours per day",
      1,
      12
    );
  } else {
    if (
      body.daysPerWeek != null ||
      body.hoursPerDay != null
    ) {
      throw new ApiError(
        400,
        "This service category does not use a monthly working schedule."
      );
    }
  }

  // ======================================
  // LISTING VISIBILITY
  // ======================================

  if (typeof body.available !== "boolean") {
    throw new ApiError(
      400,
      "Invalid listing visibility."
    );
  }

  // Publication authorization is checked
  // within the listing save transaction.
// Validate category-specific service information.

let serviceDetails: ReturnType<
  typeof validateServiceDetails
>;

try {
  serviceDetails = validateServiceDetails(
    serviceType,
    body.serviceDetails
  );
} catch (error) {
  throw new ApiError(
    400,
    error instanceof Error
      ? error.message
      : "Invalid additional service information."
  );
}

  return {
    serviceType,

    providerKind,

    businessName,

    district,

    area,

    pricingUnit,

    priceAmount,

    // Backward compatibility for monthly
    // listings and the existing client.

    monthlyCharge:
      pricingUnit === "monthly"
        ? priceAmount
        : null,

    serviceMode:
      definition.mode,

    experienceYears,

    daysPerWeek,

    hoursPerDay,

    description,

    available:
      body.available,

    adultConfirmed: true,

    showProfilePhoto:
      optionalBoolean(
        body.showProfilePhoto,
        "profile photograph visibility"
      ),

    showIdentityReview:
      optionalBoolean(
        body.showIdentityReview,
        "identity-review visibility"
      ),

   serviceDetails,

schemaVersion: 3,
  };
}

// ========================================
// READ LEGACY OR EXPANDED LISTINGS
// ========================================

function readProviderKind(
  data: FirebaseFirestore.DocumentData
): ListingProviderKind | null {
  if (
    data.providerKind === "individual" ||
    data.providerKind === "business"
  ) {
    return data.providerKind;
  }

  if (isLegacyService(data.serviceType)) {
    return "individual";
  }

  return null;
}

function isPublicListingAllowed(
  data: FirebaseFirestore.DocumentData,
  review?: ReviewPresentation,
  allowReviewCandidate = false
): boolean {
  if (
    data.available !== true ||
    data.moderationBlocked === true ||
    data.adultConfirmed !== true ||
    !isServiceType(data.serviceType)
  ) {
    return false;
  }

  const kind = readProviderKind(data);

  if (!kind) {
    return false;
  }

  const definition =
    getServiceDefinition(data.serviceType);

  if (
    definition.providerKind !== "either" &&
    definition.providerKind !== kind
  ) {
    return false;
  }

  if (
    allowReviewCandidate &&
    reviewPublicationEnabled() &&
    requiresServiceReview(data.serviceType, kind)
  ) {
    return true;
  }

  return publicationRestriction(
    data.serviceType,
    kind,
    review
  ) === null;
}

// ========================================
// SAFE MARKETPLACE RESPONSE
// ========================================

function publicProvider(
  uid: string,
  data: FirebaseFirestore.DocumentData,
  userData: unknown,
  identityData: unknown,
  review?: ReviewPresentation
) {
  if (!isServiceType(data.serviceType)) {
    throw new ApiError(
      409,
      "This service category is no longer supported."
    );
  }

  const serviceType =
    data.serviceType;

  const definition =
    getServiceDefinition(serviceType);

  const providerKind =
    readProviderKind(data) ?? "individual";

  const presentation =
    getServicePresentation(
      userData,
      data,
      identityData
    );

  const priceAmount =
    definition.pricingUnit === "quotation"
      ? null
      : data.priceAmount ??
        data.monthlyCharge ??
        null;

  const monthlyHiring =
    definition.mode === "monthly_hire";

  return {
    uid,

    fullName:
      providerKind === "business"
        ? data.businessName ?? ""
        : data.fullName,

    displayName:
      providerKind === "business"
        ? data.businessName
        : data.fullName,

    providerKind,

    businessName:
      providerKind === "business"
        ? data.businessName ?? null
        : null,

    serviceType,

    serviceLabel:
      definition.label,

    serviceLabelBangla:
      definition.bangla,

    serviceGroup:
      definition.group,

    serviceMode:
      definition.mode,

    pricingUnit:
      definition.pricingUnit,

    priceAmount,

    monthlyCharge:
      definition.pricingUnit === "monthly"
        ? priceAmount
        : null,

    district:
      data.district,

    area:
      data.area,

    experienceYears:
      data.experienceYears ?? 0,

    daysPerWeek:
      monthlyHiring
        ? data.daysPerWeek
        : null,

    hoursPerDay:
      monthlyHiring
        ? data.hoursPerDay
        : null,

    description:
  data.description,

serviceDetails:
  readServiceDetails(
    serviceType,
    data.serviceDetails
  ),

    available:
      data.available === true,

    updatedAt:
      data.updatedAt?.toMillis() ?? null,

    // Individual identity review only.
    // This never signifies business licensing.

    photoUrl:
      providerKind === "individual"
        ? presentation.photoUrl
        : null,

    identityReviewed:
      providerKind === "individual" &&
      presentation.identityReviewed,

    businessReviewed:
      providerKind === "business" &&
      review?.policy.businessReviewed === true,

    credentialsReviewed:
      review?.policy.credentialsReviewed === true,

    // Business logos require both valid
    // publication authorization and saved consent.
    businessLogoUrl:
      getPublicBusinessLogoUrl(
        uid,
        data,
        reviewPublicationEnabled() &&
          review?.restriction === null &&
          review?.policy.businessReviewed === true
      ),
  };
}

// ========================================
// PROVIDER'S OWN PRIVATE RESPONSE
// ========================================


function ownProvider(
  uid: string,
  data: FirebaseFirestore.DocumentData,
  userData: unknown,
  identityData: unknown,
  review?: ReviewPresentation
) {
  const result = publicProvider(
    uid,
    data,
    userData,
    identityData,
    review
  );

  const logoPresentation =
    getOwnBusinessLogoPresentation(
      uid,
      data
    );

  return {
    ...result,

    ...logoPresentation,

    // Registered name is retained for the owner.
    fullName: data.fullName,

    moderationBlocked:
      data.moderationBlocked === true,

    showProfilePhoto:
      data.showProfilePhoto === true,

    showIdentityReview:
      data.showIdentityReview === true,

    publicationRestriction:
      publicationRestriction(
        result.serviceType,
        result.providerKind,
        review
      ),
  };
}


// ========================================
// ERROR HANDLING
// ========================================

function handleError(error: unknown) {
  if (error instanceof ApiError) {
    return reply(
      { error: error.message },
      error.status
    );
  }

  console.error("Home services API error", {
    name:
      error instanceof Error
        ? error.name
        : "UnknownError",

    code:
      (error as { code?: string })?.code,
  });

  return reply(
    {
      error:
        "Unable to complete the home services request.",
    },
    500
  );
}

// ========================================
// GET: MARKETPLACE OR OWN SERVICE LISTING
// ========================================

export async function GET(request: Request) {
  try {
    const {
      adminDb,
      uid,
      profile,
    } = await authenticate(request);

    const collection =
      adminDb.collection(COLLECTION);

    const catalogPublicationEnabled =
      expandedPublicationEnabled();

    // ====================================
    // SERVICE PROVIDER ACCOUNT
    // ====================================

    if (canPublishServices(profile.role)) {
      const ownSnapshot =
        await collection.doc(uid).get();

      const ownData =
        ownSnapshot.data();

      if (!ownData) {
        return reply({
          providers: [],
          myProvider: null,
          catalogPublicationEnabled,
        });
      }

      const identitySnapshot =
        ownData.showIdentityReview === true &&
        readProviderKind(ownData) === "individual"

          ? await adminDb
              .collection("identityVerifications")
              .doc(uid)
              .get()

          : null;

      let review: ReviewPresentation | undefined;

      if (
        requiresServiceReview(
          ownData.serviceType,
          readProviderKind(ownData)
        )
      ) {
        const [businessReview, credentialReview] =
          await Promise.all([
            adminDb
              .collection("businessVerifications")
              .doc(uid)
              .get(),

            adminDb
              .collection("serviceCredentialVerifications")
              .doc(uid)
              .get(),
          ]);

        review = readReviewPresentation(
          uid,
          ownData,
          businessReview.data(),
          credentialReview.data()
        );
      }

      return reply({
        providers: [],

        myProvider: ownProvider(
          uid,
          ownData,
          profile,
          identitySnapshot?.data() ?? null,
          review
        ),

        catalogPublicationEnabled,
      });
    }

    // ====================================
    // TENANT AND LANDLORD ACCOUNTS
    // ====================================

    if (!canHireServices(profile.role)) {
      throw new ApiError(
        403,
        "Invalid account role."
      );
    }

    const snapshot = await collection
      .where("available", "==", true)
      .limit(50)
      .get();

    const candidates = snapshot.docs.filter(
      (item) =>
        item.id !== uid &&
        isPublicListingAllowed(item.data(), undefined, true)
    );

    if (candidates.length === 0) {
      return reply({
        providers: [],
        myProvider: null,
        catalogPublicationEnabled,
      });
    }

    // ====================================
    // CHECK CURRENT PROVIDER ACCOUNT STATUS
    // ====================================

    const [
      restrictions,
      providerProfiles,
    ] = await Promise.all([
      adminDb.getAll(
        ...candidates.map((item) =>
          adminDb
            .collection("accountRestrictions")
            .doc(item.id)
        )
      ),

      adminDb.getAll(
        ...candidates.map((item) =>
          adminDb
            .collection("users")
            .doc(item.id)
        )
      ),
    ]);

    const restrictionMap = new Map(
      restrictions.map((item) => [
        item.id,
        item.data(),
      ])
    );

    const profileMap = new Map(
      providerProfiles.map((item) => [
        item.id,
        item.data(),
      ])
    );

    const authorizedCandidates =
      candidates.filter((item) => {
        const providerProfile =
          profileMap.get(item.id);

        const restriction =
          restrictionMap.get(item.id);

        return (
          providerProfile !== undefined &&

          canPublishServices(
            providerProfile.role
          ) &&

          restriction?.disabled !== true
        );
      });

    // ====================================
    // IDENTITY REVIEW STATUS
    // ====================================

    const identityCandidates =
      authorizedCandidates.filter(
        (item) =>
          item.data().showIdentityReview === true &&
          readProviderKind(item.data()) ===
            "individual"
      );

    const identitySnapshots =
      identityCandidates.length > 0

        ? await adminDb.getAll(
            ...identityCandidates.map((item) =>
              adminDb
                .collection("identityVerifications")
                .doc(item.id)
            )
          )

        : [];

    const identityMap = new Map(
      identitySnapshots.map((item) => [
        item.id,
        item.data(),
      ])
    );

    // ====================================
    // SAFE RESPONSE
    // ====================================

    const reviewCandidates =
      reviewPublicationEnabled()

        ? authorizedCandidates.filter((item) => {
            const listing = item.data();

            return requiresServiceReview(
              listing.serviceType,
              readProviderKind(listing)
            );
          })

        : [];

    const [businessReviews, credentialReviews] =
      reviewCandidates.length > 0

        ? await Promise.all([
            adminDb.getAll(
              ...reviewCandidates.map((item) =>
                adminDb
                  .collection("businessVerifications")
                  .doc(item.id)
              )
            ),

            adminDb.getAll(
              ...reviewCandidates.map((item) =>
                adminDb
                  .collection("serviceCredentialVerifications")
                  .doc(item.id)
              )
            ),
          ])

        : [[], []];

    const businessReviewMap = new Map(
      businessReviews.map((item) => [
        item.id,
        item.data(),
      ] as const)
    );

    const credentialReviewMap = new Map(
      credentialReviews.map((item) => [
        item.id,
        item.data(),
      ] as const)
    );

    const reviewMap = new Map(
      reviewCandidates.map((item) => [
        item.id,
        readReviewPresentation(
          item.id,
          item.data(),
          businessReviewMap.get(item.id),
          credentialReviewMap.get(item.id)
        ),
      ] as const)
    );

    const providers = authorizedCandidates
      .filter((item) =>
        isPublicListingAllowed(
          item.data(),
          reviewMap.get(item.id)
        )
      )
      .map((item) =>
        publicProvider(
          item.id,
          item.data(),
          profileMap.get(item.id),
          identityMap.get(item.id),
          reviewMap.get(item.id)
        )
      )
      .sort((a, b) => {
        // Do not directly compare a monthly
        // subscription with a per-visit price.

        if (a.pricingUnit !== b.pricingUnit) {
          return a.serviceLabel.localeCompare(
            b.serviceLabel
          );
        }

        return (
          (a.priceAmount ??
            Number.MAX_SAFE_INTEGER) -

          (b.priceAmount ??
            Number.MAX_SAFE_INTEGER)
        );
      });

    return reply({
      providers,

      myProvider: null,

      catalogPublicationEnabled,
    });

  } catch (error) {
    return handleError(error);
  }
}

// ========================================
// POST: MANAGE OWN SERVICE LISTING
// ========================================


async function readLimitedJson(
  request: Request
): Promise<Record<string, unknown>> {

  const maximum = 12000;

  const contentType =
    request.headers.get("content-type") ?? "";

  if (
    !/^application\/json(?:;|$)/i.test(contentType)
  ) {
    throw new ApiError(
      415,
      "Use a JSON request."
    );
  }

  const length = Number(
    request.headers.get("content-length")
  );

  if (
    Number.isFinite(length) &&
    length > maximum
  ) {
    throw new ApiError(
      413,
      "Request is too large."
    );
  }

  const reader =
    request.body?.getReader();

  if (!reader) {
    throw new ApiError(
      400,
      "Missing request body."
    );
  }

  const chunks: Uint8Array[] = [];

  let total = 0;

  while (true) {

    const result = await reader.read();

    if (result.done) break;

    total += result.value.byteLength;

    if (total > maximum) {

      await reader.cancel().catch(() => {});

      throw new ApiError(
        413,
        "Request is too large."
      );
    }

    chunks.push(result.value);
  }

  try {

    const parsed: unknown = JSON.parse(
      Buffer.concat(chunks).toString("utf8")
    );

    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      throw new Error("Invalid JSON body.");
    }

    return parsed as Record<string, unknown>;

  } catch {

    throw new ApiError(
      400,
      "Invalid request."
    );
  }
}

function assertCurrentServiceSession(
  restriction: FirebaseFirestore.DocumentData | undefined,
  authTime: number
) {

  if (!restriction) return;

  if (
    restriction.disabled !== false ||
    !Number.isSafeInteger(restriction.minAuthTime) ||
    authTime <= restriction.minAuthTime
  ) {
    throw new ApiError(
      403,
      "Your session is restricted. Please sign in again."
    );
  }
}

export async function POST(request: Request) {
  try {
    const {
      adminDb,
      uid,
      authTime,
      profile,
    } = await authenticate(request);

    const restrictionRef =
      adminDb
        .collection("accountRestrictions")
        .doc(uid);

    const profileRef =
      adminDb
        .collection("users")
        .doc(uid);

    const body = await readLimitedJson(request);

    const ref = adminDb
      .collection(COLLECTION)
      .doc(uid);

    // ====================================
    // CREATE OR UPDATE SERVICE LISTING
    // ====================================

    if (body.action === "save") {
      if (!canPublishServices(profile.role)) {
        throw new ApiError(
          403,
          "Only Service Provider accounts can publish services."
        );
      }

      const data =
        validateService(body);

      const fullName = cleanText(
        profile.fullName,
        "Registered profile name",
        2,
        80
      );

      if (
        containsContactInformation(fullName)
      ) {
        throw new ApiError(
          400,
          "Your profile name contains information that cannot appear in marketplace listings."
        );
      }

      const savedRestriction =
        await adminDb.runTransaction(
        async (tx) => {
          const existing =
            await tx.get(ref);

          const previous =
            existing.data();

          if (
            previous?.moderationBlocked === true
          ) {
            throw new ApiError(
              403,
              "This service listing has been restricted. Contact support."
            );
          }
const businessIdentityChanged =
  previous?.providerKind !==
    data.providerKind ||

  previous?.businessName !==
    data.businessName ||

  previous?.serviceType !==
    data.serviceType;


// ========================================
// VERIFICATION IDENTITY REVISION
// ========================================

const previousSubject =
  getVerificationSubject(
    uid,
    previous
  );

const candidateSubject =
  getVerificationSubject(
    uid,
    {
      ...data,

      uid,

      fullName,

      verificationRevision:
        previousSubject?.verificationRevision ??
        "",
    }
  );

// Preserve the verification revision only
// when all reviewed identity fields match.


const sameVerificationSubject =
  !businessIdentityChanged &&

  previous?.uid === uid &&

  previous?.fullName === fullName &&

  previous?.district === data.district &&

  previous?.area === data.area &&

  previousSubject !== null &&

  candidateSubject !== null &&

  matchesVerificationSubject(
    candidateSubject,
    previousSubject
  );


// Generate a new revision for:
// - New listings
// - Legacy listings without a revision
// - Changed business identities
// - Changed service categories
// - Changed registered names
// - Changed service locations
// - Invalid previous revisions

const verificationRevision =
  sameVerificationSubject && previousSubject

    ? previousSubject.verificationRevision

    : createVerificationRevision();

          const nextListing = {
  uid,

  fullName,

  ...data,

  verificationRevision,

  ...(businessIdentityChanged
  ? {
      showBusinessLogo: false,

      businessLogoConsentPublicId: null,

      businessLogoConsentAt: null,

      businessLogoBusinessName: null,

      businessLogoServiceType: null,
    }
  : {}),

  moderationBlocked: false,

  createdAt:
    previous?.createdAt ??
    FieldValue.serverTimestamp(),

  updatedAt:
    FieldValue.serverTimestamp(),

  consentAt:
    FieldValue.serverTimestamp(),
};

const [
  currentProfile,
  currentRestriction,
] = await Promise.all([
  tx.get(
    adminDb.collection("users").doc(uid)
  ),
  tx.get(
    adminDb.collection("accountRestrictions").doc(uid)
  ),
]);

assertCurrentServiceSession(
  currentRestriction.data(),
  authTime
);

if (
  !canPublishServices(currentProfile.data()?.role)
) {
  throw new ApiError(
    403,
    "Your account is not eligible to save service listings."
  );
}

if (
  currentProfile.data()?.fullName !== profile.fullName
) {
  throw new ApiError(
    409,
    "Your registered profile has changed. Refresh and try again."
  );
}

let currentReview: ReviewPresentation | undefined;

if (
  requiresServiceReview(
    data.serviceType,
    data.providerKind
  )
) {
  const [businessReview, credentialReview] =
    await Promise.all([
      tx.get(
        adminDb
          .collection("businessVerifications")
          .doc(uid)
      ),

      tx.get(
        adminDb
          .collection("serviceCredentialVerifications")
          .doc(uid)
      ),
    ]);

  currentReview = readReviewPresentation(
    uid,
    nextListing,
    businessReview.data(),
    credentialReview.data()
  );
}

const restriction = publicationRestriction(
  data.serviceType,
  data.providerKind,
  currentReview
);

if (data.available && restriction) {
  throw new ApiError(
    403,
    restriction
  );
}

if (existing.exists) {
  tx.update(ref, nextListing);
} else {
  tx.set(ref, nextListing);
}

return restriction;
        }
      );

      return reply({
        message: data.available

          ? "Your service listing is published."

          : "Your unpublished service draft has been saved.",

        publicationRestriction: savedRestriction,
      });
    }

    // ====================================
    // UNPUBLISH SERVICE LISTING
    // ====================================

    // ====================================
    // SAVE COMPANY LOGO VISIBILITY
    // ====================================

    if (
      body.action ===
      "set_business_logo_visibility"
    ) {

      if (!canPublishServices(profile.role)) {
        throw new ApiError(
          403,
          "Service Provider access required."
        );
      }

      const allowedKeys = new Set([
        "action",
        "showBusinessLogo",
        "logoUrl",
      ]);

      if (
        Object.keys(body).some(
          (key) => !allowedKeys.has(key)
        )
      ) {
        throw new ApiError(
          400,
          "Unexpected request field."
        );
      }

      if (
        typeof body.showBusinessLogo !==
        "boolean"
      ) {
        throw new ApiError(
          400,
          "Invalid company logo visibility."
        );
      }

      const showBusinessLogo =
        body.showBusinessLogo;

      const expectedLogoUrl =
        body.logoUrl;

      if (
        expectedLogoUrl !== null &&
        (
          typeof expectedLogoUrl !== "string" ||
          expectedLogoUrl.length > 2000
        )
      ) {
        throw new ApiError(
          400,
          "Invalid company logo reference."
        );
      }

      const presentation =
        await adminDb.runTransaction(
          async (tx) => {

            const [
              snapshot,
              restrictionSnapshot,
              profileSnapshot,
            ] = await Promise.all([

              tx.get(ref),

              tx.get(restrictionRef),

              tx.get(profileRef),
            ]);

            assertCurrentServiceSession(
              restrictionSnapshot.data(),
              authTime
            );

            if (
              !canPublishServices(
                profileSnapshot.data()?.role
              )
            ) {
              throw new ApiError(
                403,
                "Service Provider access required."
              );
            }

            const current =
              snapshot.data();

            if (!current) {
              throw new ApiError(
                404,
                "Service listing not found."
              );
            }

            if (current.uid !== uid) {
              throw new ApiError(
                403,
                "Invalid service listing owner."
              );
            }

            const logo =
              getCurrentBusinessLogo(
                uid,
                current
              );

            if (showBusinessLogo) {

              if (
                current.providerKind !==
                "business"
              ) {
                throw new ApiError(
                  403,
                  "Business Provider access required."
                );
              }

              if (
                current.moderationBlocked === true
              ) {
                throw new ApiError(
                  403,
                  "This service listing is restricted."
                );
              }

              if (!logo) {
                throw new ApiError(
                  409,
                  "Upload a valid company logo first."
                );
              }

              if (
                logo.url !== expectedLogoUrl
              ) {
                throw new ApiError(
                  409,
                  "Your logo has changed. Refresh and try again."
                );
              }

            }

            // Bind consent to the exact saved logo.
            // Do not trust a client-supplied public ID.

            const consentPublicId =
              showBusinessLogo
                ? logo?.publicId ?? null
                : null;

            tx.update(ref, {

              showBusinessLogo,

              businessLogoConsentPublicId:
                consentPublicId,

              businessLogoConsentAt:
                showBusinessLogo
                  ? FieldValue.serverTimestamp()
                  : null,

            });

            return getOwnBusinessLogoPresentation(
              uid,
              {
                ...current,

                showBusinessLogo,

                businessLogoConsentPublicId:
                  consentPublicId,
              }
            );

          }
        );

      return reply({

        ...presentation,

        message:
          showBusinessLogo

            ? "Logo display preference saved. Business approval is still required before public display."

            : "Company logo display disabled.",

      });
    }

    if (body.action === "unpublish") {
      if (
        Object.keys(body).some(
          (key) => key !== "action"
        )
      ) {
        throw new ApiError(
          400,
          "Unexpected request field."
        );
      }

      // Only the owner's document is used.
      // Legacy accounts may also remove their
      // own old service listings.

      await adminDb.runTransaction(
        async (tx) => {
          const [
            snapshot,
            restrictionSnapshot,
          ] = await Promise.all([

            tx.get(ref),

            tx.get(restrictionRef),
          ]);

          assertCurrentServiceSession(
            restrictionSnapshot.data(),
            authTime
          );

          if (!snapshot.exists) {
            throw new ApiError(
              404,
              "Service listing not found."
            );
          }

          tx.update(ref, {
            available: false,

            updatedAt:
              FieldValue.serverTimestamp(),
          });
        }
      );

      return reply({
        message:
          "Your service listing is no longer visible in the marketplace.",
      });
    }

    throw new ApiError(
      400,
      "Unknown home services action."
    );

  } catch (error) {
    return handleError(error);
  }
}
