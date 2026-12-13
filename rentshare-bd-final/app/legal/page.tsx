
import Link from "next/link";
import type { Metadata } from "next";

import {
  House,
  ArrowLeft,
  ShieldCheck,
  FileText,
  LockKeyhole,
  Mail,
} from "lucide-react";

export const metadata: Metadata = {
  title: "Privacy & Terms | RentShare BD",
  description:
    "Privacy policy and terms of use for RentShare BD.",
};

// Replace this with your actual project contact email.
const contactEmail = "hossain241-35-381@diu.edu.bd";

export default function LegalPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">

      <header className="flex flex-wrap items-center justify-between gap-4">

        <Link
          href="/"
          className="flex items-center gap-3 text-[var(--accent)]"
        >
          <House size={30} />

          <span className="text-2xl font-bold">
            RentShare BD
          </span>
        </Link>

        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2 text-sm"
        >
          <ArrowLeft size={17} />
          Back to home
        </Link>

      </header>

      <section className="rounded-3xl bg-[#193D2C] p-8 text-white">

        <ShieldCheck size={42} />

        <h1 className="mt-4 text-3xl font-bold">
          Privacy & Terms
        </h1>

        <p className="mt-3 leading-relaxed text-white/80">
          Learn how RentShare BD handles your
          information and the responsibilities
          associated with using our platform.
        </p>

        <p className="mt-4 text-sm text-white/70">
          Effective date: December 1, 2026
        </p>

      </section>

      <nav className="flex flex-wrap gap-3">

        <a
          href="#privacy"
          className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] px-4 py-3"
        >
          <LockKeyhole size={18} />
          Privacy policy
        </a>

        <a
          href="#terms"
          className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] px-4 py-3"
        >
          <FileText size={18} />
          Terms of use
        </a>

      </nav>

      {/* PRIVACY POLICY */}

      <section
        id="privacy"
        className="scroll-mt-6 space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6"
      >

        <h2 className="flex items-center gap-3 text-2xl font-bold text-[var(--accent)]">

          <LockKeyhole />

          Privacy Policy

        </h2>

        <div>
          <h3 className="text-lg font-bold">
            1. About RentShare BD
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            RentShare BD is an academic software
            engineering project designed to support
            rental discovery, roommate matching and
            shared household management in Bangladesh.
            It is operated as an educational pilot.
          </p>
        </div>

        <div>
          <h3 className="text-lg font-bold">
            2. Information we collect
          </h3>

          <ul className="mt-2 list-disc space-y-2 pl-6 opacity-80">
            <li>
              Name, email address, phone number
              and selected account role.
            </li>

            <li>
              Profile pictures and property photographs.
            </li>

            <li>
              Rental listings, rental requests and
              roommate preferences.
            </li>

            <li>
              Messages and shared household records.
            </li>

            <li>
              Rental agreements, service arrangements,
              payment invoices, payment references
              and private transaction records.
            </li>

            <li>
              Safety reports and usage records needed
              for security and service limits.
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-lg font-bold">
            3. How information is used
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            Information is used to authenticate
            accounts, provide rental and roommate
            features, facilitate communication,
            calculate household expenses, support
            moderation and operate the application.
          </p>
        </div>

        <div>
          <h3 className="text-lg font-bold">
            4. External service providers
          </h3>

          <ul className="mt-2 list-disc space-y-2 pl-6 opacity-80">

            <li>
              Firebase provides authentication
              and database services.
            </li>

            <li>
              Cloudinary stores and delivers
              uploaded photographs.
            </li>

            <li>
              Groq processes submitted AI questions
              when AI access is enabled and the
              user provides consent.
            </li>

            <li>
              Vercel provides application hosting.
            </li>

          </ul>

          <p className="mt-3 leading-relaxed opacity-80">
            These providers process information
            according to their applicable policies
            and service configurations.
          </p>
        </div>

        <div>
          <h3 className="text-lg font-bold">
            5. Photographs and visibility
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            Uploaded photographs use publicly
            accessible image URLs. Anyone with
            an image link may be able to view it.
            Do not upload identity documents,
            confidential photographs or images
            that you do not have permission to share.
          </p>
        </div>

        <div>
          <h3 className="text-lg font-bold">
            6. Messages and household information
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            Messages and household records are
            intended for authorized participants.
            Application operators and infrastructure
            providers may have technical access to
            stored information. Messages are not
            end-to-end encrypted.
          </p>
        </div>

        <div>
          <h3 className="text-lg font-bold">
            7. Artificial intelligence
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            The optional AI assistant sends submitted
            questions to an external AI service.
            Do not include passwords, financial
            credentials, national identification
            numbers or other confidential information.
            AI responses may be inaccurate and should
            not replace independent verification.
          </p>
        </div>

        <div>
          <h3 className="text-lg font-bold">
            8. Data retention and removal
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            Information may remain stored while
            your account and related records are
            maintained. Users can remove their
            uploaded photographs using the available
            controls. Account deletion and other
            data-removal requests can be submitted
            to the project operator.
          </p>

          <p className="mt-2 leading-relaxed opacity-80">
            Some records may need to be retained
            for other participants, security purposes
            or applicable obligations. Removal from
            backups and caches may not be immediate.
          </p>
        </div>

        <div>
          <h3 className="text-lg font-bold">
            9. Information security
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            RentShare BD uses authentication,
            database access rules and server-side
            authorization to help protect user data.
            No online service can guarantee complete
            security.
          </p>
        </div>

      </section>


      <section
        id="payment-privacy"
        className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6"
      >
        <h2 className="text-xl font-bold text-[var(--accent)]">
          Payment Information and Privacy
        </h2>

        <p className="leading-relaxed opacity-80">
          Payment invoices may contain the identities
          of the payer and recipient, agreed amounts,
          rental or service references, dates and status
          information.
        </p>

        <p className="leading-relaxed opacity-80">
          Payment Ledger records are intended for the
          authorized account holder. Application operators
          and infrastructure providers may have technical
          access to stored records for system operation
          and security.
        </p>

        <p className="leading-relaxed opacity-80">
          Merchant setup is restricted. Only submit authorized business API
          credentials through the secure merchant settings form when available.
          Credentials are encrypted on the server. Never enter wallet PINs,
          one-time codes or card security codes.
        </p>

        <p className="leading-relaxed opacity-80">
          Merchant ownership requires independent provider confirmation.
          Invoice confirmation records agreement to the charge and does
          not establish a transfer.
        </p>

        <p className="leading-relaxed opacity-80">
          Removing a merchant configuration or ending a
          tenancy does not automatically erase previous
          invoices or financial records. Data-removal
          requests may be submitted to the project operator.
        </p>

        <p className="font-semibold">
          Live payment processing is not available.
          Keep original provider records for any payments made elsewhere.
        </p>
      </section>

      {/* TERMS OF USE */}

      <section
        id="terms"
        className="scroll-mt-6 space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6"
      >

        <h2 className="flex items-center gap-3 text-2xl font-bold text-[var(--accent)]">

          <FileText />

          Terms of Use

        </h2>

        <div>
          <h3 className="text-lg font-bold">
            1. User responsibilities
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            Users must provide accurate information,
            protect their account credentials and
            communicate respectfully with other
            members of the platform.
          </p>
        </div>

        <div>
          <h3 className="text-lg font-bold">
            2. Property listings
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            Landlords must have permission to
            advertise listed properties and must
            provide truthful rental information
            and photographs. Tenants should
            independently verify property ownership,
            condition, availability and rental terms.
          </p>
        </div>

        <div>
          <h3 className="text-lg font-bold">
            3. Roommate matching
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            Compatibility scores are informational
            estimates based on submitted preferences.
            They do not guarantee personal safety,
            suitability or successful shared living.
          </p>
        </div>

        <div>
          <h3 className="text-lg font-bold">
            4. Household expense management
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            Household calculations depend on records
            submitted by participating users.
            Members should verify expenses, meal
            counts and settlements independently.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-4">

          <h3 className="text-lg font-bold">
            5. Payments and invoices
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            RentShare BD provides rental and service invoices,
            and private transaction records. External payment checkout
            is not currently operational.
          </p>

          <p className="mt-2 font-semibold">
            No real payments are processed.
            Never pay twice for the same charge.
            bKash, Nagad and DBBL integrations require
            authorized merchant access, verified technical
            integration and successful security testing.
          </p>

        </div>

        <div>
          <h3 className="text-lg font-bold">
            6. Prohibited activities
          </h3>

          <ul className="mt-2 list-disc space-y-2 pl-6 opacity-80">
            <li>Fraudulent or misleading listings.</li>
            <li>Harassment, threats or abusive behavior.</li>
            <li>Unauthorized access to accounts or data.</li>
            <li>Spam and malicious file uploads.</li>
            <li>Uploading images without permission.</li>
            <li>Impersonation or rental scams.</li>
          </ul>
        </div>

        <div>
          <h3 className="text-lg font-bold">
            7. Moderation
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            Administrators may review reports,
            restrict listings or disable accounts
            where misuse or safety concerns are
            identified. Users may report suspicious
            property listings through Safety & Reports.
          </p>
        </div>

        <div>
          <h3 className="text-lg font-bold">
            8. Service limitations
          </h3>

          <p className="mt-2 leading-relaxed opacity-80">
            RentShare BD is an academic pilot,
            not a verified real estate agency or
            financial institution. Availability,
            accuracy and uninterrupted operation
            are not guaranteed. Users remain
            responsible for independently verifying
            real-world rental arrangements.
          </p>
        </div>

      </section>

      {/* PROJECT CONTACT */}

      <section className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">

        <h2 className="flex items-center gap-2 text-xl font-bold">

          <Mail size={22} />

          Contact & Support

        </h2>

        <p className="leading-relaxed opacity-80">
          For privacy questions, account removal
          requests or application-related concerns,
          contact the RentShare BD project operator.
        </p>

        <a
          href={`mailto:${contactEmail}`}
          className="break-all font-semibold text-[var(--accent)] underline"
        >
          {contactEmail}
        </a>

      </section>

      <footer className="py-4 text-center text-sm opacity-60">
  © 2026 RentShare BD.
  Academic software engineering project.
</footer>

    </main>
  );
}
