"use client";

import { useState } from "react";
import {
  FileText,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

import { auth } from "../lib/firebase";
import PaymentInvoices from "./ProductionPaymentInvoices";

type Agreement = {
  id: string;
  propertyTitle: string;
  monthlyRentPaisa: number;
  status:
    | "proposed"
    | "active"
    | "declined"
    | "withdrawn"
    | "ended";

  endedAt?: number | null;
  endRequestId?: string | null;
  endRequestedBy?: string | null;
  endRequestedAt?: number | null;
};

type AgreementData = {
  role: "tenant" | "landlord";

  requests: {
    id: string;
    propertyTitle: string;
  }[];

  agreements: Agreement[];

  limited: boolean;
};

type Action =
  | "propose"
  | "confirm"
  | "decline"
  | "withdraw"
  | "request_end"
  | "confirm_end"
  | "decline_end"
  | "withdraw_end";

async function agreementApi<T>(
  uid: string,
  body?: object
): Promise<T> {

  const user = auth.currentUser;

  if (!user || user.uid !== uid) {
    throw new Error("Please sign in again.");
  }

  const token = await user.getIdToken();

  if (auth.currentUser?.uid !== uid) {
    throw new Error("Your session has changed.");
  }

  const response = await fetch(
    "/api/rental-agreements",
    {
      method: body ? "POST" : "GET",

      headers: {
        Authorization: `Bearer ${token}`,
        ...(body
          ? { "Content-Type": "application/json" }
          : {}),
      },

      cache: "no-store",

      ...(body
        ? { body: JSON.stringify(body) }
        : {}),
    }
  );

  const result = await response.json();

  if (auth.currentUser?.uid !== uid) {
    throw new Error("Your session has changed.");
  }

  if (!response.ok) {
    throw new Error(
      result.error || "Agreement operation failed."
    );
  }

  return result as T;
}

function taka(paisa: number) {
  return new Intl.NumberFormat("en-BD", {
    style: "currency",
    currency: "BDT",
    minimumFractionDigits: 2,
  }).format(paisa / 100);
}

export default function RentalAgreements({
  uid,
}: {
  uid: string;
}) {

  const [data, setData] =
    useState<AgreementData | null>(null);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function load() {
    if (busy) return;

    setBusy(true);
    setMessage("");

    try {
      setData(
        await agreementApi<AgreementData>(uid)
      );

    } catch (error) {
      setData(null);

      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to load agreements."
      );

    } finally {
      setBusy(false);
    }
  }

  async function change(
    action: Action,
    requestId: string,
    rent?: number,
    endRequestId?: string
  ) {
    if (busy) return;

    const text =
      action === "request_end"
        ? "Request tenancy termination? The other party must confirm."
        : action === "confirm_end"
        ? "Confirm tenancy termination? Occupancy will be released. Existing financial records will be preserved."
        : action === "decline_end"
        ? "Decline termination and keep the tenancy active?"
        : action === "withdraw_end"
        ? "Withdraw your termination request?"
        : action === "propose"
        ? "Propose tenancy at the current listed monthly rent?"
        : action === "confirm"
        ? `Confirm tenancy at ${taka(rent ?? 0)} per month? No money will be transferred now.`
        : action === "decline"
        ? "Decline this tenancy proposal?"
        : "Withdraw this tenancy proposal?";

    if (!window.confirm(text)) return;

    setBusy(true);
    setMessage("");

    try {

      const result = await agreementApi<{
        message: string;
      }>(uid, {
        action,
        requestId,
        consent: true,
        ...(endRequestId ? { endRequestId } : {}),
      });

      setMessage(result.message);

      try {
        setData(
          await agreementApi<AgreementData>(uid)
        );

      } catch {
        setData(null);

        setMessage(
          result.message +
          " Reload to view the current agreement."
        );
      }

    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to update agreement."
      );

    } finally {
      setBusy(false);
    }
  }

  const pendingRequests =
    data?.requests.filter(
      (request) =>
        !data.agreements.some(
          (agreement) =>
            agreement.id === request.id
        )
    ) ?? [];

  const buttonStyle =
    "rounded-xl bg-[#32664a] px-4 py-2.5 text-white disabled:opacity-50";

  return (
    <section className="space-y-5 rounded-2xl border border-[var(--border)] p-5">

      <div className="flex flex-wrap items-center justify-between gap-3">

        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <FileText size={22} />
            Rental Agreements
          </h2>

          <p className="mt-1 text-sm opacity-75">
            Confirm tenancy and agreed monthly rent.
          </p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={load}
          className="flex items-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2 disabled:opacity-50"
        >
          <RefreshCw size={16} />

          {busy
            ? "Working..."
            : data
            ? "Refresh"
            : "Load agreements"}
        </button>
      </div>

      {message && (
        <p
          role="status"
          className="rounded-xl border border-[var(--border)] p-3 text-sm"
        >
          {message}
        </p>
      )}

      {data?.limited && (
        <p className="text-sm opacity-75">
          Results are limited to 100 records per group.
        </p>
      )}

      {data &&
        data.agreements.length === 0 &&
        pendingRequests.length === 0 && (
          <p className="text-sm opacity-75">
            No accepted rental requests or agreements yet.
          </p>
        )}

      {pendingRequests.map((request) => (
        <article
          key={request.id}
          className="space-y-3 rounded-xl border border-[var(--border)] p-4"
        >
          <h3 className="font-semibold">
            {request.propertyTitle}
          </h3>

          <p className="text-sm opacity-75">
            Rental request accepted.
          </p>

          {data?.role === "landlord" ? (
            <button
              type="button"
              disabled={busy}
              className={buttonStyle}
              onClick={() =>
                change("propose", request.id)
              }
            >
              Propose tenancy
            </button>
          ) : (
            <p className="text-sm opacity-75">
              Awaiting landlord tenancy proposal.
            </p>
          )}
        </article>
      ))}

      {data?.agreements.map((agreement) => (
        <article
          key={agreement.id}
          className="space-y-3 rounded-xl border border-[var(--border)] p-4"
        >

          <div className="flex flex-wrap items-center justify-between gap-2">

            <h3 className="font-semibold">
              {agreement.propertyTitle}
            </h3>

            <span className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium capitalize">
              {agreement.status}
            </span>
          </div>

          <div>
            <p className="text-sm opacity-75">
              Monthly rent
            </p>

            <p className="text-2xl font-bold">
              {taka(agreement.monthlyRentPaisa)}
            </p>
          </div>

          {agreement.status === "proposed" && (
            <div className="flex flex-wrap gap-2">

              {data.role === "tenant" ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    className={buttonStyle}
                    onClick={() => change(
                      "confirm",
                      agreement.id,
                      agreement.monthlyRentPaisa
                    )}
                  >
                    Confirm tenancy
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    className="rounded-xl border border-[var(--border)] px-4 py-2"
                    onClick={() =>
                      change("decline", agreement.id)
                    }
                  >
                    Decline
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  className="rounded-xl border border-[var(--border)] px-4 py-2"
                  onClick={() =>
                    change("withdraw", agreement.id)
                  }
                >
                  Withdraw proposal
                </button>
              )}
            </div>
          )}


          {(agreement.status === "active" || agreement.status === "ended") && (
            <PaymentInvoices
              key={`rent-billing-${uid}-${agreement.id}`}
              uid={uid}
              scope={{ purpose: "rent", sourceId: agreement.id, isRecipient: data.role === "landlord" }}
            />
          )}

          {agreement.status === "active" && (
            <div className="space-y-3 rounded-xl border border-[var(--border)] p-3">

              {!agreement.endRequestId ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    change("request_end", agreement.id)
                  }
                  className="rounded-xl border border-[var(--border)] px-4 py-2 text-sm"
                >
                  Request tenancy termination
                </button>
              ) : (
                <>
                  <p className="text-sm font-medium">
                    {agreement.endRequestedBy === uid
                      ? "Awaiting the other party's confirmation."
                      : "The other party has requested tenancy termination."}
                  </p>

                  <div className="flex flex-wrap gap-2">
                    {agreement.endRequestedBy === uid ? (
                      <button
                        type="button"
                        disabled={busy}
                        className="rounded-xl border border-[var(--border)] px-4 py-2"
                        onClick={() => change(
                          "withdraw_end",
                          agreement.id,
                          undefined,
                          agreement.endRequestId ?? undefined
                        )}
                      >
                        Withdraw request
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          className={buttonStyle}
                          onClick={() => change(
                            "confirm_end",
                            agreement.id,
                            undefined,
                            agreement.endRequestId ?? undefined
                          )}
                        >
                          Confirm termination
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          className="rounded-xl border border-[var(--border)] px-4 py-2"
                          onClick={() => change(
                            "decline_end",
                            agreement.id,
                            undefined,
                            agreement.endRequestId ?? undefined
                          )}
                        >
                          Decline
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}

              <p className="text-xs opacity-70">
                Ending a tenancy does not cancel
                existing financial obligations.
              </p>
            </div>
          )}

          {agreement.status === "ended" && (
            <p className="text-sm opacity-75">
              Tenancy ended. Historical records
              are retained.
            </p>
          )}

          {agreement.status === "active" && (
            <p className="flex items-center gap-2 text-sm">
              <ShieldCheck size={17} />
              Confirmed tenancy. Online payment
              integration is not yet enabled.
            </p>
          )}
        </article>
      ))}

      <p className="text-xs opacity-60">
        Agreement records are private to their
        authorized participants. This module does
        not transfer money or replace a formal lease.
      </p>
    </section>
  );
}
