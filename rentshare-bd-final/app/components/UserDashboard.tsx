
"use client";

import DashboardShell from "./DashboardShell";

import {
  useEffect,
  useState,
  type FormEvent,
} from "react";

import { type User } from "firebase/auth";

import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";

import {
  LogOut,
  ShieldCheck,
  UserRound,
  Mail,
  Phone,
  House,
  Building2,
  ChefHat,
} from "lucide-react";

import { db } from "../lib/firebase";

import {
  isAccountRole,
  type AccountRole,
} from "../lib/roles";

// ======================================
// TYPES
// ======================================

type Profile = {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  role: AccountRole;
};

type Props = {
  user: User;
  onLogout: () => Promise<void>;
};

// ======================================
// ACCOUNT ROLE OPTIONS
// ======================================

const roleOptions = [
  {
    value: "tenant",
    title: "Tenant",
    description:
      "Find rental properties, match with roommates, manage household expenses and discover monthly maid and cook services.",
    icon: House,
  },
  {
    value: "landlord",
    title: "Landlord",
    description:
      "Publish rental properties, manage rental requests, communicate with tenants and discover household services.",
    icon: Building2,
  },
  {
    value: "service_provider",
    title: "Service Provider",
    description:
      "Offer individual or business services, including household assistance, internet, utility supplies, repair, maintenance and other local services.",
    icon: ChefHat,
  },
] as const;

// ======================================
// USER DASHBOARD
// ======================================

export default function UserDashboard({
  user,
  onLogout,
}: Props) {
  const googleUser = user.providerData.some(
    (provider) =>
      provider.providerId === "google.com"
  );

  const [profile, setProfile] =
    useState<Profile | null>(null);

  const [status, setStatus] = useState<
    "loading" | "new" | "saved" | "error"
  >("loading");

  const [fullName, setFullName] = useState(
    () =>
      user.displayName
        ?.trim()
        .slice(0, 80) ?? ""
  );

  const [phone, setPhone] =
    useState("");

  const [role, setRole] =
    useState<AccountRole | "">("");

  const [message, setMessage] =
    useState("");

  const [busy, setBusy] =
    useState(false);

  // ======================================
  // LOAD EXISTING USER PROFILE
  // ======================================

  useEffect(() => {
    if (!user.emailVerified) return;

    let active = true;

    async function loadProfile() {
      try {
        // Refresh authentication claims.

        await user.getIdToken(true);

        const snapshot = await getDoc(
          doc(db, "users", user.uid)
        );

        if (!active) return;

        if (snapshot.exists()) {
          const data = snapshot.data();

          // Validate the saved account role.

          if (
            !isAccountRole(data.role)
          ) {
            setProfile(null);
            setStatus("error");

            setMessage(
              "Your saved account role is invalid. Please contact project support."
            );

            return;
          }

          // Preserve existing profile data.

          setProfile({
            uid: user.uid,
            fullName: data.fullName,
            email: data.email,
            phone: data.phone,
            role: data.role,
          });

          setStatus("saved");
          setMessage("");

        } else {
          // New Google and email users
          // must complete their profile.

          setProfile(null);
          setStatus("new");
        }

      } catch (error) {
        if (!active) return;

        setStatus("error");

        const code =
          (error as { code?: string })
            ?.code;

        setMessage(
          code === "permission-denied"
            ? "Unable to access your profile. Your account may be restricted."
            : "Unable to load your profile. Check your connection and try again."
        );
      }
    }

    void loadProfile();

    return () => {
      active = false;
    };

  }, [user]);

  // ======================================
  // SAVE NEW USER PROFILE
  // ======================================

  async function saveProfile(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (
      busy ||
      status !== "new"
    ) {
      return;
    }

    setMessage("");

    const cleanName =
      fullName.trim();

    const cleanPhone =
      phone.trim();

    // Validate full name.

    if (
      cleanName.length < 2 ||
      cleanName.length > 80
    ) {
      setMessage(
        "Please enter a full name between 2 and 80 characters."
      );

      return;
    }

    // Validate Bangladesh mobile number.

    if (
      !/^01[3-9][0-9]{8}$/.test(
        cleanPhone
      )
    ) {
      setMessage(
        "Please enter a valid 11-digit Bangladesh mobile number."
      );

      return;
    }

    // Validate all three account roles.

    if (!isAccountRole(role)) {
      setMessage(
        "Please select your account type."
      );

      return;
    }

    // Require verified Firebase account.

    if (
      !user.emailVerified ||
      !user.email
    ) {
      setMessage(
        "Please verify your email first."
      );

      return;
    }

    setBusy(true);

    const newProfile: Profile = {
      uid: user.uid,
      fullName: cleanName,
      email: user.email,
      phone: cleanPhone,
      role,
    };

    try {
      // Refresh authentication claims
      // before creating the profile.

      await user.getIdToken(true);

      await setDoc(
        doc(db, "users", user.uid),
        {
          ...newProfile,
          createdAt: serverTimestamp(),
        }
      );

      setProfile(newProfile);
      setStatus("saved");
      setMessage("");

    } catch (error) {
      const code =
        (error as { code?: string })
          ?.code;

      setMessage(
        code === "permission-denied"
          ? "Profile creation denied. Check your account status and registration permissions."
          : "Unable to save your profile. Please try again."
      );

    } finally {
      setBusy(false);
    }
  }

  // ======================================
  // APPLICATION INTERFACE
  // ======================================

  return (
    <div className="space-y-6">

      {/* =================================
          EMAIL VERIFICATION
      ================================== */}

      {!user.emailVerified ? (

        <div className="space-y-4">

          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--rs-soft)] text-[var(--accent)]">

            <Mail size={30} />

          </div>

          <h2 className="text-2xl font-bold">
            Verify your email
          </h2>

          <p className="leading-relaxed opacity-75">

            Open your verification email,
            then log out and log in again.

          </p>

          {user.email && (

            <p className="break-all rounded-xl border border-[var(--border)] p-3 text-sm">

              {user.email}

            </p>

          )}

        </div>

      ) : status === "loading" ? (

        /* =================================
           PROFILE LOADING
        ================================== */

        <div className="flex min-h-[200px] flex-col items-center justify-center gap-4">

          <div className="h-9 w-9 animate-spin rounded-full border-4 border-[var(--border)] border-t-[var(--accent)]" />

          <p className="text-sm opacity-75">

            Loading your profile...

          </p>

        </div>

      ) : status === "error" ? (

        /* =================================
           PROFILE ERROR
        ================================== */

        <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">

          <h2 className="text-xl font-bold">

            Unable to open your profile

          </h2>

          <p className="text-sm opacity-75">

            Check your connection or contact
            support if your account has
            been restricted.

          </p>

          <button
            type="button"
            className="primary-button"
            onClick={() =>
              window.location.reload()
            }
          >

            Try again

          </button>

        </div>

      ) : status === "new" ? (

        /* =================================
           NEW USER PROFILE COMPLETION
        ================================== */

        <div className="mx-auto w-full max-w-xl rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-lg md:p-8">

          {/* Welcome heading */}

          <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--rs-soft)] text-[var(--accent)]">

            <UserRound size={32} />

          </div>

          <p className="mb-2 text-xs font-bold tracking-widest text-[var(--accent)]">

            WELCOME TO RENTSHARE BD

          </p>

          <h2 className="mb-2 text-3xl font-bold">

            Complete your profile.

          </h2>

          <p className="mb-6 leading-relaxed opacity-75">

            Tell us a little about yourself
            and choose how you would like
            to use RentShare BD.

          </p>

          {/* =================================
              GOOGLE SIGN-IN CONFIRMATION
          ================================== */}

          {googleUser && (

            <div className="mb-6 flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--rs-soft)] p-4">

              <ShieldCheck
                size={24}
                className="shrink-0 text-[var(--accent)]"
              />

              <div>

                <p className="text-sm font-semibold">

                  Connected with Google

                </p>

                <p className="mt-1 text-xs leading-relaxed opacity-75">

                  Your Google account is connected
                  and your email is verified.
                  Complete the remaining details
                  below.

                </p>

              </div>

            </div>

          )}

          {/* =================================
              PROFILE COMPLETION FORM
          ================================== */}

          <form
            onSubmit={saveProfile}
            className="space-y-5"
          >

            {/* Full name */}

            <label className="block">

              <span className="flex items-center gap-2 text-sm font-semibold">

                <UserRound size={17} />

                Full name

              </span>

              <input
                type="text"
                value={fullName}
                onChange={(e) =>
                  setFullName(
                    e.target.value
                  )
                }
                placeholder="Your full name"
                autoComplete="name"
                minLength={2}
                maxLength={80}
                disabled={busy}
                required
              />

              {googleUser &&
                user.displayName && (

                <span className="mt-1 block text-xs opacity-60">

                  Your name is filled in from
                  your Google account.
                  You can edit it.

                </span>

              )}

            </label>

            {/* Verified email */}

            <label className="block">

              <span className="flex items-center gap-2 text-sm font-semibold">

                <Mail size={17} />

                Email address

              </span>

              <input
                type="email"
                value={user.email ?? ""}
                readOnly
                className="cursor-default opacity-80"
              />

              <span className="mt-2 flex items-center gap-1.5 text-xs font-medium text-[var(--accent)]">

                <ShieldCheck size={15} />

                Email verified

              </span>

            </label>

            {/* Mobile number */}

            <label className="block">

              <span className="flex items-center gap-2 text-sm font-semibold">

                <Phone size={17} />

                Mobile number

              </span>

              <input
                type="tel"
                value={phone}
                onChange={(e) =>
                  setPhone(
                    e.target.value
                  )
                }
                placeholder="01XXXXXXXXX"
                autoComplete="tel"
                inputMode="tel"
                minLength={11}
                maxLength={11}
                disabled={busy}
                required
              />

              <span className="mt-1 block text-xs opacity-60">

                Enter your Bangladesh
                mobile number.

              </span>

            </label>

            {/* =================================
                ACCOUNT ROLE SELECTION
            ================================== */}

            <fieldset
              disabled={busy}
              className="space-y-3"
            >

              <legend className="mb-3 text-sm font-semibold">

                Choose your account type

              </legend>

              {roleOptions.map((option) => {
                const Icon = option.icon;

                const selected =
                  role === option.value;

                return (
                  <label
                    key={option.value}
                    className={
                      "flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition " +
                      (
                        selected
                          ? "border-[#32664A] bg-[var(--rs-soft)]"
                          : "border-[var(--border)] bg-[var(--background)]"
                      )
                    }
                  >

                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--rs-soft)] text-[var(--accent)]">

                      <Icon size={25} />

                    </div>

                    <div className="min-w-0 flex-1">

                      <span className="block text-sm font-bold">

                        {option.title}

                      </span>

                      <span className="mt-1 block text-xs leading-relaxed opacity-75">

                        {option.description}

                      </span>

                    </div>

                    <input
                      type="radio"
                      name="accountRole"
                      value={option.value}
                      checked={selected}
                      disabled={busy}
                      onChange={() =>
                        setRole(option.value)
                      }
                      required
                      style={{
                        width: 18,
                        height: 18,
                        padding: 0,
                        flexShrink: 0,
                        marginTop: 4,
                        accentColor: "#32664A",
                      }}
                    />

                  </label>
                );
              })}

            </fieldset>

            {/* =================================
                SERVICE PROVIDER INFORMATION
            ================================== */}

            {role === "service_provider" && (

              <div className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--rs-soft)] p-4">

                <ChefHat
                  size={24}
                  className="shrink-0 text-[var(--accent)]"
                />

                <div>

                  <p className="text-sm font-semibold">

                    Your service provider account

                  </p>

                  <p className="mt-2 text-xs leading-relaxed opacity-75">

                    You will receive a dedicated workspace for managing
individual or business service listings.

You must be at least 18 years old and offer your
services voluntarily or be authorized to represent
your business.

Certain services require additional credential or
business review before publication.

                  </p>

                </div>

              </div>

            )}

            {/* =================================
                IMPORTANT ACCOUNT INFORMATION
            ================================== */}

            <p className="text-xs leading-relaxed opacity-70">

              Your mobile number is not yet verified.

              Choose your account type carefully
              because it cannot currently be
              changed from your profile.

            </p>

            {/* =================================
                SUBMIT PROFILE
            ================================== */}

            <button
              className="primary-button"
              disabled={
                busy ||
                !isAccountRole(role)
              }
              type="submit"
            >

              {busy
                ? "Creating profile..."
                : "Complete profile"}

            </button>

            {/* Privacy and terms */}

            <p className="text-center text-xs leading-relaxed opacity-60">

              By completing your profile,
              you acknowledge our{" "}

              <a
                href="/legal#privacy"
                className="text-[var(--accent)] underline"
              >

                Privacy Policy

              </a>

              {" "}and{" "}

              <a
                href="/legal#terms"
                className="text-[var(--accent)] underline"
              >

                Terms of Use

              </a>

              .

            </p>

          </form>

        </div>

      ) : profile ? (

        /* =================================
           EXISTING USER DASHBOARD
        ================================== */

        <DashboardShell
          key={`dashboard-${profile.uid}`}
          profile={profile}
          onLogout={onLogout}
        />

      ) : null}

      {/* =================================
          STATUS MESSAGE
      ================================== */}

      {message && (

        <p
          role="status"
          className="mx-auto max-w-xl rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm"
        >

          {message}

        </p>

      )}

      {/* =================================
          LOGOUT FOR INCOMPLETE PROFILES
      ================================== */}

      {(
        !profile ||
        !user.emailVerified
      ) && (

        <button
          type="button"
          onClick={onLogout}
          disabled={busy}
          className="mx-auto flex w-full max-w-xl items-center justify-center gap-2 rounded-xl border border-[var(--border)] p-3 disabled:opacity-50"
        >

          <LogOut size={18} />

          Log out

        </button>

      )}

    </div>
  );
}
