"use client";

import { useState } from "react";
import {
  ShieldCheck,
  History,
  RefreshCw,
  Search,
  Ban,
} from "lucide-react";

import { auth } from "../lib/firebase";

const reasons = [
  "Safety concern",
  "Suspected fraud",
  "Harassment or abuse",
  "Unauthorized service",
  "Other policy violation",
];

const panel =
  "space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5";

const field =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 text-sm";

const button =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2.5 text-sm font-semibold disabled:opacity-40";

const selectedButton =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-[#32664A] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40";

const danger =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/30 px-4 py-2.5 text-sm font-semibold text-red-600 dark:text-red-400 disabled:opacity-40";

type Arrangement = {
  id: string;
  hirerId: string;
  providerId: string;
  hirerName: string;
  providerName: string;
  serviceLabel: string;
  serviceMode: string;
  status: string;
  updatedAt: number | null;
  createdAt: number | null;
  startAt: number | null;
  endAt: number | null;
  cancelledBy: string;
};

type AuditEntry = {
  id: string;
  action: string;
  administratorId: string;
  providerId: string;
  arrangementId: string;
  reportId: string;
  reason: string;
  previousStatus: string;
  createdAt: number | null;
};

type View = "arrangements" | "audit";

function dateLabel(value: number | null) {

  if (
    typeof value !== "number" ||
    !Number.isFinite(value)
  ) {
    return "Not applicable";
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

async function request<T>(
  uid: string,
  path: string,
  body?: object
): Promise<T> {

  const user = auth.currentUser;

  if (!user || user.uid !== uid) {
    throw new Error("Please sign in again.");
  }

  const token = await user.getIdToken();

  if (auth.currentUser?.uid !== uid) {
    throw new Error("Your session changed.");
  }

  const response = await fetch(
    `/api/service-moderation${path}`,
    {
      method: body ? "POST" : "GET",
      cache: "no-store",

      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },

      ...(body
        ? { body: JSON.stringify(body) }
        : {}),
    }
  );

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

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Unable to complete request.";
}

export default function ServiceSafetyAdmin({
  uid,
}: {
  uid: string;
}) {

  const [view, setView] =
    useState<View>("arrangements");

  const [arrangements, setArrangements] =
    useState<Arrangement[]>([]);

  const [audit, setAudit] =
    useState<AuditEntry[]>([]);

  const [loaded, setLoaded] =
    useState(false);

  const [lookup, setLookup] =
    useState("");

  const [target, setTarget] =
    useState("");

  const [selected, setSelected] =
    useState("");

  const [reason, setReason] =
    useState(reasons[0]);

  const [busy, setBusy] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const [error, setError] =
    useState("");

  async function refresh(
    nextView: View,
    id = ""
  ) {

    if (nextView === "audit") {

      const result =
        await request<{ audit: AuditEntry[] }>(
          uid,
          "?view=audit"
        );

      setAudit(result.audit);

    } else {

      const path =
        "?view=arrangements" +
        (
          id
            ? `&arrangementId=${encodeURIComponent(id)}`
            : ""
        );

      const result =
        await request<{
          arrangements: Arrangement[];
        }>(uid, path);

      setArrangements(result.arrangements);
      setTarget(id);
    }

    setLoaded(true);
  }

  async function load(
    nextView: View,
    id = ""
  ) {

    if (busy) return;

    setBusy(true);
    setView(nextView);
    setLoaded(false);
    setArrangements([]);
    setAudit([]);
    setSelected("");
    setError("");
    setMessage("");

    try {

      await refresh(nextView, id);

    } catch (error) {

      setError(errorText(error));

    } finally {

      setBusy(false);
    }
  }

  async function cancelArrangement(
    item: Arrangement
  ) {

    if (
      busy ||
      !loaded ||
      item.status !== "active" ||
      item.updatedAt === null ||
      item.hirerId === uid ||
      item.providerId === uid
    ) {
      return;
    }

    const confirmed = window.confirm(
      "Cancel this service arrangement for safety?\n\n" +
      `Reason: ${reason}\n\n` +
      "The conversation will be closed. " +
      "This will not refund, deduct or transfer money."
    );

    if (!confirmed) return;

    setBusy(true);
    setError("");
    setMessage("");

    try {

      const result =
        await request<{ message: string }>(
          uid,
          "",
          {
            action: "cancel-arrangement",
            arrangementId: item.id,
            updatedAt: item.updatedAt,
            reason,
            consent: true,
          }
        );

      setMessage(result.message);
      setSelected("");
      setLoaded(false);
      setArrangements([]);

      await refresh("arrangements", target);

    } catch (error) {

      setError(errorText(error));

    } finally {

      setBusy(false);
    }
  }

  return (

    <section className={panel}>

      <div className="flex items-center gap-3">

        <ShieldCheck size={28} />

        <div>

          <h3 className="text-xl font-bold">
            Arrangement safety and audit history
          </h3>

          <p className="text-sm opacity-70">
            Restricted administrator controls.
          </p>

        </div>

      </div>

      <div className="grid gap-2 sm:grid-cols-2">

        <button
          type="button"
          disabled={busy}
          className={
            view === "arrangements"
              ? selectedButton
              : button
          }
          onClick={() => {
            void load("arrangements");
          }}
        >

          <ShieldCheck size={17} />
          Service arrangements

        </button>

        <button
          type="button"
          disabled={busy}
          className={
            view === "audit"
              ? selectedButton
              : button
          }
          onClick={() => {
            void load("audit");
          }}
        >

          <History size={17} />
          Moderation audit history

        </button>

      </div>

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

      {busy && (
        <p className="text-sm opacity-70">
          Processing request...
        </p>
      )}

      {view === "arrangements" && (

        <>

          <div className="flex flex-wrap gap-2">

            <input
              className={`${field} min-w-0 flex-1`}
              aria-label="Arrangement ID"
              placeholder="Find exact arrangement ID"
              maxLength={20}
              value={lookup}
              disabled={busy}
              onChange={(event) =>
                setLookup(event.target.value)
              }
            />

            <button
              type="button"
              disabled={
                busy ||
                !/^[A-Za-z0-9]{20}$/.test(
                  lookup.trim()
                )
              }
              className={button}
              onClick={() => {
                void load(
                  "arrangements",
                  lookup.trim()
                );
              }}
            >
              <Search size={17} />
              Find arrangement
            </button>

          </div>

          {loaded && arrangements.length === 0 && (

            <p className="text-sm opacity-70">
              No matching arrangements.
            </p>

          )}

          {loaded && arrangements.map((item) => (

            <article
              key={item.id}
              className="space-y-3 rounded-xl border border-[var(--border)] p-4"
            >

              <div className="flex flex-wrap justify-between gap-2">

                <h4 className="font-bold">
                  {item.serviceLabel}
                </h4>

                <span className="text-sm capitalize">
                  {item.status.replaceAll("_", " ")}
                </span>

              </div>

              <p className="break-words text-sm">
                Customer: {item.hirerName}
              </p>

              <p className="break-words text-sm">
                Provider: {item.providerName}
              </p>

              <p className="break-all text-xs opacity-70">
                Arrangement ID: {item.id}
              </p>

              <p className="text-xs opacity-70">
                Started: {dateLabel(item.startAt)}
              </p>

              <p className="text-xs opacity-70">
                Ends: {dateLabel(item.endAt)}
              </p>

              {item.cancelledBy === "administrator" && (

                <p className="text-sm font-semibold text-red-600 dark:text-red-400">

                  Administrator safety cancellation

                </p>

              )}

              {item.status === "active" &&
                item.hirerId !== uid &&
                item.providerId !== uid && (

                <>

                  {selected !== item.id ? (

                    <button
                      type="button"
                      disabled={
                        busy ||
                        item.updatedAt === null
                      }
                      className={danger}
                      onClick={() => {
                        setSelected(item.id);
                        setReason(reasons[0]);
                      }}
                    >

                      <Ban size={17} />
                      Safety cancellation

                    </button>

                  ) : (

                    <div className="space-y-3 rounded-xl border border-red-500/30 p-3">

                      <label className="block space-y-2 text-sm">

                        <span>Reason for intervention</span>

                        <select
                          className={field}
                          value={reason}
                          disabled={busy}
                          onChange={(event) =>
                            setReason(event.target.value)
                          }
                        >

                          {reasons.map((item) => (

                            <option key={item} value={item}>
                              {item}
                            </option>

                          ))}

                        </select>

                      </label>

                      <p className="text-xs opacity-75">

                        Cancellation is permanent.
                        Message history and recorded
                        household expenses are preserved.

                      </p>

                      <div className="flex flex-wrap gap-2">

                        <button
                          type="button"
                          disabled={busy}
                          className={danger}
                          onClick={() => {
                            void cancelArrangement(item);
                          }}
                        >
                          Confirm cancellation
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          className={button}
                          onClick={() => {
                            setSelected("");
                          }}
                        >
                          Go back
                        </button>

                      </div>

                    </div>

                  )}

                </>

              )}

            </article>

          ))}

        </>

      )}

      {view === "audit" && loaded && (

        <div className="space-y-3">

          {audit.length === 0 && (

            <p className="text-sm opacity-70">
              No moderation audit records yet.
            </p>

          )}

          {audit.map((entry) => (

            <article
              key={entry.id}
              className="space-y-2 rounded-xl border border-[var(--border)] p-4"
            >

              <h4 className="font-semibold capitalize">

                {entry.action.replaceAll("-", " ")}

              </h4>

              <p className="text-xs opacity-70">

                {dateLabel(entry.createdAt)}

              </p>

              {entry.reason && (
                <p className="text-sm">
                  Reason: {entry.reason}
                </p>
              )}

              <p className="break-all text-xs">
                Administrator: {entry.administratorId}
              </p>

              <p className="break-all text-xs">
                Provider: {entry.providerId}
              </p>

              {entry.arrangementId && (
                <p className="break-all text-xs">
                  Arrangement: {entry.arrangementId}
                </p>
              )}

              {entry.reportId && (
                <p className="break-all text-xs">
                  Report: {entry.reportId}
                </p>
              )}

              <p className="break-all text-xs opacity-60">
                Audit record: {entry.id}
              </p>

            </article>

          ))}

        </div>

      )}

      <button
        type="button"
        disabled={busy}
        className={button}
        onClick={() => {
          void load(
            view,
            view === "arrangements" ? target : ""
          );
        }}
      >

        <RefreshCw size={16} />
        Refresh records

      </button>

      <p className="text-xs opacity-70">

        Up to 50 recent records are displayed per view.
        Audit records are read-only in this interface.
        Private message contents and identity documents
        are not included.

      </p>

    </section>
  );
}
