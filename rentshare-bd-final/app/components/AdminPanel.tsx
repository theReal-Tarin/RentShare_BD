
"use client";

import ServiceSafetyAdmin from "./ServiceSafetyAdmin";

import {
  ServiceVerificationAdmin,
} from "./ServiceVerification";

import {
  ServiceModerationAdmin,
} from "./ServiceModeration";

import {
  useEffect,
  useState,
  type FormEvent,
} from "react";

import {
  collection,
  getDocs,
  query,
  where,
  limit,
} from "firebase/firestore";

import {
  ShieldCheck,
  UsersRound,
  House,
  Flag,
  RefreshCw,
  Ban,
} from "lucide-react";

import { auth, db } from "../lib/firebase";

// ========================================
// TYPES
// ========================================

type Property = {
  id: string;
  title: string;
  district: string;
  area: string;
  rent: number;
  available: boolean;
  blocked: boolean;
};

type Account = {
  id: string;
  name: string;
  role: string;
  disabled: boolean | null;
  verified: boolean;
  protected: boolean;
};

type Report = {
  id: string;
  propertyId: string;
  title: string;
  category: string;
  status: string;
};

type AdminData = {
  allowed: true;

  stats: {
    users: number;
    properties: number;
    available: number;
    roommates: number;
    reports: number;
  };

  users: Account[];
  properties: Property[];
  reports: Report[];
};

type Listing = {
  id: string;
  title: string;
  ownerId: string;
};

// ========================================
// CONFIGURATION
// ========================================

const categories = [
  "Misleading details",
  "Suspicious payment request",
  "Inappropriate content",
  "Duplicate listing",
  "Other",
];

const panel =
  "space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5";

const field =
  "mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3";

const smallButton =
  "rounded-lg border border-[var(--border)] px-3 py-2 text-sm disabled:opacity-40";

// ========================================
// API REQUEST
// ========================================

async function api<T>(
  body?: object
): Promise<T> {

  const user = auth.currentUser;

  if (!user) {
    throw new Error("Please sign in.");
  }

  const token =
    await user.getIdToken();

  const response = await fetch(
    "/api/admin",
    {
      method: body ? "POST" : "GET",

      cache: "no-store",

      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },

      ...(body
        ? {
            body: JSON.stringify(body),
          }
        : {}),
    }
  );

  const result =
    await response.json();

  if (!response.ok) {
    throw new Error(
      result.error ?? "Request failed."
    );
  }

  return result as T;
}

function errorMessage(
  error: unknown
) {
  return error instanceof Error

    ? error.message

    : "Something went wrong.";
}

// ========================================
// ADMINISTRATOR DASHBOARD
// ========================================

export default function AdminPanel({
  uid,
}: {
  uid: string;
}) {

  const [data, setData] =
    useState<AdminData | null>(null);

  const [loading, setLoading] =
    useState(true);

  const [busy, setBusy] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const [error, setError] =
    useState("");

  const [tab, setTab] = useState<
    "users" | "properties" | "reports"
  >("reports");

  const [search, setSearch] =
    useState("");

  // ======================================
  // CHECK ADMINISTRATOR ACCESS
  // ======================================

  useEffect(() => {

    let cancelled = false;

    async function load() {

      try {

        const result = await api<
          AdminData | { allowed: false }
        >();

        if (cancelled) return;

        setData(
          result.allowed ? result : null
        );

        setError("");

      } catch (err) {

        if (!cancelled) {
          setError(errorMessage(err));
        }

      } finally {

        if (!cancelled) {
          setLoading(false);
        }

      }
    }

    void load();

    return () => {
      cancelled = true;
    };

  }, [uid]);

  // ======================================
  // REFRESH DASHBOARD
  // ======================================

  async function refresh() {

    const result = await api<
      AdminData | { allowed: false }
    >();

    setData(
      result.allowed ? result : null
    );
  }

  async function refreshDashboard() {

    setBusy(true);
    setError("");

    try {

      await refresh();

    } catch (err) {

      setError(errorMessage(err));

    } finally {

      setBusy(false);

    }
  }

  // ======================================
  // ADMINISTRATOR ACTIONS
  // ======================================

  async function adminAction(
    action: string,
    id: string,
    confirmation: string
  ) {

    if (busy) return;

    if (!window.confirm(confirmation)) {
      return;
    }

    setBusy(true);
    setMessage("");
    setError("");

    try {

      const result = await api<{
        message: string;
      }>({
        action,
        id,
      });

      setMessage(result.message);

      await refresh();

    } catch (err) {

      setError(errorMessage(err));

    } finally {

      setBusy(false);

    }
  }

  const filter =
    search.trim().toLowerCase();

  // ======================================
  // DASHBOARD INTERFACE
  // ======================================

  return (
    <section className="space-y-8 border-t border-[var(--border)] pt-8">

      {/* PUBLIC REPORTING INTERFACE */}

      <ReportListing uid={uid} />

      {/* ACCESS CHECK */}

      {loading ? (

        <p className="text-sm opacity-70">
          Checking administration access...
        </p>

      ) : null}

      {/* ACCESS ERROR */}

      {error && !data && (

        <div className={panel}>

          <p role="alert">
            {error}
          </p>

          <button
            disabled={busy}
            className={smallButton}
            onClick={refreshDashboard}
          >
            Retry access check
          </button>

        </div>

      )}

      {/* AUTHORIZED ADMINISTRATOR DASHBOARD */}

      {data && (

        <div
          id="admin-dashboard"
          className="space-y-6"
        >

          {/* DASHBOARD HEADER */}

          <div className="flex flex-wrap items-center justify-between gap-3">

            <div className="flex items-center gap-3">

              <ShieldCheck size={34} />

              <div>

                <h2 className="text-3xl font-bold">
                  Administrator Dashboard
                </h2>

                <p className="text-sm opacity-70">
                  RentShare BD platform management
                </p>

              </div>

            </div>

            <button
              disabled={busy}
              onClick={refreshDashboard}
              className={smallButton}
            >

              <RefreshCw
                size={16}
                className="mr-2 inline"
              />

              Refresh

            </button>

          </div>

          {/* ADMINISTRATOR ACCESS NOTICE */}

          <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 text-sm">

            Restricted administrator access.
            Review reports before taking action
            against users or listings.

          </div>

          {/* PLATFORM STATISTICS */}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">

            {[
              ["User profiles", data.stats.users],
              ["Total listings", data.stats.properties],
              ["Available", data.stats.available],
              ["Roommate profiles", data.stats.roommates],
              ["Open reports", data.stats.reports],
            ].map(([label, value]) => (

              <div
                key={label}
                className={panel}
              >

                <p className="text-sm opacity-70">
                  {label}
                </p>

                <p className="text-3xl font-bold text-[var(--accent)]">
                  {value}
                </p>

              </div>

            ))}

          </div>

          {/* SUCCESS MESSAGE */}

          {message && (

            <p
              role="status"
              className={panel}
            >
              {message}
            </p>

          )}

          {/* ERROR MESSAGE */}

          {error && (

            <p
              role="alert"
              className={panel}
            >
              {error}
            </p>

          )}

          {/* MANAGEMENT TABS */}

          <div className="grid grid-cols-3 gap-2">

            {([
              "users",
              "properties",
              "reports",
            ] as const).map((item) => (

              <button
                key={item}

                onClick={() => {
                  setTab(item);
                  setSearch("");
                }}

                className={
                  "rounded-xl border p-3 text-sm capitalize " +

                  (
                    tab === item

                      ? "bg-[#32664A] text-white"

                      : "border-[var(--border)]"
                  )
                }
              >

                {item}

              </button>

            ))}

          </div>

          {/* SEARCH */}

          <input
            value={search}
            onChange={(e) =>
              setSearch(e.target.value)
            }
            placeholder={`Filter ${tab}...`}
          />

          {/* ================================
              USER MANAGEMENT
          ================================ */}

          {tab === "users" && (

            <div className={panel}>

              <h3 className="flex items-center gap-2 text-xl font-bold">

                <UsersRound size={22} />

                User management

              </h3>

              {data.users
                .filter((user) =>
                  `${user.name} ${user.role} ${user.id}`
                    .toLowerCase()
                    .includes(filter)
                )
                .map((user) => (

                  <div
                    key={user.id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border)] p-4"
                  >

                    <div className="min-w-0">

                      <h4 className="font-bold break-words">
                        {user.name}
                      </h4>

                      <p className="text-sm capitalize">

                        {user.role}

                        {user.verified

                          ? " · Verified"

                          : " · Unverified"}

                      </p>

                      <p className="text-xs opacity-70 break-all">
                        {user.id}
                      </p>

                      <p className="mt-1 text-sm font-medium">

                        {user.disabled === null

                          ? "Auth account not found"

                          : user.disabled

                          ? "Sign-in disabled"

                          : "Sign-in enabled"}

                      </p>

                    </div>

                    {user.protected ? (

                      <span className="text-sm">

                        Protected administrator

                      </span>

                    ) : user.disabled !== null ? (

                      <button
                        disabled={busy}
                        className={smallButton}

                        onClick={() =>
                          adminAction(

                            user.disabled
                              ? "enable-user"
                              : "disable-user",

                            user.id,

                            user.disabled
                              ? "Enable this user's sign-in?"
                              : "Disable this user's sign-in?"

                          )
                        }
                      >

                        {user.disabled

                          ? "Enable sign-in"

                          : "Disable sign-in"}

                      </button>

                    ) : null}

                  </div>

                ))}

            </div>

          )}

          {/* ================================
              PROPERTY MODERATION
          ================================ */}

          {tab === "properties" && (

            <div className={panel}>

              <h3 className="flex items-center gap-2 text-xl font-bold">

                <House size={22} />

                Property moderation

              </h3>

              {data.properties
                .filter((property) =>
                  `${property.title} ${property.area} ${property.district}`
                    .toLowerCase()
                    .includes(filter)
                )
                .map((property) => (

                  <div
                    key={property.id}
                    className="space-y-3 rounded-xl border border-[var(--border)] p-4"
                  >

                    <h4 className="font-bold">
                      {property.title}
                    </h4>

                    <p className="text-sm opacity-70">
                      {property.area}, {property.district}
                    </p>

                    <p className="font-semibold">

                      ৳{property.rent.toLocaleString()}

                      {" / month"}

                    </p>

                    <p className="text-sm">

                      {property.blocked

                        ? "Blocked by administrator"

                        : property.available

                        ? "Available"

                        : "Unavailable"}

                    </p>

                    <button
                      disabled={busy}
                      className={smallButton}

                      onClick={() =>
                        adminAction(

                          property.blocked
                            ? "unblock-property"
                            : "block-property",

                          property.id,

                          property.blocked
                            ? "Remove this moderation block?"
                            : "Block and hide this listing?"

                        )
                      }
                    >

                      <Ban
                        size={16}
                        className="mr-2 inline"
                      />

                      {property.blocked

                        ? "Remove block"

                        : "Block listing"}

                    </button>

                  </div>

                ))}

            </div>

          )}

          {/* ================================
              USER REPORTS
          ================================ */}

          {tab === "reports" && (

            <div className={panel}>

              <h3 className="flex items-center gap-2 text-xl font-bold">

                <Flag size={22} />

                User reports

              </h3>

              {data.reports.length === 0 && (

                <p className="opacity-70">

                  No reports submitted yet.

                </p>

              )}

              {data.reports
                .filter((report) =>
                  `${report.title} ${report.category} ${report.status}`
                    .toLowerCase()
                    .includes(filter)
                )
                .map((report) => (

                  <div
                    key={report.id}
                    className="space-y-3 rounded-xl border border-[var(--border)] p-4"
                  >

                    <h4 className="font-bold">
                      {report.title}
                    </h4>

                    <p>
                      {report.category}
                    </p>

                    <p className="text-sm capitalize opacity-70">

                      Status: {report.status}

                    </p>

                    {report.status === "open" && (

                      <div className="flex flex-wrap gap-2">

                        <button
                          disabled={busy}
                          className={smallButton}

                          onClick={() =>
                            adminAction(
                              "block-property",
                              report.propertyId,
                              "Block the reported listing?"
                            )
                          }
                        >

                          Block listing

                        </button>

                        <button
                          disabled={busy}
                          className={smallButton}

                          onClick={() =>
                            adminAction(
                              "resolve-report",
                              report.id,
                              "Mark this report resolved?"
                            )
                          }
                        >

                          Resolve

                        </button>

                        <button
                          disabled={busy}
                          className={smallButton}

                          onClick={() =>
                            adminAction(
                              "dismiss-report",
                              report.id,
                              "Dismiss this report?"
                            )
                          }
                        >

                          Dismiss

                        </button>

                      </div>

                    )}

                  </div>

                ))}

            </div>

          )}

          {/* ================================
              SERVICE VERIFICATION
              BUSINESS AND CREDENTIAL REVIEW
          ================================ */}

          <ServiceModerationAdmin
            key={`service-moderation-${uid}`}
            uid={uid}
          />

          <ServiceSafetyAdmin
            key={`service-safety-${uid}`}
            uid={uid}
          />

          <ServiceVerificationAdmin />

          {/* MANAGEMENT INFORMATION */}

          <p className="text-xs opacity-70">

            Statistics cover matching database
            records. Management lists show up
            to the latest 50 records per category.

          </p>

        </div>

      )}

    </section>
  );
}

// ========================================
// PUBLIC PROPERTY REPORTING
// ========================================

function ReportListing({
  uid,
}: {
  uid: string;
}) {

  const [listings, setListings] =
    useState<Listing[]>([]);

  const [open, setOpen] =
    useState(false);

  const [selected, setSelected] =
    useState("");

  const [category, setCategory] =
    useState(categories[0]);

  const [busy, setBusy] =
    useState(false);

  const [message, setMessage] =
    useState("");

  // ======================================
  // LOAD ELIGIBLE PROPERTIES
  // ======================================

  async function loadListings() {

    setOpen(true);
    setBusy(true);
    setMessage("");
    setSelected("");

    try {

      const snapshot = await getDocs(
        query(
          collection(db, "properties"),

          where("available", "==", true),

          limit(100)
        )
      );

      const items = snapshot.docs

        .map((item) => ({

          id: item.id,

          title:
            String(item.data().title),

          ownerId:
            String(item.data().ownerId),

        }))

        .filter(
          (item) => item.ownerId !== uid
        );

      setListings(items);

      setSelected(
        items[0]?.id ?? ""
      );

      if (!items.length) {

        setMessage(
          "No eligible available listings found."
        );

      }

    } catch (error) {

      setListings([]);

      setMessage(
        errorMessage(error)
      );

    } finally {

      setBusy(false);

    }
  }

  // ======================================
  // SUBMIT PROPERTY REPORT
  // ======================================

  async function submit(
    e: FormEvent<HTMLFormElement>
  ) {

    e.preventDefault();

    if (busy || !selected) return;

    setBusy(true);
    setMessage("");

    try {

      const result = await api<{
        message: string;
      }>({

        action: "report-property",

        id: selected,

        category,

      });

      setMessage(result.message);

    } catch (error) {

      setMessage(
        errorMessage(error)
      );

    } finally {

      setBusy(false);

    }
  }

  // ======================================
  // REPORTING INTERFACE
  // ======================================

  return (
    <div className={panel}>

      <h2 className="flex items-center gap-2 text-xl font-bold">

        <Flag size={22} />

        Report a listing

      </h2>

      <p className="text-sm opacity-70">

        Help keep RentShare BD safe by
        reporting misleading or suspicious
        rental listings.

      </p>

      <button
        disabled={busy}
        className={smallButton}

        onClick={() => {

          if (open) {

            setOpen(false);
            setMessage("");

          } else {

            void loadListings();

          }

        }}
      >

        {open

          ? "Close report form"

          : "Report property"}

      </button>

      {message && (

        <p role="status">
          {message}
        </p>

      )}

      {open && (

        <form
          onSubmit={submit}
          className="space-y-4"
        >

          <label className="block">

            Select listing

            <select
              className={field}
              value={selected}
              disabled={busy}

              onChange={(e) =>
                setSelected(e.target.value)
              }
            >

              {!listings.length && (

                <option value="">
                  No eligible listings
                </option>

              )}

              {listings.map((item) => (

                <option
                  key={item.id}
                  value={item.id}
                >

                  {item.title}

                </option>

              ))}

            </select>

          </label>

          <label className="block">

            Reason for reporting

            <select
              className={field}
              value={category}

              onChange={(e) =>
                setCategory(e.target.value)
              }

              disabled={busy}
            >

              {categories.map((item) => (

                <option key={item}>
                  {item}
                </option>

              ))}

            </select>

          </label>

          <button
            type="submit"
            disabled={busy || !selected}
            className="primary-button"
          >

            Submit report

          </button>

          <p className="text-xs opacity-70">

            Reports are reviewed by an administrator.
            Submitting a report does not automatically
            remove the property.

          </p>

        </form>

      )}

    </div>
  );
}
