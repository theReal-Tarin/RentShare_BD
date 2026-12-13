"use client";

import {
  Building2,
  ExternalLink,
  Zap,
  Flame,
  Droplets,
  Info,
  Search,
  ShieldCheck,
} from "lucide-react";

import {
  getOfficialUtilities,
} from "../lib/officialUtilities";

type Props = {
  category: string;
  search?: string;
};

export default function OfficialUtilityDirectory({
  category,
  search = "",
}: Props) {

  const query =
    search.trim().toLowerCase();

  const utilities =
    getOfficialUtilities(category)
      .filter((item) =>
        [
          item.name,
          item.bangla,
          item.description,
          item.website,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query)
      );

  const Icon =
    category === "electricity"
      ? Zap
      : category === "piped_gas"
      ? Flame
      : Droplets;

  const heading =
    category === "electricity"
      ? "Electricity providers"
      : category === "piped_gas"
      ? "Piped gas providers"
      : "Water supply authorities";

  const iconStyle =
    category === "electricity"
      ? "text-amber-500"
      : category === "piped_gas"
      ? "text-orange-500"
      : "text-blue-500";

  return (
    <section className="space-y-5">

      {/* DIRECTORY HEADER */}

      <div className="rs-feature-card space-y-4">

        <div className="flex items-center gap-4">

          <div className="rounded-2xl bg-[var(--rs-soft)] p-4">

            <Icon
              size={34}
              className={iconStyle}
            />

          </div>

          <div>

            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">
              Official utility directory
            </p>

            <h3 className="mt-1 text-xl font-bold">
              {heading}
            </h3>

            <p className="mt-1 text-sm opacity-70">
              Bangladesh public utility information
            </p>

          </div>

        </div>

        <div className="flex items-start gap-3 rounded-xl bg-[var(--rs-soft)] p-4">

          <ShieldCheck
            size={23}
            className="shrink-0 text-[var(--accent)]"
          />

          <p className="text-sm leading-relaxed">

            Directory entries are maintained by
            RentShare BD project maintainers.

            Ordinary service providers cannot create
            official utility listings.

            Check your existing utility bill to
            identify the correct provider.

          </p>

        </div>

      </div>

      {/* DIRECTORY RESULTS */}

      <div className="flex items-center justify-between gap-3">

        <h4 className="font-semibold">
          Organizations
        </h4>

        <span className="text-sm opacity-70">
          {utilities.length} shown
        </span>

      </div>

      {utilities.length === 0 && (

        <div className="rs-feature-card py-8 text-center">

          <Search
            size={32}
            className="mx-auto mb-3 opacity-50"
          />

          <h4 className="font-semibold">
            No matching organizations
          </h4>

          <p className="mt-2 text-sm opacity-70">
            Try searching by organization name.
          </p>

        </div>

      )}

      <div className="grid gap-4 lg:grid-cols-2">

        {utilities.map((item) => (

          <article
            key={item.id}
            className="rs-feature-card flex flex-col gap-4"
          >

            <div className="flex items-start gap-3">

              <div className="shrink-0 rounded-xl bg-[var(--rs-soft)] p-3">

                <Building2
                  size={29}
                  className={iconStyle}
                />

              </div>

              <div className="min-w-0">

                <h4 className="break-words font-bold">
                  {item.name}
                </h4>

                <p
                  lang="bn"
                  className="mt-1 text-sm opacity-70"
                >
                  {item.bangla}
                </p>

              </div>

            </div>

            <span className="self-start rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium">

              Official website reference

            </span>

            <p className="flex-1 text-sm leading-relaxed opacity-80">

              {item.description}

            </p>

            <p className="break-all text-xs opacity-70">

              {new URL(item.website).hostname}

            </p>

            <a
              href={item.website}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#32664A] px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90"
            >

              Visit official website

              <ExternalLink size={16} />

            </a>

          </article>

        ))}

      </div>

      {/* IMPORTANT INFORMATION */}

      <div className="rs-feature-card flex items-start gap-3">

        <Info
          size={23}
          className="shrink-0 text-[var(--accent)]"
        />

        <div className="space-y-2">

          <h4 className="font-semibold">

            Important information

          </h4>

          <p className="text-sm leading-relaxed opacity-75">

            Service availability, tariffs, connection
            eligibility and billing are determined by
            the respective utility organization.

          </p>

          <p className="text-sm leading-relaxed opacity-75">

            RentShare BD is not affiliated with these
            organizations and does not collect official
            utility payments, meter credentials or
            account passwords.

          </p>

          <p className="text-xs opacity-60">

            Directory references reviewed:
            December 10, 2026.

          </p>

        </div>

      </div>

    </section>
  );
}
