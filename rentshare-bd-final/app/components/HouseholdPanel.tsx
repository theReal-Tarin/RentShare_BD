
"use client";

import {
  useEffect,
  useState,
  type FormEvent,
} from "react";

import {
  collection,
  doc,
  setDoc,
  addDoc,
  updateDoc,
  query,
  where,
  limit,
  onSnapshot,
  serverTimestamp,
} from "firebase/firestore";

import {
  House,
  Wallet,
  Receipt,
  Utensils,
} from "lucide-react";

import { db } from "../lib/firebase";

import {
  calculateHousehold,
  money,
  toPaisa,
  todayBD,
  type Expense,
  type MealLog,
} from "../lib/householdFinance";
import {
  currentWeek, weekForDate, weekLabel, weeksForMonth,
  managerForWeek, fixedMealCharges, type WeeklyRate,
} from "../lib/weeklyMealRate";

type Household = {
  id: string;
  name: string;
  members: string[];
};

type Chat = {
  id: string;
  kind: string;
  status: string;
  label: string;
  members: string[];
};

const categories = [
  "Rent",
  "Electricity",
  "Gas",
  "Water",
  "Internet",
  "Groceries",
  "Meals",
  "Maintenance",
  "Other",
];

const field =
  "mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3";

const panel =
  "space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5";

export default function HouseholdPanel({
  uid,
}: {
  uid: string;
}) {
  const [groups, setGroups] =
    useState<Household[]>([]);

  const [chats, setChats] =
    useState<Chat[]>([]);

  const [selected, setSelected] = useState("");
  const [month, setMonth] =
    useState(todayBD().slice(0, 7));

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const [groupReady, setGroupReady] =
    useState(false);

  const [chatReady, setChatReady] =
    useState(false);

  const [groupError, setGroupError] =
    useState("");

  const [chatError, setChatError] =
    useState("");

  useEffect(() => {
    const q = query(
      collection(db, "households"),
      where("members", "array-contains", uid),
      limit(50)
    );

    return onSnapshot(
      q,
      (snapshot) => {
        setGroups(
          snapshot.docs.map((d) => ({
            ...d.data(),
            id: d.id,
          })) as Household[]
        );

        setGroupReady(true);
        setGroupError("");
      },
      () => {
        setGroupReady(true);
        setGroupError(
          "Unable to load households."
        );
      }
    );
  }, [uid]);

  useEffect(() => {
    const q = query(
      collection(db, "conversations"),
      where("members", "array-contains", uid),
      limit(100)
    );

    return onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map(
          (d) => ({
            ...d.data(),
            id: d.id,
          })
        ) as Chat[];

        setChats(
          items.filter(
            (c) =>
              c.kind === "roommate" &&
              c.status === "active"
          )
        );

        setChatReady(true);
        setChatError("");
      },
      () => {
        setChatReady(true);
        setChatError(
          "Unable to load roommate conversations."
        );
      }
    );
  }, [uid]);

  async function createHousehold(chat: Chat) {
    if (
      !window.confirm(
        "Create a shared household workspace with this roommate? Both members will be able to see household records."
      )
    ) return;

    setBusy(true);
    setMessage("");

    try {
      await setDoc(
        doc(db, "households", chat.id),
        {
          name: chat.label,
          members: chat.members,
          createdBy: uid,
          createdAt: serverTimestamp(),
        }
      );

      setSelected(chat.id);
      setMessage("Household created.");
    } catch {
      setMessage(
        "Unable to create household. It may already exist."
      );
    } finally {
      setBusy(false);
    }
  }

  const group =
    groups.find((g) => g.id === selected) ||
    groups[0];

  const availableChats = chats.filter(
    (c) => !groups.some(
      (g) => g.id === c.id
    )
  );

  return (
    <section
      id="household"
      className="space-y-6 border-t border-[var(--border)] pt-8"
    >
      <div className="flex items-center gap-3">
        <House size={30} />

        <div>
          <h2 className="text-3xl font-bold">
            My Household
          </h2>

          <p className="opacity-70">
            Make shared living simpler.
          </p>
        </div>
      </div>

      {message && (
        <p role="status">{message}</p>
      )}

      {!groupReady || !chatReady ? (
        <p>Loading households...</p>
      ) : groupError || chatError ? (
        <p role="alert">
          {groupError || chatError}
        </p>
      ) : (
        <>
          {availableChats.length > 0 && (
            <div className={panel}>
              <h3 className="font-bold">
                Create a household
              </h3>

              {availableChats.map((chat) => (
                <div
                  key={chat.id}
                  className="flex flex-wrap items-center justify-between gap-3"
                >
                  <span>{chat.label}</span>

                  <button
                    disabled={busy}
                    onClick={() =>
                      createHousehold(chat)
                    }
                    className="rounded-xl bg-[#32664A] px-4 py-2 text-white"
                  >
                    Create household
                  </button>
                </div>
              ))}
            </div>
          )}

          {!group ? (
            <div className={panel}>
              <p>
                No household yet. Connect with
                a roommate and accept a
                conversation to get started.
              </p>
            </div>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                <label>
                  Household

                  <select
                    className={field}
                    value={group.id}
                    onChange={(e) =>
                      setSelected(e.target.value)
                    }
                  >
                    {groups.map((g) => (
                      <option
                        key={g.id}
                        value={g.id}
                      >
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>

               
<div>
  <p className="mb-2 font-medium">
    Accounting month
  </p>

  <div className="grid grid-cols-2 gap-3">
    <label>
      Month

      <select
        className={field}
        value={month.slice(5, 7)}
        onChange={(e) =>
          setMonth(
            `${month.slice(0, 4)}-${e.target.value}`
          )
        }
      >
        {[
          "January",
          "February",
          "March",
          "April",
          "May",
          "June",
          "July",
          "August",
          "September",
          "October",
          "November",
          "December",
        ].map((name, index) => (
          <option
            key={name}
            value={String(index + 1).padStart(2, "0")}
          >
            {name}
          </option>
        ))}
      </select>
    </label>

    <label>
      Year

      <select
        className={field}
        value={month.slice(0, 4)}
        onChange={(e) =>
          setMonth(
            `${e.target.value}-${month.slice(5, 7)}`
          )
        }
      >
        {Array.from(
          { length: 16 },
          (_, index) => 2020 + index
        ).map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </select>
    </label>
  </div>
</div>

              </div>

              <HouseholdWorkspace
                key={`${group.id}_${month}`}
                group={group}
                uid={uid}
                month={month}
              />
            </>
          )}
        </>
      )}
    </section>
  );
}

function HouseholdWorkspace({
  group,
  uid,
  month,
}: {
  group: Household;
  uid: string;
  month: string;
}) {
  const [week, setWeek] = useState(() => currentWeek());
  const [rateState, setRateState] = useState<{
    week: number; rate: WeeklyRate | null; ready: boolean; error: string;
  } | null>(null);
  const [rates, setRates] = useState<WeeklyRate[]>([]);
  const [ratesReady, setRatesReady] = useState(false);
  const [ratesError, setRatesError] = useState("");
  const [rateInput, setRateInput] = useState("");
  const [rateBusy, setRateBusy] = useState(false);
  const [rateMessage, setRateMessage] = useState("");

  useEffect(() => {
    const timer = window.setInterval(() => setWeek(currentWeek()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const ref = doc(db, "households", group.id, "mealRates", String(week));
    return onSnapshot(ref, { includeMetadataChanges: true }, snapshot => {
      setRateState({
        week,
        rate: snapshot.exists() ? snapshot.data() as WeeklyRate : null,
        ready: !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites,
        error: "",
      });
    }, () => setRateState({ week, rate: null, ready: false, error: "Unable to load weekly rate." }));
  }, [group.id, week]);

  useEffect(() => {
    const [first, last] = weeksForMonth(month);
    const q = query(collection(db, "households", group.id, "mealRates"),
      where("week", ">=", first), where("week", "<=", last), limit(6));
    return onSnapshot(q, { includeMetadataChanges: true }, snapshot => {
      setRates(snapshot.docs.map(d => d.data() as WeeklyRate));
      setRatesReady(!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites);
      setRatesError("");
    }, () => {
      setRates([]);
      setRatesReady(false);
      setRatesError("Unable to load monthly meal rates.");
    });
  }, [group.id, month]);

const manager = managerForWeek(group.members, week);

const activeRateState =
  rateState && rateState.week === week
    ? rateState
    : null;

const currentRate =
  activeRateState?.rate ?? null;

const rateReady =
  activeRateState?.ready ?? false;

const rateError =
  activeRateState?.error ?? "";

  async function setWeeklyRate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setRateMessage("");
    if (!rateReady || currentRate || manager !== uid || rateBusy) return;
    const paisa = toPaisa(rateInput);
    if (!paisa || paisa > 1000000) {
      setRateMessage("Enter a rate between ৳0.01 and ৳10,000.00.");
      return;
    }
    if (currentWeek() !== week) {
      setWeek(currentWeek());
      setRateMessage("A new week has started. Check the new manager assignment.");
      return;
    }
    if (!window.confirm(`Lock ${money(paisa)} per meal for ${weekLabel(week)}? This cannot be changed or deleted.`)) return;
    setRateBusy(true);
    try {
      await setDoc(doc(db, "households", group.id, "mealRates", String(week)), {
        week, ratePaisa: paisa, setBy: uid, createdAt: serverTimestamp(),
      });
      setRateInput("");
      setRateMessage("Weekly meal rate locked.");
    } catch {
      setRateMessage("Rate could not be set. It may already be locked, or you may not be the current manager. Check your connection and refresh.");
    } finally {
      setRateBusy(false);
    }
  }

  const defaultDate =
    todayBD().startsWith(month)
      ? todayBD()
      : `${month}-01`;

  const [expenses, setExpenses] =
    useState<Expense[]>([]);

  const [meals, setMeals] =
    useState<MealLog[]>([]);

  const [expensesReady, setExpensesReady] =
    useState(false);

  const [mealsReady, setMealsReady] =
    useState(false);

  const [expenseError, setExpenseError] =
    useState("");

  const [mealError, setMealError] =
    useState("");

  const [title, setTitle] = useState("");
  const [category, setCategory] =
    useState("Rent");

  const [amount, setAmount] = useState("");
  const [date, setDate] =
    useState(defaultDate);

  const [status, setStatus] =
    useState<"paid" | "due">("paid");

  const [mealDate, setMealDate] =
    useState(defaultDate);

  const [mealCount, setMealCount] =
  useState("");

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const q = query(
      collection(
        db,
        "households",
        group.id,
        "expenses"
      ),
      where("month", "==", month),
      limit(200)
    );

    return onSnapshot(
      q,
      (snapshot) => {
        setExpenses(
          snapshot.docs.map((d) => ({
            ...d.data(),
            id: d.id,
          })) as Expense[]
        );

        setExpensesReady(true);
        setExpenseError("");
      },
      () => {
        setExpensesReady(true);
        setExpenseError(
          "Unable to load expenses."
        );
      }
    );
  }, [group.id, month]);

  useEffect(() => {
    const q = query(
      collection(
        db,
        "households",
        group.id,
        "mealLogs"
      ),
      where("month", "==", month),
      limit(200)
    );

    return onSnapshot(
      q,
      (snapshot) => {
        setMeals(
          snapshot.docs.map(
            (d) => d.data() as MealLog
          )
        );

        setMealsReady(true);
        setMealError("");
      },
      () => {
        setMealsReady(true);
        setMealError(
          "Unable to load meal records."
        );
      }
    );
  }, [group.id, month]);

  async function addExpense(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const paisa = toPaisa(amount);

    if (
      !paisa ||
      title.trim().length < 2 ||
      date.slice(0, 7) !== month
    ) {
      setMessage(
        "Enter a valid amount, title and date in the selected month."
      );
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      await addDoc(
        collection(
          db,
          "households",
          group.id,
          "expenses"
        ),
        {
          title: title.trim(),
          category,
          amountPaisa: paisa,
          date,
          month,
          recordedBy: uid,
          status,
          createdAt: serverTimestamp(),
        }
      );

      setTitle("");
      setAmount("");
      setMessage("Expense recorded.");
    } catch {
      setMessage("Unable to save expense.");
    } finally {
      setBusy(false);
    }
  }

  async function updateExpense(
    expense: Expense,
    nextStatus: "paid" | "void"
  ) {
    const confirmed = window.confirm(
      nextStatus === "paid"
        ? "Confirm you have paid this bill outside RentShare BD?"
        : "Void this expense record?"
    );

    if (!confirmed) return;

    setBusy(true);

    try {
      await updateDoc(
        doc(
          db,
          "households",
          group.id,
          "expenses",
          expense.id
        ),
        { status: nextStatus }
      );

      setMessage("Expense status updated.");
    } catch {
      setMessage("Unable to update expense.");
    } finally {
      setBusy(false);
    }
  }

  async function saveMeal(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const count = Number(mealCount);

    if (
      mealCount === "" ||
      !Number.isInteger(count) ||
      count < 0 ||
      count > 10 ||
      mealDate.slice(0, 7) !== month
    ) {
      setMessage(
        "Enter a valid date and meal count."
      );
      return;
    }

    setBusy(true);

    try {
      await setDoc(
        doc(
          db,
          "households",
          group.id,
          "mealLogs",
          `${mealDate}_${uid}`
        ),
        {
          uid,
          date: mealDate,
          month,
          count,
          updatedAt: serverTimestamp(),
        }
      );

      setMessage("Daily meal count saved.");
    } catch {
      setMessage("Unable to save meal count.");
    } finally {
      setBusy(false);
    }
  }

  const summary = calculateHousehold(
    group.members,
    expenses,
    meals
  );

  const ready =
    expensesReady && mealsReady &&
    !expenseError && !mealError;

  const incomplete =
    expenses.length >= 200 ||
    meals.length >= 200;

  const fixed = fixedMealCharges(group.members, meals, rates);
  const myMeal = fixed.rows.find(r => r.uid === uid);
  const difference = fixed.totalCharges - summary.mealCost;
  const settlementReady = ratesReady && !ratesError && fixed.unpriced === 0 && difference === 0;
  const sharedCost = summary.totalPaid - summary.mealCost;
  const settlementRows = summary.rows.map((row, index) => {
    const base = Math.floor(sharedCost / summary.rows.length);
    const shared = index === summary.rows.length - 1
      ? sharedCost - base * (summary.rows.length - 1) : base;
    const mealCharge = fixed.rows.find(r => r.uid === row.uid)?.charge ?? 0;
    const owed = shared + mealCharge;
    return { ...row, owed, balance: row.paid - owed, mealCharge };
  });

  return (
    <div className="space-y-6">

      {message && (
        <p
          role="status"
          className="rounded-xl border border-[var(--border)] p-3"
        >
          {message}
        </p>
      )}

      {!ready ? (
        <p>
          {expenseError ||
            mealError ||
            "Loading financial records..."}
        </p>
      ) : incomplete ? (
        <p role="alert">
          Record limit reached. Totals are
          unavailable until pagination is added.
        </p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3">

            <div className={panel}>
              <Wallet size={24} />

              <p className="text-sm opacity-70">
                Recorded paid expenses
              </p>

              <p className="text-2xl font-bold">
                {money(summary.totalPaid)}
              </p>
            </div>

            <div className={panel}>
              <Receipt size={24} />

              <p className="text-sm opacity-70">
                Outstanding bills
              </p>

              <p className="text-2xl font-bold">
                {money(summary.totalDue)}
              </p>
            </div>

            <div className={panel}>
              <Utensils size={24} />
              <p className="text-sm opacity-70">Current weekly meal rate</p>
              <p className="text-xs opacity-70">{weekLabel(week)} · Bangladesh time</p>
              <p className="text-2xl font-bold text-[var(--accent)]">
                {currentRate ? money(currentRate.ratePaisa) : rateReady ? "Not set" : "Loading..."}
              </p>
              <p className="text-sm">Meal manager: <strong>{manager === uid ? "You" : "Roommate"}</strong></p>
              {rateError ? <p role="alert">{rateError}</p> : currentRate ? (
                <p className="rounded-xl bg-[var(--background)] p-3 text-sm">{rateReady ? "Locked for this week. No member can edit or delete this rate." : "Waiting for server confirmation of the weekly rate."}</p>
              ) : rateReady && manager === uid ? (
                <form onSubmit={setWeeklyRate} className="space-y-3">
                  <label>Rate per meal (BDT)
                    <input type="number" min="0.01" max="10000" step="0.01" required
                      value={rateInput} onChange={e => setRateInput(e.target.value)} />
                  </label>
                  <button type="submit" disabled={rateBusy} className="primary-button">
                    {rateBusy ? "Locking..." : "Set and lock rate"}
                  </button>
                  <p className="text-xs opacity-70">You can set this rate only once. Check the amount before confirming.</p>
                </form>
              ) : rateReady ? <p className="text-sm">Waiting for the weekly meal manager to set the rate.</p> : null}
              {rateMessage && <p role="status" className="text-sm">{rateMessage}</p>}
            </div>
          </div>

          <div className={panel}>
            <h3 className="text-xl font-bold">Meal charges · {month}</h3>
            {!ratesReady ? <p>{ratesError || "Loading weekly rates..."}</p> : (
              <>
                <p>Total recorded meals: {summary.totalMeals}</p>
                <p>Paid meal expenses: {money(summary.mealCost)}</p>
                <p>Recorded fixed-rate charges: {money(fixed.totalCharges)}</p>
                <p>Your meals: {myMeal?.count ?? 0}</p>
                <p className="font-bold">Your priced meal charges: {money(myMeal?.charge ?? 0)}</p>
                {fixed.unpriced > 0 && <p role="alert">{fixed.unpriced} meal(s) have no locked weekly rate. These remain unpriced; the displayed charges are incomplete.</p>}
                {[...rates].sort((a,b) => a.week-b.week).map(rate => (
                  <p key={rate.week} className="text-sm">{weekLabel(rate.week)}: {money(rate.ratePaisa)} per meal · Locked</p>
                ))}
                <p className="text-xs opacity-70">Each meal uses the locked rate for its own date, including weeks spanning two months.</p>
              </>
            )}
          </div>
          <div className={panel}>
            <h3 className="text-xl font-bold">Monthly settlement</h3>
            {!ratesReady ? <p>{ratesError || "Loading weekly meal rates..."}</p> : fixed.unpriced > 0 ? (
              <p role="alert">Settlement unavailable: some meal counts have no locked weekly rate.</p>
            ) : (
              <>
                {difference !== 0 && (
                  <p role="alert" className="rounded-xl bg-[var(--background)] p-3">
                    Fixed meal charges {difference > 0 ? "exceed" : "are below"} recorded paid meal expenses by {money(Math.abs(difference))}.
                    Shares are provisional. Reconcile the difference before settling; the weekly rate stays locked.
                  </p>
                )}
                {settlementRows.map(row => (
                  <div key={row.uid} className="space-y-2 rounded-xl bg-[var(--background)] p-4">
                    <h4 className="font-bold">{row.uid === uid ? "You" : "Roommate"}</h4>
                    <p>Meals: {row.meals}</p>
                    <p>Meal charges: {money(row.mealCharge)}</p>
                    <p>Paid: {money(row.paid)}</p>
                    <p>{settlementReady ? "Share" : "Provisional share"}: {money(row.owed)}</p>
                    {settlementReady && <p className="font-bold text-[var(--accent)]">
                      {row.balance > 0 ? "Should receive " : row.balance < 0 ? "Should pay " : "Balance settled "}{money(Math.abs(row.balance))}
                    </p>}
                  </div>
                ))}
                <p className="text-xs opacity-70">No money has been transferred. Unpaid bills are shown separately.</p>
              </>
            )}
          </div>
        </>
      )}

      <form
        onSubmit={addExpense}
        className={panel}
      >
        <h3 className="text-xl font-bold">
          Record rent, bill or expense
        </h3>

        <div className="grid gap-4 md:grid-cols-2">

          <label>
            Expense name

            <input
              value={title}
              onChange={(e) =>
                setTitle(e.target.value)
              }
              placeholder="e.g. Monthly electricity bill"
              minLength={2}
              maxLength={100}
              required
            />
          </label>

          <label>
            Category

            <select
              className={field}
              value={category}
              onChange={(e) =>
                setCategory(e.target.value)
              }
            >
              {categories.map((item) => (
                <option key={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label>
            Amount (BDT)

            <input
              type="number"
              min="0.01"
              max="1000000"
              step="0.01"
              value={amount}
              onChange={(e) =>
                setAmount(e.target.value)
              }
              required
            />
          </label>

          <label>
            Expense date

            <input
              type="date"
              min={`${month}-01`}
              max={new Date(Date.UTC(Number(month.slice(0,4)), Number(month.slice(5,7)), 0)).toISOString().slice(0,10)}
              value={date}
              onChange={(e) =>
                setDate(e.target.value)
              }
              required
            />
          </label>

          <label>
            Payment status

            <select
              className={field}
              value={status}
              onChange={(e) =>
                setStatus(
                  e.target.value as
                    "paid" | "due"
                )
              }
            >
              <option value="paid">
                Paid by me
              </option>

              <option value="due">
                Unpaid bill
              </option>
            </select>
          </label>
        </div>

        <p className="text-xs opacity-70">
          Record actual household expenses only.
          This does not initiate a payment.
          Use Meals for meal-related grocery costs.
        </p>

        <button
          type="submit"
          className="primary-button"
          disabled={busy}
        >
          Save expense
        </button>
      </form>

      <div className={panel}>
        <h3 className="text-xl font-bold">
          Expense history
        </h3>

        {!expensesReady ? (
          <p>Loading...</p>
        ) : expenseError ? (
          <p>{expenseError}</p>
        ) : expenses.length === 0 ? (
          <p>No expenses recorded yet.</p>
        ) : (
          [...expenses]
            .sort((a, b) =>
              b.date.localeCompare(a.date)
            )
            .map((expense) => (
              <div
                key={expense.id}
                className="space-y-3 rounded-xl border border-[var(--border)] p-4"
              >
                <div className="flex flex-wrap justify-between gap-3">

                  <div>
                    <h4 className="font-bold break-all">
                      {expense.title}
                    </h4>

                    <p className="text-xs opacity-70">
                      {expense.category}
                      {" · "}
                      {expense.date}
                      {" · "}
                      {expense.recordedBy === uid
                        ? "You"
                        : "Roommate"}
                    </p>
                  </div>

                  <div>
                    <p className="font-bold">
                      {money(expense.amountPaisa)}
                    </p>

                    <p className="text-sm capitalize">
                      {expense.status}
                    </p>
                  </div>
                </div>

                {expense.recordedBy === uid &&
                  expense.status !== "void" && (
                    <div className="flex flex-wrap gap-3">

                      {expense.status === "due" && (
                        <button
                          disabled={busy}
                          className="rounded-lg bg-[#32664A] px-3 py-2 text-sm text-white"
                          onClick={() =>
                            updateExpense(
                              expense,
                              "paid"
                            )
                          }
                        >
                          Mark as paid
                        </button>
                      )}

                      <button
                        disabled={busy}
                        className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
                        onClick={() =>
                          updateExpense(
                            expense,
                            "void"
                          )
                        }
                      >
                        Void record
                      </button>
                    </div>
                  )}
              </div>
            ))
        )}
      </div>

      <form
        onSubmit={saveMeal}
        className={panel}
      >
        <h3 className="text-xl font-bold">
          Daily meal management
        </h3>

        <p className="rounded-xl bg-[var(--background)] p-3">
          This week&apos;s assigned meal manager:
          {" "}
          <strong>
            {manager === uid
              ? "You"
              : "Roommate"}
          </strong>
        </p>

        <div className="grid gap-4 md:grid-cols-2">

          <label>
            Meal date

            <input
              type="date"
              min={`${month}-01`}
              max={new Date(Date.UTC(Number(month.slice(0,4)), Number(month.slice(5,7)), 0)).toISOString().slice(0,10)}
              value={mealDate}
              onChange={(e) => {
                const value = e.target.value;

                setMealDate(value);

                const previous = meals.find(
                  (m) =>
                    m.uid === uid &&
                    m.date === value
                );

                setMealCount(
  previous ? String(previous.count) : ""
);
              }}
              required
            />
          </label>

          <label>
            Number of meals

            <input
              type="number"
              min={0}
              max={10}
              step={1}
              value={mealCount}
              onChange={(e) =>
                setMealCount(e.target.value)
              }
              required
            />
          </label>
        </div>

        <p className="text-sm opacity-70">
          Saving again for the same date updates
          your existing meal count.
        </p>

        <button
          className="primary-button"
          disabled={busy}
          type="submit"
        >
          Save daily meals
        </button>
      </form>

      <div className={panel}>
        <h3 className="text-xl font-bold">
          Meal history
        </h3>

        {!mealsReady ? (
          <p>Loading meals...</p>
        ) : mealError ? (
          <p>{mealError}</p>
        ) : meals.length === 0 ? (
          <p>No meal records yet.</p>
        ) : (
          [...meals]
            .sort((a, b) =>
              b.date.localeCompare(a.date)
            )
            .map((meal) => (
              <div
                key={`${meal.date}_${meal.uid}`}
                className="flex justify-between rounded-xl border border-[var(--border)] p-3"
              >
                <div>
                  <p className="font-medium">
                    {meal.uid === uid
                      ? "You"
                      : "Roommate"}
                  </p>

                  <p className="text-xs opacity-70">
                    {meal.date}
                  </p>
                </div>

                <div className="text-right">
                  <p>{meal.count} meals</p>
                  <p className="text-xs opacity-70">{!ratesReady ? "Loading rate..." : (() => {
                    const rate = rates.find(r => r.week === weekForDate(meal.date));
                    return rate ? money(meal.count * rate.ratePaisa) : "Rate not set";
                  })()}</p>
                </div>
              </div>
            ))
        )}
      </div>
    </div>
  );
}
