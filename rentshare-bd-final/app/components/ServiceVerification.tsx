
"use client";

import Image from "next/image";

import {
  useEffect,
  useState,
  type FormEvent,
} from "react";

import {
  ShieldCheck,
  Building2,
  Award,
  LockKeyhole,
  RefreshCw,
  FileCheck,
  Eye,
  Trash2,
  BadgeCheck,
} from "lucide-react";

import { auth } from "../lib/firebase";

import type {
  VerificationKind,
  VerificationStatus,
  VerificationSubject,
  ServiceVerificationPolicy,
} from "../lib/serviceVerification";

// ========================================
// STYLES
// ========================================

const primaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-[#32664A] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50";

const secondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-4 py-3 text-sm font-semibold disabled:opacity-50";

const dangerButton =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/30 px-4 py-3 text-sm font-semibold text-red-500 disabled:opacity-50";

const fieldClass =
  "mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 text-sm";

// ========================================
// TYPES
// ========================================

type ReviewMetadata = {
  requestId: string | null;
  submittedAtMs: number | null;
  reviewDeadlineMs: number | null;
  reviewedAtMs: number | null;
  expiresAtMs: number | null;
};

type OwnerData = {
  subject: VerificationSubject | null;
  policy: ServiceVerificationPolicy;
  canSubmit: boolean;
  business: ReviewMetadata | null;
  credential: ReviewMetadata | null;
};

type AdminReview = {
  uid: string;
  requestId: string;
  reviewKind: VerificationKind;
  status: string;
  subject: VerificationSubject | null;
  submittedAtMs: number | null;
  reviewDeadlineMs: number | null;
  expiresAtMs: number | null;
  selfReview: boolean;
};

type AdminData = {
  enabled: boolean;
  reviews: AdminReview[];
};

type DocumentView = {
  viewToken: string;

  images: {
    field: string;
    dataUrl: string;
  }[];
};

type MessageResponse = {
  message: string;
};

const statusLabels:
  Record<VerificationStatus, string> = {

    unverified: "Not reviewed",
    pending: "Pending review",
    approved: "Approved",
    rejected: "Rejected",
    withdrawn: "Withdrawn",
    revoked: "Revoked",
    expired: "Expired",
    stale: "New review required",
  };

// ========================================
// REQUEST HELPER
// ========================================

async function requestApi<T>(
  uid: string,
  path: string,
  body?: FormData | Record<string, unknown>
): Promise<T> {

  const user = auth.currentUser;

  if (!user || user.uid !== uid) {
    throw new Error("Please sign in again.");
  }

  const token =
    await user.getIdToken();

  if (auth.currentUser?.uid !== uid) {
    throw new Error("Account session changed.");
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };

  let requestBody:
    BodyInit | undefined;

  if (body instanceof FormData) {
    requestBody = body;

  } else if (body) {
    headers["Content-Type"] =
      "application/json";

    requestBody = JSON.stringify(body);
  }

  const response = await fetch(path, {

    method: body ? "POST" : "GET",

    headers,

    body: requestBody,

    cache: "no-store",
  });

  const result = await response
    .json()
    .catch(() => null);

  if (!response.ok || !result) {
    throw new Error(
      result?.error ??
      "Unable to complete request."
    );
  }

  if (auth.currentUser?.uid !== uid) {
    throw new Error("Account session changed.");
  }

  return result as T;
}

function errorText(error: unknown) {
  return error instanceof Error

    ? error.message

    : "Unable to complete request.";
}

function formatDate(
  value: number | null | undefined
) {
  return typeof value === "number"

    ? new Date(value).toLocaleString(
        "en-BD",
        {
          timeZone: "Asia/Dhaka",
        }
      )

    : "Not available";
}

// ========================================
// PROVIDER APPLICATION INTERFACE
// ========================================

export default function ServiceVerification({
  uid,
}: {
  uid: string;
}) {

  const [data, setData] =
    useState<OwnerData | null>(null);

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState("");

  const [message, setMessage] =
    useState("");

  const path =
    "/api/service-verification";

  useEffect(() => {

    let active = true;

    requestApi<OwnerData>(uid, path)
      .then((result) => {

        if (active) {
          setData(result);
          setError("");
        }
      })
      .catch((error) => {

        if (active) {
          setError(errorText(error));
        }
      });

    return () => {
      active = false;
    };

  }, [uid]);

  async function refresh() {
    setBusy(true);
    setError("");

    try {
      setData(
        await requestApi<OwnerData>(
          uid,
          path
        )
      );
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function submitApplication(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    if (busy) {
      return;
    }

    const form = event.currentTarget;

    const formData =
      new FormData(form);

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result =
        await requestApi<MessageResponse>(
          uid,
          path,
          formData
        );

      form.reset();

      setMessage(result.message);

      setData(
        await requestApi<OwnerData>(
          uid,
          path
        )
      );

    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(
    reviewKind: VerificationKind,
    requestId: string
  ) {

    if (
      busy ||
      !window.confirm(
        "Withdraw this application and remove its stored document record?"
      )
    ) {
      return;
    }

    const form = new FormData();

    form.append("action", "withdraw");

    form.append(
      "reviewKind",
      reviewKind
    );

    form.append(
      "requestId",
      requestId
    );

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result =
        await requestApi<MessageResponse>(
          uid,
          path,
          form
        );

      setMessage(result.message);

      setData(
        await requestApi<OwnerData>(
          uid,
          path
        )
      );

    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const reviewSections = data
    ? [
        {
          kind: "business" as const,

          required:
            data.policy.businessReviewRequired,

          status:
            data.policy.businessReviewStatus,

          metadata:
            data.business,
        },

        {
          kind: "credential" as const,

          required:
            data.policy.credentialReviewRequired,

          status:
            data.policy.credentialReviewStatus,

          metadata:
            data.credential,
        },
      ]
    : [];

  return (
    <section className="rs-feature-card space-y-5">

      <div className="flex items-start justify-between gap-3">

        <div className="flex items-start gap-3">

          <ShieldCheck
            size={28}
            className="shrink-0 text-[var(--accent)]"
          />

          <div>
            <h3 className="text-xl font-bold">
              Service verification
            </h3>

            <p className="mt-1 text-sm opacity-70">
              Business registration and professional
              credential review.
            </p>
          </div>

        </div>

        <button
          type="button"
          onClick={refresh}
          disabled={busy}
          className={secondaryButton}
          aria-label="Refresh verification status"
        >
          <RefreshCw size={17} />
        </button>

      </div>

      {message && (
        <p
          role="status"
          className="rounded-xl bg-green-500/10 p-3 text-sm text-green-600 dark:text-green-400"
        >
          {message}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl bg-amber-500/10 p-3 text-sm"
        >
          {error}
        </p>
      )}

      {!data && !error && (
        <p className="text-sm opacity-70">
          Loading verification information...
        </p>
      )}

      {data && !data.subject && (
        <p className="rounded-xl bg-[var(--rs-soft)] p-4 text-sm">
          Save your service listing before applying
          for verification.
        </p>
      )}

      {data?.subject &&
        reviewSections
          .filter((section) => section.required)
          .map((section) => {

            const business =
              section.kind === "business";

            const approved =
              section.status === "approved";

            const pending =
              section.status === "pending";

            return (
              <div
                key={section.kind}
                className="space-y-4 rounded-2xl border border-[var(--border)] p-4"
              >

                <div className="flex items-center gap-3">

                  {business ? (
                    <Building2
                      size={27}
                      className="text-green-600"
                    />
                  ) : (
                    <Award
                      size={27}
                      className="text-amber-500"
                    />
                  )}

                  <div className="flex-1">

                    <h4 className="font-bold">
                      {business

                        ? "Business review"

                        : "Professional credential review"}
                    </h4>

                    <p className="mt-1 text-sm opacity-70">
                      {statusLabels[section.status]}
                    </p>

                  </div>

                  {approved && (
                    <BadgeCheck
                      size={27}
                      color={
                        business
                          ? "#16803D"
                          : "#D4A017"
                      }
                    />
                  )}

                </div>

                {pending && (
                  <div className="space-y-3">

                    <p className="text-sm">
                      Review deadline:{" "}
                      {formatDate(
                        section.metadata?.reviewDeadlineMs
                      )}
                    </p>

                    {section.metadata?.requestId && (
                      <button
                        type="button"
                        disabled={busy}
                        className={dangerButton}
                        onClick={() => {
                          void withdraw(
                            section.kind,
                            section.metadata!.requestId!
                          );
                        }}
                      >
                        <Trash2 size={17} />

                        Withdraw application
                      </button>
                    )}

                  </div>
                )}

                {approved && (
                  <p className="text-sm">
                    Review valid until:{" "}
                    {formatDate(
                      section.metadata?.expiresAtMs
                    )}
                  </p>
                )}

                {!approved &&
                  !pending &&
                  data.canSubmit && (

                    <form
                      className="space-y-4"
                      onSubmit={submitApplication}
                    >

                      <input
                        type="hidden"
                        name="action"
                        value="submit"
                      />

                      <input
                        type="hidden"
                        name="reviewKind"
                        value={section.kind}
                      />

                      <input
                        type="hidden"
                        name="verificationRevision"
                        value={
                          data.subject!
                            .verificationRevision
                        }
                      />

                      <fieldset
                        disabled={busy}
                        className="space-y-4"
                      >

                        {business ? (
                          <>

                            <label className="block text-sm font-medium">

                              Business registration document

                              <input
                                type="file"
                                name="registration"
                                accept="image/jpeg,image/png,image/webp"
                                className={fieldClass}
                                required
                              />

                            </label>

                            <label className="block text-sm font-medium">

                              Representative authorization document

                              <input
                                type="file"
                                name="authorization"
                                accept="image/jpeg,image/png,image/webp"
                                className={fieldClass}
                                required
                              />

                            </label>

                          </>
                        ) : (

                          <label className="block text-sm font-medium">

                            Professional qualification or applicable service authorization

                            <input
                              type="file"
                              name="credential"
                              accept="image/jpeg,image/png,image/webp"
                              className={fieldClass}
                              required
                            />

                          </label>

                        )}

                        <p className="text-xs opacity-70">

                          JPG, PNG or WebP. Maximum 2 MiB
                          per document. Minimum dimensions
                          600 × 400 pixels.

                        </p>

                        <label className="flex items-start gap-3 text-sm">

                          <input
                            type="checkbox"
                            name="consent"
                            value="true"
                            className="mt-1 accent-[#32664A]"
                            required
                          />

                          <span>

                            I consent to protected document
                            storage and administrator review
                            for this application.

                          </span>

                        </label>

                        <button
                          type="submit"
                          className={`${primaryButton} w-full`}
                        >
                          <FileCheck size={18} />

                          {busy

                            ? "Submitting..."

                            : "Submit verification application"}

                        </button>

                      </fieldset>

                    </form>

                  )}

                {!approved &&
                  !pending &&
                  !data.canSubmit && (

                    <p className="rounded-xl bg-[var(--rs-soft)] p-3 text-sm">

                      Document submissions are not enabled
                      for this account.

                    </p>

                  )}

              </div>
            );
          })}

      {data?.subject &&
        !data.policy.businessReviewRequired &&
        !data.policy.credentialReviewRequired && (

          <p className="rounded-xl bg-[var(--rs-soft)] p-4 text-sm">

            Additional business or credential review
            is not required for this listing.

          </p>

        )}

      <div className="flex items-start gap-3 rounded-xl border border-[var(--border)] p-4">

        <LockKeyhole
          size={23}
          className="shrink-0 text-[var(--accent)]"
        />

        <p className="text-xs leading-relaxed opacity-75">

          Verification documents are encrypted before
          storage and are not published in the marketplace.

          Reviews may expire or become invalid when
          your service identity changes.

          This academic pilot is not government
          certification. Use fictional documents
          during testing.

        </p>

      </div>

    </section>
  );
}

// ========================================
// ADMINISTRATOR INTERFACE
// ========================================

export function ServiceVerificationAdmin() {

  const uid =
    auth.currentUser?.uid;

  if (!uid) {
    return null;
  }

  return (
    <VerificationAdminBody
      key={uid}
      uid={uid}
    />
  );
}

function VerificationAdminBody({
  uid,
}: {
  uid: string;
}) {

  const [data, setData] =
    useState<AdminData | null>(null);

  const [status, setStatus] =
    useState<"pending" | "approved">(
      "pending"
    );

  const [selected, setSelected] =
    useState<AdminReview | null>(null);

  const [documents, setDocuments] =
    useState<DocumentView | null>(null);

  const [confirmed, setConfirmed] =
    useState(false);

  const [validityDays, setValidityDays] =
    useState("30");

  const [busy, setBusy] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const [error, setError] =
    useState("");

  const path =
    "/api/service-verification/admin";

  useEffect(() => {

    let active = true;

    requestApi<AdminData>(
      uid,
      `${path}?status=${status}`
    )
      .then((result) => {

        if (active) {
          setData(result);
          setError("");
        }

      })
      .catch((error) => {

        if (active) {
          setError(errorText(error));
        }

      });

    return () => {
      active = false;
    };

  }, [uid, status]);

  function closeDocuments() {
    setSelected(null);
    setDocuments(null);
    setConfirmed(false);
  }

  async function refresh() {
    closeDocuments();
    setBusy(true);
    setError("");

    try {
      setData(
        await requestApi<AdminData>(
          uid,
          `${path}?status=${status}`
        )
      );
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  function target(review: AdminReview) {
    return {
      uid: review.uid,

      requestId:
        review.requestId,

      reviewKind:
        review.reviewKind,
    };
  }

  async function viewDocuments(
    review: AdminReview
  ) {

    closeDocuments();

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result =
        await requestApi<DocumentView>(
          uid,
          path,
          {
            action: "view",
            ...target(review),
          }
        );

      setSelected(review);

      setDocuments(result);

      setConfirmed(false);

    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function performAction(
    body: Record<string, unknown>
  ) {

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result =
        await requestApi<MessageResponse>(
          uid,
          path,
          body
        );

      closeDocuments();

      setMessage(result.message);

      setData(
        await requestApi<AdminData>(
          uid,
          `${path}?status=${status}`
        )
      );

    } catch (error) {
      setError(errorText(error));

    } finally {
      setBusy(false);
    }
  }

  async function decide(
    decision: "approved" | "rejected"
  ) {

    if (
      !selected ||
      !documents ||
      !confirmed ||
      busy
    ) {
      return;
    }

    if (
      !window.confirm(
        `Confirm application decision: ${decision}?`
      )
    ) {
      return;
    }

    await performAction({

      action: "decide",

      ...target(selected),

      decision,

      viewToken:
        documents.viewToken,

      confirmReviewed: true,

      validityDays:
        Number(validityDays),

    });
  }

  return (
    <section className="rs-feature-card space-y-5">

      <div className="flex items-start gap-3">

        <ShieldCheck
          size={30}
          className="shrink-0 text-[var(--accent)]"
        />

        <div>

          <h3 className="text-xl font-bold">
            Service verification administration
          </h3>

          <p className="mt-1 text-sm opacity-70">
            Review business and professional
            credential applications.
          </p>

        </div>

      </div>

      {data && !data.enabled && (
        <p className="rounded-xl bg-amber-500/10 p-3 text-sm">

          Document review is disabled.
          Existing approvals can still be revoked
          and expired documents can be cleaned up.

        </p>
      )}

      <div className="flex flex-wrap gap-2">

        {(["pending", "approved"] as const)
          .map((value) => (

            <button
              key={value}
              type="button"
              disabled={busy}
              className={
                status === value
                  ? primaryButton
                  : secondaryButton
              }
              onClick={() => {

                closeDocuments();

                setData(null);

                setError("");

                setStatus(value);

              }}
            >
              {value === "pending"

                ? "Pending applications"

                : "Approved applications"}

            </button>

          ))}

        <button
          type="button"
          disabled={busy}
          onClick={refresh}
          className={secondaryButton}
        >
          <RefreshCw size={17} />

          Refresh
        </button>

        <button
          type="button"
          disabled={busy}
          className={secondaryButton}
          onClick={() => {

            if (
              window.confirm(
                "Remove expired document records?"
              )
            ) {
              void performAction({
                action: "cleanup",
              });
            }

          }}
        >
          <Trash2 size={17} />

          Clean expired documents

        </button>

      </div>

      {message && (
        <p
          role="status"
          className="rounded-xl bg-green-500/10 p-3 text-sm text-green-600 dark:text-green-400"
        >
          {message}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl bg-red-500/10 p-3 text-sm text-red-500"
        >
          {error}
        </p>
      )}

      {!data && !error && (
        <p className="text-sm opacity-70">
          Loading verification applications...
        </p>
      )}

      {data?.reviews.length === 0 && (
        <p className="rounded-xl bg-[var(--rs-soft)] p-4 text-sm">
          No applications found.
        </p>
      )}

      {data?.reviews.map((review) => (

        <div
          key={`${review.reviewKind}-${review.requestId}`}
          className="space-y-3 rounded-xl border border-[var(--border)] p-4"
        >

          <div className="flex items-start gap-3">

            {review.reviewKind === "business" ? (

              <Building2
                size={25}
                className="text-green-600"
              />

            ) : (

              <Award
                size={25}
                className="text-amber-500"
              />

            )}

            <div className="min-w-0 flex-1">

              <h4 className="break-words font-bold">

                {review.subject?.businessName ||
                  review.subject?.fullName ||
                  "Service Provider"}

              </h4>

              <p className="text-sm opacity-70">

                {review.reviewKind === "business"

                  ? "Business registration review"

                  : "Professional credential review"}

              </p>

              <p className="mt-1 text-xs opacity-65">

                {review.subject?.serviceType}
                {" · "}
                {review.subject?.district}
                {", "}
                {review.subject?.area}

              </p>

            </div>

          </div>

          <p className="text-xs opacity-70">

            Submitted:{" "}
            {formatDate(review.submittedAtMs)}

          </p>

          {review.status === "pending" && (

            <p className="text-xs opacity-70">

              Review deadline:{" "}
              {formatDate(review.reviewDeadlineMs)}

            </p>

          )}

          {review.status === "approved" && (

            <p className="text-xs opacity-70">

              Approval valid until:{" "}
              {formatDate(review.expiresAtMs)}

            </p>

          )}

          {review.selfReview ? (

            <p className="text-xs text-amber-600">

              You cannot review your own application.

            </p>

          ) : status === "pending" ? (

            <button
              type="button"
              disabled={busy || !data.enabled}
              className={primaryButton}
              onClick={() => {
                void viewDocuments(review);
              }}
            >
              <Eye size={17} />

              View documents

            </button>

          ) : (

            <button
              type="button"
              disabled={busy}
              className={dangerButton}
              onClick={() => {

                if (
                  window.confirm(
                    "Revoke this verification approval?"
                  )
                ) {
                  void performAction({

                    action: "revoke",

                    ...target(review),

                  });
                }

              }}
            >
              Revoke approval
            </button>

          )}

        </div>

      ))}

      {selected && documents && (

        <div className="space-y-5 rounded-2xl border border-[var(--border)] p-4">

          <div className="flex flex-wrap items-center justify-between gap-3">

            <h4 className="text-lg font-bold">

              Private document review

            </h4>

            <button
              type="button"
              disabled={busy}
              className={secondaryButton}
              onClick={closeDocuments}
            >
              Close documents
            </button>

          </div>

          <p className="text-xs text-amber-600 dark:text-amber-400">

            Confidential review material.
            Do not download, copy or share.

            Review sessions expire after 10 minutes.

          </p>

          {documents.images.map((image) => (

            <div
              key={image.field}
              className="space-y-2"
            >

              <p className="font-semibold capitalize">

                {image.field}

              </p>

              <Image
                src={image.dataUrl}
                alt={`${image.field} verification document`}
                width={1200}
                height={900}
                unoptimized
                className="h-auto w-full rounded-xl bg-white object-contain"
              />

            </div>

          ))}

          <label className="block text-sm">

            Approval validity in days

            <input
              type="number"
              min={1}
              max={90}
              step={1}
              value={validityDays}
              disabled={busy}
              className={fieldClass}
              onChange={(event) => {
                setValidityDays(
                  event.target.value
                );
              }}
            />

          </label>

          <label className="flex items-start gap-3 text-sm">

            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(event) => {

                setConfirmed(
                  event.target.checked
                );

              }}
              className="mt-1 accent-[#32664A]"
            />

            <span>

              I have examined the supporting documents
              and checked their relevance to the
              current verification subject.

            </span>

          </label>

          <div className="grid gap-3 sm:grid-cols-2">

            <button
              type="button"
              disabled={
                busy ||
                !confirmed ||
                !Number.isInteger(
                  Number(validityDays)
                ) ||
                Number(validityDays) < 1 ||
                Number(validityDays) > 90
              }
              className={primaryButton}
              onClick={() => {
                void decide("approved");
              }}
            >
              <BadgeCheck size={18} />

              Approve application

            </button>

            <button
              type="button"
              disabled={busy || !confirmed}
              className={dangerButton}
              onClick={() => {
                void decide("rejected");
              }}
            >
              Reject application
            </button>

          </div>

        </div>

      )}

    </section>
  );
}
