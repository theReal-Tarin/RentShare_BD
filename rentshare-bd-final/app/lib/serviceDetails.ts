
import type { ServiceType } from "./serviceCatalog";

// ========================================
// TYPES
// ========================================

export type ServiceDetailField = {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  required: boolean;
};

export type ServiceDetails =
  Record<string, number>;

// ========================================
// CATEGORY-SPECIFIC FIELDS
// ========================================

const DETAIL_FIELDS: Partial<
  Record<
    ServiceType,
    readonly ServiceDetailField[]
  >
> = {

  isp: [
    {
      key: "speedMbps",
      label: "Internet speed",
      unit: "Mbps",
      min: 1,
      max: 10000,
      required: true,
    },
    {
      key: "installationCharge",
      label: "Installation charge",
      unit: "BDT",
      min: 0,
      max: 100000,
      required: true,
    },
  ],

  lpg_supplier: [
    {
      key: "cylinderWeightKg",
      label: "Cylinder weight",
      unit: "kg",
      min: 1,
      max: 100,
      required: true,
    },
    {
      key: "deliveryCharge",
      label: "Delivery charge",
      unit: "BDT",
      min: 0,
      max: 10000,
      required: false,
    },
  ],

  cleaner: [
    {
      key: "durationMinutes",
      label: "Estimated visit duration",
      unit: "minutes",
      min: 15,
      max: 1440,
      required: false,
    },
  ],

  deep_cleaning: [
    {
      key: "durationMinutes",
      label: "Estimated job duration",
      unit: "minutes",
      min: 15,
      max: 1440,
      required: false,
    },
  ],

  laundry: [
    {
      key: "turnaroundHours",
      label: "Estimated turnaround time",
      unit: "hours",
      min: 1,
      max: 720,
      required: false,
    },
    {
      key: "collectionCharge",
      label: "Collection charge",
      unit: "BDT",
      min: 0,
      max: 10000,
      required: false,
    },
  ],

  cable_tv: [
    {
      key: "channelCount",
      label: "Number of channels",
      unit: "channels",
      min: 1,
      max: 2000,
      required: false,
    },
    {
      key: "installationCharge",
      label: "Installation charge",
      unit: "BDT",
      min: 0,
      max: 100000,
      required: false,
    },
  ],

  water_delivery: [
    {
      key: "containerLitres",
      label: "Container capacity",
      unit: "litres",
      min: 1,
      max: 1000,
      required: true,
    },
    {
      key: "deliveryCharge",
      label: "Delivery charge",
      unit: "BDT",
      min: 0,
      max: 10000,
      required: false,
    },
  ],

  ac_repair: [
    {
      key: "durationMinutes",
      label: "Estimated servicing duration",
      unit: "minutes",
      min: 15,
      max: 1440,
      required: false,
    },
  ],

  tiffin: [
    {
      key: "mealsPerDay",
      label: "Meals offered per day",
      unit: "meals",
      min: 1,
      max: 5,
      required: false,
    },
    {
      key: "deliveryCharge",
      label: "Delivery charge",
      unit: "BDT",
      min: 0,
      max: 10000,
      required: false,
    },
  ],

  house_shifting: [
    {
      key: "vehicleCapacityKg",
      label: "Vehicle load capacity",
      unit: "kg",
      min: 1,
      max: 50000,
      required: false,
    },
  ],

  transport: [
    {
      key: "vehicleCapacityKg",
      label: "Vehicle load capacity",
      unit: "kg",
      min: 1,
      max: 50000,
      required: false,
    },
  ],

};

// ========================================
// GET CATEGORY FIELDS
// ========================================

export function getServiceDetailFields(
  type: ServiceType
): readonly ServiceDetailField[] {
  return DETAIL_FIELDS[type] ?? [];
}

// ========================================
// VALIDATE NUMERIC VALUES
// ========================================

function validValue(
  value: unknown,
  field: ServiceDetailField
): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= field.min &&
    value <= field.max
  );
}

// ========================================
// STRICT SAVE VALIDATION
// ========================================

export function validateServiceDetails(
  type: ServiceType,
  value: unknown
): ServiceDetails {

  const fields =
    getServiceDetailFields(type);

  const input = value === undefined
    ? {}
    : value;

  if (
    typeof input !== "object" ||
    input === null ||
    Array.isArray(input)
  ) {
    throw new Error(
      "Invalid additional service information."
    );
  }

  const record =
    input as Record<string, unknown>;

  const allowedKeys =
    new Set(
      fields.map((field) => field.key)
    );

  for (const key of Object.keys(record)) {
    if (!allowedKeys.has(key)) {
      throw new Error(
        "Unexpected category-specific field."
      );
    }
  }

  const result: ServiceDetails = {};

  for (const field of fields) {

    const fieldValue = record[field.key];

    if (fieldValue === undefined) {

      if (field.required) {
        throw new Error(
          `${field.label} is required.`
        );
      }

      continue;
    }

    if (!validValue(fieldValue, field)) {
      throw new Error(
        `${field.label} must be between ${field.min} and ${field.max} ${field.unit}.`
      );
    }

    result[field.key] = fieldValue;
  }

  return result;
}

// ========================================
// SAFE READ FOR EXISTING LISTINGS
// ========================================

export function readServiceDetails(
  type: ServiceType,
  value: unknown
): ServiceDetails {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return {};
  }

  const record =
    value as Record<string, unknown>;

  const result: ServiceDetails = {};

  for (const field of getServiceDetailFields(type)) {

    const fieldValue = record[field.key];

    if (validValue(fieldValue, field)) {
      result[field.key] = fieldValue;
    }

  }

  return result;
}
