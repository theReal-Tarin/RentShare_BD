"use client";

import { useState } from "react";

import {
  CreditCard,
  RefreshCw,
  LockKeyhole,
} from "lucide-react";

import { auth } from "../lib/firebase";

import {
  PAYMENT_METHODS,
  PAYMENT_LABELS,
  type PaymentMethod,
} from "../lib/paymentDomain";

type MethodRecord = {
  method: PaymentMethod;
  status: "unverified" | "not_configured";
  merchantReference: string;
  enabled: boolean;
};

type SettingsResponse = {
  canConfigure: boolean;
  liveEnabled: boolean;
  methods: MethodRecord[];
};

async function settingsApi<T>(
  uid: string,
  body?: object,
  endpoint = "/api/payment-settings"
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
    endpoint,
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
      result.error || "Payment settings operation failed."
    );
  }

  return result as T;
}

const emptyCredentials = {
  appKey: "",
  appSecret: "",
  username: "",
  password: "",
};

export default function PaymentSettings({
  uid,
}: {
  uid: string;
}) {

  const [data, setData] =
    useState<SettingsResponse | null>(null);

  const [method, setMethod] =
    useState<PaymentMethod>("bkash");

  const [reference, setReference] =
    useState("");

  const [credentials, setCredentials] =
    useState(emptyCredentials);

  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function load() {
    if (busy) return;

    setBusy(true);
    setMessage("");

    try {
      setData(await settingsApi<SettingsResponse>(uid));
    } catch (error) {
      setData(null);
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to load settings."
      );
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (
      busy ||
      !data?.canConfigure ||
      !consent
    ) return;

    setBusy(true);
    setMessage("");

    try {
      const result = await settingsApi<{
        message: string;
      }>(uid, {
        action: "save",
        method,
        merchantReference: reference,
        consent: true,
        ...(method === "bkash"
          ? { credentials }
          : {}),
      });

      setCredentials(emptyCredentials);
      setReference("");
      setConsent(false);
      setMessage(result.message);

      setData(await settingsApi<SettingsResponse>(uid));

    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to save configuration."
      );
    } finally {
      setCredentials(emptyCredentials);
      setBusy(false);
    }
  }

  async function testBkashConnection() {
    if (busy || !data?.canConfigure) return;

    if (!window.confirm(
      "Connect to the official bKash sandbox using your saved API credentials? No money will be transferred."
    )) return;

    setBusy(true);
    setMessage("");

    try {
      const result = await settingsApi<{
        message: string;
      }>(
        uid,
        { consent: true },
        "/api/bkash-connection"
      );

      setMessage(result.message);

    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Connection test failed."
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove(selected: PaymentMethod) {
    if (busy) return;

    if (!window.confirm(
      `Remove the saved ${PAYMENT_LABELS[selected]} sandbox configuration?`
    )) return;

    setBusy(true);
    setMessage("");

    try {
      const result = await settingsApi<{
        message: string;
      }>(uid, {
        action: "remove",
        method: selected,
        consent: true,
      });

      setMessage(result.message);

      setData(await settingsApi<SettingsResponse>(uid));

    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to remove configuration."
      );
    } finally {
      setBusy(false);
    }
  }

  const fieldStyle =
    "mt-2 w-full rounded-xl border border-[var(--border)] bg-transparent p-3";

  return (
    <section className="mt-5 space-y-4 rounded-2xl border border-[var(--border)] p-5">

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <CreditCard size={22} />
            Payment Settings
          </h2>

          <p className="mt-1 text-sm opacity-75">
            Configure your merchant payment methods.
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
            : "Load settings"}
        </button>
      </div>

      <p className="rounded-xl border border-[var(--border)] p-3 text-sm">
        Sandbox development only. Do not enter live
        merchant credentials, card details, mobile
        wallet PINs or personal banking passwords.
      </p>

      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}

      {data?.methods.map((item) => (
        <div
          key={item.method}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] p-4"
        >
          <div>
            <p className="font-semibold">
              {PAYMENT_LABELS[item.method]}
            </p>

            <p className="text-sm opacity-75">
              {item.status === "unverified"
                ? "Saved — awaiting gateway verification"
                : "Not configured"}
            </p>

            {item.merchantReference && (
              <p className="mt-1 text-xs opacity-70">
                Reference: {item.merchantReference}
              </p>
            )}
          </div>

          {item.method === "bkash" &&
            item.status === "unverified" &&
            data?.canConfigure && (
              <button
                type="button"
                disabled={busy}
                onClick={testBkashConnection}
                className="rounded-xl bg-[#32664a] px-4 py-2 text-sm text-white disabled:opacity-50"
              >
                Test bKash connection
              </button>
          )}

          {item.status === "unverified" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => remove(item.method)}
              className="rounded-xl border border-[var(--border)] px-3 py-2 text-sm"
            >
              Remove
            </button>
          )}
        </div>
      ))}

      {data && !data.canConfigure && (
        <p className="text-sm opacity-75">
          Configuration is restricted to authorized
          sandbox pilot accounts.
        </p>
      )}

      {data?.canConfigure && (
        <div className="space-y-4 rounded-xl border border-[var(--border)] p-4">

          <h3 className="font-semibold">
            Configure sandbox merchant
          </h3>

          <label className="block text-sm">
            Payment method

            <select
              value={method}
              disabled={busy}
              onChange={(event) => {
                setMethod(
                  event.target.value as PaymentMethod
                );

                setCredentials(emptyCredentials);
                setReference("");
                setConsent(false);
              }}
              className={fieldStyle}
            >
              {PAYMENT_METHODS.map((item) => (
                <option key={item} value={item}>
                  {PAYMENT_LABELS[item]}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm">
            Sandbox merchant reference

            <input
              value={reference}
              disabled={busy}
              maxLength={80}
              autoComplete="off"
              onChange={(event) =>
                setReference(event.target.value)
              }
              placeholder="Your test merchant reference"
              className={fieldStyle}
            />
          </label>

          {method === "bkash" ? (
            <>
              {(
                [
                  ["appKey", "Sandbox App Key"],
                  ["appSecret", "Sandbox App Secret"],
                  ["username", "Sandbox API Username"],
                  ["password", "Sandbox API Password"],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="block text-sm"
                >
                  {label}

                  <input
                    type="password"
                    value={credentials[key]}
                    maxLength={512}
                    autoComplete="new-password"
                    disabled={busy}
                    onChange={(event) =>
                      setCredentials((old) => ({
                        ...old,
                        [key]: event.target.value,
                      }))
                    }
                    className={fieldStyle}
                  />
                </label>
              ))}
            </>
          ) : (
            <p className="text-sm opacity-75">
              Draft configuration only. Official gateway
              credentials will be supported when the
              corresponding integration is installed.
            </p>
          )}

          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={consent}
              disabled={busy}
              onChange={(event) =>
                setConsent(event.target.checked)
              }
              className="mt-1"
            />

            I confirm that this is a sandbox configuration
            and not a live payment account.
          </label>

          <button
            type="button"
            disabled={
              busy ||
              !consent ||
              reference.trim().length < 3 ||
              (
                method === "bkash" &&
                Object.values(credentials).some(
                  (value) => !value.trim()
                )
              )
            }
            onClick={save}
            className="rounded-xl bg-[#32664a] px-5 py-3 text-white disabled:opacity-50"
          >
            Save sandbox configuration
          </button>
        </div>
      )}

      <p className="flex items-center gap-2 text-xs opacity-75">
        <LockKeyhole size={16} />
        Saved API secrets are encrypted and are never
        returned through the settings interface.
      </p>
    </section>
  );
}
