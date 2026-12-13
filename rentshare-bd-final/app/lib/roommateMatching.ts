
export type RoommateProfile = {
  uid: string;
  nickname: string;
  district: string;
  area: string;
  minBudget: number;
  maxBudget: number;
  lifestyle: "Quiet" | "Social" | "Flexible";
  cleanliness: number;
  sleep: "Early" | "Late" | "Flexible";
  smoking: "Non-smoker" | "Smoker";
  active: boolean;
};

export const defaultWeights = {
  budget: 25,
  location: 20,
  lifestyle: 20,
  cleanliness: 15,
  sleep: 10,
  smoking: 10,
};

export type Weights = typeof defaultWeights;

export function calculateMatch(
  me: RoommateProfile,
  other: RoommateProfile,
  weights: Weights = defaultWeights
) {
  if (me.uid === other.uid || !other.active) {
    return null;
  }

  if (me.district !== other.district) {
    return null;
  }

  if (
    me.maxBudget < other.minBudget ||
    other.maxBudget < me.minBudget
  ) {
    return null;
  }

  const myMidpoint =
    (me.minBudget + me.maxBudget) / 2;

  const otherMidpoint =
    (other.minBudget + other.maxBudget) / 2;

  const budget =
    100 *
    Math.min(myMidpoint || 1, otherMidpoint || 1) /
    Math.max(myMidpoint || 1, otherMidpoint || 1);

  const location =
    me.area.trim().toLowerCase() ===
    other.area.trim().toLowerCase()
      ? 100
      : 60;

  const lifestyle =
    me.lifestyle === other.lifestyle
      ? 100
      : me.lifestyle === "Flexible" ||
        other.lifestyle === "Flexible"
      ? 80
      : 40;

  const cleanliness =
    100 - Math.abs(
      me.cleanliness - other.cleanliness
    ) * 25;

  const sleep =
    me.sleep === other.sleep
      ? 100
      : me.sleep === "Flexible" ||
        other.sleep === "Flexible"
      ? 80
      : 40;

  const smoking =
    me.smoking === other.smoking ? 100 : 0;

  const factors = {
    budget,
    location,
    lifestyle,
    cleanliness,
    sleep,
    smoking,
  };

  const keys = Object.keys(weights) as
    (keyof Weights)[];

  const totalWeight = keys.reduce(
    (sum, key) => sum + weights[key],
    0
  );

  const score = totalWeight > 0
    ? Math.round(
        keys.reduce(
          (sum, key) =>
            sum + factors[key] * weights[key],
          0
        ) / totalWeight
      )
    : 0;

  return {
    score: Math.max(0, Math.min(100, score)),
    factors,
  };
}
