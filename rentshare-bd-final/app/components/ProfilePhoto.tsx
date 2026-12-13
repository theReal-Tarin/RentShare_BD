
"use client";

import Image from "next/image";

import {
  useEffect,
  useState,
  useRef,
} from "react";

import {
  Camera,
  Upload,
  Trash2,
  UserRound,
} from "lucide-react";

import {
  doc,
  onSnapshot,
} from "firebase/firestore";

import { auth, db } from "../lib/firebase";

export default function ProfilePhoto({
  uid,
  initials = "",
  editable = false,
}: {
  uid: string;
  initials?: string;
  editable?: boolean;
}) {
  const [url, setUrl] = useState("");
  const [file, setFile] =
    useState<File | null>(null);

  const [preview, setPreview] =
    useState("");

  const [busy, setBusy] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const [ready, setReady] =
    useState(false);

  const inputRef =
    useRef<HTMLInputElement>(null);

  useEffect(() => {
    return onSnapshot(
      doc(db, "users", uid),
      (snapshot) => {
        setUrl(
          snapshot.data()?.profilePhoto?.url ?? ""
        );
        setReady(true);
      },
      () => {
        setMessage(
          "Unable to load profile picture."
        );
        setReady(false);
      }
    );
  }, [uid]);

  useEffect(() => {
  return () => {
    if (preview) {
      URL.revokeObjectURL(preview);
    }
  };
}, [preview]);

  function selectFile(
    selected: File | undefined
  ) {
    if (!selected) return;

    setMessage("");

    if (
      ![
        "image/jpeg",
        "image/png",
        "image/webp",
      ].includes(selected.type)
    ) {
      setMessage(
        "Choose a JPG, PNG or WebP image."
      );
      return;
    }

    if (
      selected.size > 2 * 1024 * 1024
    ) {
      setMessage(
        "Image must be smaller than 2 MB."
      );
      return;
    }

    setFile(selected);
setPreview(URL.createObjectURL(selected));
  }

  function cancelPreview() {
    setFile(null);
    setPreview("");

    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  async function save(
    action: "upload" | "remove"
  ) {
    if (busy || !ready) return;

    if (action === "upload" && !file) {
      return;
    }

    if (
      action === "remove" &&
      !window.confirm(
        "Remove your profile picture?"
      )
    ) {
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      const user = auth.currentUser;

      if (!user || user.uid !== uid) {
        throw new Error(
          "Please sign in again."
        );
      }

      const token =
        await user.getIdToken();

      const form = new FormData();

      form.append("kind", "profile");
      form.append("action", action);

      if (file && action === "upload") {
        form.append("file", file);
      }

      const response = await fetch(
        "/api/upload",
        {
          method: "POST",

          headers: {
            Authorization: `Bearer ${token}`,
          },

          body: form,
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ?? "Upload failed."
        );
      }

      setUrl(result.photo?.url ?? "");
      cancelPreview();

      setMessage(result.message);

    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to save image."
      );
    } finally {
      setBusy(false);
    }
  }

  const displayUrl =
    editable && file ? preview : url;

  return (
    <div className={editable ? "space-y-4" : ""}>

      <div
        className={
          "relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#DCE9D9] text-[#254B35] " +
          (editable
            ? "h-28 w-28 border-4 border-[var(--surface)] text-3xl font-bold shadow-lg"
            : "h-10 w-10 text-sm font-semibold")
        }
      >

        {displayUrl ? (
          <Image
            unoptimized
            width={112}
            height={112}
            src={displayUrl}
            alt="Profile picture"
            className="h-full w-full object-cover"
          />
        ) : initials ? (
          initials
        ) : (
          <UserRound
            size={editable ? 42 : 20}
          />
        )}

      </div>

      {editable && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            disabled={busy}
            onChange={(e) =>
              selectFile(e.target.files?.[0])
            }
          />

          <div className="flex flex-wrap gap-2">

            <button
              type="button"
              disabled={busy || !ready}
              onClick={() =>
                inputRef.current?.click()
              }
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2 text-sm font-medium"
            >
              <Camera size={17} />

              {url
                ? "Change picture"
                : "Upload picture"}
            </button>

            {file && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => save("upload")}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#32664A] px-4 py-2 text-sm font-semibold text-white"
                >
                  <Upload size={17} />

                  {busy
                    ? "Saving..."
                    : "Save picture"}
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={cancelPreview}
                  className="rounded-xl border border-[var(--border)] px-4 py-2 text-sm"
                >
                  Cancel
                </button>
              </>
            )}

            {url && !file && (
              <button
                type="button"
                disabled={busy}
                onClick={() => save("remove")}
                className="inline-flex items-center gap-2 rounded-xl border border-red-500/30 px-4 py-2 text-sm text-red-500"
              >
                <Trash2 size={17} />
                Remove
              </button>
            )}

          </div>

          <p className="text-xs opacity-65">
            JPG, PNG or WebP. Maximum 2 MB.
            Anyone with the image link may view it.
            Only upload a picture you are
            comfortable sharing.
          </p>

          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
        </>
      )}
    </div>
  );
}
