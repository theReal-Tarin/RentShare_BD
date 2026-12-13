
"use client";

import {
  useEffect,
  useState,
  type FormEvent,
} from "react";

import {
  ThemeProvider,
  useTheme,
} from "next-themes";

import {
  House,
  Sun,
  Moon,
  Monitor,
} from "lucide-react";

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithPopup,
  type User,
} from "firebase/auth";

import { auth } from "./lib/firebase";
import UserDashboard from "./components/UserDashboard";

// ========================================
// APPLICATION THEME
// ========================================

export default function Page() {
  return (
    <ThemeProvider
      attribute="data-theme"
      defaultTheme="system"
    >
      <RentShare />
    </ThemeProvider>
  );
}

// ========================================
// GOOGLE LOGO
// ========================================

function GoogleLogo() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 48 48"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        fill="#4285F4"
        d="M43.6 24.5c0-1.5-.1-3-.4-4.5H24v8.5h11a9.4 9.4 0 0 1-4 6.2l6.5 5c3.8-3.5 6.1-8.7 6.1-15.2Z"
      />

      <path
        fill="#34A853"
        d="M24 44c5.5 0 10.1-1.8 13.5-4.3L31 34.7c-1.8 1.2-4.2 2-7 2-5.3 0-9.8-3.6-11.4-8.4l-6.7 5.2A20 20 0 0 0 24 44Z"
      />

      <path
        fill="#FBBC05"
        d="M12.6 28.3a12.1 12.1 0 0 1 0-8.6l-6.7-5.2a20 20 0 0 0 0 19Z"
      />

      <path
        fill="#EA4335"
        d="M24 11.3c3 0 5.7 1.1 7.9 3.1l5.9-5.9A19.1 19.1 0 0 0 24 4 20 20 0 0 0 5.9 14.5l6.7 5.2C14.2 14.9 18.7 11.3 24 11.3Z"
      />
    </svg>
  );
}

type AuthMode = "login" | "register" | "reset";

// ========================================
// AUTHENTICATION ERROR MESSAGES
// ========================================

function authenticationError(error: unknown) {
  const code =
    (error as { code?: string })?.code;

  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Incorrect email or password. If you are new, create an account first.";

    case "auth/email-already-in-use":
      return "This email is already registered. Please log in.";

    case "auth/invalid-email":
      return "Please enter a valid email address.";

    case "auth/weak-password":
      return "Please choose a stronger password.";

    case "auth/operation-not-allowed":
      return "This authentication method is not enabled in Firebase.";

    case "auth/network-request-failed":
      return "Network error. Check your internet connection.";

    case "auth/too-many-requests":
      return "Too many attempts. Please try again later.";

    case "auth/user-disabled":
      return "Your account has been restricted. Please contact support.";

    case "auth/popup-closed-by-user":
      return "Google sign-in was cancelled.";

    case "auth/popup-blocked":
      return "Your browser blocked the Google sign-in popup. Allow popups and try again.";

    case "auth/cancelled-popup-request":
      return "Google sign-in was interrupted. Please try again.";

    case "auth/unauthorized-domain":
      return "This website domain is not authorized in Firebase Authentication.";

    case "auth/account-exists-with-different-credential":
      return "An account already exists with this email using another sign-in method. Please log in using your original method.";

    default:
      return "Authentication failed. Please try again.";
  }
}

// ========================================
// RENTSHARE APPLICATION
// ========================================

function RentShare() {
  const { theme, setTheme } = useTheme();

  const [user, setUser] =
    useState<User | null>(null);

  const [ready, setReady] =
    useState(false);

  const [mode, setMode] =
    useState<AuthMode>("login");

  const [email, setEmail] =
    useState("");

  const [password, setPassword] =
    useState("");

  const [message, setMessage] =
    useState("");

  const [busy, setBusy] =
    useState(false);

  const [googleBusy, setGoogleBusy] =
    useState(false);

  const authenticationBusy =
    busy || googleBusy;

  // ======================================
  // AUTHENTICATION STATE
  // ======================================

  useEffect(() => {
    return onAuthStateChanged(
      auth,
      (account) => {
        setUser(account);
        setReady(true);
      }
    );
  }, []);

  // ======================================
  // CHANGE AUTHENTICATION MODE
  // ======================================

  function changeMode(nextMode: AuthMode) {
    if (authenticationBusy) return;

    setMode(nextMode);
    setMessage("");
    setPassword("");
  }

  // ======================================
  // EMAIL AND PASSWORD AUTHENTICATION
  // ======================================

  async function handleSubmit(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (authenticationBusy) return;

    setMessage("");
    setBusy(true);

    try {
      if (mode === "register") {
        const result =
          await createUserWithEmailAndPassword(
            auth,
            email.trim(),
            password
          );

        try {
          await sendEmailVerification(
            result.user
          );

          setMessage(
            "Account created. Check your email for verification."
          );

        } catch {
          setMessage(
            "Account created, but verification email could not be sent."
          );
        }

        setPassword("");

      } else if (mode === "reset") {
        await sendPasswordResetEmail(
          auth,
          email.trim()
        );

        setMessage(
          "If the account exists, check your email for reset instructions."
        );

      } else {
        await signInWithEmailAndPassword(
          auth,
          email.trim(),
          password
        );

        setPassword("");

        setMessage(
          "Successfully logged in."
        );
      }

    } catch (error) {
      const code =
        (error as { code?: string })?.code;

      if (
        mode === "reset" &&
        code === "auth/user-not-found"
      ) {
        setMessage(
          "If the account exists, check your email for reset instructions."
        );
      } else {
        setMessage(
          authenticationError(error)
        );
      }

    } finally {
      setBusy(false);
    }
  }

  // ======================================
  // GOOGLE REGISTRATION AND LOGIN
  // ======================================

  async function handleGoogleSignIn() {
    if (authenticationBusy) return;

    setGoogleBusy(true);
    setMessage("");

    try {
      const provider =
        new GoogleAuthProvider();

      provider.setCustomParameters({
        prompt: "select_account",
      });

      const result =
        await signInWithPopup(
          auth,
          provider,
          browserPopupRedirectResolver
        );

      // Refresh Firebase authentication claims.
      await result.user.getIdToken(true);

      setPassword("");
      setEmail("");

      setMessage(
        "Successfully signed in with Google."
      );

      // The onAuthStateChanged listener
      // opens the existing UserDashboard.
      //
      // New users complete their profile.
      // Existing users load their saved profile.

    } catch (error) {
      setMessage(
        authenticationError(error)
      );

    } finally {
      setGoogleBusy(false);
    }
  }

  // ======================================
  // LOGOUT
  // ======================================

  async function handleLogout() {
    await signOut(auth);

    setPassword("");
    setEmail("");
    setMessage("");
    setMode("login");
  }

  // ======================================
  // APPLICATION INTERFACE
  // ======================================

  return (
    <main className="min-h-screen">

      {/* Website header */}

      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] px-6 py-5">

        <div className="flex items-center gap-3 text-xl font-bold">
          <House size={30} />
          RentShare BD
        </div>

        {/* Theme controls */}

        <div className="flex gap-3">

          <button
            type="button"
            className="inline-flex size-11 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2"
            aria-pressed={ready && theme === "light"}
            aria-label="Day mode"
            onClick={() =>
              setTheme("light")
            }
          >
            <Sun size={22} />
          </button>

          <button
            type="button"
            className="inline-flex size-11 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2"
            aria-pressed={ready && theme === "dark"}
            aria-label="Night mode"
            onClick={() =>
              setTheme("dark")
            }
          >
            <Moon size={22} />
          </button>

          <button
            type="button"
            className="inline-flex size-11 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2"
            aria-pressed={ready && theme === "system"}
            aria-label="System theme"
            onClick={() =>
              setTheme("system")
            }
          >
            <Monitor size={22} />
          </button>

        </div>

      </header>

      {/* Main application content */}

      <section
        className={
          user
            ? "mx-auto w-full max-w-[1600px] px-3 py-5 md:px-6"
            : "mx-auto grid min-h-[80vh] max-w-6xl items-center gap-12 px-6 py-12 md:grid-cols-2"
        }
      >

        {/* Public landing page */}

        {!user && (
          <div>

            <p className="mb-4 font-semibold text-[var(--accent)]">
              YOUR HOME. YOUR PEOPLE.
            </p>

            <h1 className="mb-6 text-5xl font-bold leading-tight md:text-7xl">
              Find your place.
              <br />
              Feel at home.
            </h1>

            <p className="max-w-md text-lg opacity-80">
              Discover your next home,
              find compatible roommates,
              and make shared living
              simpler with RentShare BD.
            </p>

          </div>
        )}

        <div
          className={
            user?.emailVerified
              ? "min-w-0 w-full"
              : "rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xl md:p-8"
          }
        >

          {!ready ? (

            <p>Loading your account...</p>

          ) : user ? (

            <UserDashboard
              key={user.uid}
              user={user}
              onLogout={handleLogout}
            />

          ) : (

            <>
              {/* Authentication heading */}

              <h2 className="mb-2 text-3xl font-bold">
                {mode === "register"
                  ? "Create your account"
                  : mode === "reset"
                  ? "Reset password"
                  : "Welcome back"}
              </h2>

              <p className="mb-6 opacity-70">
                {mode === "reset"
                  ? "Enter your email to receive password reset instructions."
                  : "Your journey to a better home starts here."}
              </p>

              {/* Email and password form */}

              <form
                onSubmit={handleSubmit}
                className="space-y-4"
              >

                <label className="block">

                  Email address

                  <input
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    autoComplete="email"
                    disabled={authenticationBusy}
                    onChange={(e) =>
                      setEmail(e.target.value)
                    }
                    required
                  />

                </label>

                {mode !== "reset" && (
                  <label className="block">

                    Password

                    <input
                      type="password"
                      placeholder="Enter your password"
                      value={password}
                      minLength={8}
                      autoComplete={
                        mode === "register"
                          ? "new-password"
                          : "current-password"
                      }
                      disabled={authenticationBusy}
                      onChange={(e) =>
                        setPassword(
                          e.target.value
                        )
                      }
                      required
                    />

                  </label>
                )}

                <button
                  type="submit"
                  disabled={authenticationBusy}
                  className="primary-button"
                >

                  {busy
                    ? "Please wait..."
                    : mode === "register"
                    ? "Create account"
                    : mode === "reset"
                    ? "Send reset email"
                    : "Log in"}

                </button>

              </form>

              {/* Google authentication */}

              {mode !== "reset" && (

                <div className="mt-6 space-y-4">

                  <div className="flex items-center gap-4">

                    <div className="h-px flex-1 bg-[var(--border)]" />

                    <span className="text-xs font-medium opacity-60">
                      OR
                    </span>

                    <div className="h-px flex-1 bg-[var(--border)]" />

                  </div>

                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={authenticationBusy}
                    className="flex w-full items-center justify-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-sm font-semibold transition hover:bg-[var(--background)] disabled:cursor-not-allowed disabled:opacity-50"
                  >

                    <GoogleLogo />

                    {googleBusy
                      ? "Connecting to Google..."
                      : "Continue with Google"}

                  </button>

                  <p className="text-center text-xs leading-relaxed opacity-60">
                    Use your Google account to
                    securely register or sign in
                    to RentShare BD.
                  </p>

                </div>

              )}

              {/* Authentication navigation */}

              <div className="mt-6 flex flex-wrap gap-4 text-sm text-[var(--accent)]">

                <button
                  type="button"
                  disabled={authenticationBusy}
                  onClick={() =>
                    changeMode("login")
                  }
                >
                  Log in
                </button>

                <button
                  type="button"
                  disabled={authenticationBusy}
                  onClick={() =>
                    changeMode("register")
                  }
                >
                  Create account
                </button>

                <button
                  type="button"
                  disabled={authenticationBusy}
                  onClick={() =>
                    changeMode("reset")
                  }
                >
                  Forgot password?
                </button>

              </div>

              {/* Privacy and terms */}

              <p className="mt-6 text-center text-xs leading-relaxed opacity-65">

                By using RentShare BD, you
                acknowledge our{" "}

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

            </>

          )}

          {/* Authentication feedback */}

          {message && (
            <p
              role="status"
              className="mt-5 break-words text-sm"
            >
              {message}
            </p>
          )}

        </div>

      </section>

      {/* Website footer */}

      <footer className="border-t border-[var(--border)] p-6 text-center text-sm opacity-70">

        RentShare BD — Built for better
        living in Bangladesh.

      </footer>

    </main>
  );
}

