
import type { Metadata } from "next";
import "rentshare-theme.css";
import "./dashboard.css";

export const metadata: Metadata = {
  title: "RentShare BD",
  description:
    "Find your place. Feel at home. Discover properties, roommates and better shared living across Bangladesh.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-full flex flex-col">{children}<footer className="mt-8 border-t border-[var(--border)] px-4 py-6 text-center">

  <p className="text-sm font-medium opacity-80">
  © 2026 RentShare BD
</p>

  <p className="mt-2 text-xs opacity-80">
    Academic software engineering project
  </p>

  <div className="mt-3 flex flex-wrap justify-center gap-5 text-sm">

    <a
      href="/legal#privacy"
      className="text-[var(--accent)] hover:underline"
    >
      Privacy Policy
    </a>

    <a
      href="/legal#terms"
      className="text-[var(--accent)] hover:underline"
    >
      Terms of Use
    </a>

    <a
      href="/legal"
      className="text-[var(--accent)] hover:underline"
    >
      Contact & Support
    </a>

  </div>

</footer></body>
    </html>
  );
}
