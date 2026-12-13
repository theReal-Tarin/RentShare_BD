export const PAYMENT_METHODS = [
  "bkash",
  "nagad",
  "dbbl",
] as const;

export type PaymentMethod =
  (typeof PAYMENT_METHODS)[number];

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  bkash: "bKash",
  nagad: "Nagad",
  dbbl: "DBBL",
};

export type PaymentPurpose = "rent" | "service";

export type PaymentMode = "sandbox" | "live";

export type PaymentStatus =
  | "pending"
  | "processing"
  | "paid"
  | "failed"
  | "cancelled"
  | "refunded";

export type LedgerEntry = {
  id: string;
  purpose: PaymentPurpose;
  method: PaymentMethod;
  mode: PaymentMode;
  status: PaymentStatus;
  direction: "incoming" | "outgoing";
  amountPaisa: number;
  currency: "BDT";
  description: string;
  createdAtMs: number;

  receipt?: {
    reference: string;
    paidAtMs: number;
  };
};

export function isPaymentMethod(
  value: unknown
): value is PaymentMethod {
  return PAYMENT_METHODS.some(
    (method) => method === value
  );
}

export function validPaymentAmount(
  value: unknown
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 100000000
  );
}

export function formatPaymentAmount(
  paisa: number
) {
  return new Intl.NumberFormat("en-BD", {
    style: "currency",
    currency: "BDT",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(paisa / 100);
}


export function isGatewayReference(
  value: unknown
): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value)
  );
}
