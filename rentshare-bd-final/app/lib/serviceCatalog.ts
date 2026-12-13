
export type ServiceGroup =
  | "household"
  | "utilities"
  | "maintenance"
  | "food"
  | "personal"
  | "transport";

export type ProviderKind =
  | "individual"
  | "business"
  | "either"
  | "official_utility";

export type PricingUnit =
  | "monthly"
  | "visit"
  | "job"
  | "cylinder"
  | "delivery"
  | "kg"
  | "meal"
  | "quotation"
  | "official_tariff";

export type ServiceMode =
  | "monthly_hire"
  | "subscription"
  | "service_request"
  | "directory_only";

export type ReviewRequirement =
  | "standard"
  | "business"
  | "credentials"
  | "official";

type CategoryDefinition = {
  label: string;
  bangla: string;
  group: ServiceGroup;
  providerKind: ProviderKind;
  pricingUnit: PricingUnit;
  mode: ServiceMode;
  review: ReviewRequirement;
};

// ========================================
// SERVICE GROUPS
// ========================================

export const SERVICE_GROUPS: Record<
  ServiceGroup,
  string
> = {
  household: "Household Services",
  utilities: "Utilities & Connectivity",
  maintenance: "Repair & Maintenance",
  food: "Food & Daily Essentials",
  personal: "Personal & Property Assistance",
  transport: "Transport & Relocation",
};

// ========================================
// BANGLADESH SERVICE CATALOG
// ========================================

export const SERVICE_CATALOG = {

  // ======================================
  // HOUSEHOLD SERVICES
  // ======================================

  maid: {
    label: "Maid",
    bangla: "গৃহকর্মী",
    group: "household",
    providerKind: "individual",
    pricingUnit: "monthly",
    mode: "monthly_hire",
    review: "standard",
  },

  cook: {
    label: "Cook",
    bangla: "বাবুর্চি",
    group: "household",
    providerKind: "individual",
    pricingUnit: "monthly",
    mode: "monthly_hire",
    review: "standard",
  },

  both: {
    label: "Maid & Cook",
    bangla: "গৃহকর্মী ও বাবুর্চি",
    group: "household",
    providerKind: "individual",
    pricingUnit: "monthly",
    mode: "monthly_hire",
    review: "standard",
  },

  cleaner: {
    label: "Home Cleaner",
    bangla: "পরিচ্ছন্নতাকর্মী",
    group: "household",
    providerKind: "either",
    pricingUnit: "visit",
    mode: "service_request",
    review: "standard",
  },

  laundry: {
    label: "Laundry & Ironing",
    bangla: "লন্ড্রি ও ইস্ত্রি",
    group: "household",
    providerKind: "either",
    pricingUnit: "kg",
    mode: "service_request",
    review: "standard",
  },

  deep_cleaning: {
    label: "Deep Cleaning",
    bangla: "বিশেষ পরিচ্ছন্নতা সেবা",
    group: "household",
    providerKind: "either",
    pricingUnit: "job",
    mode: "service_request",
    review: "standard",
  },

  // ======================================
  // UTILITIES AND CONNECTIVITY
  // ======================================

  isp: {
    label: "Broadband Internet / ISP",
    bangla: "ব্রডব্যান্ড ইন্টারনেট",
    group: "utilities",
    providerKind: "business",
    pricingUnit: "monthly",
    mode: "subscription",
    review: "credentials",
  },

  lpg_supplier: {
    label: "LPG Cylinder Supplier",
    bangla: "এলপিজি গ্যাস সরবরাহকারী",
    group: "utilities",
    providerKind: "business",
    pricingUnit: "cylinder",
    mode: "service_request",
    review: "credentials",
  },

  piped_gas: {
    label: "Piped Gas Utility",
    bangla: "পাইপলাইনের গ্যাস",
    group: "utilities",
    providerKind: "official_utility",
    pricingUnit: "official_tariff",
    mode: "directory_only",
    review: "official",
  },

  electricity: {
    label: "Electricity Utility",
    bangla: "বিদ্যুৎ সেবা",
    group: "utilities",
    providerKind: "official_utility",
    pricingUnit: "official_tariff",
    mode: "directory_only",
    review: "official",
  },

  water_utility: {
    label: "Water Utility",
    bangla: "পানি সরবরাহ সেবা",
    group: "utilities",
    providerKind: "official_utility",
    pricingUnit: "official_tariff",
    mode: "directory_only",
    review: "official",
  },

  cable_tv: {
    label: "Cable TV Service",
    bangla: "কেবল টিভি সেবা",
    group: "utilities",
    providerKind: "business",
    pricingUnit: "monthly",
    mode: "subscription",
    review: "credentials",
  },

  water_delivery: {
    label: "Drinking Water Delivery",
    bangla: "পানীয় জল সরবরাহ",
    group: "utilities",
    providerKind: "business",
    pricingUnit: "delivery",
    mode: "service_request",
    review: "business",
  },

  waste_collection: {
    label: "Waste Collection",
    bangla: "বর্জ্য সংগ্রহ",
    group: "utilities",
    providerKind: "business",
    pricingUnit: "monthly",
    mode: "subscription",
    review: "business",
  },

  // ======================================
  // REPAIR AND MAINTENANCE
  // ======================================

  plumber: {
    label: "Plumber",
    bangla: "প্লাম্বার",
    group: "maintenance",
    providerKind: "either",
    pricingUnit: "visit",
    mode: "service_request",
    review: "standard",
  },

  electrician: {
    label: "Electrician",
    bangla: "ইলেকট্রিশিয়ান",
    group: "maintenance",
    providerKind: "either",
    pricingUnit: "visit",
    mode: "service_request",
    review: "credentials",
  },

  ac_repair: {
    label: "AC Servicing",
    bangla: "এসি সার্ভিসিং",
    group: "maintenance",
    providerKind: "either",
    pricingUnit: "job",
    mode: "service_request",
    review: "standard",
  },

  appliance_repair: {
    label: "Appliance Repair",
    bangla: "গৃহস্থালি যন্ত্রপাতি মেরামত",
    group: "maintenance",
    providerKind: "either",
    pricingUnit: "job",
    mode: "service_request",
    review: "standard",
  },

  carpenter: {
    label: "Carpenter",
    bangla: "কাঠমিস্ত্রি",
    group: "maintenance",
    providerKind: "either",
    pricingUnit: "job",
    mode: "service_request",
    review: "standard",
  },

  painter: {
    label: "Painter",
    bangla: "রংমিস্ত্রি",
    group: "maintenance",
    providerKind: "either",
    pricingUnit: "quotation",
    mode: "service_request",
    review: "standard",
  },

  pest_control: {
    label: "Pest Control",
    bangla: "পোকামাকড় নিয়ন্ত্রণ",
    group: "maintenance",
    providerKind: "either",
    pricingUnit: "job",
    mode: "service_request",
    review: "credentials",
  },

  locksmith: {
    label: "Locksmith",
    bangla: "তালা ও চাবির মিস্ত্রি",
    group: "maintenance",
    providerKind: "either",
    pricingUnit: "job",
    mode: "service_request",
    review: "credentials",
  },

  gas_technician: {
    label: "Gas Technician",
    bangla: "গ্যাস মিস্ত্রি",
    group: "maintenance",
    providerKind: "either",
    pricingUnit: "visit",
    mode: "service_request",
    review: "credentials",
  },

  water_purifier: {
    label: "Water Purifier Servicing",
    bangla: "ওয়াটার ফিল্টার সার্ভিসিং",
    group: "maintenance",
    providerKind: "either",
    pricingUnit: "job",
    mode: "service_request",
    review: "standard",
  },

  // ======================================
  // FOOD AND DAILY ESSENTIALS
  // ======================================

  tiffin: {
    label: "Meal & Tiffin Service",
    bangla: "মাসিক খাবার ও টিফিন সেবা",
    group: "food",
    providerKind: "either",
    pricingUnit: "meal",
    mode: "service_request",
    review: "standard",
  },

  catering: {
    label: "Catering Service",
    bangla: "ক্যাটারিং সেবা",
    group: "food",
    providerKind: "business",
    pricingUnit: "quotation",
    mode: "service_request",
    review: "business",
  },

  grocery_delivery: {
    label: "Grocery Delivery",
    bangla: "বাজার ও মুদি পণ্য সরবরাহ",
    group: "food",
    providerKind: "business",
    pricingUnit: "delivery",
    mode: "service_request",
    review: "business",
  },

  // ======================================
  // PERSONAL AND PROPERTY ASSISTANCE
  // ======================================

  security: {
    label: "Security Service",
    bangla: "নিরাপত্তা সেবা",
    group: "personal",
    providerKind: "business",
    pricingUnit: "monthly",
    mode: "subscription",
    review: "credentials",
  },

  caretaker: {
    label: "Property Caretaker",
    bangla: "দারোয়ান ও তত্ত্বাবধায়ক",
    group: "personal",
    providerKind: "individual",
    pricingUnit: "monthly",
    mode: "monthly_hire",
    review: "standard",
  },

  elderly_care: {
    label: "Elderly Caregiver",
    bangla: "বয়স্ক ব্যক্তির পরিচর্যাকারী",
    group: "personal",
    providerKind: "either",
    pricingUnit: "quotation",
    mode: "service_request",
    review: "credentials",
  },

  childcare: {
    label: "Childcare Provider",
    bangla: "শিশু পরিচর্যাকারী",
    group: "personal",
    providerKind: "either",
    pricingUnit: "quotation",
    mode: "service_request",
    review: "credentials",
  },

  gardener: {
    label: "Gardener",
    bangla: "মালি",
    group: "personal",
    providerKind: "individual",
    pricingUnit: "monthly",
    mode: "monthly_hire",
    review: "standard",
  },

  driver: {
    label: "Personal Driver",
    bangla: "গাড়িচালক",
    group: "personal",
    providerKind: "individual",
    pricingUnit: "monthly",
    mode: "monthly_hire",
    review: "credentials",
  },

  // ======================================
  // TRANSPORT AND RELOCATION
  // ======================================

  house_shifting: {
    label: "House Shifting",
    bangla: "বাসা পরিবর্তন সেবা",
    group: "transport",
    providerKind: "either",
    pricingUnit: "quotation",
    mode: "service_request",
    review: "standard",
  },

  transport: {
    label: "Pickup & Transport",
    bangla: "পিকআপ ও পরিবহন সেবা",
    group: "transport",
    providerKind: "either",
    pricingUnit: "quotation",
    mode: "service_request",
    review: "credentials",
  },

} as const satisfies Record<
  string,
  CategoryDefinition
>;

// ========================================
// SHARED SERVICE TYPES
// ========================================

export type ServiceType =
  keyof typeof SERVICE_CATALOG;

export const SERVICE_TYPES =
  Object.keys(
    SERVICE_CATALOG
  ) as ServiceType[];

// ========================================
// SERVICE VALIDATION
// ========================================

export function isServiceType(
  value: unknown
): value is ServiceType {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(
      SERVICE_CATALOG,
      value
    )
  );
}

export function getServiceDefinition(
  type: ServiceType
): CategoryDefinition {
  return SERVICE_CATALOG[type];
}

export function getServiceLabel(
  type: ServiceType
): string {
  return SERVICE_CATALOG[type].label;
}

// ========================================
// PRICING LABELS
// ========================================

export const PRICING_LABELS: Record<
  PricingUnit,
  string
> = {
  monthly: "/month",
  visit: "/visit",
  job: "/job",
  cylinder: "/cylinder",
  delivery: "/delivery",
  kg: "/kg",
  meal: "/meal",
  quotation: "Request quotation",
  official_tariff: "Official tariff",
};

// ========================================
// CATEGORY GROUP FILTER
// ========================================

export function getServicesByGroup(
  group: ServiceGroup
): ServiceType[] {
  return SERVICE_TYPES.filter(
    (type) =>
      SERVICE_CATALOG[type].group === group
  );
}

// ========================================
// MONTHLY HIRING ELIGIBILITY
// ========================================

export function supportsMonthlyHiring(
  type: unknown
): boolean {
  return (
    isServiceType(type) &&
    SERVICE_CATALOG[type].mode ===
      "monthly_hire"
  );
}

// ========================================
// SUBSCRIPTION ELIGIBILITY
// ========================================

export function supportsSubscription(
  type: unknown
): boolean {
  return (
    isServiceType(type) &&
    SERVICE_CATALOG[type].mode ===
      "subscription"
  );
}

// ========================================
// REVIEW REQUIREMENTS
// ========================================

export function getReviewRequirement(
  type: ServiceType
): ReviewRequirement {
  return SERVICE_CATALOG[type].review;
}

// ========================================
// OFFICIAL UTILITY DIRECTORY
// ========================================

export function isOfficialUtility(
  type: unknown
): boolean {
  return (
    isServiceType(type) &&
    SERVICE_CATALOG[type].mode ===
      "directory_only"
  );
}
