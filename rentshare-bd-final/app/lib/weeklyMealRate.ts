import type { MealLog } from "./householdFinance";

const WEEK = 604800000;
const MONDAY_EPOCH = Date.UTC(1970, 0, 5);
const DHAKA_OFFSET = 21600000;

export type WeeklyRate = {
  week: number;
  ratePaisa: number;
  setBy: string;
};

export function currentWeek(now = Date.now()) {
  return Math.floor((now + DHAKA_OFFSET - MONDAY_EPOCH) / WEEK);
}

export function weekForDate(date: string) {
  return Math.floor((Date.parse(date + "T00:00:00Z") - MONDAY_EPOCH) / WEEK);
}

export function weekLabel(week: number) {
  const start = MONDAY_EPOCH + week * WEEK;
  const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return `${fmt(start)} to ${fmt(start + 6 * 86400000)}`;
}

export function weeksForMonth(month: string): [number, number] {
  const [year, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
  return [weekForDate(`${month}-01`), weekForDate(last)];
}

export function managerForWeek(members: string[], week: number) {
  const ids = [...members].sort();
  return ids.length ? ids[((week % ids.length) + ids.length) % ids.length] : "";
}

export function fixedMealCharges(members: string[], meals: MealLog[], rates: WeeklyRate[]) {
  const byWeek = new Map(rates.map(r => [r.week, r.ratePaisa]));
  const rows = [...members].sort().map(uid => {
    let count = 0, charge = 0, unpriced = 0;
    for (const meal of meals.filter(m => m.uid === uid)) {
      count += meal.count;
      const rate = byWeek.get(weekForDate(meal.date));
      if (rate === undefined) unpriced += meal.count;
      else charge += meal.count * rate;
    }
    return { uid, count, charge, unpriced };
  });
  return {
    rows,
    totalCharges: rows.reduce((n, r) => n + r.charge, 0),
    unpriced: rows.reduce((n, r) => n + r.unpriced, 0),
  };
}
