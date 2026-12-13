
export type Expense = {
  id: string;
  title: string;
  category: string;
  amountPaisa: number;
  date: string;
  month: string;
  recordedBy: string;
  status: "due" | "paid" | "void";
};

export type MealLog = {
  uid: string;
  date: string;
  month: string;
  count: number;
};

export function money(paisa: number) {
  return "৳" + (paisa / 100).toLocaleString("en-BD", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function toPaisa(value: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) {
    return 0;
  }

  const [whole, fraction = ""] = value.split(".");

  const result =
    Number(whole) * 100 +
    Number(fraction.padEnd(2, "0"));

  return Number.isSafeInteger(result) &&
    result > 0 &&
    result <= 100000000
    ? result
    : 0;
}

export function todayBD() {
  return new Date().toLocaleDateString("sv-SE", {
    timeZone: "Asia/Dhaka",
  });
}

export function calculateHousehold(
  members: string[],
  expenses: Expense[],
  meals: MealLog[]
) {
  const ids = [...members].sort();

  const rows = ids.map((uid) => ({
    uid,
    meals: meals
      .filter((m) => m.uid === uid)
      .reduce((sum, m) => sum + m.count, 0),
    paid: expenses
      .filter(
        (e) =>
          e.recordedBy === uid &&
          e.status === "paid"
      )
      .reduce(
        (sum, e) => sum + e.amountPaisa,
        0
      ),
    owed: 0,
    balance: 0,
  }));

  const paidExpenses = expenses.filter(
    (e) => e.status === "paid"
  );

  const totalPaid = paidExpenses.reduce(
    (sum, e) => sum + e.amountPaisa,
    0
  );

  const totalDue = expenses
    .filter((e) => e.status === "due")
    .reduce(
      (sum, e) => sum + e.amountPaisa,
      0
    );

  const mealCost = paidExpenses
    .filter((e) => e.category === "Meals")
    .reduce(
      (sum, e) => sum + e.amountPaisa,
      0
    );

  const sharedCost = totalPaid - mealCost;

  const totalMeals = rows.reduce(
    (sum, row) => sum + row.meals,
    0
  );

  let assignedShared = 0;
  let assignedMeals = 0;

  rows.forEach((row, index) => {
    const last = index === rows.length - 1;

    const sharedShare = last
      ? sharedCost - assignedShared
      : Math.floor(
          sharedCost / rows.length
        );

    const mealShare = totalMeals > 0
      ? last
        ? mealCost - assignedMeals
        : Math.floor(
            mealCost * row.meals / totalMeals
          )
      : 0;

    assignedShared += sharedShare;
    assignedMeals += mealShare;

    row.owed = sharedShare + mealShare;
    row.balance = row.paid - row.owed;
  });

  return {
    rows,
    totalPaid,
    totalDue,
    totalMeals,
    mealCost,
    mealRate:
      totalMeals > 0
        ? mealCost / totalMeals
        : 0,
    unallocatedMealCost:
      totalMeals === 0 ? mealCost : 0,
  };
}

export function weeklyMealManager(
  members: string[],
  date: string
) {
  const ids = [...members].sort();

  if (!ids.length) return "";

  const epoch = Date.UTC(1970, 0, 5);

  const week = Math.floor(
    (Date.parse(date + "T00:00:00Z") - epoch) /
      (7 * 24 * 60 * 60 * 1000)
  );

  return ids[
    ((week % ids.length) + ids.length) %
      ids.length
  ];
}
