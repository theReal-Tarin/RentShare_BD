"use client";

import { useState } from "react";

import {
  Flag,
  ShieldCheck,
  RefreshCw,
  Ban,
  CheckCircle2,
  Search,
} from "lucide-react";

import { auth } from "../lib/firebase";

const categories = [
  "Misleading details",
  "Suspicious payment request",
  "Inappropriate content",
  "False business or credential claim",
  "Unsafe service",
  "Other",
];

const panel =
  "space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5";

const field =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 text-sm";

const button =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2.5 text-sm font-semibold disabled:opacity-40";

const primary =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-[#32664A] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40";

const danger =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/30 px-4 py-2.5 text-sm font-semibold text-red-600 dark:text-red-400 disabled:opacity-40";

type ServiceListing = {
  id: string;
  name: string;
  serviceType: string;
  serviceLabel: string;
  providerKind: string;
  district: string;
  area: string;
  description: string;
  available: boolean;
  blocked: boolean;
  updatedAt: number | null;
};

type ServiceReport = {
  id: string;
  providerId: string;
  name: string;
  serviceLabel: string;
  category: string;
  listingUpdatedAt: number;
  status: string;
  createdAt: number | null;
};

type ModerationData = {
  listings: ServiceListing[];
  reports: ServiceReport[];
};

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Unable to complete request.";
}

function formatDate(value: number | null) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value)
  ) {
    return "Unavailable";
  }

  return new Date(value).toLocaleString(
    "en-GB",
    {
      timeZone: "Asia/Dhaka",
      dateStyle: "medium",
      timeStyle: "short",
    }
  );
}

async function moderationRequest<T>(
  uid: string,
  body?: object,
  providerId?: string
): Promise<T> {

  const user = auth.currentUser;

  if (!user || user.uid !== uid) {
    throw new Error("Please sign in again.");
  }

  const token = await user.getIdToken();

  if (auth.currentUser?.uid !== uid) {
    throw new Error("Your session changed.");
  }

  const url =
    "/api/service-moderation" +
    (
      providerId
        ? `?providerId=${encodeURIComponent(providerId)}`
        : ""
    );

  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    cache: "no-store",

    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },

    ...(body
      ? { body: JSON.stringify(body) }
      : {}),
  });

  const result = await response.json();

  if (auth.currentUser?.uid !== uid) {
    throw new Error("Your session changed.");
  }

  if (!response.ok) {
    throw new Error(
      result.error ?? "Request failed."
    );
  }

  return result as T;
}

// ========================================
// CUSTOMER SERVICE REPORTING
// ========================================

export function ServiceReportButton({
  uid,
  providerId,
  listingUpdatedAt,
}: {
  uid: string;
  providerId: string;
  listingUpdatedAt: number | null;
}) {

  const [open, setOpen] =
    useState(false);

  const [category, setCategory] =
    useState(categories[0]);

  const [busy, setBusy] =
    useState(false);

  const [submitted, setSubmitted] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const [error, setError] =
    useState("");

  async function submitReport() {

    if (
      busy ||
      submitted ||
      !listingUpdatedAt ||
      uid === providerId
    ) {
      return;
    }

    if (
      !window.confirm(
        "Submit this service listing for administrator review?"
      )
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {

      const result = await moderationRequest<{
        message: string;
      }>(
        uid,
        {
          action: "report-service",
          providerId,
          listingUpdatedAt,
          category,
        }
      );

      setSubmitted(true);
      setOpen(false);
      setMessage(result.message);

    } catch (error) {

      setError(errorText(error));

    } finally {

      setBusy(false);
    }
  }

  if (
    uid === providerId ||
    typeof listingUpdatedAt !== "number" ||
    !Number.isSafeInteger(listingUpdatedAt) ||
    listingUpdatedAt <= 0
  ) {
    return null;
  }

  return (

    <div className="space-y-3">

      {submitted ? (

        <p
          role="status"
          className="flex items-center gap-2 rounded-xl bg-green-500/10 p-3 text-sm text-green-700 dark:text-green-400"
        >
          <CheckCircle2 size={18} />
          {message}
        </p>

      ) : (

        <button
          type="button"
          disabled={busy}
          className={`${button} w-full`}
          onClick={() => {
            setOpen(!open);
            setError("");
          }}
        >
          <Flag size={16} />

          {open
            ? "Close report form"
            : "Report service listing"}
        </button>

      )}

      {open && !submitted && (

        <div className="space-y-3 rounded-xl border border-[var(--border)] p-4">

          <label className="block space-y-2 text-sm">

            <span>Reason for reporting</span>

            <select
              className={field}
              value={category}
              disabled={busy}
              onChange={(event) =>
                setCategory(event.target.value)
              }
            >

              {categories.map((item) => (

                <option key={item} value={item}>
                  {item}
                </option>

              ))}

            </select>

          </label>

          <p className="text-xs leading-relaxed opacity-70">

            Reports are reviewed by an administrator.
            A report does not automatically remove
            a listing. Please report genuine concerns.

          </p>

          <button
            type="button"
            disabled={busy}
            className={`${primary} w-full`}
            onClick={() => {
              void submitReport();
            }}
          >

            {busy
              ? "Submitting..."
              : "Submit report"}

          </button>

        </div>

      )}

      {error && (

        <p
          role="alert"
          className="rounded-xl bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400"
        >
          {error}
        </p>

      )}

    </div>
  );
}

// ========================================
// ADMINISTRATOR SERVICE MODERATION
// ========================================

export function ServiceModerationAdmin({
  uid,
}: {
  uid: string;
}) {

  const [data, setData] =
    useState<ModerationData | null>(null);

  const [tab, setTab] =
    useState<"reports" | "listings">("reports");

  const [search, setSearch] =
    useState("");

  const [target, setTarget] =
    useState("");

  const [lookupId, setLookupId] =
    useState("");

  const [busy, setBusy] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const [error, setError] =
    useState("");

  async function refresh(
    providerId = ""
  ) {

    const result =
      await moderationRequest<ModerationData>(
        uid,
        undefined,
        providerId || undefined
      );

    setData(result);
    setTarget(providerId);
  }

  async function load(
    providerId = ""
  ) {

    if (busy) return;

    setBusy(true);
    setError("");
    setMessage("");
    setData(null);

    try {

      await refresh(providerId);

      if (providerId) {
        setTab("listings");
        setSearch("");
      }

    } catch (error) {

      setError(errorText(error));

    } finally {

      setBusy(false);
    }
  }

  async function moderate(
    action: string,
    payload: object,
    confirmation: string
  ) {

    if (
      busy ||
      !window.confirm(confirmation)
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {

      const result = await moderationRequest<{
        message: string;
      }>(
        uid,
        {
          action,
          ...payload,
          consent: true,
        }
      );

      setMessage(result.message);

      // Clear outdated moderation records before
      // requesting the current server state.

      setData(null);

      await refresh(target);

    } catch (error) {

      setError(errorText(error));

    } finally {

      setBusy(false);
    }
  }

  const filter =
    search.trim().toLowerCase();

  const listings =
    (data?.listings ?? []).filter(
      (listing) =>
        [
          listing.name,
          listing.id,
          listing.serviceLabel,
          listing.district,
          listing.area,
        ].join(" ")
          .toLowerCase()
          .includes(filter)
    );

  const reports =
    (data?.reports ?? []).filter(
      (report) =>
        [
          report.name,
          report.serviceLabel,
          report.category,
          report.providerId,
        ].join(" ")
          .toLowerCase()
          .includes(filter)
    );

  return (

    <section className={panel}>

      <div className="flex flex-wrap items-center justify-between gap-3">

        <div className="flex items-center gap-3">

          <ShieldCheck size={27} />

          <div>

            <h3 className="text-xl font-bold">
              Service marketplace moderation
            </h3>

            <p className="text-sm opacity-70">
              Review service listings and safety reports.
            </p>

          </div>

        </div>

        <button
          type="button"
          disabled={busy}
          className={button}
          onClick={() => {
            void load(target);
          }}
        >

          <RefreshCw size={16} />

          {busy
            ? "Loading..."
            : data
            ? "Refresh"
            : "Load moderation"}

        </button>

      </div>

      <p className="text-xs leading-relaxed opacity-75">

        Suspension removes a listing from the marketplace
        and prevents new hiring arrangements.
        Existing accepted arrangements are not
        automatically cancelled.
        Removing a suspension does not republish a listing.

      </p>

      {message && (

        <p
          role="status"
          className="rounded-xl bg-green-500/10 p-3 text-sm"
        >
          {message}
        </p>

      )}

      {error && (

        <p
          role="alert"
          className="rounded-xl bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400"
        >
          {error}
        </p>

      )}

      {data && (

        <>

          <div className="grid grid-cols-2 gap-2">

            <button
              type="button"
              className={tab === "reports" ? primary : button}
              onClick={() => {
                setTab("reports");
                setSearch("");
              }}
            >
              Open reports ({data.reports.length})
            </button>

            <button
              type="button"
              className={tab === "listings" ? primary : button}
              onClick={() => {
                setTab("listings");
                setSearch("");
              }}
            >
              Service listings ({data.listings.length})
            </button>

          </div>

          <input
            className={field}
            aria-label="Filter moderation records"
            placeholder="Filter loaded records..."
            value={search}
            onChange={(event) =>
              setSearch(event.target.value)
            }
          />

          {/* =================================
              SERVICE REPORTS
          ================================== */}

          {tab === "reports" && (

            <div className="space-y-3">

              {reports.length === 0 && (

                <p className="text-sm opacity-70">
                  No matching open service reports.
                </p>

              )}

              {reports.map((report) => (

                <article
                  key={report.id}
                  className="space-y-3 rounded-xl border border-[var(--border)] p-4"
                >

                  <div className="flex items-center gap-2">

                    <Flag size={18} />

                    <h4 className="font-bold break-words">
                      {report.name}
                    </h4>

                  </div>

                  <p className="text-sm">
                    {report.serviceLabel}
                  </p>

                  <p className="font-semibold text-sm">
                    Reason: {report.category}
                  </p>

                  <p className="text-xs opacity-70">
                    Reported: {formatDate(report.createdAt)}
                  </p>

                  <p className="text-xs opacity-70">
                    Listing version: {
                      formatDate(report.listingUpdatedAt)
                    }
                  </p>

                  <p className="text-xs opacity-70">

                    Inspect the current listing before
                    taking action. It may have changed
                    since this report was submitted.

                  </p>

                  <div className="flex flex-wrap gap-2">

                    <button
                      type="button"
                      disabled={busy}
                      className={button}
                      onClick={() => {
                        void load(report.providerId);
                      }}
                    >
                      <Search size={16} />
                      Inspect current listing
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      className={primary}
                      onClick={() => {

                        void moderate(
                          "resolve-report",
                          {
                            reportId: report.id,
                          },
                          "Confirm that you have reviewed and resolved this report?"
                        );

                      }}
                    >
                      Resolve
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      className={button}
                      onClick={() => {

                        void moderate(
                          "dismiss-report",
                          {
                            reportId: report.id,
                          },
                          "Dismiss this report after review?"
                        );

                      }}
                    >
                      Dismiss
                    </button>

                  </div>

                </article>

              ))}

            </div>

          )}

          {/* =================================
              SERVICE LISTING MODERATION
          ================================== */}

          {tab === "listings" && (

            <div className="space-y-3">

              <div className="flex flex-wrap gap-2">

                <input
                  className={`${field} min-w-0 flex-1`}
                  aria-label="Provider UID"
                  placeholder="Find exact provider UID"
                  maxLength={128}
                  value={lookupId}
                  onChange={(event) =>
                    setLookupId(event.target.value)
                  }
                />

                <button
                  type="button"
                  disabled={busy || !lookupId.trim()}
                  className={button}
                  onClick={() => {
                    void load(lookupId.trim());
                  }}
                >
                  Find provider
                </button>

                {target && (

                  <button
                    type="button"
                    disabled={busy}
                    className={button}
                    onClick={() => {
                      void load();
                    }}
                  >
                    Show recent listings
                  </button>

                )}

              </div>

              {listings.length === 0 && (

                <p className="text-sm opacity-70">
                  No matching service listings.
                </p>

              )}

              {listings.map((listing) => (

                <article
                  key={listing.id}
                  className="space-y-3 rounded-xl border border-[var(--border)] p-4"
                >

                  <div className="flex flex-wrap items-start justify-between gap-2">

                    <div className="min-w-0">

                      <h4 className="font-bold break-words">
                        {listing.name}
                      </h4>

                      <p className="text-sm capitalize opacity-75">

                        {listing.providerKind}
                        {" · "}
                        {listing.serviceLabel}

                      </p>

                    </div>

                    <span
                      className={
                        listing.blocked
                          ? "rounded-lg bg-red-500/10 px-2 py-1 text-xs text-red-600 dark:text-red-400"
                          : "rounded-lg border border-[var(--border)] px-2 py-1 text-xs"
                      }
                    >

                      {listing.blocked
                        ? "Suspended"
                        : listing.available
                        ? "Marked available"
                        : "Unpublished"}

                    </span>

                  </div>

                  <p className="text-sm opacity-75">

                    {listing.area}, {listing.district}

                  </p>

                  <p className="whitespace-pre-wrap break-words text-sm">

                    {listing.description}

                  </p>

                  <p className="break-all text-xs opacity-70">

                    Provider UID: {listing.id}

                  </p>

                  <p className="text-xs opacity-70">

                    Updated: {formatDate(listing.updatedAt)}

                  </p>

                  {listing.id === uid ? (

                    <p className="text-xs opacity-70">

                      You cannot moderate your own listing.

                    </p>

                  ) : (

                    <button
                      type="button"
                      disabled={
                        busy ||
                        !Number.isSafeInteger(
                          listing.updatedAt
                        ) ||
                        !listing.updatedAt
                      }
                      className={
                        listing.blocked
                          ? button
                          : danger
                      }
                      onClick={() => {

                        void moderate(

                          listing.blocked
                            ? "unblock-service"
                            : "block-service",

                          {
                            providerId: listing.id,
                            listingUpdatedAt:
                              listing.updatedAt,
                          },

                          listing.blocked

                            ? "Remove the suspension? The listing will remain unpublished."

                            : "Suspend and hide this service listing? Existing accepted arrangements will not be automatically cancelled."

                        );

                      }}
                    >

                      <Ban size={16} />

                      {listing.blocked
                        ? "Remove suspension"
                        : "Suspend listing"}

                    </button>

                  )}

                </article>

              ))}

            </div>

          )}

          <p className="text-xs opacity-70">

            Up to 50 recent listings and 50 open reports
            are loaded. Use the provider UID lookup to
            inspect a specific listing. Access to
            moderation actions is verified by the server.

          </p>

        </>

      )}

    </section>
  );
}
