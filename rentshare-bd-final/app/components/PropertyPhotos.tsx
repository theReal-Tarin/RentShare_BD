
"use client";

import Image from "next/image";

import {
  useEffect,
  useRef,
  useState,
} from "react";

import {
  House,
  ImagePlus,
  Images,
  Trash2,
  ChevronLeft,
  ChevronRight,
  X,
  Upload,
  Camera,
} from "lucide-react";

import { auth } from "../lib/firebase";

export type PropertyPhoto = {
  url: string;
  publicId: string;
};

export type PhotoSlots = Partial<
  Record<string, PropertyPhoto>
>;

const slots = ["0", "1", "2", "3", "4"];

const acceptedTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

const buttonClass =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-3 py-2 text-sm font-medium disabled:opacity-40";

function validateFile(file: File) {
  if (!acceptedTypes.includes(file.type)) {
    return "Only JPG, PNG and WebP are supported.";
  }

  if (
    file.size === 0 ||
    file.size > 2 * 1024 * 1024
  ) {
    return "Each image must be at most 2 MB.";
  }

  return "";
}

function getError(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Unable to process the image.";
}

// ===================================
// SERVER UPLOAD CONNECTION
// ===================================

export async function uploadPropertyPhoto(
  propertyId: string,
  slot: string,
  file: File | null,
  action: "upload" | "remove" = "upload"
) {
  const user = auth.currentUser;

  if (!user) {
    throw new Error("Please sign in again.");
  }

  if (!slots.includes(slot)) {
    throw new Error("Invalid photo slot.");
  }

  if (action === "upload") {
    if (!file) {
      throw new Error("Select an image first.");
    }

    const error = validateFile(file);

    if (error) throw new Error(error);
  }

  const token = await user.getIdToken();

  const form = new FormData();

  form.append("kind", "property");
  form.append("propertyId", propertyId);
  form.append("slot", slot);
  form.append("action", action);

  if (file && action === "upload") {
    form.append("file", file);
  }

  const response = await fetch("/api/upload", {
    method: "POST",

    headers: {
      Authorization: `Bearer ${token}`,
    },

    body: form,
  });

  const result = await response.json()
    .catch(() => null);

  if (!response.ok || !result) {
    throw new Error(
      result?.error ?? "Image request failed."
    );
  }

  return result as {
    photo: PropertyPhoto | null;
    message: string;
  };
}

// ===================================
// TEMPORARY LOCAL IMAGE PREVIEW
// ===================================

function LocalPhoto({
  file,
}: {
  file: File;
}) {
  const [preview, setPreview] = useState<{file: File; url: string | null} | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const photo = new window.Image();
    let active = true;
    photo.src = url;
    void photo.decode().then(
      () => { if (active) setPreview({file, url}); },
      () => { if (active) setPreview({file, url: null}); }
    );
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  if (preview?.file !== file) return <span role="status">Preparing preview…</span>;
  if (!preview.url) return <span role="alert">Preview unavailable.</span>;
  return (
    <Image
      unoptimized
      width={640}
      height={480}
      src={preview.url}
      loading="eager"
      alt="Selected property photo"
      className="h-full w-full object-cover"
    />
  );
}

// ===================================
// PHOTO SELECTION FOR NEW LISTINGS
// ===================================

export function PropertyPhotoPicker({
  files,
  onChange,
  disabled = false,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  disabled?: boolean;
}) {
  const inputRef =
    useRef<HTMLInputElement>(null);

  const [error, setError] =
    useState("");

  function selectFiles(
    selected: File[]
  ) {
    setError("");

    if (!selected.length) return;

    if (files.length + selected.length > 5) {
      setError(
        "You can upload a maximum of five photos."
      );
      return;
    }

    for (const file of selected) {
      const message = validateFile(file);

      if (message) {
        setError(message);
        return;
      }
    }

    onChange([...files, ...selected]);
  }

  return (
    <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">

      <div className="flex items-center justify-between gap-3">

        <h3 className="flex items-center gap-2 text-lg font-bold">
          <Images size={22} />
          Property photographs
        </h3>

        <span className="text-sm opacity-70">
          {files.length}/5
        </span>

      </div>

      <p className="text-sm opacity-70">
        Add clear photographs of the property.
        Your first picture will be the cover.
      </p>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        disabled={disabled}
        style={{ display: "none" }}
        onChange={(e) => {
          selectFiles(
            Array.from(e.target.files ?? [])
          );

          e.target.value = "";
        }}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">

        {files.map((file, index) => (
          <div
            key={`${file.name}-${index}`}
            className="min-w-0 overflow-hidden rounded-xl border border-[var(--border)]"
          >

            <div className="relative aspect-[4/3] overflow-hidden">

              <LocalPhoto file={file} />

              {index === 0 && (
                <span className="absolute left-2 top-2 rounded-md bg-[#193D2C] px-2 py-1 text-xs font-bold text-white">
                  Cover
                </span>
              )}

            </div>

            <div className="flex items-center justify-between gap-2 p-2">

              <span className="text-xs">
                Photo {index + 1}
              </span>

              <button
                type="button"
                aria-label={`Remove photo ${index + 1}`}
                disabled={disabled}
                onClick={() =>
                  onChange(
                    files.filter(
                      (_, i) => i !== index
                    )
                  )
                }
                className="rounded-lg p-2 text-red-500"
              >
                <Trash2 size={17} />
              </button>

            </div>

          </div>
        ))}

        {files.length < 5 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              inputRef.current?.click()
            }
            className="flex aspect-[4/3] flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-[var(--border)] bg-[var(--background)] p-4 text-[var(--accent)]"
          >

            <ImagePlus size={32} />

            <span className="text-sm font-semibold">
              Add photos
            </span>

          </button>
        )}

      </div>

      {error && (
        <p role="alert" className="text-sm text-red-500">
          {error}
        </p>
      )}

      <p className="text-xs opacity-70">
        JPG, PNG or WebP. Maximum 2 MB each.
        Photos may be viewed by people with
        their image links. Avoid including
        identity documents or sensitive details.
      </p>

    </div>
  );
}

// ===================================
// PROPERTY PHOTO GALLERY
// ===================================

export function PropertyGallery({
  photos,
  title,
}: {
  photos?: PhotoSlots;
  title: string;
}) {
  const [index, setIndex] = useState(0);

  const dialogRef =
    useRef<HTMLDialogElement>(null);

  const images = slots.flatMap((slot) => {
    const photo = photos?.[slot];

    return photo?.url ? [photo] : [];
  });

  if (!images.length) {
    return (
      <div className="flex aspect-[16/10] flex-col items-center justify-center gap-3 rounded-xl bg-[var(--background)]">

        <House
          size={48}
          className="text-[var(--accent)]"
        />

        <p className="text-xs opacity-60">
          No photographs uploaded
        </p>

      </div>
    );
  }

  const activeIndex = Math.min(
    index,
    images.length - 1
  );

  function previous() {
    setIndex(
      (activeIndex - 1 + images.length)
      % images.length
    );
  }

  function next() {
    setIndex(
      (activeIndex + 1) % images.length
    );
  }

  function openGallery(selected: number) {
    setIndex(selected);
    dialogRef.current?.showModal();
  }

  return (
    <div className="space-y-2">

      {/* Cover photograph */}

      <button
        type="button"
        onClick={() => openGallery(activeIndex)}
        aria-label={`Enlarge photograph of ${title}`}
        className="relative block aspect-[16/10] w-full overflow-hidden rounded-xl bg-[var(--background)]"
      >

        <Image
          unoptimized
          width={960}
          height={600}
          src={images[activeIndex].url}
          alt={`${title}, photo ${activeIndex + 1}`}
          className="h-full w-full object-cover"
          loading="lazy"
        />

        <span className="absolute bottom-3 right-3 inline-flex items-center gap-2 rounded-lg bg-black/65 px-3 py-2 text-xs text-white">

          <Images size={15} />
          {activeIndex + 1}/{images.length}

        </span>

      </button>

      {/* Thumbnail navigation */}

      {images.length > 1 && (
        <div className="grid grid-cols-5 gap-2">

          {images.map((photo, i) => (
            <button
              type="button"
              key={photo.publicId}
              onClick={() => setIndex(i)}
              aria-label={`View photo ${i + 1}`}
              aria-pressed={i === activeIndex}
              className={
                "aspect-[4/3] overflow-hidden rounded-lg border-2 " +
                (i === activeIndex
                  ? "border-[#32664A]"
                  : "border-transparent opacity-75")
              }
            >

              <Image
                unoptimized
                width={160}
                height={120}
                src={photo.url}
                alt={`${title}, thumbnail ${i + 1}`}
                className="h-full w-full object-cover"
                loading="lazy"
              />

            </button>
          ))}

        </div>
      )}

      {/* Accessible enlarged photo viewer */}

      <dialog
        ref={dialogRef}
        aria-label={`${title} photo gallery`}
        className="fixed inset-0 m-auto w-[94vw] max-w-5xl overflow-hidden rounded-2xl bg-[#14231C] p-4 text-white backdrop:bg-black/80"
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") {
            previous();
          }

          if (e.key === "ArrowRight") {
            next();
          }
        }}
      >

        <div className="mb-4 flex items-center justify-between gap-3">

          <h3 className="font-bold">
            {title}
          </h3>

          <button
            type="button"
            aria-label="Close photo gallery"
            onClick={() =>
              dialogRef.current?.close()
            }
            className="rounded-xl bg-white/10 p-3"
          >

            <X size={22} />

          </button>

        </div>

        <Image
          unoptimized
          width={1280}
          height={960}
          src={images[activeIndex].url}
          alt={`${title}, photo ${activeIndex + 1}`}
          className="mx-auto h-auto max-h-[70vh] w-full rounded-xl object-contain"
        />

        <div className="mt-4 flex items-center justify-between gap-3">

          <button
            type="button"
            aria-label="Previous photo"
            disabled={images.length < 2}
            onClick={previous}
            className="rounded-xl bg-white/10 p-3"
          >

            <ChevronLeft size={24} />

          </button>

          <p className="text-sm">
            Photo {activeIndex + 1} of {images.length}
          </p>

          <button
            type="button"
            aria-label="Next photo"
            disabled={images.length < 2}
            onClick={next}
            className="rounded-xl bg-white/10 p-3"
          >

            <ChevronRight size={24} />

          </button>

        </div>

      </dialog>

    </div>
  );
}

// ===================================
// LANDLORD PHOTO MANAGEMENT
// ===================================

export function PropertyPhotoManager({
  propertyId,
  photos,
  blocked = false,
  disabled = false,
}: {
  propertyId: string;
  photos?: PhotoSlots;
  blocked?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] =
    useState(false);

  const [slot, setSlot] =
    useState("0");

  const [file, setFile] =
    useState<File | null>(null);

  const [busy, setBusy] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const inputRef =
    useRef<HTMLInputElement>(null);

  const current = photos?.[slot];

  function cancel() {
    setFile(null);

    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  function selectFile(
    selected: File | undefined
  ) {
    if (!selected) return;

    setMessage("");

    const error = validateFile(selected);

    if (error) {
      setMessage(error);
      cancel();
      return;
    }

    setFile(selected);
  }

  async function save(
    action: "upload" | "remove"
  ) {
    if (busy || disabled) return;

    if (
      action === "upload" &&
      (!file || blocked)
    ) {
      return;
    }

    if (
      action === "remove" &&
      !window.confirm("Remove this property photo?")
    ) {
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      const result =
        await uploadPropertyPhoto(
          propertyId,
          slot,
          file,
          action
        );

      cancel();
      setMessage(result.message);

    } catch (error) {
      setMessage(getError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-[var(--border)] p-4">

      <button
        type="button"
        disabled={busy || disabled}
        className={buttonClass}
        onClick={() => setOpen(!open)}
      >

        <Camera size={17} />

        {open
          ? "Close photo manager"
          : "Manage photos"}

      </button>

      {open && (
        <div className="space-y-4">

          {blocked && (
            <p role="alert" className="text-sm">
              This listing is blocked.
              You may remove photos but cannot
              upload new ones.
            </p>
          )}

          <div className="grid grid-cols-5 gap-2">

            {slots.map((item) => (
              <button
                key={item}
                type="button"
                disabled={busy || disabled}
                aria-label={`Photo slot ${Number(item) + 1}`}
                aria-pressed={slot === item}
                onClick={() => {
                  setSlot(item);
                  cancel();
                  setMessage("");
                }}
                className={
                  "flex aspect-square items-center justify-center overflow-hidden rounded-lg border-2 " +
                  (slot === item
                    ? "border-[#32664A]"
                    : "border-[var(--border)]")
                }
              >

                {photos?.[item]?.url ? (
                  <Image
                    unoptimized
                    width={120}
                    height={120}
                    src={photos[item]!.url}
                    alt={`Photo ${Number(item) + 1}`}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <ImagePlus
                    size={20}
                    className="opacity-60"
                  />
                )}

              </button>
            ))}

          </div>

          <p className="text-sm font-semibold">
            Photo {Number(slot) + 1}
            {slot === "0" ? " — Preferred cover" : ""}
          </p>

          {file ? (
            <div className="aspect-[4/3] overflow-hidden rounded-xl">
              <LocalPhoto file={file} />
            </div>
          ) : current ? (
            <Image
              unoptimized
              width={960}
              height={720}
              src={current.url}
              alt="Saved property photograph"
              className="aspect-[4/3] h-auto w-full rounded-xl object-cover"
            />
          ) : null}

          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy || disabled || blocked}
            style={{ display: "none" }}
            onChange={(e) => {
              selectFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          <div className="flex flex-wrap gap-2">

            <button
              type="button"
              disabled={busy || disabled || blocked}
              onClick={() =>
                inputRef.current?.click()
              }
              className={buttonClass}
            >

              <ImagePlus size={17} />

              {current
                ? "Replace photo"
                : "Add photo"}

            </button>

            {file && !blocked && (
              <>
                <button
                  type="button"
                  disabled={busy || disabled}
                  onClick={() => save("upload")}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#32664A] px-3 py-2 text-sm font-semibold text-white"
                >

                  <Upload size={17} />

                  {busy ? "Saving..." : "Save photo"}

                </button>

                <button
                  type="button"
                  disabled={busy || disabled}
                  onClick={cancel}
                  className={buttonClass}
                >
                  Cancel
                </button>
              </>
            )}

            {current && !file && (
              <button
                type="button"
                disabled={busy || disabled}
                onClick={() => save("remove")}
                className={`${buttonClass} text-red-500`}
              >

                <Trash2 size={17} />
                Remove

              </button>
            )}

          </div>

          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}

          <p className="text-xs opacity-70">
            Maximum five photographs.
            JPG, PNG or WebP, up to 2 MB each.
          </p>

        </div>
      )}

    </div>
  );
}
