// Public response metadata only; never import a server credential module here.
const REV = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const REF = /^[A-Za-z0-9_-]{3,80}$/;
export const credentialFields = ["appKey", "appSecret", "username", "password"] as const;
export type MerchantSettings = {
  method: "bkash";
  canConfigure: boolean;
  checkoutEnabled: false;
  enabled: false;
  revision: string | null;
  merchantReference: string;
  status: "not_configured" | "pending_verification";
};
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Invalid settings response.");
  return value as Record<string, unknown>;
}
export function parseMerchantSettings(value: unknown): MerchantSettings {
  const d = object(value);
  if (d.method !== "bkash" || typeof d.canConfigure !== "boolean" || d.checkoutEnabled !== false || d.enabled !== false ||
      !((d.status === "not_configured" && d.revision === null && d.merchantReference === "") ||
        (d.status === "pending_verification" && typeof d.revision === "string" && REV.test(d.revision) &&
         typeof d.merchantReference === "string" && REF.test(d.merchantReference)))) throw Error("Invalid settings response.");
  // Explicit allowlist: do not retain unknown fields.
  return {method:"bkash",canConfigure:d.canConfigure,checkoutEnabled:false,enabled:false,
    revision:d.revision as string|null, merchantReference:d.merchantReference as string,
    status:d.status as MerchantSettings["status"]};
}
export function canSubmitMerchantSettings(data: MerchantSettings | null, protocol: string) {
  return data?.canConfigure === true && protocol === "https:";
}
export function merchantSettingsBody(data: MerchantSettings | null, protocol: string, form: FormData) {
  if (!data || !canSubmitMerchantSettings(data,protocol)) throw Error("Merchant onboarding is not available.");
  const merchantReference = form.get("merchantReference");
  if (typeof merchantReference !== "string" || !REF.test(merchantReference) || form.get("consent") !== "yes") throw Error("Enter a valid merchant reference and confirm consent.");
  const credentials: Record<string,string> = {};
  for (const field of credentialFields) {
    const value = form.get(field);
    if (typeof value !== "string" || !value.length || value.length > 512 || value.trim() !== value || /[\r\n\u0000]/.test(value)) throw Error("Invalid merchant API credentials.");
    credentials[field] = value;
  }
  return {action:"save",merchantReference,expectedRevision:data.revision,credentials,consent:true};
}
export function assertMerchantSaved(value: unknown) {
  const d = object(value);
  if (typeof d.revision !== "string" || !REV.test(d.revision) || d.status !== "pending_verification" || d.enabled !== false || d.checkoutEnabled !== false) throw Error("Save outcome could not be verified. Refresh before retrying.");
}
