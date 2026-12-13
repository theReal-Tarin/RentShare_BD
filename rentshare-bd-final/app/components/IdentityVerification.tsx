
"use client";

import {
  useEffect,
  useState,
} from "react";

import Image from "next/image";

import {
  BadgeCheck,
  ShieldCheck,
  Shield,
  ShieldOff,
  IdCard,
  Clock,
  XCircle,
  LockKeyhole,
  RefreshCw,
  CheckCircle2,
  UploadCloud,
  Eye,
  Trash2,
} from "lucide-react";

import { auth } from "../lib/firebase";
import {
  getRoleLabel,
  type AccountRole,
} from "../lib/roles";

type Status =
  | "unverified"
  | "pending"
  | "approved"
  | "rejected"
  | "revoked"
  | "withdrawn"
  | "expired";

type IdentityData = {
  status: Status;
  reviewed: boolean;
  isAdmin: boolean;
  canSubmit: boolean;
  expiresAt: number | null;
};

type ReviewRequest = {
  uid: string;
  fullName: string;
  status: Status;
  submittedAt: number | null;
  updatedAt: number | null;
  expiresAt: number | null;
};

type ReviewQueue = {
  allowed: boolean;
  requests: ReviewRequest[];
};

type Documents = {
  front: string;
  back: string;
  viewToken: string;
};

type ActionResult = {
  message: string;
  status?: Status;
};

const labels: Record<Status, string> = {
  unverified: "Unverified",
  pending: "Pending review",
  approved: "NID reviewed",
  rejected: "Rejected",
  revoked: "Verification revoked",
  withdrawn: "Withdrawn",
  expired: "Expired",
};

const secondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2.5 text-sm font-semibold disabled:opacity-50";

const primaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-[#32664A] px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50";

const MAX_FILE = 1536 * 1024;

// ========================================
// API CONNECTION
// ========================================

async function request<T>(
  uid: string,
  options: {
    admin?: boolean;
    body?: FormData | Record<string, unknown>;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const user = auth.currentUser;

  if (!user || user.uid !== uid) {
    throw new Error(
      "Please sign in again."
    );
  }

  const token =
    await user.getIdToken();

  const form =
    options.body instanceof FormData;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };

  if (options.body && !form) {
    headers["Content-Type"] =
      "application/json";
  }

  const response = await fetch(
    options.admin
      ? "/api/identity?view=admin"
      : "/api/identity",
    {
      method:
        options.body ? "POST" : "GET",

      headers,

      body: options.body
        ? form
          ? options.body as FormData
          : JSON.stringify(options.body)
        : undefined,

      cache: "no-store",
      signal: options.signal,
    }
  );

  const data = await response.json()
    .catch(() => null);

  if (!response.ok || !data) {
    throw new Error(
      data?.error ??
        "Unable to complete the request."
    );
  }

  return data as T;
}

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}

function formatDate(value: number) {
  return new Date(value).toLocaleString(
    "en-BD",
    {
      timeZone: "Asia/Dhaka",
    }
  );
}

// ========================================
// VERIFICATION BADGE
// ========================================

function StatusBadge({
  status,
}: {
  status: Status;
}) {
  const Icon =
    status === "approved"
      ? BadgeCheck
      : status === "pending"
      ? Clock
      : status === "revoked"
      ? ShieldOff
      : status === "rejected"
      ? XCircle
      : Shield;

  const style =
    status === "approved"
      ? "bg-blue-500/10 text-blue-500"
      : status === "pending"
      ? "bg-amber-500/10 text-amber-600"
      : status === "rejected" ||
        status === "revoked"
      ? "bg-red-500/10 text-red-500"
      : "bg-gray-500/10 opacity-80";

  return (
    <span
      className={
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold " +
        style
      }
    >
      <Icon size={15} />

      {labels[status]}
    </span>
  );
}

// ========================================
// DOCUMENT FILE PICKER
// ========================================

function DocumentPicker({
  title,
  file,
  disabled,
  onChange,
}: {
  title: string;
  file: File | null;
  disabled: boolean;
  onChange: (file: File | null) => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-4">

      <UploadCloud
        size={30}
        className="text-[var(--accent)]"
      />

      <label className="block text-sm font-semibold">

        {title}

        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={disabled}
          onChange={(event) => {
            onChange(
              event.target.files?.[0] ?? null
            );

            event.target.value = "";
          }}
          className="mt-3 block w-full text-xs"
        />

      </label>

      {file ? (
        <div className="flex items-center justify-between gap-2">

          <div className="min-w-0">

            <p className="break-all text-xs font-medium">
              {file.name}
            </p>

            <p className="mt-1 text-xs opacity-60">
              {(file.size / 1024).toFixed(0)}
              {" "}KB
            </p>

          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(null)}
            className="rounded-lg border border-[var(--border)] p-2 text-red-500"
            aria-label={`Remove ${title}`}
          >
            <Trash2 size={16} />
          </button>

        </div>
      ) : (
        <p className="text-xs opacity-65">
          JPG, PNG or WebP. Maximum 1.5 MiB.
        </p>
      )}

    </div>
  );
}

// ========================================
// USER IDENTITY PROFILE
// ========================================

type ProfileProps = {
  uid: string;
  fullName: string;
  role: AccountRole;
  active: boolean;
};

export function IdentityProfile(
  props: ProfileProps
) {
  if (!props.active) return null;

  return <IdentityProfileBody {...props} />;
}

function IdentityProfileBody({
  uid,
  fullName,
  role,
}: ProfileProps) {
  const [data, setData] =
    useState<IdentityData | null>(null);

  const [front, setFront] =
    useState<File | null>(null);

  const [back, setBack] =
    useState<File | null>(null);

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

  useEffect(() => {
    const controller =
      new AbortController();

    request<IdentityData>(uid, {
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;

        setData(result);
        setError("");
      })
      .catch((error) => {
        if (controller.signal.aborted) return;

        setData(null);
        setError(errorText(error));
      });

    return () => controller.abort();

  }, [uid, revision]);

  function refresh() {
    setData(null);
    setError("");
    setRevision((value) => value + 1);
  }

  function selectFile(
    file: File | null,
    side: "front" | "back"
  ) {
    setError("");

    const setter =
      side === "front"
        ? setFront
        : setBack;

    if (!file) {
      setter(null);
      return;
    }

    if (
      ![
        "image/jpeg",
        "image/png",
        "image/webp",
      ].includes(file.type)
    ) {
      setter(null);
      setError(
        "Only JPG, PNG and WebP files are allowed."
      );
      return;
    }

    if (
      file.size === 0 ||
      file.size > MAX_FILE
    ) {
      setter(null);
      setError(
        "Each image must be at most 1.5 MiB."
      );
      return;
    }

    setter(file);
  }

  async function submit() {
    if (
      busy ||
      !front ||
      !back ||
      !consent ||
      !data?.canSubmit
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const form = new FormData();

      form.append("front", front);
      form.append("back", back);
      form.append("consent", "yes");

      const result =
        await request<ActionResult>(uid, {
          body: form,
        });

      setFront(null);
      setBack(null);
      setConsent(false);
      setMessage(result.message);

      refresh();

    } catch (error) {
      setError(errorText(error));

    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    if (busy) return;

    if (
      !window.confirm(
        "Withdraw your request and delete both submitted images?"
      )
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result =
        await request<ActionResult>(uid, {
          body: {
            action: "withdraw",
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

  const approved =
    data?.status === "approved" &&
    data.reviewed;

  const canApply =
    data &&
    data.status !== "pending" &&
    data.status !== "approved";

  return (
    <div className="space-y-5">

      {/* Name and blue verified badge */}

      <div className="mt-4 flex flex-wrap items-center gap-2">

        <h2 className="break-words text-2xl font-bold md:text-3xl">
          {fullName}
        </h2>

        {approved && (
          <span
            title="Identity documents reviewed by a RentShare BD administrator"
            aria-label="NID reviewed"
          >
            <BadgeCheck
              size={30}
              fill="#1684D8"
              stroke="white"
              className="shrink-0 text-[#1684D8]"
            />
          </span>
        )}

      </div>

      <div className="flex flex-wrap items-center gap-2">

        <span className="inline-flex items-center gap-2 rounded-full bg-[var(--rs-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)]">

          <ShieldCheck size={15} />

          Email verified

        </span>

        <span className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs capitalize">
          {getRoleLabel(role)}
        </span>

        {approved && (
          <StatusBadge status="approved" />
        )}

      </div>

      {/* Identity verification form */}

      <section className="space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-5">

        <div className="flex items-start justify-between gap-3">

          <div className="flex items-center gap-3">

            <div className="rs-feature-icon">
              <IdCard size={25} />
            </div>

            <div>

              <h3 className="text-lg font-bold">
                NID Verification
              </h3>

              <p className="mt-1 text-xs opacity-70">
                Submit identity documents
                for private review.
              </p>

            </div>

          </div>

          <button
            type="button"
            disabled={busy}
            onClick={refresh}
            aria-label="Refresh verification status"
            className="rounded-lg border border-[var(--border)] p-2"
          >
            <RefreshCw size={18} />
          </button>

        </div>

        {!data && !error && (
          <p className="text-sm opacity-70">
            Loading verification status...
          </p>
        )}

        {data && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] p-4">

            <span className="text-sm font-medium">
              Current status
            </span>

            <StatusBadge status={data.status} />

          </div>
        )}

        {/* Approved status */}

        {approved && (
          <div className="space-y-2 rounded-xl border border-blue-500/20 bg-blue-500/10 p-4">

            <p className="flex items-center gap-2 font-semibold text-blue-500">

              <BadgeCheck size={23} />

              Identity review approved

            </p>

            <p className="text-sm opacity-75">
              Your submitted documents were
              approved by an administrator.
              The stored images have been deleted.
            </p>

            <p className="text-xs opacity-65">
              This is not official government
              NID authentication.
            </p>

          </div>
        )}

        {/* Pending status */}

        {data?.status === "pending" && (
          <div className="space-y-3 rounded-xl border border-amber-500/20 bg-amber-500/10 p-4">

            <p className="flex items-center gap-2 font-semibold">

              <Clock size={20} />

              Your documents are under review

            </p>

            <p className="text-sm opacity-75">
              Both documents have been submitted.
              Refresh the status after an
              administrator reviews them.
            </p>

            {data.expiresAt && (
              <p className="text-xs opacity-70">

                Review deadline:{" "}

                {formatDate(data.expiresAt)}

              </p>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={withdraw}
              className={`${secondaryButton} text-red-500`}
            >
              <Trash2 size={17} />

              Withdraw and delete documents
            </button>

          </div>
        )}

        {data?.status === "expired" && (
          <div className="space-y-3 rounded-xl border border-amber-500/20 p-4">

            <p className="text-sm">
              Your review window has expired.
              The documents can no longer
              be opened for review.
            </p>

            <button
              type="button"
              disabled={busy}
              onClick={withdraw}
              className={secondaryButton}
            >
              Delete any remaining submitted documents
            </button>

          </div>
        )}

        {data?.status === "rejected" && (
          <p className="text-sm text-red-500">
            Your documents were not approved.
            Please contact support or resubmit
            after the waiting period.
          </p>
        )}

        {data?.status === "revoked" && (
          <p className="text-sm text-red-500">
            Your previous verification has
            been revoked.
          </p>
        )}

        {/* Document submission */}

        {canApply && !data.canSubmit && (
          <div className="rounded-xl border border-[var(--border)] p-4 text-sm opacity-75">
            Document submission is currently
            limited to approved pilot accounts.
          </div>
        )}

        {canApply && data.canSubmit && (
          <div className="space-y-4">

            <div className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">

              <LockKeyhole
                size={23}
                className="shrink-0 text-[var(--accent)]"
              />

              <div>

                <p className="text-sm font-semibold">
                  Your documents are private
                </p>

                <p className="mt-2 text-xs leading-relaxed opacity-75">
                  Documents are encrypted on
                  the server and are not
                  uploaded to public image
                  storage. Authorized reviewers
                  can view pending documents.
                </p>

                <p className="mt-2 text-xs font-semibold">
                  During testing, upload
                  fictional test documents only.
                </p>

              </div>

            </div>

            <div className="grid gap-4 sm:grid-cols-2">

              <DocumentPicker
                title="NID front side"
                file={front}
                disabled={busy}
                onChange={(file) =>
                  selectFile(file, "front")
                }
              />

              <DocumentPicker
                title="NID back side"
                file={back}
                disabled={busy}
                onChange={(file) =>
                  selectFile(file, "back")
                }
              />

            </div>

            <label className="flex cursor-pointer items-start gap-3">

              <input
                type="checkbox"
                checked={consent}
                disabled={busy}
                style={{
                  width: "18px",
                  height: "18px",
                  flexShrink: 0,
                  marginTop: "2px",
                  padding: 0,
                }}
                onChange={(event) =>
                  setConsent(
                    event.target.checked
                  )
                }
              />

              <span className="text-sm leading-relaxed opacity-80">
                I am an authorized pilot
                participant and consent to
                the private review of these
                documents and recording
                of the verification result.
              </span>

            </label>

            <button
              type="button"
              disabled={
                busy ||
                !front ||
                !back ||
                !consent
              }
              onClick={submit}
              className={`${primaryButton} w-full`}
            >

              <ShieldCheck size={20} />

              {busy
                ? "Encrypting and submitting..."
                : "Submit for verification"}

            </button>

          </div>
        )}

        {message && (
          <p
            role="status"
            className="text-sm text-[var(--accent)]"
          >
            {message}
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="text-sm text-red-500"
          >
            {error}
          </p>
        )}

        <p className="text-xs opacity-65">
          Email verification and NID review
          are separate. A badge does not
          guarantee personal safety.
        </p>

      </section>

    </div>
  );
}

// ========================================
// ADMINISTRATOR REVIEW PANEL
// ========================================

export function IdentityAdminPanel({
  uid,
  active,
}: {
  uid: string;
  active: boolean;
}) {
  if (!active) return null;

  return <IdentityAdminBody uid={uid} />;
}

function IdentityAdminBody({
  uid,
}: {
  uid: string;
}) {
  const [allowed, setAllowed] =
    useState(false);

  const [requests, setRequests] =
    useState<ReviewRequest[]>([]);

  const [filter, setFilter] =
    useState("all");

  const [revision, setRevision] =
    useState(0);

  const [busy, setBusy] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const [error, setError] =
    useState("");

  const [selected, setSelected] =
    useState<ReviewRequest | null>(null);

  const [documents, setDocuments] =
    useState<Documents | null>(null);

  const [confirmed, setConfirmed] =
    useState(false);

  useEffect(() => {
    const controller =
      new AbortController();

    async function load() {
      try {
        const identity =
          await request<IdentityData>(uid, {
            signal: controller.signal,
          });

        if (controller.signal.aborted) return;

        setAllowed(identity.isAdmin);

        if (!identity.isAdmin) return;

        const result =
          await request<ReviewQueue>(uid, {
            admin: true,
            signal: controller.signal,
          });

        if (controller.signal.aborted) return;

        setAllowed(result.allowed);
        setRequests(result.requests);
        setError("");

      } catch (error) {
        if (controller.signal.aborted) return;

        setAllowed(false);
        setRequests([]);
        setError(errorText(error));
      }
    }

    void load();

    return () => controller.abort();

  }, [uid, revision]);

  function closeDocuments() {
    setDocuments(null);
    setSelected(null);
    setConfirmed(false);
  }

  async function openDocuments(
    item: ReviewRequest
  ) {
    if (busy || item.uid === uid) return;

    setBusy(true);
    setError("");
    setMessage("");

    closeDocuments();

    try {
      const result =
        await request<Documents>(uid, {
          body: {
            action: "view",
            targetUid: item.uid,
          },
        });

      setSelected(item);
      setDocuments(result);

    } catch (error) {
      setError(errorText(error));

    } finally {
      setBusy(false);
    }
  }

  async function review(
    action: "approve" | "reject"
  ) {
    if (
      busy ||
      !selected ||
      !documents ||
      !confirmed
    ) {
      return;
    }

    if (
      !window.confirm(
        action === "approve"
          ? "Approve this identity review and permanently delete its active stored images?"
          : "Reject this identity review and delete its active stored images?"
      )
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result =
        await request<ActionResult>(uid, {
          body: {
            action,
            targetUid: selected.uid,
            confirmReviewed: true,
            viewToken: documents.viewToken,
          },
        });

      closeDocuments();
      setMessage(result.message);
      setRevision((value) => value + 1);

    } catch (error) {
      closeDocuments();
      setError(errorText(error));

    } finally {
      setBusy(false);
    }
  }

  async function revoke(targetUid: string) {
    if (busy || targetUid === uid) return;

    if (
      !window.confirm(
        "Revoke this identity verification?"
      )
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result =
        await request<ActionResult>(uid, {
          body: {
            action: "revoke",
            targetUid,
          },
        });

      closeDocuments();
      setMessage(result.message);
      setRevision((value) => value + 1);

    } catch (error) {
      setError(errorText(error));

    } finally {
      setBusy(false);
    }
  }

  async function cleanup() {
    if (busy) return;

    setBusy(true);
    setError("");
    setMessage("");

    closeDocuments();

    try {
      const result =
        await request<ActionResult>(uid, {
          body: {
            action: "cleanup",
          },
        });

      setMessage(result.message);
      setRevision((value) => value + 1);

    } catch (error) {
      setError(errorText(error));

    } finally {
      setBusy(false);
    }
  }

  if (!allowed) return null;

  const filtered = requests.filter(
    (item) =>
      filter === "all" ||
      item.status === filter
  );

  return (
    <section className="space-y-5">

      {/* Administrator heading */}

      <div className="rs-feature-card space-y-4">

        <div className="flex items-center gap-3">

          <div className="rs-feature-icon">
            <IdCard size={26} />
          </div>

          <div>

            <h2 className="text-xl font-bold">
              Identity Verifications
            </h2>

            <p className="mt-1 text-sm opacity-70">
              Review private NID documents.
            </p>

          </div>

        </div>

        <div className="flex flex-wrap gap-2">

          <button
            type="button"
            disabled={busy}
            className={secondaryButton}
            onClick={() => {
              closeDocuments();
              setRevision(
                (value) => value + 1
              );
            }}
          >

            <RefreshCw size={17} />

            Refresh

          </button>

          <button
            type="button"
            disabled={busy}
            className={secondaryButton}
            onClick={cleanup}
          >

            <Trash2 size={17} />

            Delete expired documents

          </button>

        </div>

        <p className="text-xs leading-relaxed opacity-70">
          Review documents carefully. Do not
          download, screenshot or distribute
          submitted identity images. Delete
          expired documents regularly.
        </p>

      </div>

      {/* Queue statistics */}

      <div className="grid gap-3 sm:grid-cols-2">

        <div className="rs-feature-card">

          <Clock
            size={25}
            className="text-amber-600"
          />

          <p className="mt-2 text-sm opacity-70">
            Pending in queue
          </p>

          <p className="text-2xl font-bold">
            {
              requests.filter(
                (item) =>
                  item.status === "pending"
              ).length
            }
          </p>

        </div>

        <div className="rs-feature-card">

          <BadgeCheck
            size={25}
            className="text-blue-500"
          />

          <p className="mt-2 text-sm opacity-70">
            Approved in queue
          </p>

          <p className="text-2xl font-bold">
            {
              requests.filter(
                (item) =>
                  item.status === "approved"
              ).length
            }
          </p>

        </div>

      </div>

      {message && (
        <p
          role="status"
          className="rounded-xl border border-[var(--border)] p-4 text-sm text-[var(--accent)]"
        >
          {message}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-500/20 p-4 text-sm text-red-500"
        >
          {error}
        </p>
      )}

      {/* Secure document viewer */}

      {selected && documents && (
        <div className="rs-feature-card space-y-5">

          <div className="flex flex-wrap items-center justify-between gap-3">

            <div>

              <h3 className="text-xl font-bold">
                Review documents
              </h3>

              <p className="mt-1 text-sm">
                {selected.fullName}
              </p>

            </div>

            <button
              type="button"
              disabled={busy}
              className={secondaryButton}
              onClick={closeDocuments}
            >
              Close documents
            </button>

          </div>

          <p className="text-sm opacity-70">
            Inspect both sides carefully.
            Reject documents that are
            unclear or inconsistent.
          </p>

          <div className="space-y-4">

            {[
              {
                title: "NID front side",
                src: documents.front,
              },
              {
                title: "NID back side",
                src: documents.back,
              },
            ].map((item) => (

              <div
                key={item.title}
                className="space-y-3 rounded-xl border border-[var(--border)] p-3"
              >

                <h4 className="font-semibold">
                  {item.title}
                </h4>

                <div className="overflow-auto rounded-xl">

                  <Image
                    src={item.src}
                    alt={item.title}
                    width={1800}
                    height={1200}
                    unoptimized
                    draggable={false}
                    className="h-auto w-full rounded-xl object-contain"
                  />

                </div>

                <details>

                  <summary className="cursor-pointer text-sm font-semibold text-[var(--accent)]">
                    Inspect full resolution
                  </summary>

                  <div className="mt-3 max-h-[600px] overflow-auto">

                    <Image
                      src={item.src}
                      alt={`${item.title} full resolution`}
                      width={1800}
                      height={1200}
                      unoptimized
                      draggable={false}
                      className="h-auto w-[1800px] max-w-none"
                    />

                  </div>

                </details>

              </div>

            ))}

          </div>

          <label className="flex items-start gap-3">

            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              style={{
                width: "18px",
                height: "18px",
                flexShrink: 0,
                padding: 0,
              }}
              onChange={(event) =>
                setConfirmed(
                  event.target.checked
                )
              }
            />

            <span className="text-sm">
              I have personally examined
              both submitted images and
              completed my manual review.
            </span>

          </label>

          <div className="flex flex-wrap gap-3">

            <button
              type="button"
              disabled={busy || !confirmed}
              onClick={() => review("approve")}
              className={primaryButton}
            >

              <CheckCircle2 size={19} />

              Approve verification

            </button>

            <button
              type="button"
              disabled={busy || !confirmed}
              onClick={() => review("reject")}
              className={`${secondaryButton} text-red-500`}
            >

              <XCircle size={19} />

              Reject verification

            </button>

          </div>

          <p className="text-xs opacity-65">
            Approval or rejection deletes
            both encrypted image records
            from active storage.
          </p>

        </div>
      )}

      {/* Verification filters */}

      <div className="rs-feature-card">

        <label className="block text-sm font-semibold">

          Filter verification requests

          <select
            value={filter}
            onChange={(event) =>
              setFilter(event.target.value)
            }
            className="mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3"
          >

            <option value="all">
              All requests
            </option>

            {Object.entries(labels)
              .filter(
                ([status]) =>
                  status !== "unverified"
              )
              .map(([status, label]) => (
                <option
                  key={status}
                  value={status}
                >
                  {label}
                </option>
              ))}

          </select>

        </label>

      </div>

      {/* Applicant list */}

      {filtered.length === 0 ? (
        <div className="rs-feature-card py-8 text-center">

          <IdCard
            size={38}
            className="mx-auto mb-3 opacity-50"
          />

          <p className="font-semibold">
            No document verification requests
          </p>

        </div>
      ) : (
        filtered.map((item) => (

          <article
            key={item.uid}
            className="rs-feature-card space-y-4"
          >

            <div className="flex flex-wrap items-start justify-between gap-3">

              <div className="min-w-0">

                <h3 className="break-words text-lg font-bold">
                  {item.fullName}
                </h3>

                <p className="mt-1 break-all text-xs opacity-60">
                  UID: {item.uid}
                </p>

              </div>

              <StatusBadge status={item.status} />

            </div>

            {item.submittedAt && (
              <p className="text-xs opacity-70">

                Submitted:{" "}

                {formatDate(item.submittedAt)}

              </p>
            )}

            {item.uid === uid ? (
              <p className="text-sm opacity-70">
                You cannot review your
                own verification request.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">

                {item.status === "pending" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      openDocuments(item)
                    }
                    className={primaryButton}
                  >

                    <Eye size={18} />

                    View NID documents

                  </button>
                )}

                {item.status === "approved" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      revoke(item.uid)
                    }
                    className={`${secondaryButton} text-red-500`}
                  >

                    <ShieldOff size={18} />

                    Revoke verification

                  </button>
                )}

              </div>
            )}

          </article>

        ))
      )}

      <p className="text-center text-xs opacity-60">
        Showing up to 50 document
        verification records.
      </p>

    </section>
  );
}
