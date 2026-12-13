// No network, clock reads or writes. Used by both the staff route and the
// isolated operator. A timeout alone cannot prove that no funds moved.
export function recoveryDecision(a: Record<string, unknown>, now: number) {
  const {createdAtMs: created, updatedAtMs: updated} = a;
  if (typeof created !== "number" || typeof updated !== "number" ||
      !Number.isSafeInteger(created) || !Number.isSafeInteger(updated) ||
      created <= 0 || created > updated || updated > now || a.settled ||
      a.entryId || a.providerTransactionId != null) return "hold";
  if (a.lastCheckMs != null && (typeof a.lastCheckMs !== "number" ||
      !Number.isSafeInteger(a.lastCheckMs) || a.lastCheckMs < created ||
      a.lastCheckMs > updated)) return "hold";
  if (now - updated < 300000) return "wait";
  if (a.dispatch === "ready") {
    return a.state === "reserved" && a.providerPaymentId === null &&
      a.providerTransactionId === null && !a.reconcileRequested && a.lastCheckMs == null
      ? "expire" : "hold";
  }
  if ((a.dispatch === "claimed" && a.state === "reserved") ||
      (a.dispatch === "finished" && ["redirect_ready", "uncertain"].includes(String(a.state)))) {
    return a.reconcileRequested && a.state === "uncertain" ? "queued" : "reconcile";
  }
  return "hold";
}
