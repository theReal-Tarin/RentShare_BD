"use client";

import ServiceVerification from "./ServiceVerification";

import {
  ServiceReportButton,
} from "./ServiceModeration";

import ServiceArrangements, {
  ServiceRequestButton,
} from "./ServiceArrangements";
import OfficialUtilityDirectory from "./OfficialUtilityDirectory";
import BusinessLogo from "./BusinessLogo";
import Image from "next/image";

import {
  useEffect,
  useState,
  type FormEvent,
} from "react";

import {
  ChefHat,
  Brush,
  Search,
  MapPin,
  CalendarDays,
  Clock,
  BriefcaseBusiness,
  UserRound,
  ShieldCheck,
  RefreshCw,
  EyeOff,
  Wallet,
  BadgeCheck,
  Camera,
  LockKeyhole,
  Building2,
  Wifi,
  Wrench,
  CookingPot,
  UsersRound,
  Truck,
  LayoutGrid,
  Info,
  PlusCircle,
  type LucideIcon,
} from "lucide-react";

import { auth } from "../lib/firebase";

import {
  canPublishServices,
  canHireServices,
  type AccountRole,
} from "../lib/roles";

import {
  SERVICE_TYPES,
  SERVICE_GROUPS,
  PRICING_LABELS,
  getServiceDefinition,
  isOfficialUtility,
  type ServiceType,
  type ServiceGroup,
  type PricingUnit,
} from "../lib/serviceCatalog";

import {
  getServiceDetailFields,
  validateServiceDetails,
  readServiceDetails,
  type ServiceDetails,
} from "../lib/serviceDetails";

// ========================================
// TYPES
// ========================================

type ProviderKind = "individual" | "business";

type GroupFilter = ServiceGroup | "all";

type CategoryFilter = ServiceType | "all";

type Provider = {
  uid: string;
  fullName: string;
  displayName?: string;
  providerKind?: ProviderKind;
  businessName?: string | null;
  serviceDetails?: ServiceDetails;

businessLogoUrl?: string | null;

  hasStoredBusinessLogo?: boolean;

  showBusinessLogo?: boolean;

  serviceType: ServiceType;
  district: string;
  area: string;

  pricingUnit?: PricingUnit;
  priceAmount?: number | null;
  monthlyCharge?: number | null;

  experienceYears: number;
  daysPerWeek: number | null;
  hoursPerDay: number | null;

  description: string;
  available: boolean;
  updatedAt: number | null;

  moderationBlocked?: boolean;
  publicationRestriction?: string | null;

  photoUrl?: string | null;
  identityReviewed?: boolean;

  businessReviewed?: boolean;

  credentialsReviewed?: boolean;

  showProfilePhoto?: boolean;
  showIdentityReview?: boolean;
};

type MarketplaceData = {
  providers: Provider[];
  myProvider: Provider | null;
  catalogPublicationEnabled: boolean;
};

type ServiceForm = {
  serviceType: ServiceType;
  providerKind: ProviderKind;
  businessName: string;
  district: string;
  area: string;
  priceAmount: string;
  experienceYears: string;
  daysPerWeek: string;
  hoursPerDay: string;
  description: string;
  available: boolean;
  showProfilePhoto: boolean;
  showIdentityReview: boolean;
  serviceDetails: Record<string, string>;
};

type Props = {
  uid: string;
  role: AccountRole;
  active: boolean;
  onChat: (id: string) => void;
};

// ========================================
// CONFIGURATION
// ========================================

const groups = Object.keys(
  SERVICE_GROUPS
) as ServiceGroup[];

const groupIcons: Record<
  ServiceGroup,
  LucideIcon
> = {
  household: ChefHat,
  utilities: Wifi,
  maintenance: Wrench,
  food: CookingPot,
  personal: UsersRound,
  transport: Truck,
};

const emptyForm: ServiceForm = {
  serviceType: "maid",
  providerKind: "individual",
  businessName: "",
  district: "",
  area: "",
  priceAmount: "",
  experienceYears: "0",
  daysPerWeek: "6",
  hoursPerDay: "2",
  description: "",
  available: false,
  showProfilePhoto: false,
  showIdentityReview: false,
  serviceDetails: {},
};

const primaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-[#32664A] px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

const secondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50";

const fieldClass =
  "mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3";

const checkboxStyle = {
  width: 18,
  height: 18,
  padding: 0,
  flexShrink: 0,
  marginTop: 3,
  accentColor: "#32664A",
};

// ========================================
// HELPER FUNCTIONS
// ========================================

function money(amount: number) {
  return `৳${amount.toLocaleString("en-BD")}`;
}

function isLegacyService(type: ServiceType) {
  return (
    type === "maid" ||
    type === "cook" ||
    type === "both"
  );
}

function providerPrice(
  provider: Provider
): number | null {
  return (
    provider.priceAmount ??
    provider.monthlyCharge ??
    null
  );
}

function providerName(
  provider: Provider
): string {
  if (provider.providerKind === "business") {
    return (
      provider.businessName ||
      provider.displayName ||
      "Business provider"
    );
  }

  return provider.displayName || provider.fullName;
}

function ServiceIcon({
  type,
  size = 22,
}: {
  type: ServiceType;
  size?: number;
}) {
  if (type === "maid") {
    return <Brush size={size} />;
  }

  const definition =
    getServiceDefinition(type);

  const Icon =
    groupIcons[definition.group];

  return <Icon size={size} />;
}

function providerToForm(
  provider: Provider | null
): ServiceForm {
  if (!provider) {
    return { ...emptyForm };
  }

  return {
    serviceType: provider.serviceType,

    providerKind:
      provider.providerKind ?? "individual",

    businessName:
      provider.businessName ?? "",

    district: provider.district,

    area: provider.area,

    priceAmount:
      providerPrice(provider) === null
        ? ""
        : String(providerPrice(provider)),

    experienceYears:
      String(provider.experienceYears ?? 0),

    daysPerWeek:
      String(provider.daysPerWeek ?? 6),

    hoursPerDay:
      String(provider.hoursPerDay ?? 2),

    description:
      provider.description,

    serviceDetails: Object.fromEntries(
      Object.entries(
        readServiceDetails(
          provider.serviceType,
          provider.serviceDetails
        )
      ).map(([key, value]) => [
        key,
        String(value),
      ])
    ),

    available:
      provider.available &&
      !provider.publicationRestriction &&
      !provider.moderationBlocked,

    showProfilePhoto:
      provider.showProfilePhoto === true,

    showIdentityReview:
      provider.showIdentityReview === true,
  };
}

function publicationRestriction(
  type: ServiceType,
  kind: ProviderKind,
  enabled: boolean
): string | null {
  const definition =
    getServiceDefinition(type);

  if (isOfficialUtility(type)) {
    return "Official utilities are managed through a controlled directory.";
  }

  if (kind === "business") {
    return "Business review is required before publication. You can save an unpublished draft.";
  }

  if (definition.review !== "standard") {
    return "Additional credential review is required before publication. You can save an unpublished draft.";
  }

  if (!isLegacyService(type) && !enabled) {
    return "This category is currently in pilot development. You can save an unpublished draft.";
  }

  return null;
}

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}

// ========================================
// SECURE API CONNECTION
// ========================================

async function serviceRequest<T>(
  uid: string,
  options: {
    body?: Record<string, unknown>;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const user = auth.currentUser;

  if (!user || user.uid !== uid) {
    throw new Error("Please sign in again.");
  }

  const token = await user.getIdToken();

  const response = await fetch(
    "/api/home-services",
    {
      method: options.body ? "POST" : "GET",

      headers: {
        Authorization: `Bearer ${token}`,

        ...(options.body
          ? {
              "Content-Type": "application/json",
            }
          : {}),
      },

      body: options.body
        ? JSON.stringify(options.body)
        : undefined,

      cache: "no-store",

      signal: options.signal,
    }
  );

  const result = await response
    .json()
    .catch(() => null);

  if (!response.ok || !result) {
    throw new Error(
      result?.error ??
        "Unable to complete the service request."
    );
  }

  return result as T;
}

// ========================================
// MAIN COMPONENT
// ========================================

export default function HomeServices(
  props: Props
) {
  if (!props.active) return null;

  return (
    <HomeServicesBody
      key={`${props.uid}-${props.role}`}
      uid={props.uid}
      role={props.role}
      onChat={props.onChat}
    />
  );
}

function HomeServicesBody({
  uid,
  role,
  onChat,
}: {
  uid: string;
  role: AccountRole;
  onChat: (id: string) => void;
}) {
  const isProvider =
    canPublishServices(role);

  const canBrowse =
    canHireServices(role);

  // ======================================
  // STATE
  // ======================================

  const [data, setData] =
    useState<MarketplaceData | null>(null);

  const [form, setForm] =
    useState<ServiceForm>({
      ...emptyForm,
    });

  const [group, setGroup] =
    useState<GroupFilter>("all");

  const [category, setCategory] =
    useState<CategoryFilter>("all");

  const [search, setSearch] =
    useState("");

  const [maxBudget, setMaxBudget] =
    useState("");

  const [adultConfirmed, setAdultConfirmed] =
    useState(false);

  const [consent, setConsent] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const [error, setError] =
    useState("");

  const [revision, setRevision] =
    useState(0);

  const [arrangementRevision, setArrangementRevision] =
    useState(0);

  // ======================================
  // LOAD MARKETPLACE
  // ======================================

  useEffect(() => {
    const controller =
      new AbortController();

    serviceRequest<MarketplaceData>(
      uid,
      {
        signal: controller.signal,
      }
    )
      .then((result) => {
        if (controller.signal.aborted) {
          return;
        }

        setData(result);

        setForm(
          providerToForm(
            result.myProvider
          )
        );

        setAdultConfirmed(false);
        setConsent(false);
        setError("");
      })
      .catch((error) => {
        if (controller.signal.aborted) {
          return;
        }

        setData(null);
        setError(errorText(error));
      });

    return () => controller.abort();

  }, [uid, revision]);

  // ======================================
  // CURRENT SERVICE CONFIGURATION
  // ======================================

  const definition =
    getServiceDefinition(
      form.serviceType
    );

  const isMonthlyHiring =
    definition.mode === "monthly_hire";

  const isQuotation =
    definition.pricingUnit === "quotation";

  const detailFields =
    getServiceDetailFields(form.serviceType);

  const isBusiness =
    form.providerKind === "business";

  const canChooseProviderKind =
    definition.providerKind === "either";

  const savedProvider = data?.myProvider;

  const sameReviewedIdentity =
    savedProvider != null &&

    savedProvider.providerKind === form.providerKind &&

    savedProvider.serviceType === form.serviceType &&

    (
      form.providerKind !== "business" ||
      savedProvider.businessName === form.businessName.trim()
    ) &&

    savedProvider.district === form.district.trim() &&

    savedProvider.area === form.area.trim();

  const restriction =
    sameReviewedIdentity &&
    savedProvider &&
    savedProvider.publicationRestriction !== undefined

      ? savedProvider.publicationRestriction

      : publicationRestriction(
          form.serviceType,
          form.providerKind,
          data?.catalogPublicationEnabled === true
        );

  const priceLabel =
    definition.pricingUnit === "monthly"
      ? "Monthly charge"
      : `Price ${PRICING_LABELS[definition.pricingUnit]}`;

  // ======================================
  // REFRESH
  // ======================================

  function refresh() {
    setData(null);
    setError("");
    setRevision(
      (value) => value + 1
    );
  }

  function manualRefresh() {
    if (busy) return;

    if (
      isProvider &&
      data &&
      !window.confirm(
        "Refresh and discard any unsaved form changes?"
      )
    ) {
      return;
    }

    setMessage("");
    refresh();
  }

  // ======================================
  // FORM MANAGEMENT
  // ======================================

  function changeField<K extends keyof ServiceForm>(
    key: K,
    value: ServiceForm[K]
  ) {
    setForm((previous) => ({
      ...previous,
      [key]: value,
    }));
  }

  function changeServiceType(
    type: ServiceType
  ) {
    if (isOfficialUtility(type)) {
      return;
    }

    const nextDefinition =
      getServiceDefinition(type);

    setForm((previous) => {
      let kind = previous.providerKind;

      if (
        nextDefinition.providerKind ===
        "individual"
      ) {
        kind = "individual";
      }

      if (
        nextDefinition.providerKind ===
        "business"
      ) {
        kind = "business";
      }

      return {
        ...previous,

        serviceType: type,

        providerKind: kind,

        priceAmount: "",

        serviceDetails: {},

        available: false,

        showProfilePhoto:
          kind === "individual"
            ? previous.showProfilePhoto
            : false,

        showIdentityReview:
          kind === "individual"
            ? previous.showIdentityReview
            : false,
      };
    });

    setAdultConfirmed(false);
    setConsent(false);
    setError("");
    setMessage("");
  }

  function changeProviderKind(
    kind: ProviderKind
  ) {
    setForm((previous) => ({
      ...previous,

      providerKind: kind,

      available: false,

      showProfilePhoto:
        kind === "individual"
          ? previous.showProfilePhoto
          : false,

      showIdentityReview:
        kind === "individual"
          ? previous.showIdentityReview
          : false,
    }));

    setConsent(false);
    setError("");
  }

  // ======================================
  // SAVE SERVICE LISTING
  // ======================================

  async function saveProfile(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (
      !isProvider ||
      busy ||
      !data ||
      data.myProvider?.moderationBlocked
    ) {
      return;
    }

    setError("");
    setMessage("");

    if (!adultConfirmed || !consent) {
      setError(
        "Adult confirmation and listing consent are required."
      );

      return;
    }

    if (isOfficialUtility(form.serviceType)) {
      setError(
        "Official utilities cannot be self-published."
      );

      return;
    }

    if (form.available && restriction) {
      setError(restriction);
      return;
    }

    if (
      isBusiness &&
      form.businessName.trim().length < 2
    ) {
      setError(
        "Please enter your registered business name."
      );

      return;
    }

    if (
      form.district.trim().length < 2 ||
      form.area.trim().length < 2
    ) {
      setError(
        "Please enter a valid district and service area."
      );

      return;
    }

    if (
      form.description.trim().length < 10
    ) {
      setError(
        "The service description must contain at least 10 characters."
      );

      return;
    }

    const amount = Number(
      form.priceAmount
    );

    const minimumPrice =
      definition.pricingUnit === "monthly"
        ? 100
        : 1;

    const maximumPrice =
      definition.pricingUnit === "monthly"
        ? 100000
        : 1000000;

    if (
      !isQuotation &&
      (
        !form.priceAmount.trim() ||
        !Number.isInteger(amount) ||
        amount < minimumPrice ||
        amount > maximumPrice
      )
    ) {
      setError(
        `Service price must be between ${money(minimumPrice)} and ${money(maximumPrice)}.`
      );

      return;
    }

    const experienceYears =
      Number(form.experienceYears);

    if (
      !form.experienceYears.trim() ||
      !Number.isInteger(experienceYears) ||
      experienceYears < 0 ||
      experienceYears > 60
    ) {
      setError(
        "Experience must be between 0 and 60 years."
      );

      return;
    }

    const daysPerWeek =
      Number(form.daysPerWeek);

    const hoursPerDay =
      Number(form.hoursPerDay);

    if (
      isMonthlyHiring &&
      (
        !Number.isInteger(daysPerWeek) ||
        daysPerWeek < 1 ||
        daysPerWeek > 7
      )
    ) {
      setError(
        "Working days must be between 1 and 7 per week."
      );

      return;
    }

    if (
      isMonthlyHiring &&
      (
        !Number.isInteger(hoursPerDay) ||
        hoursPerDay < 1 ||
        hoursPerDay > 12
      )
    ) {
      setError(
        "Working hours must be between 1 and 12 per day."
      );

      return;
    }

    // Validate category-specific information before saving.
    let serviceDetails: ServiceDetails;

    try {
      const submittedDetails: Record<string, number> = {};

      for (const field of detailFields) {
        const value =
          form.serviceDetails[field.key]?.trim() ?? "";

        if (value === "") continue;

        submittedDetails[field.key] = Number(value);
      }

      serviceDetails = validateServiceDetails(
        form.serviceType,
        submittedDetails
      );
    } catch (error) {
      setError(errorText(error));
      return;
    }

    // Each account currently has one listing.

    if (
      data.myProvider &&
      (
        data.myProvider.serviceType !==
          form.serviceType ||

        (
          data.myProvider.providerKind ??
          "individual"
        ) !== form.providerKind
      ) &&

      !window.confirm(
        "Changing your category or provider type will replace your existing service listing. Continue?"
      )
    ) {
      return;
    }

    setBusy(true);

    try {
      const result =
        await serviceRequest<{
          message: string;
          publicationRestriction?: string | null;
        }>(uid, {
          body: {
            action: "save",

            serviceType:
              form.serviceType,

            providerKind:
              form.providerKind,

            businessName:
              isBusiness
                ? form.businessName.trim()
                : null,

            district:
              form.district.trim(),

            area:
              form.area.trim(),

            priceAmount:
              isQuotation
                ? null
                : amount,

            experienceYears,

            serviceDetails,

            daysPerWeek:
              isMonthlyHiring
                ? daysPerWeek
                : null,

            hoursPerDay:
              isMonthlyHiring
                ? hoursPerDay
                : null,

            description:
              form.description.trim(),

            available:
              !restriction &&
              form.available,

            adultConfirmed: true,

            consent: true,

            showProfilePhoto:
              !isBusiness &&
              form.showProfilePhoto,

            showIdentityReview:
              !isBusiness &&
              form.showIdentityReview,
          },
        });

      setMessage(result.message);
      refresh();

    } catch (error) {
      setError(errorText(error));

    } finally {
      setBusy(false);
    }
  }

  // ======================================
  // UNPUBLISH LISTING
  // ======================================

  async function setLogoVisibility(
    enabled: boolean
  ) {

    const current = data?.myProvider;

    if (
      busy ||
      !current ||
      !isProvider
    ) {
      return;
    }

    if (
      enabled &&
      (
        current.providerKind !== "business" ||
        !current.businessLogoUrl ||
        current.moderationBlocked
      )
    ) {
      setError(
        "Upload an eligible company logo first."
      );

      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {

      const result =
        await serviceRequest<{
          businessLogoUrl: string | null;
          hasStoredBusinessLogo: boolean;
          showBusinessLogo: boolean;
          message: string;
        }>(uid, {

          body: {

            action:
              "set_business_logo_visibility",

            showBusinessLogo:
              enabled,

            logoUrl:
              current.businessLogoUrl ?? null,

          },

        });

      setData((previous) => {

        if (!previous?.myProvider) {
          return previous;
        }

        return {

          ...previous,

          myProvider: {

            ...previous.myProvider,

            businessLogoUrl:
              result.businessLogoUrl,

            hasStoredBusinessLogo:
              result.hasStoredBusinessLogo,

            showBusinessLogo:
              result.showBusinessLogo,

          },

        };

      });

      setMessage(result.message);

    } catch (error) {

      setError(errorText(error));

    } finally {

      setBusy(false);

    }
  }

  async function unpublish() {
    if (
      !isProvider ||
      busy ||
      !data?.myProvider
    ) {
      return;
    }

    if (
      !window.confirm(
        "Remove your service listing from the marketplace?"
      )
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result =
        await serviceRequest<{
          message: string;
        }>(uid, {
          body: {
            action: "unpublish",
          },
        });

      setMessage(result.message);
      refresh();

    } catch (error) {
      setError(errorText(error));

    } finally {
      setBusy(false);
    }
  }

  // ======================================
  // MARKETPLACE CATEGORY FILTERS
  // ======================================

  function selectGroup(
    next: GroupFilter
  ) {
    setGroup(next);
    setCategory("all");
    setMaxBudget("");
  }

  function selectCategory(
    next: CategoryFilter
  ) {
    setCategory(next);
    setMaxBudget("");

    if (next !== "all") {
      setGroup(
        getServiceDefinition(next).group
      );
    }
  }

  function resetFilters() {
    setGroup("all");
    setCategory("all");
    setSearch("");
    setMaxBudget("");
  }

  const visibleCategories =
    SERVICE_TYPES.filter(
      (type) =>
        group === "all" ||
        getServiceDefinition(type).group ===
          group
    );

  const selectedDefinition =
    category === "all"
      ? null
      : getServiceDefinition(category);

  const directorySelected =
    category !== "all" &&
    isOfficialUtility(category);

  const budgetUnit =
    selectedDefinition?.pricingUnit ??
    "monthly";

  const supportsBudgetFilter =
    budgetUnit !== "quotation" &&
    budgetUnit !== "official_tariff";

  const query =
    search.trim().toLowerCase();

  const providers =
    (data?.providers ?? []).filter(
      (provider) => {
        const config =
          getServiceDefinition(
            provider.serviceType
          );

        const matchesGroup =
          group === "all" ||
          config.group === group;

        const matchesCategory =
          category === "all" ||

          provider.serviceType ===
            category ||

          (
            (category === "maid" ||
              category === "cook") &&

            provider.serviceType === "both"
          );

        const matchesSearch =
          !query ||
          [
            providerName(provider),
            provider.district,
            provider.area,
            provider.description,
            config.label,
            config.bangla,
          ].some(
            (value) =>
              value
                .toLowerCase()
                .includes(query)
          );

        const price =
          providerPrice(provider);

        const matchesBudget =
          !maxBudget ||

          !supportsBudgetFilter ||

          (
            config.pricingUnit ===
              budgetUnit &&

            price !== null &&

            price <= Number(maxBudget)
          );

        return (
          provider.available &&
          matchesGroup &&
          matchesCategory &&
          matchesSearch &&
          matchesBudget
        );
      }
    );

  // ======================================
  // INVALID ROLE
  // ======================================

  if (!isProvider && !canBrowse) {
    return (
      <div className="rs-feature-card py-10 text-center">
        <ShieldCheck
          size={36}
          className="mx-auto mb-3 opacity-80"
        />

        <h3 className="font-bold">
          Access unavailable
        </h3>

        <p className="mt-2 text-sm opacity-80">
          Your account cannot access this module.
        </p>
      </div>
    );
  }

  // ======================================
  // MAIN INTERFACE
  // ======================================

  return (
    <div className="space-y-6">

      {/* WELCOME BANNER */}

      <div className="rs-welcome">

        <div className="relative z-10 max-w-2xl">

          <p className="mb-3 flex items-center gap-2 text-xs font-semibold tracking-wider text-[#D1E6D6]">

            <LayoutGrid size={18} />

            {isProvider
              ? "YOUR SERVICE WORKSPACE"
              : "HOME & UTILITY SERVICES"}

          </p>

          <h2 className="text-3xl font-bold leading-tight md:text-4xl">

            {isProvider
              ? "Grow your service business."
              : "Everything your home needs."}

          </h2>

          <p className="mt-4 text-sm leading-relaxed text-[#E1EDE3] md:text-base">

            {isProvider
              ? "Manage your individual or business service listing, pricing, availability and coverage area."
              : "Explore household workers, internet providers, utility suppliers, technicians and everyday services across Bangladesh."}

          </p>

          <p className="mt-3 text-sm font-semibold text-[#D1E6D6]">

            {SERVICE_TYPES.length} service categories
            {" · "}
            {groups.length} service groups

          </p>

          {isProvider && (
            <button
              type="button"
              disabled={busy || !data}
              onClick={() =>
                document.getElementById("service-profile-form")?.focus()
              }
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#F8F5ED] px-5 py-3 text-sm font-bold text-[#254B35] disabled:opacity-50"
            >
              <PlusCircle size={18} />
              Manage my service listing
            </button>
          )}

        </div>

        <Wrench
          size={190}
          strokeWidth={0.7}
          className="pointer-events-none absolute -bottom-10 -right-5 text-white/10"
        />

      </div>

      {/* NAVIGATION */}

      <div className="flex flex-wrap gap-3">

        <button
          type="button"
          disabled={!data}
          className={primaryButton}
          onClick={() => document.getElementById(isProvider ? "service-profile-form" : "service-marketplace")?.focus()}
        >

          {isProvider
            ? <UserRound size={18} />
            : <Search size={18} />}

          {isProvider
            ? "My Service Listing"
            : "Explore Services"}

        </button>

        <button
          type="button"
          disabled={!data}
          className={secondaryButton}
          onClick={() => document.getElementById("service-arrangements")?.focus()}
        >
          {isProvider ? "Manage service requests" : "My service arrangements"}
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={manualRefresh}
          className={secondaryButton}
        >
          <RefreshCw size={17} />
          Refresh
        </button>

      </div>

      {/* STATUS MESSAGES */}

      {message && (
        <p
          role="status"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--accent)]"
        >
          {message}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-800 dark:text-red-300"
        >
          {error}
        </p>
      )}

      {!data && !error && (
        <div className="rs-feature-card py-10 text-center">

          <RefreshCw
            size={28}
            className="mx-auto mb-3 animate-spin text-[var(--accent)]"
          />

          <p>Loading home services...</p>

        </div>
      )}

      {/* =================================
          TENANT AND LANDLORD MARKETPLACE
      ================================== */}

      {data && canBrowse && (
        <div id="service-marketplace" tabIndex={-1} className="space-y-6">

          {/* SERVICE GROUPS */}

          <div>

            <h3 className="text-xl font-bold">
              Explore service groups
            </h3>

            <p className="mt-1 text-sm opacity-80">
              Select a group to discover its categories.
            </p>

          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">

            {groups.map((item) => {
              const Icon = groupIcons[item];

              const count =
                SERVICE_TYPES.filter(
                  (type) =>
                    getServiceDefinition(type)
                      .group === item
                ).length;

              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={group === item}
                  onClick={() =>
                    selectGroup(
                      group === item
                        ? "all"
                        : item
                    )
                  }
                  className={
                    "rs-feature-card text-left transition " +
                    (
                      group === item
                        ? "ring-2 ring-[#32664A]"
                        : "hover:opacity-90"
                    )
                  }
                >

                  <div className="rs-feature-icon">
                    <Icon size={25} />
                  </div>

                  <h4 className="mt-3 font-bold">
                    {SERVICE_GROUPS[item]}
                  </h4>

                  <p className="mt-1 text-xs opacity-80">
                    {count} service categories
                  </p>

                </button>
              );
            })}

          </div>

          {/* CATEGORY BROWSER */}

          <div className="rs-feature-card space-y-4">

            <div className="flex flex-wrap items-center justify-between gap-3">

              <div>
                <h3 className="text-lg font-bold">

                  {group === "all"
                    ? "All service categories"
                    : SERVICE_GROUPS[group]}

                </h3>

                <p className="mt-1 text-xs opacity-80">
                  {visibleCategories.length} categories
                </p>
              </div>

              <button
                type="button"
                onClick={resetFilters}
                className="text-sm font-semibold text-[var(--accent)] underline"
              >
                Show all / Reset filters
              </button>

            </div>

            <button
              type="button"
              aria-pressed={category === "all"}
              onClick={() =>
                selectCategory("all")
              }
              className={
                category === "all"
                  ? primaryButton
                  : secondaryButton
              }
            >
              <LayoutGrid size={17} />
              All in this group
            </button>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">

              {visibleCategories.map((type) => {
                const item =
                  getServiceDefinition(type);

                return (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={category === type}
                    onClick={() =>
                      selectCategory(type)
                    }
                    className={
                      "min-w-0 rounded-xl border p-3 text-left transition " +
                      (
                        category === type
                          ? "border-[#32664A] bg-[var(--rs-soft)]"
                          : "border-[var(--border)]"
                      )
                    }
                  >

                    <span className="text-[var(--accent)]">
                      <ServiceIcon
                        type={type}
                        size={23}
                      />
                    </span>

                    <span className="mt-2 block break-words text-sm font-semibold">
                      {item.label}
                    </span>

                    <span className="mt-1 block break-words text-xs opacity-80">
                      {item.bangla}
                    </span>

                    {isOfficialUtility(type) && (
                      <span className="mt-2 block text-xs opacity-80">
                        Official directory
                      </span>
                    )}

                  </button>
                );
              })}

            </div>

          </div>

          {/* SEARCH AND PRICING FILTERS */}

          <div className="rs-feature-card space-y-4">

            <h3 className="text-lg font-bold">
              Find service providers
            </h3>

            <div className="grid gap-4 sm:grid-cols-2">

              <label className="block">

                Search by service or location

                <input
                  type="text"
                  value={search}
                  onChange={(event) =>
                    setSearch(event.target.value)
                  }
                  placeholder="e.g. ISP, Dhaka, Savar"
                  maxLength={100}
                  className={fieldClass}
                />

              </label>

              {supportsBudgetFilter &&
                !directorySelected && (

                <label className="block">

                  Maximum price{" "}
                  {PRICING_LABELS[budgetUnit]}
                  {" "}(BDT)

                  <input
                    type="number"
                    min={1}
                    max={1000000}
                    value={maxBudget}
                    onChange={(event) =>
                      setMaxBudget(
                        event.target.value
                      )
                    }
                    placeholder="Optional budget"
                    className={fieldClass}
                  />

                  {category === "all" && (
                    <span className="mt-1 block text-xs opacity-80">
                      A budget entered here filters monthly-priced services only.
                    </span>
                  )}

                </label>

              )}

            </div>

          </div>

          {/* OFFICIAL UTILITY DIRECTORY */}

          {directorySelected ? (

            <OfficialUtilityDirectory
              category={category}
              search={search}
            />


          ) : (

            <div className="space-y-4">

              <div className="flex flex-wrap items-center justify-between gap-2">

                <h3 className="text-xl font-bold">
                  Available providers
                </h3>

                <span className="text-sm opacity-80">
                  {providers.length} shown
                </span>

              </div>

              {providers.length === 0 ? (

                <div className="rs-feature-card py-12 text-center">

                  <Search
                    size={42}
                    className="mx-auto mb-4 opacity-50"
                  />

                  <h3 className="font-bold">
                    No published providers found
                  </h3>

                  <p className="mt-2 text-sm opacity-80">
                    Try another category, location or budget.
                    Some new categories are awaiting
                    publication or credential review.
                  </p>

                  <button
                    type="button"
                    onClick={resetFilters}
                    className={`${secondaryButton} mt-5`}
                  >
                    Clear filters
                  </button>

                </div>

              ) : (

                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">

                  {providers.map((provider) => (

                    <div
                      key={provider.uid}
                      className="flex flex-col gap-3"
                    >

                      <ProviderCard
                        provider={provider}
                      />

                      <ServiceReportButton
                        key={`${provider.uid}-${provider.updatedAt}`}
                        uid={uid}
                        providerId={provider.uid}
                        listingUpdatedAt={provider.updatedAt}
                      />

                      <ServiceRequestButton
                        uid={uid}
                        provider={provider}
                        onRequested={() => {
                          setArrangementRevision(
                            (value) => value + 1
                          );
                        }}
                      />

                    </div>

                  ))}

                </div>

              )}

              <p className="text-center text-xs opacity-80">
                Results are filtered from up to 50
                available marketplace listings.
              </p>

            </div>

          )}

          {/* BADGE EXPLANATION */}

          <div className="rs-feature-card flex items-start gap-3">

            <BadgeCheck
              size={26}
              fill="#1877F2"
              color="white"
              className="shrink-0"
            />

            <div>

              <h3 className="text-sm font-bold">
                What does the blue badge mean?
              </h3>

              <p className="mt-1 text-xs leading-relaxed opacity-75">

                The badge indicates an administrator-approved
                pilot identity-document review and consent
                to display it.

                It does not confirm government identity,
                business licensing, professional qualifications
                or personal safety.

              </p>

            </div>

          </div>

        </div>
      )}

      {/* =================================
          SERVICE PROVIDER WORKSPACE
      ================================== */}

      {data && isProvider && (
        <div
          id="service-profile-form"
          tabIndex={-1}
          className="scroll-mt-5 space-y-5"
        >

          {/* LISTING SUMMARY */}

          <div className="rs-feature-card space-y-4">

            <div className="flex items-start gap-3">

              <div className="rs-feature-icon">
                <BriefcaseBusiness size={25} />
              </div>

              <div>

                <h3 className="text-xl font-bold">

                  {data.myProvider
                    ? "Manage your service listing"
                    : "Create your service listing"}

                </h3>

                <p className="mt-1 text-sm opacity-80">

                  Choose your service category and
                  provide the relevant service information.

                </p>

              </div>

            </div>

            <div className="grid gap-3 sm:grid-cols-2">

              <div className="rounded-xl border border-[var(--border)] p-4">

                <ShieldCheck
                  size={23}
                  className="text-[var(--accent)]"
                />

                <p className="mt-2 text-xs opacity-80">
                  Listing status
                </p>

                <p className="mt-1 font-bold">

                  {!data.myProvider
                    ? "Not created"

                    : data.myProvider.moderationBlocked
                    ? "Restricted"

                    : data.myProvider.publicationRestriction
                    ? "Publication pending"

                    : data.myProvider.available
                    ? "Published"

                    : "Unpublished draft"}

                </p>

              </div>

              <div className="rounded-xl border border-[var(--border)] p-4">

                <Wallet
                  size={23}
                  className="text-[var(--accent)]"
                />

                <p className="mt-2 text-xs opacity-80">
                  Listed service price
                </p>

                <p className="mt-1 font-bold">

                  {data.myProvider
                    ? formatProviderPrice(
                        data.myProvider
                      )
                    : "Not set"}

                </p>

              </div>

            </div>

            {data.myProvider?.available && (

              <button
                type="button"
                disabled={busy}
                onClick={unpublish}
                className={secondaryButton}
              >
                <EyeOff size={17} />
                Unpublish listing
              </button>

            )}

          </div>


{/* =================================
    COMPANY BRANDING
================================== */}

{data.myProvider &&

  (
    data.myProvider.providerKind ===
      "business" ||

    data.myProvider.hasStoredBusinessLogo
  ) && (

    <BusinessLogo

      key={`${uid}-${data.myProvider.serviceType}-${data.myProvider.businessName ?? ""}`}

      uid={uid}

      businessName={
        data.myProvider.businessName ??
        "Previous company logo"
      }

      logoUrl={
        data.myProvider.businessLogoUrl ??
        null
      }

      hasStoredLogo={
        data.myProvider.hasStoredBusinessLogo
          === true
      }

      busy={busy}

      canUpload={

        data.myProvider.providerKind ===
          "business" &&

        !data.myProvider.moderationBlocked &&

        form.providerKind ===
          "business" &&

        form.serviceType ===
          data.myProvider.serviceType &&

        form.businessName.trim() ===
          data.myProvider.businessName
      }

      onBusyChange={setBusy}

      onLogoChange={(url) => {

        setData((previous) => {

          if (!previous?.myProvider) {
            return previous;
          }

          return {

            ...previous,

            myProvider: {

              ...previous.myProvider,

              businessLogoUrl: url,

              hasStoredBusinessLogo:
                url !== null,

              showBusinessLogo: false,

            },

          };

        });

      }}

    />

)}


                    {/* COMPANY LOGO VISIBILITY */}

          {data.myProvider?.providerKind ===
            "business" && (

            <section className="rs-feature-card space-y-4">

              <div className="flex items-start gap-3">

                <div className="rs-feature-icon">
                  <Building2 size={24} />
                </div>

                <div>

                  <h3 className="text-lg font-bold">
                    Company logo visibility
                  </h3>

                  <p className="mt-1 text-sm opacity-80">
                    Choose how your company logo will
                    appear on an eligible listing.
                  </p>

                </div>

              </div>

              <label className="flex items-start gap-3 rounded-xl border border-[var(--border)] p-4">

                <input
                  type="checkbox"

                  checked={
                    data.myProvider.showBusinessLogo
                      === true
                  }

                  disabled={
                    busy ||
                    (
                      !data.myProvider.showBusinessLogo &&
                      (
                        !data.myProvider.businessLogoUrl ||
                        !!data.myProvider.moderationBlocked
                      )
                    )
                  }

                  onChange={(event) => {
                    void setLogoVisibility(
                      event.target.checked
                    );
                  }}

                  style={checkboxStyle}
                />

                <div>

                  <p className="text-sm font-semibold">
                    Display company logo in marketplace
                  </p>

                  <p className="mt-1 text-xs leading-relaxed opacity-80">
                    Your preference is saved immediately.
                    Public display requires business approval
                    and an eligible published listing.
                  </p>

                </div>

              </label>

              <div className="rounded-xl bg-[var(--rs-soft)] p-4">

                <p className="text-sm font-semibold">

                  {data.myProvider.showBusinessLogo

                    ? "Logo display preference enabled"

                    : "Logo display preference disabled"}

                </p>

                <p className="mt-2 text-xs leading-relaxed opacity-75">

                  Company logos are not publicly displayed
                  by the marketplace at this stage.

                  Replacing your logo or changing your
                  business identity requires new consent.

                  Previously copied public image URLs
                  may remain accessible after hiding a logo.

                </p>

              </div>

            </section>

          )}

          {/* RESTRICTED LISTING */}

          {data.myProvider?.moderationBlocked ? (

            <div className="rs-feature-card text-sm text-red-800 dark:text-red-300">

              Your service listing is restricted.
              Contact project support for assistance.

            </div>

          ) : (

            <form
              onSubmit={saveProfile}
              className="rs-feature-card space-y-6"
            >

              {/* SERVICE CATEGORY */}

              <div>

                <h3 className="text-lg font-bold">
                  Service information
                </h3>

                <p className="mt-1 text-sm opacity-80">
                  Select a category to customize your form.
                  Each account currently supports one listing.
                </p>

              </div>

              <label className="block">

                Service category

                <select
                  value={form.serviceType}
                  disabled={busy}
                  onChange={(event) =>
                    changeServiceType(
                      event.target.value as ServiceType
                    )
                  }
                  className={fieldClass}
                >

                  {groups.map((item) => (

                    <optgroup
                      key={item}
                      label={SERVICE_GROUPS[item]}
                    >

                      {SERVICE_TYPES
                        .filter(
                          (type) =>
                            getServiceDefinition(type)
                              .group === item
                        )
                        .map((type) => {

                          const config =
                            getServiceDefinition(type);

                          return (
                            <option
                              key={type}
                              value={type}
                              disabled={
                                isOfficialUtility(type)
                              }
                            >

                              {config.label}
                              {" — "}
                              {config.bangla}

                              {isOfficialUtility(type)
                                ? " (Directory only)"
                                : ""}

                            </option>
                          );
                        })}

                    </optgroup>

                  ))}

                </select>

              </label>

              {/* SELECTED CATEGORY */}

              <div className="flex items-center gap-3 rounded-xl bg-[var(--rs-soft)] p-4">

                <ServiceIcon
                  type={form.serviceType}
                  size={29}
                />

                <div>

                  <h4 className="font-bold">

                    {definition.label}

                  </h4>

                  <p className="text-sm opacity-75">

                    {definition.bangla}
                    {" · "}
                    {SERVICE_GROUPS[definition.group]}

                  </p>

                </div>

              </div>

              {/* PROVIDER TYPE */}

              <div className="space-y-3">

                <h4 className="font-semibold">
                  Provider type
                </h4>

                <div className="grid gap-3 sm:grid-cols-2">

                  {(
                    [
                      "individual",
                      "business",
                    ] as const
                  ).map((kind) => {
                    const Icon =
                      kind === "individual"
                        ? UserRound
                        : Building2;

                    const selected =
                      form.providerKind === kind;

                    const allowed =
                      canChooseProviderKind ||
                      definition.providerKind === kind;

                    return (
                      <button
                        key={kind}
                        type="button"
                        disabled={busy || !allowed}
                        aria-pressed={selected}
                        onClick={() =>
                          changeProviderKind(kind)
                        }
                        className={
                          "rounded-xl border p-4 text-left disabled:opacity-50 " +
                          (
                            selected
                              ? "border-[#32664A] bg-[var(--rs-soft)]"
                              : "border-[var(--border)]"
                          )
                        }
                      >

                        <Icon
                          size={26}
                          className="text-[var(--accent)]"
                        />

                        <p className="mt-2 font-semibold">

                          {kind === "individual"
                            ? "Individual Provider"
                            : "Business Provider"}

                        </p>

                        <p className="mt-1 text-xs opacity-80">

                          {kind === "individual"
                            ? "Offer your own services."
                            : "Represent a service business."}

                        </p>

                      </button>
                    );
                  })}

                </div>

                {isBusiness && (

                  <label className="block">

                    Registered business name

                    <input
                      type="text"
                      value={form.businessName}
                      disabled={busy}
                      onChange={(event) =>
                        changeField(
                          "businessName",
                          event.target.value
                        )
                      }
                      placeholder="Enter your business name"
                      minLength={2}
                      maxLength={100}
                      className={fieldClass}
                      required
                    />

                  </label>

                )}

              </div>

              {/* PUBLICATION REQUIREMENTS */}

              {restriction && (

                <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">

                  <Info
                    size={23}
                    className="shrink-0 text-amber-600"
                  />

                  <div>

                    <p className="font-semibold">
                      Publication requirements
                    </p>

                    <p className="mt-1 text-sm opacity-80">
                      {restriction}
                    </p>

                    <p className="mt-2 text-xs opacity-80">
                      Your unpublished draft is not visible
                      to tenants or landlords.
                    </p>

                  </div>

                </div>

              )}

              {/* LOCATION AND EXPERIENCE */}

              <div className="grid gap-4 sm:grid-cols-2">

                <label className="block">

                  District

                  <input
                    type="text"
                    value={form.district}
                    disabled={busy}
                    onChange={(event) =>
                      changeField(
                        "district",
                        event.target.value
                      )
                    }
                    placeholder="Dhaka"
                    minLength={2}
                    maxLength={40}
                    className={fieldClass}
                    required
                  />

                </label>

                <label className="block">

                  Service area / Coverage area

                  <input
                    type="text"
                    value={form.area}
                    disabled={busy}
                    onChange={(event) =>
                      changeField(
                        "area",
                        event.target.value
                      )
                    }
                    placeholder="Savar"
                    minLength={2}
                    maxLength={80}
                    className={fieldClass}
                    required
                  />

                </label>

                <label className="block">

                  Years of experience

                  <input
                    type="number"
                    min={0}
                    max={60}
                    step={1}
                    value={form.experienceYears}
                    disabled={busy}
                    onChange={(event) =>
                      changeField(
                        "experienceYears",
                        event.target.value
                      )
                    }
                    className={fieldClass}
                    required
                  />

                </label>

                {!isQuotation && (

                  <label className="block">

                    {priceLabel} (BDT)

                    <input
                      type="number"
                      min={
                        definition.pricingUnit ===
                        "monthly"
                          ? 100
                          : 1
                      }
                      max={
                        definition.pricingUnit ===
                        "monthly"
                          ? 100000
                          : 1000000
                      }
                      step={1}
                      value={form.priceAmount}
                      disabled={busy}
                      onChange={(event) =>
                        changeField(
                          "priceAmount",
                          event.target.value
                        )
                      }
                      placeholder="Enter service price"
                      className={fieldClass}
                      required
                    />

                  </label>

                )}

              </div>

              {/* QUOTATION-BASED PRICING */}

              {isQuotation && (

                <div className="rounded-xl bg-[var(--rs-soft)] p-4">

                  <p className="font-semibold">
                    Quotation-based pricing
                  </p>

                  <p className="mt-1 text-sm opacity-75">
                    This category does not require a fixed
                    price. Customers will be able to request
                    quotations in a future update.
                  </p>

                </div>

              )}

              {/* CATEGORY-SPECIFIC SERVICE DETAILS */}

              {detailFields.length > 0 && (
                <fieldset
                  disabled={busy}
                  className="space-y-4 rounded-2xl border border-[var(--border)] p-4"
                >
                  <legend className="px-2 font-semibold">
                    Additional service information
                  </legend>

                  <div className="flex items-start gap-3">
                    <div className="rs-feature-icon">
                      <ServiceIcon type={form.serviceType} size={24} />
                    </div>

                    <div>
                      <h4 className="font-semibold">
                        {definition.label} details
                      </h4>

                      <p className="mt-1 text-xs leading-relaxed opacity-80">
                        Provide information specific to your selected service.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    {detailFields.map((field) => (
                      <label key={field.key} className="block">
                        <span className="text-sm font-medium">
                          {field.label} ({field.unit})
                          {field.required && (
                            <span className="ml-1 text-red-800 dark:text-red-300">*</span>
                          )}
                        </span>

                        <input
                          type="number"
                          inputMode="numeric"
                          min={field.min}
                          max={field.max}
                          step={1}
                          value={form.serviceDetails[field.key] ?? ""}
                          onChange={(event) => {
                            const value = event.target.value;
                            setForm((previous) => ({
                              ...previous,
                              serviceDetails: {
                                ...previous.serviceDetails,
                                [field.key]: value,
                              },
                            }));
                          }}
                          placeholder={field.required ? "Required" : "Optional"}
                          className={fieldClass}
                          required={field.required}
                        />

                        <span className="mt-1 block text-xs opacity-80">
                          Allowed range:{" "}
                          {field.min.toLocaleString("en-BD")}
                          {" – "}
                          {field.max.toLocaleString("en-BD")}{" "}
                          {field.unit}
                        </span>
                      </label>
                    ))}
                  </div>

                  <p className="text-xs leading-relaxed opacity-80">
                    These details will be displayed on your listing when
                    it is eligible for publication.
                  </p>
                </fieldset>
              )}

              {/* MONTHLY EMPLOYMENT SCHEDULE */}

              {isMonthlyHiring && (

                <div className="space-y-3">

                  <h4 className="font-semibold">
                    Monthly working schedule
                  </h4>

                  <div className="grid gap-4 sm:grid-cols-2">

                    <label className="block">

                      Working days per week

                      <input
                        type="number"
                        min={1}
                        max={7}
                        step={1}
                        value={form.daysPerWeek}
                        disabled={busy}
                        onChange={(event) =>
                          changeField(
                            "daysPerWeek",
                            event.target.value
                          )
                        }
                        className={fieldClass}
                        required
                      />

                    </label>

                    <label className="block">

                      Working hours per day

                      <input
                        type="number"
                        min={1}
                        max={12}
                        step={1}
                        value={form.hoursPerDay}
                        disabled={busy}
                        onChange={(event) =>
                          changeField(
                            "hoursPerDay",
                            event.target.value
                          )
                        }
                        className={fieldClass}
                        required
                      />

                    </label>

                  </div>

                </div>

              )}

              {/* DESCRIPTION */}

              <label className="block">

                Service description

                <textarea
                  rows={5}
                  value={form.description}
                  disabled={busy}
                  onChange={(event) =>
                    changeField(
                      "description",
                      event.target.value
                    )
                  }
                  minLength={10}
                  maxLength={500}
                  placeholder={
                    form.serviceType === "isp"
                      ? "Describe your internet packages, coverage area and installation service."

                      : form.serviceType === "lpg_supplier"
                      ? "Describe cylinder sizes, delivery coverage and supply services."

                      : "Describe your services, experience and what customers can expect."
                  }
                  className={fieldClass}
                  required
                />

                <span className="mt-1 block text-right text-xs opacity-80">
                  {form.description.length}/500
                </span>

              </label>

              {/* PERSONAL PROFILE VISIBILITY */}

              {!isBusiness && (

                <fieldset
                  disabled={busy}
                  className="space-y-4 rounded-xl border border-[var(--border)] p-4"
                >

                  <legend className="px-2 font-semibold">
                    Profile visibility
                  </legend>

                  <label className="flex cursor-pointer items-start gap-3">

                    <input
                      type="checkbox"
                      checked={form.showProfilePhoto}
                      onChange={(event) =>
                        changeField(
                          "showProfilePhoto",
                          event.target.checked
                        )
                      }
                      style={checkboxStyle}
                    />

                    <div>

                      <p className="flex items-center gap-2 text-sm font-semibold">
                        <Camera size={18} />
                        Display my profile photograph
                      </p>

                      <p className="mt-1 text-xs opacity-80">
                        Reuse the photograph from My Profile.
                        Previously shared public image URLs
                        may remain accessible after hiding it.
                      </p>

                    </div>

                  </label>

                  <label className="flex cursor-pointer items-start gap-3">

                    <input
                      type="checkbox"
                      checked={form.showIdentityReview}
                      onChange={(event) =>
                        changeField(
                          "showIdentityReview",
                          event.target.checked
                        )
                      }
                      style={checkboxStyle}
                    />

                    <div>

                      <p className="flex items-center gap-2 text-sm font-semibold">

                        <BadgeCheck
                          size={20}
                          fill="#1877F2"
                          color="white"
                        />

                        Display my identity-review badge

                      </p>

                      <p className="mt-1 text-xs opacity-80">
                        The badge appears only after
                        administrator approval of your
                        pilot identity-document review.
                      </p>

                    </div>

                  </label>

                </fieldset>

              )}

              {/* BUSINESS VERIFICATION NOTICE */}

              {isBusiness && (

                <div className="flex items-start gap-3 rounded-xl border border-[var(--border)] p-4">

                  <Building2
                    size={24}
                    className="shrink-0 text-[var(--accent)]"
                  />

                  <div>

                    <p className="font-semibold">
                      Business verification
                    </p>

                    <p className="mt-1 text-sm opacity-75">
                      Personal identity review does not
                      verify a business licence.

                      Business verification will be
                      handled separately.
                    </p>

                    <p className="mt-2 text-xs opacity-80">
                      Company logo management is available.
                      Business and licence review are
                      upcoming features.
                    </p>

                  </div>

                </div>

              )}

              {/* LISTING VISIBILITY */}

              <label className="block">

                Listing visibility

                <select
                  value={
                    form.available && !restriction
                      ? "published"
                      : "draft"
                  }
                  disabled={busy}
                  onChange={(event) =>
                    changeField(
                      "available",
                      event.target.value ===
                        "published"
                    )
                  }
                  className={fieldClass}
                >

                  <option value="draft">
                    Unpublished draft
                  </option>

                  <option
                    value="published"
                    disabled={!!restriction}
                  >
                    Publish marketplace listing
                  </option>

                </select>

              </label>

              {/* PRIVACY */}

              <div className="flex items-start gap-3 rounded-xl bg-[var(--rs-soft)] p-4">

                <LockKeyhole
                  size={23}
                  className="shrink-0 text-[var(--accent)]"
                />

                <p className="text-xs leading-relaxed opacity-80">

                  Do not include personal phone numbers,
                  email addresses, NID numbers,
                  licence document images or exact
                  residential addresses in public service
                  descriptions.

                  Registered contact fields and private
                  NID document images are not part of
                  marketplace responses.

                </p>

              </div>

              {/* ADULT CONFIRMATION */}

              <label className="flex cursor-pointer items-start gap-3">

                <input
                  type="checkbox"
                  checked={adultConfirmed}
                  disabled={busy}
                  onChange={(event) =>
                    setAdultConfirmed(
                      event.target.checked
                    )
                  }
                  style={checkboxStyle}
                />

                <span className="text-sm">

                  I confirm that I am at least 18 years old
                  and {isBusiness
                    ? "authorized to represent this business."
                    : "offering my own services voluntarily."}

                </span>

              </label>

              {/* CONSENT */}

              <label className="flex cursor-pointer items-start gap-3">

                <input
                  type="checkbox"
                  checked={consent}
                  disabled={busy}
                  onChange={(event) =>
                    setConsent(
                      event.target.checked
                    )
                  }
                  style={checkboxStyle}
                />

                <span className="text-sm">

                  I consent to storing my service details
                  and displaying approved listings
                  according to my selected visibility
                  preferences.

                </span>

              </label>

              {/* SAVE */}

              <button
                type="submit"
                disabled={
                  busy ||
                  !adultConfirmed ||
                  !consent
                }
                className={`${primaryButton} w-full`}
              >

                <ShieldCheck size={18} />

                {busy
                  ? "Saving service listing..."

                  : form.available && !restriction
                  ? "Save and publish service listing"

                  : "Save unpublished draft"}

              </button>

            </form>

          )}

{/* SERVICE VERIFICATION */}

{data.myProvider && (
  <ServiceVerification
    key={`${uid}-${data.myProvider.updatedAt ?? ""}`}
    uid={uid}
  />
)}

          {/* SAVED LISTING PREVIEW */}

          {data.myProvider && (
            <div className="space-y-3">

              <h3 className="text-xl font-bold">
                Your saved listing preview
              </h3>

              <p className="text-sm opacity-80">

                {data.myProvider.available &&
                  !data.myProvider.publicationRestriction &&
                  !data.myProvider.moderationBlocked

                  ? "Your saved marketplace presentation."

                  : "Private preview — this listing is not publicly displayed."}

              </p>

              <div className="max-w-lg">

                <ProviderCard
                  provider={data.myProvider}
                  preview
                />

              </div>

            </div>
          )}

        </div>
      )}

      {/* SERVICE ARRANGEMENT DASHBOARD */}

      {data && (isProvider || canBrowse) && (

        <ServiceArrangements
          key={`${uid}-${arrangementRevision}`}
          uid={uid}
          isProvider={isProvider}
          onChat={onChat}
        />

      )}

      {/* SAFETY NOTICE */}

      <div className="rs-feature-card flex items-start gap-3">

        <ShieldCheck
          size={27}
          className="shrink-0 text-[var(--accent)]"
        />

        <div>

          <h3 className="font-bold">
            Safe and responsible services
          </h3>

          <p className="mt-2 text-sm leading-relaxed opacity-75">

            Independently check qualifications,
            service terms and applicable authorizations.

            Respect personal privacy and agree on
            fair working conditions.

            RentShare BD does not process real payments
            or guarantee service quality.

          </p>

        </div>

      </div>

    </div>
  );
}

// ========================================
// PRICE DISPLAY
// ========================================

function formatProviderPrice(
  provider: Provider
): string {
  const definition =
    getServiceDefinition(
      provider.serviceType
    );

  if (
    definition.pricingUnit === "quotation"
  ) {
    return "Request quotation";
  }

  if (
    definition.pricingUnit ===
    "official_tariff"
  ) {
    return "Official tariff";
  }

  const amount =
    providerPrice(provider);

  if (amount === null) {
    return "Price not specified";
  }

  return (
    money(amount) +
    " " +
    PRICING_LABELS[definition.pricingUnit]
  );
}

// ========================================
// PROVIDER AVATAR
// ========================================

function ProviderAvatar({
  photoUrl,
  fullName,
  business,
}: {
  photoUrl?: string | null;
  fullName: string;
  business: boolean;
}) {
  const [failed, setFailed] =
    useState(false);

  const initials = fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase();

  return (
    <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#DCE9D9] text-xl font-bold text-[#234B35]">

      {photoUrl && !failed ? (

        <Image
          src={photoUrl}
          alt={
            business
              ? `${fullName} company logo`
              : `${fullName} profile photograph`
          }
          width={64}
          height={64}
          unoptimized
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={
            business
              ? "h-full w-full object-contain p-1"
              : "h-full w-full object-cover"
          }
        />

      ) : (

        business
          ? <Building2 size={28} />
          : initials || <UserRound size={27} />

      )}

    </div>
  );
}

// ========================================
// MARKETPLACE PROVIDER CARD
// ========================================

function ProviderCard({
  provider,
  preview = false,
}: {
  provider: Provider;
  preview?: boolean;
}) {
  const definition =
    getServiceDefinition(
      provider.serviceType
    );

  const business =
    provider.providerKind === "business";

  const name =
    providerName(provider);

  const avatarUrl = business

    ? (
        !preview ||
        provider.showBusinessLogo === true
      )
      ? provider.businessLogoUrl ?? null
      : null

    : provider.photoUrl ?? null;

  const reviewed =
    !business &&
    provider.identityReviewed === true;

  const monthlyHiring =
    definition.mode === "monthly_hire";

  const serviceDetails = readServiceDetails(
    provider.serviceType,
    provider.serviceDetails
  );

  const displayedDetails = getServiceDetailFields(
    provider.serviceType
  ).filter(
    (field) => serviceDetails[field.key] !== undefined
  );

  const published =
    provider.available &&
    !provider.moderationBlocked &&
    !provider.publicationRestriction;

  return (
    <article className="rs-feature-card flex min-w-0 flex-col gap-4">

      {/* PROVIDER HEADER */}

      <div className="flex items-start gap-3">

        <ProviderAvatar
          key={`${provider.uid}-${avatarUrl ?? "initials"}-${business}`}
          photoUrl={avatarUrl}
          fullName={name}
          business={business}
        />

        <div className="min-w-0 flex-1">

          <div className="flex flex-wrap items-center gap-1.5">

            <h3 className="min-w-0 break-words text-lg font-bold">
              {name}
            </h3>

            {business &&
              provider.businessReviewed === true && (

                <span
                  role="img"
                  aria-label="Business registration reviewed"
                  title="Business registration and authorization reviewed by RentShare BD."
                >
                  <BadgeCheck
                    size={22}
                    fill="#16803D"
                    color="white"
                  />
                </span>

              )}

            {provider.credentialsReviewed === true && (

              <span
                role="img"
                aria-label="Professional credentials reviewed"
                title="Relevant service credentials reviewed by RentShare BD."
              >
                <BadgeCheck
                  size={22}
                  fill="#D4A017"
                  color="white"
                />
              </span>

            )}

            {reviewed && (

              <span
                role="img"
                aria-label="Pilot identity review approved"
                title="Administrator-approved pilot identity-document review."
              >

                <BadgeCheck
                  size={22}
                  fill="#1877F2"
                  color="white"
                />

              </span>

            )}

          </div>

          <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">

            <ServiceIcon
              type={provider.serviceType}
              size={16}
            />

            {definition.label}

          </p>

          <p className="mt-1 text-xs opacity-80">

            {definition.bangla}

          </p>

          <p className="mt-1 text-xs opacity-80">

            {business
              ? "Business Provider"
              : "Individual Provider"}

          </p>


          {business &&
            provider.businessReviewed === true && (

              <p className="mt-1 text-xs font-medium text-green-800 dark:text-green-400">
                Business registration reviewed
              </p>

            )}

          {provider.credentialsReviewed === true && (

            <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">
              Service credentials reviewed
            </p>

          )}

          {reviewed && (
            <p className="mt-1 text-xs font-medium text-blue-700 dark:text-blue-400">
              Pilot identity review completed
            </p>
          )}

        </div>

      </div>

      {/* LOCATION */}

      <div className="flex items-center gap-2 text-sm opacity-75">

        <MapPin
          size={17}
          className="shrink-0"
        />

        <span className="break-words">

          {provider.area}, {provider.district}

        </span>

      </div>

      {/* SERVICE PRICE */}

      <div className="rounded-xl bg-[var(--rs-soft)] p-4">

        <p className="flex items-center gap-2 text-xs opacity-80">

          <Wallet size={16} />

          {definition.pricingUnit === "monthly"
            ? "Monthly service charge"
            : "Service pricing"}

        </p>

        <p className="mt-2 break-words text-xl font-bold text-[var(--accent)]">

          {formatProviderPrice(provider)}

        </p>

      </div>

      {/* EXPERIENCE */}

      <div className="flex items-center gap-2 text-sm">

        <BriefcaseBusiness
          size={17}
          className="shrink-0 text-[var(--accent)]"
        />

        {provider.experienceYears === 0
          ? "New service provider"
          : `${provider.experienceYears} years of experience`}

      </div>

      {/* MONTHLY WORKING SCHEDULE */}

      {monthlyHiring && (

        <div className="space-y-3 text-sm">

          <div className="flex items-center gap-2">

            <CalendarDays
              size={17}
              className="shrink-0 text-[var(--accent)]"
            />

            {provider.daysPerWeek} days per week

          </div>

          <div className="flex items-center gap-2">

            <Clock
              size={17}
              className="shrink-0 text-[var(--accent)]"
            />

            {provider.hoursPerDay} hours per day

          </div>

        </div>

      )}

      {/* SPECIALIZED SERVICE INFORMATION */}

      {displayedDetails.length > 0 && (
        <div className="space-y-3 rounded-xl border border-[var(--border)] p-4">
          <h4 className="flex items-center gap-2 text-sm font-bold">
            <Info size={17} className="text-[var(--accent)]" />
            Service details
          </h4>

          {displayedDetails.map((field) => (
            <div
              key={field.key}
              className="flex items-start justify-between gap-3 text-sm"
            >
              <span className="opacity-80">{field.label}</span>

              <span className="text-right font-semibold">
                {field.unit === "BDT"
                  ? money(serviceDetails[field.key])
                  : `${serviceDetails[field.key].toLocaleString("en-BD")} ${field.unit}`}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* DESCRIPTION */}

      <p className="break-words whitespace-pre-wrap text-sm leading-relaxed opacity-75">

        {provider.description}

      </p>

      {/* LISTING STATUS */}

      <div className="mt-auto space-y-3 border-t border-[var(--border)] pt-4">

        {published ? (

          <span className="inline-flex items-center gap-2 rounded-full bg-green-500/10 px-3 py-1.5 text-xs font-semibold text-green-800 dark:text-green-400">

            <span className="h-2 w-2 rounded-full bg-green-500" />

            Available

          </span>

        ) : (

          <span className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold">

            <EyeOff size={14} />

            {provider.moderationBlocked
              ? "Restricted"
              : "Unpublished"}

          </span>

        )}

        {preview &&
          provider.publicationRestriction && (

          <p className="text-xs text-amber-600 dark:text-amber-400">

            {provider.publicationRestriction}

          </p>

        )}

        <p className="text-xs opacity-80">

          {preview
            ? "Saved service listing preview."

            : definition.mode === "monthly_hire"
            ? "Monthly hiring requests are upcoming."

            : definition.mode === "subscription"
            ? "Subscription requests are upcoming."

            : "Service requests are upcoming."}

        </p>

      </div>

    </article>
  );
}
