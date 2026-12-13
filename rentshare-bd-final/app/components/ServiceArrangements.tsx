"use client";

import {
  useEffect,
  useState,
} from "react";

import {
  CalendarDays,
  ClipboardList,
  MessageCircle,
  Receipt,
  Clock,
  CheckCircle2,
  RefreshCw,
  Send,
  Wrench,
  Repeat,
  MapPin,
  XCircle,
  ShieldCheck,
} from "lucide-react";

import {
  collection,
  getDocsFromServer,
  query,
  where,
  limit,
} from "firebase/firestore";

import { auth, db } from "../lib/firebase";
import PaymentInvoices from "./ProductionPaymentInvoices";

import { todayBD } from "../lib/householdFinance";

import {
  getServiceDefinition,
  isServiceType,
  PRICING_LABELS,
  type ServiceType,
  type PricingUnit,
} from "../lib/serviceCatalog";

// ========================================
// TYPES
// ========================================

type ArrangementMode =
  | "monthly_hire"
  | "service_request"
  | "subscription";

type ArrangementAction =
  | "accept"
  | "reject"
  | "withdraw"
  | "cancel"
  | "complete"
  | "renew";

type Arrangement = {
  id: string;

  hirerId: string;
  hirerName: string;

  providerId: string;
  providerName: string;

  providerKind: "individual" | "business";

  serviceType: ServiceType;
  serviceMode: ArrangementMode;

  district: string;
  area: string;

  pricingUnit: PricingUnit;
  priceAmount: number | null;

  daysPerWeek: number | null;
  hoursPerDay: number | null;

  status: string;

  listingUpdatedAt: number | null;

  renewalOf: string | null;

  createdAt: number;
  updatedAt: number;

  requestExpiresAt: number;

  startAt: number | null;
  endAt: number | null;

  completedAt: number | null;
  cancelledAt: number | null;

  cancelledBy?: string | null;

  canRecordHouseholdExpense: boolean;

  householdExpenseRecorded: boolean;
};

type RequestableListing = {
  uid: string;
  fullName: string;
  displayName?: string;
  businessName?: string | null;

  serviceType: ServiceType;

  pricingUnit?: PricingUnit;
  priceAmount?: number | null;
  monthlyCharge?: number | null;

  daysPerWeek: number | null;
  hoursPerDay: number | null;

  available: boolean;
  updatedAt: number | null;
};

type ArrangementResponse = {
  requests: Arrangement[];
  messagingEnabled: boolean;
};

type MessageResponse = {
  message: string;
  requestId?: string;
};

type Filter =
  | "all"
  | "pending"
  | "active"
  | "history";

// ========================================
// STYLES
// ========================================

const primaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-[#32664A] px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

const secondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2.5 text-sm font-semibold disabled:opacity-50";

const dangerButton =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/30 px-4 py-2.5 text-sm font-semibold text-red-800 dark:text-red-300 disabled:opacity-50";

const statusLabels: Record<string, string> = {
  pending: "Pending",
  active: "Active",
  rejected: "Declined",
  withdrawn: "Withdrawn",
  cancelled: "Cancelled",
  completed: "Completed",
  expired: "Expired",
  request_expired: "Request expired",
};

const modeLabels: Record<ArrangementMode, string> = {
  monthly_hire: "Monthly hiring",
  service_request: "On-demand service",
  subscription: "Subscription",
};

// ========================================
// AUTHENTICATED API CONNECTION
// ========================================

async function arrangementRequest<T>(
  uid: string,
  body?: Record<string, unknown>,
  signal?: AbortSignal
): Promise<T> {

  const user = auth.currentUser;

  if (!user || user.uid !== uid) {
    throw new Error("Please sign in again.");
  }

  const token = await user.getIdToken();

  if (auth.currentUser?.uid !== uid) {
    throw new Error("Your account session changed.");
  }

  const response = await fetch(
    "/api/service-hiring",
    {
      method: body ? "POST" : "GET",

      headers: {
        Authorization: `Bearer ${token}`,

        ...(body
          ? {
              "Content-Type": "application/json",
            }
          : {}),
      },

      body: body
        ? JSON.stringify(body)
        : undefined,

      cache: "no-store",
      signal,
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

  if (auth.currentUser?.uid !== uid) {
    throw new Error("Your account session changed.");
  }

  return result as T;
}

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong.";
}

function formatDate(value: number | null) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value)
  ) {
    return "Not scheduled";
  }

  return new Date(value).toLocaleString(
    "en-BD",
    {
      timeZone: "Asia/Dhaka",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }
  );
}

function serviceLabel(type: unknown) {
  return isServiceType(type)
    ? getServiceDefinition(type).label
    : "Service";
}

function formatPrice(
  amount: number | null,
  unit: PricingUnit
) {

  if (unit === "quotation") {
    return "Quotation required";
  }

  if (
    typeof amount !== "number" ||
    !Number.isFinite(amount)
  ) {
    return "Price unavailable";
  }

  return (
    `৳${amount.toLocaleString("en-BD")}` +
    ` ${PRICING_LABELS[unit]}`
  );
}

// ========================================
// CUSTOMER REQUEST BUTTON
// ========================================

export function ServiceRequestButton({
  uid,
  provider,
  onRequested,
}: {
  uid: string;
  provider: RequestableListing;
  onRequested: () => void;
}) {

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState("");

  const [message, setMessage] =
    useState("");

  const definition =
    getServiceDefinition(
      provider.serviceType
    );

  const mode = definition.mode;

  if (
    mode === "directory_only" ||
    provider.uid === uid
  ) {
    return null;
  }

  const label =
    mode === "monthly_hire"

      ? "Send hiring request"

      : mode === "subscription"

      ? "Request subscription"

      : definition.pricingUnit === "quotation"

      ? "Request quotation"

      : "Request service";

  const name =
    provider.businessName ||
    provider.displayName ||
    provider.fullName;

  const price = formatPrice(
    provider.priceAmount ??
      provider.monthlyCharge ??
      null,

    definition.pricingUnit
  );

  async function sendRequest() {

    if (busy) return;

    if (
      !provider.available ||
      !Number.isSafeInteger(provider.updatedAt)
    ) {
      setError(
        "Refresh the marketplace before requesting this service."
      );

      return;
    }

    const schedule =
      mode === "monthly_hire"

        ? `\nSchedule: ${provider.daysPerWeek} days/week, ${provider.hoursPerDay} hours/day`

        : "";

    const quotationNotice =
      definition.pricingUnit === "quotation"

        ? "\nThis inquiry does not establish a final agreed price."

        : "";

    const confirmed = window.confirm(
      `Send a service request to ${name}?\n\n` +
      `Service: ${definition.label}\n` +
      `Listed price: ${price}` +
      schedule +
      quotationNotice +
      "\n\nThe provider must accept this request. " +
      "No payment will be collected by RentShare BD."
    );

    if (!confirmed) return;

    setBusy(true);
    setError("");
    setMessage("");

    try {

      const result =
        await arrangementRequest<MessageResponse>(
          uid,
          {
            action: "request",

            providerId:
              provider.uid,

            listingUpdatedAt:
              provider.updatedAt,

            consent: true,
          }
        );

      setMessage(result.message);

      onRequested();

    } catch (error) {

      setError(errorText(error));

    } finally {

      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">

      <button
        type="button"
        disabled={
          busy || Boolean(message) ||
          !provider.available ||
          !provider.updatedAt
        }
        className={`${primaryButton} w-full`}
        onClick={() => {
          void sendRequest();
        }}
      >

        {message ? (

          <CheckCircle2 size={18} />

        ) : mode === "subscription" ? (

          <Repeat size={18} />

        ) : (

          <Send size={18} />

        )}

        {busy

          ? "Sending request..."

          : message

          ? "Request sent"

          : label}

      </button>

      {message && (
        <div
          role="status"
          className="rounded-xl bg-green-500/10 p-3 text-sm text-green-800 dark:text-green-400"
        >

          {message}

          <a
            href="#service-arrangements"
            className="mt-2 block font-semibold underline"
          >
            View my arrangements
          </a>

        </div>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-300"
        >
          {error}
        </p>
      )}

    </div>
  );
}

// ========================================
// ARRANGEMENT DASHBOARD
// ========================================

export default function ServiceArrangements({
  uid,
  isProvider,
  onChat,
}: {
  uid: string;
  isProvider: boolean;
  onChat: (id: string) => void;
}) {

  const [messagingEnabled, setMessagingEnabled] =
    useState(false);

  const [requests, setRequests] =
    useState<Arrangement[]>([]);

  const [filter, setFilter] =
    useState<Filter>("all");

  const [loading, setLoading] =
    useState(true);

  const [loaded, setLoaded] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState("");

  const [message, setMessage] =
    useState("");

  // Load participant-owned arrangements.

  useEffect(() => {

    const controller =
      new AbortController();

    arrangementRequest<ArrangementResponse>(
      uid,
      undefined,
      controller.signal
    )

      .then((result) => {

        if (controller.signal.aborted) return;

        setRequests(result.requests);
        setMessagingEnabled(
          result.messagingEnabled === true
        );
        setLoaded(true);
        setError("");

      })

      .catch((error) => {

        if (controller.signal.aborted) return;

        setLoaded(false);
        setError(errorText(error));

      })

      .finally(() => {

        if (!controller.signal.aborted) {
          setLoading(false);
        }

      });

    return () => controller.abort();

  }, [uid]);

  // ======================================
  // REFRESH ARRANGEMENTS
  // ======================================

  async function refresh() {

    if (busy || loading) return;

    setBusy(true);
    setError("");

    try {

      const result =
        await arrangementRequest<ArrangementResponse>(
          uid
        );

      setRequests(result.requests);
        setMessagingEnabled(
          result.messagingEnabled === true
        );
      setLoaded(true);

    } catch (error) {

      setLoaded(false);
      setError(errorText(error));

    } finally {

      setBusy(false);
    }
  }

  // ======================================
  // ARRANGEMENT ACTIONS
  // ======================================

  async function openServiceChat(
    item: Arrangement
  ) {

    if (
      busy ||
      loading ||
      !loaded ||
      !messagingEnabled ||
      item.status !== "active"
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {

      const result =
        await arrangementRequest<{
          conversationId: string;
          message: string;
        }>(
          uid,
          {
            action: "open_chat",
            requestId: item.id,
          }
        );

      if (
        result.conversationId !==
        `service_${item.id}`
      ) {
        throw new Error(
          "Invalid conversation reference."
        );
      }

      onChat(result.conversationId);

    } catch (error) {

      setError(errorText(error));

    } finally {

      setBusy(false);
    }
  }

  async function performAction(
    item: Arrangement,
    action: ArrangementAction
  ) {

    if (busy || loading || !loaded) return;

    const prompts:
      Record<ArrangementAction, string> = {

        accept:
          "Accept this service request and activate the displayed arrangement?",

        reject:
          "Decline this service request?",

        withdraw:
          "Withdraw your pending service request?",

        cancel:
          "Cancel this active arrangement in RentShare BD?",

        complete:
          "Confirm that this on-demand service has been completed?",

        renew:
          "Request a new recurring arrangement using the previous listed terms? The provider must accept again.",
      };

    if (
      !window.confirm(
        prompts[action] +
        "\n\nNo payment will be processed."
      )
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {

      const result =
        await arrangementRequest<MessageResponse>(
          uid,
          action === "renew"

            ? {
                action: "renew",

                providerId: item.providerId,

                previousRequestId: item.id,

                listingUpdatedAt: item.listingUpdatedAt,

                consent: true,
              }

            : {
                action,

                requestId: item.id,

                consent: true,
              }
        );

      setMessage(result.message);

      const updated =
        await arrangementRequest<ArrangementResponse>(
          uid
        );

      setRequests(updated.requests);

      setMessagingEnabled(
        updated.messagingEnabled === true
      );
      setLoaded(true);

    } catch (error) {

      setError(errorText(error));

    } finally {

      setBusy(false);
    }
  }

  // ======================================
  // FILTERED ARRANGEMENTS
  // ======================================

  const pendingCount =
    requests.filter(
      (item) => item.status === "pending"
    ).length;

  const activeCount =
    requests.filter(
      (item) => item.status === "active"
    ).length;

  const historyCount =
    requests.length -
    pendingCount -
    activeCount;

  const filtered =
    requests.filter((item) => {

      if (filter === "all") {
        return true;
      }

      if (filter === "history") {
        return (
          item.status !== "active" &&
          item.status !== "pending"
        );
      }

      return item.status === filter;
    });

  return (
    <section
      id="service-arrangements"
      tabIndex={-1}
      aria-label="Service arrangements"
      aria-busy={busy || loading}
      className="space-y-5 scroll-mt-6"
    >

      {/* HEADER */}

      <div className="rs-feature-card space-y-4">

        <div className="flex items-start justify-between gap-3">

          <div className="flex items-start gap-3">

            <ClipboardList
              size={32}
              className="shrink-0 text-[var(--accent)]"
            />

            <div>

              <h3 className="text-xl font-bold">

                {isProvider

                  ? "Service request management"

                  : "My service arrangements"}

              </h3>

              <p className="mt-1 text-sm opacity-80">

                {isProvider

                  ? "Manage customer requests and active service arrangements."

                  : "Manage your requests, subscriptions and service history."}

              </p>

            </div>

          </div>

          <button
            type="button"
            disabled={busy || loading}
            className={secondaryButton}
            onClick={() => {
              void refresh();
            }}
            aria-label="Refresh arrangements"
          >
            <RefreshCw size={18} />
          </button>

        </div>

        {/* SUMMARY */}

        <div className="grid grid-cols-3 gap-2">

          {[
            ["Pending", pendingCount],
            ["Active", activeCount],
            ["History", historyCount],
          ].map(([label, value]) => (

            <div
              key={label}
              className="rounded-xl bg-[var(--rs-soft)] p-3 text-center"
            >

              <p className="text-2xl font-bold text-[var(--accent)]">
                {value}
              </p>

              <p className="mt-1 text-xs opacity-80">
                {label}
              </p>

            </div>

          ))}

        </div>

      </div>

      {/* STATUS MESSAGES */}

      {message && (

        <p
          role="status"
          className="rounded-xl bg-green-500/10 p-4 text-sm text-green-800 dark:text-green-400"
        >
          {message}
        </p>

      )}

      {error && (

        <p
          role="alert"
          className="rounded-xl bg-amber-500/10 p-4 text-sm"
        >
          {error}
        </p>

      )}

      {/* FILTERS */}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">

        {([
          "all",
          "pending",
          "active",
          "history",
        ] as const).map((value) => (

          <button
            key={value}
            type="button"
            className={
              filter === value

                ? primaryButton

                : secondaryButton
            }
            aria-pressed={filter === value}
            onClick={() => {
              setFilter(value);
            }}
          >

            {value.charAt(0).toUpperCase() +
              value.slice(1)}

          </button>

        ))}

      </div>

      {loading && (

        <p className="text-sm opacity-80">
          Loading service arrangements...
        </p>

      )}

      {!loading &&
        loaded &&
        filtered.length === 0 && (

          <div className="rs-feature-card py-8 text-center">

            <ClipboardList
              size={38}
              className="mx-auto mb-3 opacity-50"
            />

            <h4 className="font-semibold">
              No service arrangements found
            </h4>

            <p className="mt-2 text-sm opacity-80">

              {isProvider

                ? "Customer requests will appear here."

                : "Request a service from the marketplace to get started."}

            </p>

          </div>

        )}

      {/* ARRANGEMENT CARDS */}

      {loaded && (
        <div className="grid gap-4 lg:grid-cols-2">

          {filtered.map((item) => (

            <ArrangementCard
              key={item.id}
              uid={uid}
              item={item}
              isProvider={isProvider}
              busy={busy || loading}

              onOpenChat={
                messagingEnabled

                  ? () => {
                      void openServiceChat(item);
                    }

                  : undefined
              }

              onAction={(action) => {
                void performAction(item, action);
              }}
            />

          ))}

        </div>
      )}

      <div className="rs-feature-card flex items-start gap-3">

        <ShieldCheck
          size={24}
          className="shrink-0 text-[var(--accent)]"
        />

        <div className="space-y-2">

          <h4 className="font-semibold">
            Safe service arrangements
          </h4>

          <p className="text-xs leading-relaxed opacity-75">

            Listed prices and schedules are captured
            when a request is created.

            Pending requests expire after seven days.
            RentShare BD does not collect real money
            or automatically charge service fees.

            Quotation inquiries require a separate
            agreement on the final price.

          </p>

          <p className="text-xs opacity-80">

            Up to 50 participant arrangements are
            displayed. Refresh to check the latest status.

          </p>

        </div>

      </div>

    </section>
  );
}

// ========================================
// INDIVIDUAL ARRANGEMENT CARD
// ========================================

function ArrangementCard({
  uid,
  item,
  isProvider,
  busy,
  onAction,
  onOpenChat,
}: {
  uid: string;
  item: Arrangement;
  isProvider: boolean;
  busy: boolean;
  onAction: (action: ArrangementAction) => void;
  onOpenChat?: () => void;
}) {

  const pending =
    item.status === "pending";

  const active =
    item.status === "active";

  const completed =
    item.status === "completed";

  const canRenew =
    !isProvider &&

    item.status === "expired" &&

    (
      item.serviceMode === "monthly_hire" ||
      item.serviceMode === "subscription"
    ) &&

    typeof item.listingUpdatedAt === "number" &&

    Number.isSafeInteger(
      item.listingUpdatedAt
    );

  const Icon =
    item.serviceMode === "monthly_hire"

      ? CalendarDays

      : item.serviceMode === "subscription"

      ? Repeat

      : Wrench;

  const statusStyle =
    active || completed

      ? "bg-green-500/10 text-green-800 dark:text-green-400"

      : pending

      ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"

      : "bg-[var(--rs-soft)] opacity-80";

  return (
    <article className="rs-feature-card space-y-4">

      {/* CARD HEADER */}

      <div className="flex items-start gap-3">

        <div className="rounded-xl bg-[var(--rs-soft)] p-3">

          <Icon
            size={25}
            className="text-[var(--accent)]"
          />

        </div>

        <div className="min-w-0 flex-1">

          <h4 className="break-words font-bold">

            {serviceLabel(item.serviceType)}

          </h4>

          <p className="mt-1 text-sm opacity-80">

            {modeLabels[item.serviceMode] ??
              "Service arrangement"}

          </p>

          <p className="mt-1 break-words text-sm">

            {isProvider

              ? `Customer: ${item.hirerName}`

              : `Provider: ${item.providerName}`}

          </p>

        </div>

        <span
          className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${statusStyle}`}
        >

          {statusLabels[item.status] ??
            "Unavailable"}

        </span>

      </div>

      {item.renewalOf && (

        <p className="flex items-center gap-2 text-xs font-medium text-[var(--accent)]">

          <Repeat size={15} />

          Renewal of a previous arrangement

        </p>

      )}

      {/* LOCATION */}

      <p className="flex items-center gap-2 text-sm opacity-75">

        <MapPin size={16} />

        {item.area}, {item.district}

      </p>

      {/* PRICE */}

      <div className="rounded-xl bg-[var(--rs-soft)] p-4">

        <p className="text-xs opacity-80">
          Listed service price
        </p>

        <p className="mt-1 text-lg font-bold text-[var(--accent)]">

          {formatPrice(
            item.priceAmount,
            item.pricingUnit
          )}

        </p>

        {item.pricingUnit === "quotation" && (

          <p className="mt-1 text-xs opacity-80">
            Final price not agreed through the platform.
          </p>

        )}

      </div>

      {/* MONTHLY WORK SCHEDULE */}

      {item.serviceMode === "monthly_hire" && (

        <div className="grid grid-cols-2 gap-3 text-sm">

          <p>

            <CalendarDays
              size={16}
              className="mr-2 inline"
            />

            {item.daysPerWeek} days/week

          </p>

          <p>

            <Clock
              size={16}
              className="mr-2 inline"
            />

            {item.hoursPerDay} hours/day

          </p>

        </div>

      )}

      {/* IMPORTANT DATES */}

      <div className="space-y-2 text-xs opacity-75">

        <p>
          Requested: {formatDate(item.createdAt)}
        </p>

        {pending && (

          <p>
            Request deadline:{" "}
            {formatDate(item.requestExpiresAt)}
          </p>

        )}

        {item.startAt !== null && (

          <p>
            Started: {formatDate(item.startAt)}
          </p>

        )}

        {item.endAt !== null && (

          <p>
            Ends: {formatDate(item.endAt)}
          </p>

        )}

        {item.completedAt !== null && (

          <p>
            Completed: {formatDate(item.completedAt)}
          </p>

        )}

        {item.cancelledAt !== null && (

          <p>
            Cancelled: {formatDate(item.cancelledAt)}
          </p>

        )}

      </div>

      {item.status === "cancelled" &&
        item.cancelledBy === "administrator" && (

          <div
            role="status"
            className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm"
          >

            <p className="font-semibold">

              Cancelled by an administrator

            </p>

            <p className="mt-1 text-xs opacity-80">

              This arrangement was cancelled for safety
              or policy reasons. Its conversation is
              read-only. Contact support for assistance.

              Existing expense records are unchanged.

            </p>

          </div>

        )}

      {/* PROVIDER PENDING ACTIONS */}

      {pending && isProvider && (

        <div className="grid grid-cols-2 gap-2">

          <button
            type="button"
            disabled={busy}
            className={primaryButton}
            onClick={() => onAction("accept")}
          >

            <CheckCircle2 size={17} />

            Accept

          </button>

          <button
            type="button"
            disabled={busy}
            className={dangerButton}
            onClick={() => onAction("reject")}
          >

            <XCircle size={17} />

            Decline

          </button>

        </div>

      )}

      {/* CUSTOMER PENDING ACTION */}

      {pending && !isProvider && (

        <button
          type="button"
          disabled={busy}
          className={`${secondaryButton} w-full`}
          onClick={() => onAction("withdraw")}
        >

          Withdraw request

        </button>

      )}

      {/* RECURRING ARRANGEMENT RENEWAL */}

      {canRenew && (

        <div className="space-y-2">

          <button
            type="button"
            disabled={busy}
            className={`${primaryButton} w-full`}
            onClick={() => onAction("renew")}
          >

            <Repeat size={18} />

            Request renewal

          </button>

          <p className="text-xs leading-relaxed opacity-80">

            Renewal creates a new request.

            Provider acceptance and current listing
            eligibility are required.

            If the listing has changed, submit a new
            request from the marketplace instead.

            No automatic payment will be collected.

          </p>

        </div>

      )}

      {/* DIRECT SERVICE BILLING */}
      {(((active || item.status === "expired" || item.status === "cancelled") && item.serviceMode !== "service_request") ||
        (completed && item.serviceMode === "service_request")) && (
        <PaymentInvoices
          key={`service-billing-${uid}-${item.id}`}
          uid={uid}
          scope={{ purpose: "service", sourceId: item.id, isRecipient: isProvider, expired: item.status === "expired" }}
        />
      )}

      {/* HOUSEHOLD SERVICE EXPENSE */}

      {!isProvider &&
        item.canRecordHouseholdExpense &&
        (
          item.householdExpenseRecorded ||
          [
            "active",
            "completed",
            "expired",
          ].includes(item.status)
        ) && (

          <ServiceExpenseRecorder
            uid={uid}
            item={item}
            disabled={busy}
          />

        )}

      {/* PRIVATE SERVICE MESSAGING */}

      {active && onOpenChat && (

        <div className="space-y-2">

          <button
            type="button"
            disabled={busy}
            className={`${primaryButton} w-full`}
            onClick={onOpenChat}
          >

            <MessageCircle size={18} />

            {isProvider

              ? "Message customer"

              : "Message provider"}

          </button>

          <p className="text-xs opacity-80">

            Discuss service schedules and requirements
            in your private conversation.

          </p>

        </div>

      )}

      {active && !onOpenChat && (
        <p className="text-sm opacity-80">Private service messaging is currently unavailable.</p>
      )}

      {/* ACTIVE ARRANGEMENT ACTIONS */}

      {active && (

        <div className="space-y-2">

          {!isProvider &&
            item.serviceMode === "service_request" && (

              <button
                type="button"
                disabled={busy}
                className={`${primaryButton} w-full`}
                onClick={() => onAction("complete")}
              >

                <CheckCircle2 size={18} />

                Confirm service completion

              </button>

            )}

          {isProvider &&
            item.serviceMode === "service_request" && (

              <p className="text-xs opacity-80">

                The customer can confirm completion
                after the service has been delivered.

              </p>

            )}

          <button
            type="button"
            disabled={busy}
            className={`${dangerButton} w-full`}
            onClick={() => onAction("cancel")}
          >

            Cancel arrangement

          </button>

        </div>

      )}

    </article>
  );
}


// ========================================
// SERVICE EXPENSE RECORDER
// ========================================

type ExpenseHousehold = {
  id: string;
  name: string;
};

function ServiceExpenseRecorder({
  uid,
  item,
  disabled,
}: {
  uid: string;
  item: Arrangement;
  disabled: boolean;
}) {

  const [opened, setOpened] = useState(false);

  const [households, setHouseholds] =
    useState<ExpenseHousehold[]>([]);

  const [householdId, setHouseholdId] =
    useState("");

  const [amount, setAmount] =
    useState("");

  const [date, setDate] =
    useState(() => todayBD());

  const [expenseStatus, setExpenseStatus] =
    useState<"due" | "paid">("due");

  const [busy, setBusy] =
    useState(false);

  const [recorded, setRecorded] =
    useState(false);

  const [error, setError] =
    useState("");

  const fieldClass =
    "w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 text-sm";

  async function loadHouseholds() {

    if (busy || disabled) return;

    setBusy(true);
    setError("");

    try {

      if (auth.currentUser?.uid !== uid) {
        throw new Error("Please sign in again.");
      }

      const snapshot = await getDocsFromServer(
        query(
          collection(db, "households"),
          where("members", "array-contains", uid),
          limit(50)
        )
      );

      if (auth.currentUser?.uid !== uid) {
        throw new Error("Your session changed.");
      }

      const options = snapshot.docs.map((doc) => ({

        id: doc.id,

        name:
          typeof doc.data().name === "string"
            ? doc.data().name
            : "My household",
      }));

      if (options.length === 0) {
        throw new Error(
          "Create a shared household in My Household first."
        );
      }

      setHouseholds(options);

      setHouseholdId(
        options.length === 1
          ? options[0].id
          : ""
      );

      setOpened(true);

    } catch (error) {

      setError(errorText(error));

    } finally {

      setBusy(false);
    }
  }

  async function saveExpense() {

    if (
      busy ||
      disabled ||
      recorded ||
      item.householdExpenseRecorded
    ) {
      return;
    }

    const match =
      /^(\d{1,7})(?:\.(\d{1,2}))?$/
        .exec(amount.trim());

    if (!match) {
      setError(
        "Enter a valid amount with up to two decimal places."
      );
      return;
    }

    const amountPaisa =
      Number(match[1]) * 100 +
      Number((match[2] ?? "").padEnd(2, "0"));

    if (
      !Number.isSafeInteger(amountPaisa) ||
      amountPaisa < 1 ||
      amountPaisa > 100000000 ||
      !households.some(
        (household) =>
          household.id === householdId
      ) ||
      !date
    ) {
      setError(
        "Select a household and enter a valid amount and date."
      );
      return;
    }

    const confirmed = window.confirm(

      `Record ৳${(amountPaisa / 100).toFixed(2)} as a shared household expense?` +

      (
        expenseStatus === "paid"

          ? "\nConfirm that you paid this expense outside RentShare BD."

          : "\nThis expense will be marked as due."
      ) +

      "\n\nHousehold members can see this record. No payment will be processed."
    );

    if (!confirmed) return;

    setBusy(true);
    setError("");

    try {

      await arrangementRequest<MessageResponse>(
        uid,
        {
          action: "record_expense",

          requestId: item.id,

          householdId,

          amountPaisa,

          date,

          expenseStatus,

          consent: true,
        }
      );

      setRecorded(true);
      setOpened(false);

    } catch (error) {

      setError(errorText(error));

    } finally {

      setBusy(false);
    }
  }

  if (
    recorded ||
    item.householdExpenseRecorded
  ) {

    return (

      <div className="rounded-xl bg-green-500/10 p-3 text-sm">

        <p className="flex items-center gap-2 font-semibold text-green-800 dark:text-green-400">

          <CheckCircle2 size={18} />

          Household expense recorded

        </p>

        <p className="mt-2 text-xs opacity-75">

          View or update this record in My Household.
          No payment was processed.

        </p>

      </div>
    );
  }

  return (

    <div className="space-y-3 rounded-xl border border-[var(--border)] p-3">

      {!opened ? (

        <button
          type="button"
          disabled={busy || disabled}
          className={`${secondaryButton} w-full`}
          onClick={() => {
            void loadHouseholds();
          }}
        >

          <Receipt size={18} />

          {busy
            ? "Loading households..."
            : "Record household expense"}

        </button>

      ) : (

        <div className="space-y-3">

          <h5 className="flex items-center gap-2 font-semibold">

            <Receipt size={18} />

            Record service expense

          </h5>

          <p className="text-xs leading-relaxed opacity-75">

            Enter your actual bill or agreed expense.
            The listed service price may differ from
            the final amount.

          </p>

          <label className="block space-y-2 text-sm">

            <span>Household</span>

            <select
              className={fieldClass}
              value={householdId}
              disabled={busy || disabled}
              onChange={(event) => {
                setHouseholdId(event.target.value);
              }}
            >

              <option value="">
                Select household
              </option>

              {households.map((household) => (

                <option
                  key={household.id}
                  value={household.id}
                >
                  {household.name}
                </option>

              ))}

            </select>

          </label>

          <label className="block space-y-2 text-sm">

            <span>Actual amount in BDT</span>

            <input
              className={fieldClass}
              type="text"
              inputMode="decimal"
              maxLength={10}
              value={amount}
              disabled={busy || disabled}
              placeholder="Enter amount"
              onChange={(event) => {
                setAmount(event.target.value);
              }}
            />

          </label>

          <label className="block space-y-2 text-sm">

            <span>Expense date</span>

            <input
              className={fieldClass}
              type="date"
              min="2020-01-01"
              max="2035-12-31"
              value={date}
              disabled={busy || disabled}
              onChange={(event) => {
                setDate(event.target.value);
              }}
            />

          </label>

          <label className="block space-y-2 text-sm">

            <span>Expense status</span>

            <select
              className={fieldClass}
              value={expenseStatus}
              disabled={busy || disabled}
              onChange={(event) => {
                setExpenseStatus(
                  event.target.value === "paid"
                    ? "paid"
                    : "due"
                );
              }}
            >

              <option value="due">
                Due — not paid yet
              </option>

              <option value="paid">
                Paid outside RentShare BD
              </option>

            </select>

          </label>

          <button
            type="button"
            disabled={
              busy ||
              disabled ||
              !householdId ||
              !amount.trim() ||
              !date
            }
            className={`${primaryButton} w-full`}
            onClick={() => {
              void saveExpense();
            }}
          >

            {busy
              ? "Recording expense..."
              : "Confirm and record expense"}

          </button>

          <button
            type="button"
            disabled={busy}
            className={`${secondaryButton} w-full`}
            onClick={() => {
              setOpened(false);
              setError("");
            }}
          >
            Cancel
          </button>

        </div>

      )}

      {error && (

        <p
          role="alert"
          className="rounded-xl bg-red-500/10 p-3 text-xs text-red-800 dark:text-red-300"
        >
          {error}
        </p>

      )}

    </div>
  );
}
