
export const ACCOUNT_ROLES = [
  "tenant",
  "landlord",
  "service_provider",
] as const;

export type AccountRole =
  (typeof ACCOUNT_ROLES)[number];

export const ROLE_LABELS: Record<
  AccountRole,
  string
> = {
  tenant: "Tenant",
  landlord: "Landlord",
  service_provider: "Service Provider",
};

export function isAccountRole(
  value: unknown
): value is AccountRole {
  return (
    typeof value === "string" &&
    ACCOUNT_ROLES.some(
      (role) => role === value
    )
  );
}

export function canPublishServices(
  role: unknown
): boolean {
  return role === "service_provider";
}

export function canHireServices(
  role: unknown
): boolean {
  return (
    role === "tenant" ||
    role === "landlord"
  );
}

export function getRoleLabel(
  role: AccountRole
): string {
  return ROLE_LABELS[role];
}
