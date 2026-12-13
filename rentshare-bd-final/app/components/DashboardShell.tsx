
"use client";

import RentalAgreements from "./RentalAgreements";

import {
  useState,
  useRef,
  type ReactNode,
} from "react";

import {
  House,
  LayoutDashboard,
  Search,
  UsersRound,
  MessagesSquare,
  Wallet,
  Sparkles,
  ShieldCheck,
  UserRound,
  ChevronRight,
  Menu,
  X,
  ArrowUpRight,
  Mail,
  Phone,
  LogOut,
  ChefHat,
  type LucideIcon,
} from "lucide-react";

import PropertyMarketplace from "./PropertyMarketplace";
import RoommateMatching from "./RoommateMatching";
import ChatPanel from "./ChatPanel";
import HouseholdPanel from "./HouseholdPanel";
import PaymentLedger from "./PaymentLedger";
import PaymentSettings from "./ProductionMerchantPaymentSettings";
import AIAssistant from "./AIAssistant";
import AdminPanel from "./AdminPanel";
import ProductionMerchantReview from "./ProductionMerchantReview";
import ProfilePhoto from "./ProfilePhoto";
import HomeServices from "./HomeServices";

import {
  IdentityProfile,
  IdentityAdminPanel,
} from "./IdentityVerification";

import {
  getRoleLabel,
  type AccountRole,
} from "../lib/roles";

// ========================================
// TYPES
// ========================================

type Profile = {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  role: AccountRole;
};

type Page =
  | "overview"
  | "properties"
  | "roommates"
  | "messages"
  | "household"
  | "services"
  | "payment-ledger"
  | "ai"
  | "safety"
  | "profile";

type NavigationItem = {
  id: Page;
  title: string;
  description: string;
  icon: LucideIcon;
  roles: readonly AccountRole[];
};

// ========================================
// ACCOUNT PERMISSIONS
// ========================================

const allRoles: readonly AccountRole[] = [
  "tenant",
  "landlord",
  "service_provider",
];

const rentalRoles: readonly AccountRole[] = [
  "tenant",
  "landlord",
];

const tenantRoles: readonly AccountRole[] = [
  "tenant",
];

// ========================================
// NAVIGATION CONFIGURATION
// ========================================

const navigation: NavigationItem[] = [
  {
    id: "overview",
    title: "Overview",
    description: "Your personal workspace",
    icon: LayoutDashboard,
    roles: allRoles,
  },
  {
    id: "properties",
    title: "Properties",
    description: "Explore the rental marketplace",
    icon: Search,
    roles: rentalRoles,
  },
  {
    id: "roommates",
    title: "Roommates",
    description: "Find compatible people",
    icon: UsersRound,
    roles: tenantRoles,
  },
  {
    id: "messages",
    title: "Messages",
    description: "Connect with your people",
    icon: MessagesSquare,
    roles: allRoles,
  },
  {
    id: "household",
    title: "My Household",
    description: "Manage bills, expenses and meals",
    icon: House,
    roles: tenantRoles,
  },
  {
    id: "services",
    title: "Home & Utility Services",
    description: "Find local and utility services",
    icon: ChefHat,
    roles: allRoles,
  },
  {
    id: "payment-ledger",
    title: "Invoices & payments",
    description: "Rent, service bills and verified records",
    icon: Wallet,
    roles: allRoles,
  },
  
  {
    id: "ai",
    title: "RentShare AI",
    description: "Your intelligent living assistant",
    icon: Sparkles,
    roles: rentalRoles,
  },
  {
    id: "safety",
    title: "Safety & Reports",
    description: "Reporting and administration",
    icon: ShieldCheck,
    roles: allRoles,
  },
  {
    id: "profile",
    title: "My Profile",
    description: "Manage your personal account",
    icon: UserRound,
    roles: allRoles,
  },
];

// ========================================
// MAIN DASHBOARD
// ========================================

export default function DashboardShell({
  profile,
  onLogout,
}: {
  profile: Profile;
  onLogout: () => void | Promise<void>;
}) {
  const [active, setActive] =
    useState<Page>("overview");

  const [visited, setVisited] =
    useState<Page[]>(["overview"]);

  const menuButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [mobileMenu, setMobileMenu] =
    useState(false);

  const [chatId, setChatId] =
    useState<string | null>(null);

  // ======================================
  // ROLE-BASED ACCESS
  // ======================================

  const tenant =
    profile.role === "tenant";

  const landlord =
    profile.role === "landlord";

  const isProvider =
    profile.role === "service_provider";

  const rentalProfile =
    tenant || landlord
      ? {
          uid: profile.uid,
          role: tenant
            ? ("tenant" as const)
            : ("landlord" as const),
        }
      : null;

  // ======================================
  // ROLE-BASED NAVIGATION
  // ======================================

  const items = navigation
    .filter(
      (item) =>
        item.roles.includes(profile.role)
    )
    .map((item) => {
      if (item.id === "properties") {
        return {
          ...item,

          title: landlord
            ? "My Properties"
            : "Find a Home",

          description: landlord
            ? "Manage listings and rental requests"
            : "Discover affordable rental properties",
        };
      }

      if (
        item.id === "services" &&
        isProvider
      ) {
        return {
          ...item,

          title: "My Service Listing",

          description:
            "Manage your listings and service requests",
        };
      }

      if (
        item.id === "messages" &&
        isProvider
      ) {
        return {
          ...item,

          description:
            "Your private conversations",
        };
      }

      return item;
    });

  const current = items.find(
    (item) => item.id === active
  );

  // ======================================
  // PAGE NAVIGATION
  // ======================================

  function navigate(page: Page) {
    if (
      !items.some(
        (item) => item.id === page
      )
    ) {
      return;
    }

    setVisited((previous) =>
      previous.includes(page)
        ? previous
        : [...previous, page]
    );

    setActive(page);
    setMobileMenu(false);

    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      document
        .getElementById("workspace-top")
        ?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          block: "start",
        });
    });
  }

  function openChat(id: string) {
    setChatId(id);
    navigate("messages");
  }

  function screen(
    page: Page,
    content: ReactNode
  ) {
    if (
      !visited.includes(page) ||
      !items.some(
        (item) => item.id === page
      )
    ) {
      return null;
    }

    return (
      <div
        key={page}
        hidden={active !== page}
        className={
          active === page
            ? "rs-module min-w-0"
            : "hidden"
        }
      >
        {content}
      </div>
    );
  }

  // ======================================
  // DASHBOARD INTERFACE
  // ======================================

  return (
    <div
      id="workspace-top"
      className="rs-dashboard scroll-mt-5"
    >

      {/* =================================
          DESKTOP SIDEBAR
      ================================== */}

      <aside className="rs-sidebar hidden lg:flex">

        <div className="flex items-center gap-3 px-2 py-3">

          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#DCE9D9] text-[#234B35]">

            {isProvider
              ? <ChefHat size={24} />
              : <House size={24} />}

          </div>

          <div>

            <h2 className="text-lg font-bold">
              RentShare BD
            </h2>

            <p className="text-xs text-[#BBD1BF]">

              {isProvider
                ? "Your service workspace"
                : "Find home. Live better."}

            </p>

          </div>

        </div>

        <p className="mb-3 mt-8 px-3 text-[10px] font-semibold tracking-[0.2em] text-[#BBD1BF]">

          {isProvider
            ? "PROVIDER WORKSPACE"
            : landlord
            ? "LANDLORD WORKSPACE"
            : "TENANT WORKSPACE"}

        </p>

        <nav
          aria-label="Dashboard navigation"
          className="space-y-1"
        >

          {items.map((item) => {
            const Icon = item.icon;

            return (
              <button
                key={item.id}
                type="button"
                aria-current={
                  active === item.id
                    ? "page"
                    : undefined
                }
                onClick={() =>
                  navigate(item.id)
                }
                className={
                  "rs-nav-button " +
                  (active === item.id
                    ? "rs-nav-active"
                    : "")
                }
              >

                <Icon
                  size={20}
                  className="shrink-0"
                />

                <span className="flex-1 text-left">

                  {item.title}

                </span>

                {active === item.id && (
                  <ChevronRight size={15} />
                )}

              </button>
            );
          })}

        </nav>

        {/* Sidebar profile */}

        <div className="mt-auto border-t border-white/15 px-2 pt-5">

          <div className="flex items-center gap-3">

            <ProfilePhoto
              uid={profile.uid}
            />

            <div className="min-w-0">

              <p className="truncate text-sm font-semibold">

                {profile.fullName}

              </p>

              <p className="text-xs text-[#BBD1BF]">

                Email verified

              </p>

              <p className="mt-1 text-xs font-medium text-[#DCE9D9]">

                {getRoleLabel(profile.role)}

              </p>

            </div>

          </div>

        </div>

      </aside>

      {/* =================================
          MAIN WORKSPACE
      ================================== */}

      <div className="min-w-0 space-y-5">

        {/* =================================
            MOBILE NAVIGATION
        ================================== */}

        <div className="rs-workspace-header lg:hidden"
          onKeyDown={(event) => {
            if (event.key === "Escape" && mobileMenu) {
              setMobileMenu(false);
              menuButton.current?.focus();
            }
          }}
        >

          <div className="flex items-center justify-between gap-3">

            <div className="flex items-center gap-3">

              {isProvider ? (

                <ChefHat
                  size={24}
                  className="text-[var(--accent)]"
                />

              ) : (

                <House
                  size={24}
                  className="text-[var(--accent)]"
                />

              )}

              <div>

                <p className="font-bold">
                  RentShare BD
                </p>

                <p className="text-xs opacity-70">

                  {getRoleLabel(profile.role)}
                  {" "}workspace

                </p>

              </div>

            </div>

            <button
              type="button"
              aria-label={
                mobileMenu
                  ? "Close navigation"
                  : "Open navigation"
              }
              ref={menuButton}
              aria-controls={mobileMenu ? "mobile-nav" : undefined}
              aria-expanded={mobileMenu}
              onClick={() =>
                setMobileMenu(
                  (previous) => !previous
                )
              }
              className="rounded-xl border border-[var(--border)] p-3"
            >

              {mobileMenu
                ? <X size={22} />
                : <Menu size={22} />}

            </button>

          </div>

          {mobileMenu && (

            <nav
              id="mobile-nav"
              aria-label="Mobile navigation"
              className="mt-4 grid grid-cols-2 gap-2"
            >

              {items.map((item) => {
                const Icon = item.icon;

                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={
                      active === item.id
                        ? "page"
                        : undefined
                    }
                    onClick={() =>
                      navigate(item.id)
                    }
                    className={
                      "flex items-center gap-2 rounded-xl border p-3 text-left text-sm " +
                      (active === item.id
                        ? "border-[#32664A] bg-[#32664A] text-white"
                        : "border-[var(--border)]")
                    }
                  >

                    <Icon
                      size={18}
                      className="shrink-0"
                    />

                    {item.title}

                  </button>
                );
              })}

            </nav>

          )}

        </div>

        {/* Quick mobile tabs */}

        <nav
          aria-label="Quick navigation"
          className="rs-mobile-tabs lg:hidden"
        >

          {items.map((item) => {
            const Icon = item.icon;

            return (
              <button
                key={item.id}
                type="button"
                aria-current={
                  active === item.id
                    ? "page"
                    : undefined
                }
                onClick={() =>
                  navigate(item.id)
                }
                className={
                  "rs-mobile-tab " +
                  (active === item.id
                    ? "rs-mobile-tab-active"
                    : "")
                }
              >

                <Icon size={17} />

                {item.title}

              </button>
            );
          })}

        </nav>

        {/* =================================
            PAGE HEADER
        ================================== */}

        <header className="rs-workspace-header">

          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs opacity-80">

            <button
              type="button"
              onClick={() =>
                navigate("overview")
              }
              className="hover:underline"
            >

              Workspace

            </button>

            <ChevronRight size={13} />

            <span>
              {current?.title}
            </span>

          </div>

          <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold tracking-tight md:text-3xl">
            {current?.title}
          </h1>

          <p className="mt-1 text-sm opacity-70">

            {current?.description}

          </p>

        </header>

        {/* =================================
            OVERVIEW
        ================================== */}

        {screen(
          "overview",

          <Overview
            profile={profile}
            items={items}
            navigate={navigate}
          />
        )}

        {/* =================================
            RENTAL MARKETPLACE
            Tenant and Landlord only
        ================================== */}

        {rentalProfile && screen(
          "properties",

          <>
            <PropertyMarketplace
              profile={rentalProfile}
              onChat={openChat}
            />

            <RentalAgreements
              key={`agreements-${profile.uid}`}
              uid={profile.uid}
            />
          </>
        )}

        {/* =================================
            ROOMMATE MATCHING
            Tenant only
        ================================== */}

        {tenant && screen(
          "roommates",

          <RoommateMatching
            key={`roommate-${profile.uid}`}
            uid={profile.uid}
            onChat={openChat}
          />
        )}

        {/* =================================
            PRIVATE MESSAGING
            All account roles
        ================================== */}

        {screen(
          "messages",

          <ChatPanel
            key={`chat-${profile.uid}`}
            uid={profile.uid}
            selectedId={chatId}
            onSelect={setChatId}
          />
        )}

        {/* =================================
            SHARED HOUSEHOLD
            Tenant only
        ================================== */}

        {tenant && screen(
          "household",

          <HouseholdPanel
            key={`household-${profile.uid}`}
            uid={profile.uid}
          />
        )}

        {/* =================================
            MAID & COOK SERVICES
            Role-specific interface
        ================================== */}

        {screen(
          "services",

          <HomeServices
            key={`services-${profile.uid}`}
            uid={profile.uid}
            role={profile.role}
            active={active === "services"}
            onChat={openChat}
          />
        )}

        {/* =================================
            PAYMENT LEDGER
            Tenant and Landlord only
        ================================== */}

        {screen(
          "payment-ledger",
          <PaymentLedger
            key={`ledger-${profile.uid}`}
            role={profile.role}
            uid={profile.uid}
          />
        )}

        

        {/* =================================
            AI ASSISTANT
            Tenant and Landlord only
        ================================== */}

        {(tenant || landlord) && screen(
          "ai",

          <AIAssistant
            key={`ai-${profile.uid}`}
          />
        )}

        {/* =================================
            SAFETY AND ADMINISTRATION
        ================================== */}

        {screen(
          "safety",

          <div className="space-y-8">

            <AdminPanel
              key={`admin-${profile.uid}`}
              uid={profile.uid}
            />

            <IdentityAdminPanel
              key={`identity-admin-${profile.uid}`}
              uid={profile.uid}
              active={active === "safety"}
            />

            {active === "safety" && <ProductionMerchantReview key={`merchant-review-${profile.uid}`} uid={profile.uid} active={true} />}

          </div>
        )}

        {/* =================================
            USER PROFILE
        ================================== */}

        {screen(
          "profile",

          <ProfilePanel
            key={`profile-${profile.uid}`}
            profile={profile}
            onLogout={onLogout}
            active={active === "profile"}
          />
        )}

        {/* Footer */}

        <footer className="border-t border-[var(--border)] py-5 text-center text-xs opacity-80">

          <p>
            RentShare BD &copy; 2026
          </p>

          <p className="mt-1">
            Built for smarter shared living
            in Bangladesh.
          </p>

        </footer>

      </div>

    </div>
  );
}

// ========================================
// ROLE-BASED OVERVIEW
// ========================================

function Overview({
  profile,
  items,
  navigate,
}: {
  profile: Profile;
  items: NavigationItem[];
  navigate: (page: Page) => void;
}) {
  const firstName =
    profile.fullName
      .trim()
      .replace(
        /^(md\.?|mohammad|mohammed)\s+/i,
        ""
      )
      .split(/\s+/)[0] || "there";

  const landlord =
    profile.role === "landlord";

  const isProvider =
    profile.role === "service_provider";

  const WelcomeIcon =
    isProvider ? ChefHat : House;

  return (
    <div className="space-y-7">

      {/* =================================
          WELCOME BANNER
      ================================== */}

      <div className="rs-welcome">

        <div className="relative z-10 max-w-xl">

          <p className="mb-4 flex items-center gap-2 text-xs font-semibold tracking-wider text-[#D1E6D6]">

            <ShieldCheck size={17} />

            {isProvider
              ? "YOUR SERVICE PROVIDER WORKSPACE"
              : "YOUR SHARED-LIVING WORKSPACE"}

          </p>

          <h2 className="text-3xl font-bold leading-tight tracking-tight md:text-5xl">

            {isProvider
              ? "Welcome,"
              : "Welcome home,"}

            {" "}

            {firstName}.

          </h2>

          <p className="mt-4 max-w-lg text-sm leading-relaxed text-[#E1EDE3] md:text-base">

            {isProvider
              ? "Publish your services, respond to requests and manage charges for each household."
              : landlord
              ? "Manage your properties, connect with tenants and create better rental experiences."
              : "Find your space, meet compatible roommates and make everyday shared living simpler."}

          </p>

          <button
            type="button"
            onClick={() =>
              navigate(
                isProvider
                  ? "services"
                  : "properties"
              )
            }
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#F8F5ED] px-5 py-3 text-sm font-bold text-[#254B35] transition hover:bg-white"
          >

            {isProvider
              ? "Manage my service listing"
              : landlord
              ? "Manage properties"
              : "Explore rentals"}

            <ArrowUpRight size={18} />

          </button>

        </div>

        <WelcomeIcon
          size={210}
          strokeWidth={0.7}
          className="pointer-events-none absolute -bottom-10 -right-8 text-white/10"
        />

      </div>

      {/* =================================
          ACCOUNT SUMMARY
      ================================== */}

      <div className="grid gap-3 sm:grid-cols-2">

        <div className="rs-feature-card flex items-center gap-4">

          <div className="rs-feature-icon">

            <ShieldCheck size={25} />

          </div>

          <div>

            <p className="text-xs opacity-70">

              Account status

            </p>

            <p className="font-bold">

              Email verified

            </p>

          </div>

        </div>

        <div className="rs-feature-card flex items-center gap-4">

          <div className="rs-feature-icon">

            {isProvider
              ? <ChefHat size={25} />
              : <UserRound size={25} />}

          </div>

          <div>

            <p className="text-xs opacity-70">

              Account type

            </p>

            <p className="font-bold">

              {getRoleLabel(profile.role)}

            </p>

          </div>

        </div>

      </div>

      {/* =================================
          PROVIDER WORKSPACE
      ================================== */}

      {isProvider && (

        <div className="space-y-4">

          <div>

            <h3 className="text-2xl font-bold tracking-tight">

              Your service workspace

            </h3>

            <p className="mt-1 text-sm opacity-70">

              Manage your home and utility services
              from one place.

            </p>

          </div>

          <div className="grid gap-4 sm:grid-cols-2">

            <button
              type="button"
              onClick={() =>
                navigate("services")
              }
              className="rs-feature-card rs-feature-link"
            >

              <div className="flex items-center justify-between">

                <div className="rs-feature-icon">

                  <ChefHat size={26} />

                </div>

                <ArrowUpRight
                  size={19}
                  className="opacity-50"
                />

              </div>

              <h4 className="mt-5 text-lg font-bold">

                My Service Listing

              </h4>

              <p className="mt-2 text-sm leading-relaxed opacity-70">

                Create and update your service
                profile, rates,
                working hours and availability.

              </p>

            </button>

            <button
              type="button"
              onClick={() =>
                navigate("profile")
              }
              className="rs-feature-card rs-feature-link"
            >

              <div className="flex items-center justify-between">

                <div className="rs-feature-icon">

                  <ShieldCheck size={26} />

                </div>

                <ArrowUpRight
                  size={19}
                  className="opacity-50"
                />

              </div>

              <h4 className="mt-5 text-lg font-bold">

                Identity Verification

              </h4>

              <p className="mt-2 text-sm leading-relaxed opacity-70">

                Manage your personal profile
                and check your NID review status.

              </p>

            </button>

          </div>

          <button
            type="button"
            className="rs-feature-card rs-feature-link w-full text-left"
            onClick={() => navigate("payment-ledger")}
          >
            <span className="block font-bold">Review service invoices</span>
            <span className="mt-2 block text-sm opacity-70">
              See invoices you issued and check each household’s response.
            </span>
          </button>

        </div>

      )}

      {/* =================================
          FEATURE SHORTCUTS
      ================================== */}

      <div>

        <h3 className="text-2xl font-bold tracking-tight">

          {isProvider
            ? "More workspace tools"
            : "Your everyday essentials"}

        </h3>

        <p className="mt-1 text-sm opacity-70">

          Everything you need,
          all in one place.

        </p>

      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">

        {items
          .filter((item) => {
            if (item.id === "overview") {
              return false;
            }

            if (
              isProvider &&
              (
                item.id === "services" ||
                item.id === "profile"
              )
            ) {
              return false;
            }

            return true;
          })
          .map((item) => {
            const Icon = item.icon;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  navigate(item.id)
                }
                className="rs-feature-card rs-feature-link"
              >

                <div className="flex items-center justify-between">

                  <div className="rs-feature-icon">

                    <Icon size={24} />

                  </div>

                  <ArrowUpRight
                    size={19}
                    className="opacity-50"
                  />

                </div>

                <h4 className="mt-5 text-lg font-bold">

                  {item.title}

                </h4>

                <p className="mt-2 text-sm leading-relaxed opacity-70">

                  {item.description}

                </p>

              </button>
            );
          })}

      </div>

      {/* =================================
          SAFETY REMINDER
      ================================== */}

      <div className="rs-feature-card flex items-start gap-4">

        <ShieldCheck
          size={28}
          className="shrink-0 text-[var(--accent)]"
        />

        <div>

          <h3 className="font-bold">

            {isProvider
              ? "Work safely and respectfully."
              : "Live together, safely."}

          </h3>

          <p className="mt-2 text-sm leading-relaxed opacity-75">

            {isProvider
              ? "Protect your personal information, agree on fair working conditions and offer services voluntarily. You can unpublish your listing at any time. RentShare BD does not process real salary payments."
              : "Verify rental and service details before making payments, keep personal information private and report suspicious listings. Review invoices in Invoices & payments. Online checkout is unavailable."}

          </p>

          <button
            type="button"
            onClick={() =>
              navigate("safety")
            }
            className="mt-3 text-sm font-semibold text-[var(--accent)] underline"
          >

            Visit Safety &amp; Reports

          </button>

        </div>

      </div>

    </div>
  );
}

// ========================================
// USER PROFILE PANEL
// ========================================

function ProfilePanel({
  profile,
  onLogout,
  active,
}: {
  profile: Profile;
  onLogout: () => void | Promise<void>;
  active: boolean;
}) {
  const [signingOut, setSigningOut] =
    useState(false);

  const [error, setError] =
    useState("");

  const initials = profile.fullName
    .trim()
    .replace(
      /^(md\.?|mohammad|mohammed)\s+/i,
      ""
    )
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase();

  const isProvider =
    profile.role === "service_provider";

  const fields = [
    {
      label: "Full name",
      value: profile.fullName,
      icon: UserRound,
    },
    {
      label: "Email address",
      value: profile.email,
      icon: Mail,
    },
    {
      label: "Phone number",
      value: profile.phone,
      icon: Phone,
    },
    {
      label: "Account type",
      value: getRoleLabel(profile.role),
      icon: isProvider
        ? ChefHat
        : UsersRound,
    },
    {
      label: "Email verification",
      value: "Verified",
      icon: ShieldCheck,
    },
  ];

  async function logout() {
    if (signingOut) return;

    setSigningOut(true);
    setError("");

    try {
      await onLogout();

    } catch {
      setError(
        "Unable to sign out. Please try again."
      );

    } finally {
      setSigningOut(false);
    }
  }

  const CoverIcon =
    isProvider ? ChefHat : House;

  return (
    <div className="space-y-6">

      {/* =================================
          PROFILE COVER
      ================================== */}

      <div className="rs-feature-card !p-0 overflow-hidden">

        <div className="relative h-32 overflow-hidden bg-gradient-to-r from-[#193D2C] to-[#56866A] md:h-44">

          <CoverIcon
            size={180}
            strokeWidth={0.7}
            className="absolute -right-5 -bottom-12 text-white/10"
          />

          <p className="absolute left-6 top-6 text-xs font-semibold tracking-widest text-white/80">

            {isProvider
              ? "RENTSHARE BD SERVICE PROVIDER"
              : "RENTSHARE BD MEMBER"}

          </p>

        </div>

        <div className="relative px-6 pb-6">

          {/* Profile photograph */}

          <div className="relative -mt-12">

            <ProfilePhoto
              uid={profile.uid}
              initials={initials}
              editable
            />

          </div>

          {/* Identity verification */}

          <IdentityProfile
            uid={profile.uid}
            fullName={profile.fullName}
            role={profile.role}
            active={active}
          />

          {(profile.role === "landlord" ||
            profile.role === "service_provider") && (
            <PaymentSettings
              key={`payment-settings-${profile.uid}`}
              uid={profile.uid}
            />
          )}

        </div>

      </div>

      {/* =================================
          PERSONAL INFORMATION
      ================================== */}

      <div className="rs-feature-card">

        <h3 className="text-xl font-bold">

          Personal information

        </h3>

        <p className="mt-1 text-sm opacity-70">

          Your registered account details.

        </p>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">

          {fields.map((field) => {
            const Icon = field.icon;

            return (
              <div
                key={field.label}
                className="flex min-w-0 items-center gap-4 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4"
              >

                <div className="rs-feature-icon">

                  <Icon size={22} />

                </div>

                <div className="min-w-0">

                  <p className="text-xs opacity-70">

                    {field.label}

                  </p>

                  <p className="mt-1 break-words font-semibold">

                    {field.value}

                  </p>

                </div>

              </div>
            );
          })}

        </div>

        <p className="mt-5 text-xs opacity-80">

          These details are read-only.
          Your private contact details are
          not included in your service
          or roommate listing.

        </p>

      </div>

      {/* =================================
          ACCOUNT SECURITY
      ================================== */}

      <div className="rs-feature-card">

        <div className="flex items-start gap-4">

          <div className="rs-feature-icon">

            <ShieldCheck size={24} />

          </div>

          <div>

            <h3 className="text-lg font-bold">

              Account security

            </h3>

            <p className="mt-2 text-sm leading-relaxed opacity-70">

              Your account is protected by
              Firebase Authentication and
              email verification. Never
              share your password or
              private account credentials.

            </p>

            <p className="mt-2 text-sm leading-relaxed opacity-70">

              Identity document verification
              is separate from email
              verification.

            </p>

          </div>

        </div>

      </div>

      {/* =================================
          SIGN OUT
      ================================== */}

      <div className="rs-feature-card">

        <h3 className="text-lg font-bold">

          Account session

        </h3>

        <p className="mt-2 text-sm opacity-70">

          Sign out securely when you finish
          using RentShare BD.

        </p>

        {error && (

          <p
            role="alert"
            className="mt-3 text-sm text-red-500"
          >

            {error}

          </p>

        )}

        <button
          type="button"
          disabled={signingOut}
          onClick={logout}
          className="mt-5 inline-flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-3 text-sm font-semibold text-red-700 transition hover:bg-red-500/20 disabled:opacity-50 dark:text-red-300"
        >

          <LogOut size={18} />

          {signingOut
            ? "Signing out..."
            : "Sign out"}

        </button>

      </div>

    </div>
  );
}
