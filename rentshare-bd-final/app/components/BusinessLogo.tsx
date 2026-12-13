
"use client";

import Image from "next/image";

import {
  useRef,
  useState,
  type ChangeEvent,
} from "react";

import {
  Building2,
  UploadCloud,
  Trash2,
  RefreshCw,
  ImageIcon,
  LockKeyhole,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";

import { auth } from "../lib/firebase";

// ========================================
// TYPES
// ========================================

type Props = {
  uid: string;
  businessName: string;
  logoUrl: string | null;
  hasStoredLogo: boolean;
  canUpload: boolean;
  busy: boolean;

  onBusyChange: (busy: boolean) => void;

  onLogoChange: (
    logoUrl: string | null
  ) => void;
};

type UploadResponse = {
  photo: {
    url: string;
    publicId: string;
  } | null;

  message: string;
};

// ========================================
// CONFIGURATION
// ========================================

const MAX_FILE_SIZE =
  2 * 1024 * 1024;

const ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

const primaryButton =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-[#32664A] px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

const removeButton =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/30 px-4 py-3 text-sm font-semibold text-red-500 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50";

// ========================================
// API REQUEST
// ========================================

async function logoRequest(
  uid: string,
  action: "upload" | "remove",
  file?: File
): Promise<UploadResponse> {

  const user = auth.currentUser;

  if (!user || user.uid !== uid) {
    throw new Error(
      "Please sign in again."
    );
  }

  const token =
    await user.getIdToken();

  if (auth.currentUser?.uid !== uid) {
    throw new Error(
      "Your account session changed."
    );
  }

  const form = new FormData();

  form.append(
    "kind",
    "business_logo"
  );

  form.append(
    "action",
    action
  );

  if (file) {
    form.append(
      "file",
      file
    );
  }

  const response = await fetch(
    "/api/upload",
    {
      method: "POST",

      headers: {
        Authorization: `Bearer ${token}`,
      },

      body: form,

      cache: "no-store",
    }
  );

  const result = await response
    .json()
    .catch(() => null);

  if (!response.ok || !result) {
    throw new Error(
      result?.error ??
      "Unable to manage the company logo."
    );
  }

  if (
    action === "upload" &&
    (
      typeof result.photo?.url !== "string" ||
      typeof result.photo?.publicId !== "string"
    )
  ) {
    throw new Error(
      "Invalid upload response. Refresh your listing."
    );
  }

  if (
    action === "remove" &&
    result.photo !== null
  ) {
    throw new Error(
      "Invalid removal response. Refresh your listing."
    );
  }

  return result as UploadResponse;
}

// ========================================
// COMPANY LOGO PREVIEW
// ========================================

function LogoPreview({
  logoUrl,
  businessName,
}: {
  logoUrl: string | null;
  businessName: string;
}) {

  const [failed, setFailed] =
    useState(false);

  return (
    <div className="relative flex h-32 w-32 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--rs-soft)]">

      {logoUrl && !failed ? (

        <Image
          src={logoUrl}
          alt={`${businessName} company logo`}
          width={128}
          height={128}
          unoptimized
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-contain p-2"
        />

      ) : (

        <Building2
          size={48}
          strokeWidth={1.5}
          className="text-[var(--accent)]"
        />

      )}

    </div>
  );
}

// ========================================
// BUSINESS LOGO COMPONENT
// ========================================

export default function BusinessLogo({
  uid,
  businessName,
  logoUrl,
  hasStoredLogo,
  canUpload,
  busy,
  onBusyChange,
  onLogoChange,
}: Props) {

  const fileInput =
    useRef<HTMLInputElement>(null);

  const [message, setMessage] =
    useState("");

  const [error, setError] =
    useState("");

  const [operation, setOperation] =
    useState<"upload" | "remove" | null>(null);

  // ======================================
  // SELECT IMAGE
  // ======================================

  function chooseImage() {

    if (busy || !canUpload) {
      return;
    }

    setError("");
    setMessage("");

    fileInput.current?.click();
  }

  // ======================================
  // UPLOAD OR REPLACE LOGO
  // ======================================

  async function uploadLogo(
    event: ChangeEvent<HTMLInputElement>
  ) {

    const file =
      event.target.files?.[0];

    // Allow the same image to be selected
    // again after an unsuccessful upload.

    event.target.value = "";

    if (
      !file ||
      busy ||
      !canUpload
    ) {
      return;
    }

    setError("");
    setMessage("");

    if (
      !ALLOWED_TYPES.includes(file.type)
    ) {
      setError(
        "Only JPG, PNG and WebP images are supported."
      );

      return;
    }

    if (
      file.size <= 0 ||
      file.size > MAX_FILE_SIZE
    ) {
      setError(
        "Company logo must be smaller than or equal to 2 MiB."
      );

      return;
    }

    if (
      hasStoredLogo &&
      !window.confirm(
        "Replace your existing company logo?"
      )
    ) {
      return;
    }

    setOperation("upload");
    onBusyChange(true);

    try {

      const result =
        await logoRequest(
          uid,
          "upload",
          file
        );

      onLogoChange(
        result.photo?.url ?? null
      );

      setMessage(
        result.message ||
        "Company logo saved successfully."
      );

    } catch (error) {

      setError(
        error instanceof Error
          ? error.message
          : "Unable to upload the company logo."
      );

    } finally {

      setOperation(null);
      onBusyChange(false);

    }
  }

  // ======================================
  // REMOVE COMPANY LOGO
  // ======================================

  async function removeLogo() {

    if (
      busy ||
      !hasStoredLogo
    ) {
      return;
    }

    if (
      !window.confirm(
        "Remove your company logo? Your personal profile photograph will not be affected."
      )
    ) {
      return;
    }

    setError("");
    setMessage("");

    setOperation("remove");
    onBusyChange(true);

    try {

      const result =
        await logoRequest(
          uid,
          "remove"
        );

      onLogoChange(null);

      setMessage(
        result.message ||
        "Company logo removed."
      );

    } catch (error) {

      setError(
        error instanceof Error
          ? error.message
          : "Unable to remove the company logo."
      );

    } finally {

      setOperation(null);
      onBusyChange(false);

    }
  }

  // ======================================
  // INTERFACE
  // ======================================

  return (
    <section className="rs-feature-card space-y-5">

      {/* HEADER */}

      <div className="flex items-start gap-3">

        <div className="rs-feature-icon">
          <Building2 size={26} />
        </div>

        <div>

          <h3 className="text-xl font-bold">
            Company branding
          </h3>

          <p className="mt-1 text-sm opacity-70">
            Manage your company&apos;s logo separately
from your personal photograph.
          </p>

        </div>

      </div>

      {/* LOGO PREVIEW */}

      <div className="flex flex-col items-center gap-3 rounded-2xl border border-[var(--border)] p-5 text-center">

        <LogoPreview
          key={logoUrl ?? "no-logo"}
          logoUrl={logoUrl}
          businessName={businessName}
        />

        <div>

          <h4 className="break-words text-lg font-bold">
            {businessName || "Company logo"}
          </h4>

          <p className="mt-1 text-xs opacity-70">

            {logoUrl

              ? "Company logo uploaded"

              : hasStoredLogo

              ? "Previous logo requires replacement or removal"

              : "No company logo uploaded"}

          </p>

        </div>

        {operation && (

          <div className="flex items-center gap-2 text-sm text-[var(--accent)]">

            <RefreshCw
              size={17}
              className="animate-spin"
            />

            {operation === "upload"
              ? "Uploading company logo..."
              : "Removing company logo..."}

          </div>

        )}

      </div>

      {/* FILE INPUT */}

      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={uploadLogo}
        disabled={busy || !canUpload}
        hidden
style={{ display: "none" }}
      />

      {/* UPLOAD AND REMOVE BUTTONS */}

      <div className="grid gap-3 sm:grid-cols-2">

        <button
          type="button"
          onClick={chooseImage}
          disabled={busy || !canUpload}
          className={primaryButton}
        >

          {operation === "upload" ? (

            <RefreshCw
              size={18}
              className="animate-spin"
            />

          ) : (

            <UploadCloud size={18} />

          )}

          {hasStoredLogo
            ? "Replace company logo"
            : "Upload company logo"}

        </button>

        {hasStoredLogo && (

          <button
            type="button"
            onClick={removeLogo}
            disabled={busy}
            className={removeButton}
          >

            <Trash2 size={18} />

            Remove company logo

          </button>

        )}

      </div>

      {/* SUCCESS MESSAGE */}

      {message && (

        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-green-500/20 bg-green-500/10 p-3 text-sm text-green-700 dark:text-green-400"
        >

          <CheckCircle2
            size={20}
            className="shrink-0"
          />

          {message}

        </div>

      )}

      {/* ERROR MESSAGE */}

      {error && (

        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-500"
        >

          <AlertCircle
            size={20}
            className="shrink-0"
          />

          {error}

        </div>

      )}

      {/* IMAGE REQUIREMENTS */}

      <div className="flex items-start gap-3 rounded-xl bg-[var(--rs-soft)] p-4">

        <ImageIcon
          size={23}
          className="shrink-0 text-[var(--accent)]"
        />

        <div>

          <h4 className="text-sm font-semibold">
            Company logo requirements
          </h4>

          <ul className="mt-2 space-y-1 text-xs opacity-75">

            <li>
              JPG, PNG or WebP format
            </li>

            <li>
              Maximum file size: 2 MiB
            </li>

            <li>
              Minimum dimensions: 128 × 128 pixels
            </li>

            <li>
              Transparent backgrounds are supported
            </li>

            <li>
              Only upload a logo you are authorized
              to use
            </li>

          </ul>

        </div>

      </div>

      {/* UNSAVED BUSINESS INFORMATION */}

      {!canUpload && (

        <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs leading-relaxed">

          Save an eligible business listing before
          uploading or replacing its company logo.
          Restricted listings cannot upload logos.

        </div>

      )}

      {/* PRIVACY NOTICE */}

      <div className="flex items-start gap-3 rounded-xl border border-[var(--border)] p-4">

        <LockKeyhole
          size={22}
          className="shrink-0 text-[var(--accent)]"
        />

        <div>

          <h4 className="text-sm font-semibold">
            Marketplace display is disabled
          </h4>

          <p className="mt-1 text-xs leading-relaxed opacity-75">

            Your logo is not currently displayed
            on marketplace listings.

            Images are stored using public image URLs.
            Do not upload identity documents,
            trade licence documents or confidential
            business information as company logos.

          </p>

        </div>

      </div>

    </section>
  );
}
