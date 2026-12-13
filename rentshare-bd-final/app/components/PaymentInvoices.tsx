"use client";

import { useState } from "react";
import { Receipt, RefreshCw } from "lucide-react";

import { auth } from "../lib/firebase";

import {
  formatPaymentAmount,
  validPaymentAmount,
} from "../lib/paymentDomain";

type BillingScope = {
  purpose: "rent" | "service";
  sourceId: string;
  isRecipient: boolean;
};

type Candidate = {
  purpose: "rent" | "service";
  sourceId: string;
  period: string;
  description: string;
  amountPaisa: number | null;
};

type Invoice = {
  id: string;
  purpose: "rent" | "service";
  period: string;
  description: string;
  payerName: string;
  recipientName: string;
  payerUid: string;
  recipientUid: string;
  amountPaisa: number;
  status: string;
};

type ResponseData = {
  candidates: Candidate[];
  invoices: Invoice[];
  limited: boolean;
};

async function invoiceApi<T>(
  uid: string,
  body?: object,
  scope?: BillingScope
): Promise<T> {

  const user = auth.currentUser;

  if (!user || user.uid !== uid) {
    throw new Error("Please sign in again.");
  }

  const token = await user.getIdToken();

  if (auth.currentUser?.uid !== uid) {
    throw new Error("Session changed.");
  }

  const response = await fetch(
    !body && scope
      ? `/api/payment-invoices?${new URLSearchParams({
          purpose: scope.purpose, sourceId: scope.sourceId,
        })}`
      : "/api/payment-invoices",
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
    throw new Error("Session changed.");
  }

  if (!response.ok) {
    throw new Error(
      result.error || "Invoice operation failed."
    );
  }

  return result as T;
}

function parseTaka(value: string) {
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) {
    return null;
  }

  const [whole, fraction = ""] = value.split(".");

  const paisa =
    Number(whole) * 100 +
    Number(fraction.padEnd(2, "0"));

  return validPaymentAmount(paisa)
    ? paisa
    : null;
}

export default function PaymentInvoices({
  uid,
  scope,
}: {
  uid: string;
  scope?: BillingScope;
}) {

  const [data, setData] =
    useState<ResponseData | null>(null);

  const [selected, setSelected] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const candidate = scope
    ? data?.candidates.find(item =>
        item.purpose === scope.purpose && item.sourceId === scope.sourceId)
    : data?.candidates.find(item =>
        `${item.purpose}:${item.sourceId}` === selected);

  const openLabel = scope
    ? scope.isRecipient
      ? scope.purpose === "rent" ? "Manage rent invoice" : "Manage service invoice"
      : scope.purpose === "rent" ? "Pay Rent" : "Pay Bill"
    : "Load invoices";

  async function load() {
    if (busy) return;

    setBusy(true);
    setMessage("");
    setData(null);
    setSelected("");
    setAmount("");

    try {
      setData(await invoiceApi<ResponseData>(uid, undefined, scope));
    } catch (error) {
      setData(null);
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to load invoices."
      );
    } finally {
      setBusy(false);
    }
  }

  async function submit(
    body: object,
    confirmation: string
  ) {
    if (busy || !window.confirm(confirmation)) return;

    setBusy(true);
    setMessage("");

    try {
      const result = await invoiceApi<{
        message: string;
      }>(uid, body);

      setMessage(result.message);
      setSelected("");
      setAmount("");

      setData(await invoiceApi<ResponseData>(uid, undefined, scope));

    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Invoice operation failed."
      );
    } finally {
      setBusy(false);
    }
  }

  async function prepareCheckout(invoiceId: string) {

    if (busy) return;

    setBusy(true);
    setMessage("");

    try {
      const user = auth.currentUser;

      if (!user || user.uid !== uid) {
        throw new Error("Please sign in again.");
      }

      const token = await user.getIdToken();

      if (auth.currentUser?.uid !== uid) {
        throw new Error("Session changed.");
      }

      const response = await fetch(
        "/api/payment-checkout",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          cache: "no-store",
          body: JSON.stringify({
            action: "prepare",
            invoiceId,
            method: "bkash",
          }),
        }
      );

      const result = await response.json();

      if (auth.currentUser?.uid !== uid) {
        throw new Error("Session changed.");
      }

      if (!response.ok) {
        throw new Error(
          result.error || "Checkout preparation failed."
        );
      }

      setMessage(result.message);

    } catch (error) {

      setMessage(
        error instanceof Error
          ? error.message
          : "Checkout preparation failed."
      );

    } finally {
      setBusy(false);
    }
  }

  function issue() {
    if (!candidate) return;

    const paisa =
      candidate.amountPaisa ?? parseTaka(amount);

    if (!validPaymentAmount(paisa)) {
      setMessage("Enter a valid invoice amount.");
      return;
    }

    void submit({
      action: "issue",
      purpose: candidate.purpose,
      sourceId: candidate.sourceId,
      period: candidate.period,
      amountPaisa: paisa,
      consent: true,
    },
      `Issue a sandbox invoice for ${formatPaymentAmount(paisa)}? No money will be transferred.`
    );
  }

  const buttonStyle =
    "rounded-xl bg-[#32664a] px-4 py-2 text-white disabled:opacity-50";

  return (
    <section className="space-y-4 rounded-2xl border border-[var(--border)] p-5">

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <Receipt size={22} />
            {scope ? (scope.purpose === "rent" ? "Rent billing" : "Service billing") : "Payment Invoices"}
          </h2>

          <p className="mt-1 text-sm opacity-75">
            Rental and service billing
          </p>
        </div>

        <button
          type="button"
          onClick={load}
          disabled={busy}
          className="flex items-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2"
        >
          <RefreshCw size={16} />
          {busy
            ? "Working..."
            : data
            ? "Refresh"
            : openLabel}
        </button>
      </div>

      <p className="text-sm opacity-75">
        {scope && !scope.isRecipient
          ? "Open this bill to review and confirm its invoice. Online payment is not yet enabled. "
          : ""}
        Sandbox invoices only. Invoice confirmation is not payment confirmation.
      </p>

      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}

      {!!data?.candidates.length && (
        <div className="space-y-3 rounded-xl border border-[var(--border)] p-4">

          <h3 className="font-semibold">
            Issue invoice
          </h3>

          {!scope && (
          <select
            aria-label="Select agreement"
            value={selected}
            disabled={busy}
            onChange={(event) => {
              setSelected(event.target.value);
              setAmount("");
            }}
            className="w-full rounded-xl border border-[var(--border)] bg-transparent p-3"
          >
            <option value="">Select agreement</option>

            {data.candidates.map((item) => (
              <option
                key={`${item.purpose}:${item.sourceId}`}
                value={`${item.purpose}:${item.sourceId}`}
              >
                {item.description} - {item.period}
                {" (" + item.sourceId.slice(-6) + ")"}
              </option>
            ))}
          </select>
          )}

          {candidate && (
            <>
              {candidate.amountPaisa === null ? (
                <label className="block text-sm">
                  Final agreed service charge (BDT)

                  <input
                    inputMode="decimal"
                    value={amount}
                    disabled={busy}
                    onChange={(event) =>
                      setAmount(event.target.value)
                    }
                    className="mt-2 w-full rounded-xl border border-[var(--border)] bg-transparent p-3"
                  />

                  <span className="mt-2 block opacity-70">
                    The customer must confirm this amount.
                  </span>
                </label>
              ) : (
                <p className="text-xl font-bold">
                  {formatPaymentAmount(candidate.amountPaisa)}
                </p>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={issue}
                className={buttonStyle}
              >
                Issue sandbox invoice
              </button>
            </>
          )}
        </div>
      )}

      {data && data.invoices.length === 0 && (
        <p className="text-sm opacity-75">
          {scope && !scope.isRecipient
            ? "No invoice has been issued for this billing period. Ask the recipient to issue it."
            : "No invoices yet."}
        </p>
      )}

      {data?.invoices.map((item) => (
        <article
          key={item.id}
          className="space-y-3 rounded-xl border border-[var(--border)] p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">
              {item.description}
            </h3>

            <span className="text-sm capitalize">
              {item.status}
            </span>
          </div>

          <p className="text-sm opacity-75">
            {item.payerUid === uid
              ? `Pay to: ${item.recipientName}`
              : `Customer: ${item.payerName}`}
          </p>

          <p className="text-sm opacity-75">
            Billing period: {item.period}
          </p>

          <p className="text-2xl font-bold">
            {formatPaymentAmount(item.amountPaisa)}
          </p>

          {item.status === "proposed" && (
            <div className="flex flex-wrap gap-2">
              {item.payerUid === uid ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    className={buttonStyle}
                    onClick={() => submit({
                      action: "confirm",
                      invoiceId: item.id,
                      amountPaisa: item.amountPaisa,
                      consent: true,
                    },
                    `Confirm this sandbox invoice for ${formatPaymentAmount(item.amountPaisa)}?`)}
                  >
                    Confirm invoice
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    className="rounded-xl border border-[var(--border)] px-4 py-2"
                    onClick={() => submit({
                      action: "decline",
                      invoiceId: item.id,
                      amountPaisa: item.amountPaisa,
                      consent: true,
                    }, "Decline this invoice?")}
                  >
                    Decline
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  className="rounded-xl border border-[var(--border)] px-4 py-2"
                  onClick={() => submit({
                    action: "withdraw",
                    invoiceId: item.id,
                    amountPaisa: item.amountPaisa,
                    consent: true,
                  }, "Withdraw this invoice?")}
                >
                  Withdraw
                </button>
              )}
            </div>
          )}

          {item.status === "confirmed" &&
            item.payerUid === uid && (
              <button
                type="button"
                disabled={busy}
                onClick={() => prepareCheckout(item.id)}
                className={buttonStyle}
              >
                Check bKash sandbox configuration
              </button>
          )}

          {item.status === "confirmed" && (
            <p className="text-sm opacity-75">
              Confirmed invoice. Payment gateway
              checkout is not yet available.
            </p>
          )}
        </article>
      ))}

      {data?.limited && (
        <p className="text-xs opacity-70">
          Results are limited. Full pagination
          will be added later.
        </p>
      )}
    </section>
  );
}
