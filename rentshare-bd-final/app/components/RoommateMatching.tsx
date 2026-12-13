
"use client";
import { openRoommateChat } from "../lib/chat";
import { useEffect, useState, type FormEvent } from "react";
import {
  collection,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  query,
  where,
  limit,
  onSnapshot,
  serverTimestamp,
} from "firebase/firestore";
import {
  UsersRound,
  MapPin,
  Settings2,
  UserRound,
} from "lucide-react";

import { db } from "../lib/firebase";
import { districts } from "./PropertyMarketplace";
import {
  calculateMatch,
  defaultWeights,
  type RoommateProfile,
  type Weights,
} from "../lib/roommateMatching";

const field =
  "mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3";

export default function RoommateMatching({
  uid,
  onChat,
}: {
  uid: string;
  onChat: (id: string) => void;
}) {
  const [draft, setDraft] = useState<RoommateProfile>({
    uid,
    nickname: "",
    district: "Dhaka",
    area: "",
    minBudget: 3000,
    maxBudget: 8000,
    lifestyle: "Quiet",
    cleanliness: 4,
    sleep: "Flexible",
    smoking: "Non-smoker",
    active: false,
  });

  const [saved, setSaved] =
    useState<RoommateProfile | null>(null);

  const [people, setPeople] =
    useState<RoommateProfile[]>([]);

  const [weights, setWeights] =
    useState<Weights>({ ...defaultWeights });

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [searchError, setSearchError] = useState("");
  const [searchReady, setSearchReady] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const snapshot = await getDoc(
          doc(db, "roommateProfiles", uid)
        );

        if (!active) return;

        if (snapshot.exists()) {
          const data = snapshot.data();

          const profile: RoommateProfile = {
            uid,
            nickname: data.nickname,
            district: data.district,
            area: data.area,
            minBudget: data.minBudget,
            maxBudget: data.maxBudget,
            lifestyle: data.lifestyle,
            cleanliness: data.cleanliness,
            sleep: data.sleep,
            smoking: data.smoking,
            active: data.active,
          };

          setDraft(profile);
          setSaved(profile);
        }

        setLoading(false);
      } catch {
        if (!active) return;

        setLoadError(
          "Unable to load your roommate profile."
        );

        setLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [uid]);

  const searchDistrict =
    saved?.active ? saved.district : "";

  useEffect(() => {
    if (!searchDistrict) return;

    const q = query(
      collection(db, "roommateProfiles"),
      where("active", "==", true),
      where("district", "==", searchDistrict),
      limit(100)
    );

    return onSnapshot(
      q,
      (snapshot) => {
        setPeople(
          snapshot.docs.map((item) => ({
            ...item.data(),
            uid: item.id,
          })) as RoommateProfile[]
        );

        setSearchError("");
        setSearchReady(true);
      },
      () => {
        setPeople([]);
        setSearchError(
          "Unable to load roommate matches."
        );
        setSearchReady(true);
      }
    );
  }, [searchDistrict]);

  async function saveProfile(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();
    setMessage("");

    if (
      draft.nickname.trim().length < 2 ||
      draft.area.trim().length < 2 ||
      !Number.isInteger(draft.minBudget) ||
      !Number.isInteger(draft.maxBudget) ||
      draft.minBudget < 0 ||
      draft.maxBudget < draft.minBudget ||
      draft.maxBudget > 1000000
    ) {
      setMessage("Please check your profile details.");
      return;
    }

    setBusy(true);

    try {
      const profile = {
        ...draft,
        uid,
        nickname: draft.nickname.trim(),
        area: draft.area.trim(),
      };

      await setDoc(
        doc(db, "roommateProfiles", uid),
        {
          ...profile,
          updatedAt: serverTimestamp(),
        }
      );

      if (
        saved?.district !== profile.district ||
        saved?.active !== profile.active
      ) {
        setPeople([]);
        setSearchReady(false);
        setSearchError("");
      }

      setSaved(profile);

      setMessage(
        profile.active
          ? "Your roommate profile is now visible."
          : "Your roommate profile is private."
      );
    } catch {
      setMessage(
        "Unable to save. Check Firestore permissions."
      );
    } finally {
      setBusy(false);
    }
  }

  async function contactRoommate(person: RoommateProfile) {
    if (busy || !saved?.active) return;
    setBusy(true);
    setMessage("");
    try {
      const id = await openRoommateChat(saved, person);
      onChat(id);
      setMessage("Conversation opened in Messages.");
    } catch {
      setMessage("Unable to contact this roommate. Check that both profiles are still visible.");
    } finally {
      setBusy(false);
    }
  }

  async function removeProfile() {
    if (!window.confirm(
      "Delete your roommate discovery profile?"
    )) return;

    setBusy(true);

    try {
      await deleteDoc(
        doc(db, "roommateProfiles", uid)
      );

      setSaved(null);
      setPeople([]);
      setSearchReady(false);
      setDraft((old) => ({
        ...old,
        active: false,
      }));

      setMessage("Roommate profile deleted.");
    } catch {
      setMessage("Unable to delete your profile.");
    } finally {
      setBusy(false);
    }
  }

  const matches = saved?.active
    ? people
        .map((person) => ({
          person,
          result: calculateMatch(
            saved,
            person,
            weights
          ),
        }))
        .filter((item) => item.result !== null)
        .sort(
          (a, b) =>
            b.result!.score - a.result!.score
        )
    : [];

  if (loading) {
    return <p>Loading roommate profiles...</p>;
  }

  if (loadError) {
    return (
      <div role="alert">
        <p>{loadError}</p>
        <button onClick={() => location.reload()}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <section className="space-y-8 border-t border-[var(--border)] pt-8">

      <div className="flex items-center gap-3">
        <UsersRound size={30} />
        <div>
          <h2 className="text-3xl font-bold">
            Find your people
          </h2>

          <p className="mt-1 opacity-75">
            Discover compatible roommates.
          </p>
        </div>
      </div>

      {message && (
        <p role="status" className="rounded-xl border border-[var(--border)] p-3">
          {message}
        </p>
      )}

      {saved?.active ? (
        <button
          type="button"
          className="min-h-11 text-sm font-semibold underline"
          onClick={() => document.getElementById("roommate-matches")?.focus()}
        >
          View matches in {saved.district}
        </button>
      ) : (
        <p className="rounded-xl bg-[var(--rs-soft)] p-4 text-sm">
          To see matches, select profile visibility and save your preferences.
          Only tenants in the same district with overlapping budgets appear.
        </p>
      )}

      <form onSubmit={saveProfile}>
        <fieldset disabled={busy} className="min-w-0 space-y-4 rounded-2xl border border-[var(--border)] p-5">
        <h3 className="text-xl font-bold">
          Your roommate preferences
        </h3>

        <p className="text-sm opacity-70">
          Use a nickname. Do not enter your email,
          phone number or private address.
        </p>

        <div className="grid gap-4 md:grid-cols-2">

          <label>
            Display nickname
            <input
              value={draft.nickname}
              minLength={2}
              maxLength={40}
              required
              onChange={(e) =>
                setDraft({
                  ...draft,
                  nickname: e.target.value,
                })
              }
            />
          </label>

          <label>
            Preferred district
            <select
              className={field}
              value={draft.district}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  district: e.target.value,
                })
              }
            >
              {districts.map((district) => (
                <option key={district}>
                  {district}
                </option>
              ))}
            </select>
          </label>

          <label>
            Preferred area
            <input
              value={draft.area}
              placeholder="e.g. Savar"
              minLength={2}
              maxLength={100}
              required
              onChange={(e) =>
                setDraft({
                  ...draft,
                  area: e.target.value,
                })
              }
            />
          </label>

          <label>
            Lifestyle
            <select
              className={field}
              value={draft.lifestyle}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  lifestyle: e.target.value as
                    RoommateProfile["lifestyle"],
                })
              }
            >
              <option>Quiet</option>
              <option>Social</option>
              <option>Flexible</option>
            </select>
          </label>

          <label>
            Minimum monthly budget (BDT)
            <input
              type="number"
              min={0}
              max={1000000}
              value={draft.minBudget}
              required
              onChange={(e) =>
                setDraft({
                  ...draft,
                  minBudget: Number(e.target.value),
                })
              }
            />
          </label>

          <label>
            Maximum monthly budget (BDT)
            <input
              type="number"
              min={0}
              max={1000000}
              value={draft.maxBudget}
              required
              onChange={(e) =>
                setDraft({
                  ...draft,
                  maxBudget: Number(e.target.value),
                })
              }
            />
          </label>

          <label>
            Cleanliness preference (1–5)
            <select
              className={field}
              value={draft.cleanliness}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  cleanliness: Number(e.target.value),
                })
              }
            >
              <option value={1}>1 — Relaxed</option>
              <option value={2}>2 — Casual</option>
              <option value={3}>3 — Moderate</option>
              <option value={4}>4 — Tidy</option>
              <option value={5}>5 — Very tidy</option>
            </select>
          </label>

          <label>
            Sleeping schedule
            <select
              className={field}
              value={draft.sleep}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  sleep: e.target.value as
                    RoommateProfile["sleep"],
                })
              }
            >
              <option>Early</option>
              <option>Late</option>
              <option>Flexible</option>
            </select>
          </label>

          <label>
            Smoking habit
            <select
              className={field}
              value={draft.smoking}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  smoking: e.target.value as
                    RoommateProfile["smoking"],
                })
              }
            >
              <option>Non-smoker</option>
              <option>Smoker</option>
            </select>
          </label>
        </div>

        <label className="flex items-center gap-3 rounded-xl bg-[var(--background)] p-4">
          <input
            type="checkbox"
            style={{
              width: "18px",
              margin: 0,
            }}
            checked={draft.active}
            onChange={(e) =>
              setDraft({
                ...draft,
                active: e.target.checked,
              })
            }
          />

          Make my profile visible to other
          verified tenants.
        </label>

        <button
          type="submit"
          className="primary-button"
          disabled={busy}
        >
          {busy ? "Please wait..." : "Save preferences"}
        </button>

        {saved && (
          <button
            type="button"
            disabled={busy}
            onClick={removeProfile}
            className="text-sm underline"
          >
            Delete roommate profile
          </button>
        )}
        </fieldset>
      </form>

      {saved?.active && (
        <>
          <details className="rounded-2xl border border-[var(--border)] p-5">

            <summary className="cursor-pointer font-semibold">
              <Settings2
                size={18}
                className="mr-2 inline"
              />

              Customize matching weights
            </summary>

            <div className="mt-4 space-y-3">
              {(Object.keys(weights) as
                (keyof Weights)[]).map((key) => (
                <label
                  key={key}
                  className="block capitalize"
                >
                  {key}: {weights[key]}

                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={weights[key]}
                    onChange={(e) =>
                      setWeights({
                        ...weights,
                        [key]: Number(e.target.value),
                      })
                    }
                  />
                </label>
              ))}

              <button
                onClick={() =>
                  setWeights({ ...defaultWeights })
                }
                className="underline"
              >
                Restore default weights
              </button>
            </div>
          </details>

          <h3 id="roommate-matches" tabIndex={-1} className="text-2xl font-bold">
            Your roommate matches
          </h3>
          <p className="text-sm opacity-80">
            Matches use your saved district and overlapping budgets.
            Open Messages to accept invitations. Both people must agree before chatting.
          </p>

          {Object.values(weights).every(
            (weight) => weight === 0
          ) ? (
            <p>Select at least one positive weight.</p>
          ) : !searchReady ? (
            <p>Searching for roommates...</p>
          ) : searchError ? (
            <p role="alert">{searchError}</p>
          ) : matches.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--border)] p-6 text-center">
              No compatible roommates found yet.
              New matching profiles will appear here.
            </p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {matches.map(({ person, result }) => (
                <article
                  key={person.uid}
                  className="space-y-4 rounded-2xl border border-[var(--border)] p-5"
                >
                  <div className="flex items-center justify-between gap-3">

                    <div className="flex items-center gap-3">
                      <UserRound size={32} />

                      <div>
                        <h4 className="text-lg font-bold break-all">
                          {person.nickname}
                        </h4>

                        <p className="text-sm opacity-70">
                          {person.lifestyle} lifestyle
                        </p>
                      </div>
                    </div>

                    <div className="text-xl font-bold text-[var(--accent)]">
                      {result!.score}%
                    </div>
                  </div>

                  <p className="flex items-center gap-2 text-sm">
                    <MapPin size={17} />
                    {person.area}, {person.district}
                  </p>

                  <p className="font-semibold">
                    ৳{person.minBudget.toLocaleString()}
                    {" – ৳"}
                    {person.maxBudget.toLocaleString()}
                    {" / month"}
                  </p>

                  <p className="text-sm">
                    {person.smoking}
                    {" · "}
                    {person.sleep} sleep schedule
                  </p>

                  <details>
                    <summary className="cursor-pointer font-medium">
                      Why this match?
                    </summary>

                    <div className="mt-3 space-y-3">
                      {Object.entries(
                        result!.factors
                      ).map(([name, value]) => (
                        <div key={name}>
                          <div className="flex justify-between text-sm capitalize">
                            <span>{name}</span>
                            <span>
                              {Math.round(value)}%
                            </span>
                          </div>

                          <div className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--border)]">
                            <div
                              className="h-full rounded-full bg-[#52977A]"
                              style={{
                                width: `${value}%`,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </details>

                  <p className="text-xs opacity-70">
                    Based on self-reported preferences,
                    not verified personal suitability.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    className="primary-button"
                    aria-label={`Connect with roommate ${person.nickname}`}
                    onClick={() => contactRoommate(person)}
                  >
                    Connect with roommate
                  </button>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
