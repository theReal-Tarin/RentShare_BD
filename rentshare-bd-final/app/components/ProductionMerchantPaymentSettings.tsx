"use client";

import { useRef, useState, type FormEvent } from "react";
import { MerchantControls } from "./FinancePanels";
import { CreditCard, LockKeyhole, RefreshCw } from "lucide-react";
import { auth } from "../lib/firebase";
import { assertMerchantSaved, canSubmitMerchantSettings, credentialFields, merchantSettingsBody, parseMerchantSettings, type MerchantSettings } from "../lib/productionMerchantSettingsClient";

const endpoint = "/api/production-payment-settings";
const labels = {appKey:"API app key",appSecret:"API app secret",username:"API username",password:"API password"};
const fieldClass = "w-full rounded-xl border border-[var(--border)] bg-transparent p-3 text-sm";
const buttonClass = "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-4 py-3 text-sm font-semibold disabled:opacity-50";

async function requestSettings(uid: string, body?: string): Promise<unknown> {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) throw Error("Please sign in again.");
  const token = await user.getIdToken();
  if (auth.currentUser !== user) throw Error("Session changed. Sign in again.");
  const response = await fetch(endpoint, {
    method:body === undefined ? "GET" : "POST",
    headers:{Authorization:`Bearer ${token}`, ...(body === undefined ? {} : {"Content-Type":"application/json"})},
    body, cache:"no-store", redirect:"error", credentials:"same-origin",
  });
  if (auth.currentUser !== user) throw Error("Session changed. Sign in again.");
  // Do not echo unknown server messages or HTML error pages into the UI.
  if (!response.ok) {
    const messages: Record<number,string> = {401:"Please sign in again.",403:"Merchant access or recent sign-in required.",409:"Configuration changed or requires review. Refresh before retrying.",429:"Wait one minute, then refresh before retrying.",503:"Merchant onboarding is not available."};
    throw Error(messages[response.status] ?? "Unable to complete request. Refresh before retrying.");
  }
  if (!response.headers.get("content-type")?.includes("application/json")) throw Error("Unexpected server response. Refresh before retrying.");
  const result: unknown = await response.json().catch(() => { throw Error("Unexpected server response. Refresh before retrying."); });
  if (auth.currentUser !== user) throw Error("Session changed. Sign in again.");
  return result;
}

export default function ProductionMerchantPaymentSettings({uid}:{uid:string}) {
  const [data,setData] = useState<MerchantSettings|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [open,setOpen] = useState(false);
  const running = useRef(false);
  const protocol = typeof window === "undefined" ? "" : window.location.protocol;
  const eligible = canSubmitMerchantSettings(data,protocol);

  async function refresh() {
    if (running.current) return;
    running.current=true; setBusy(true); setOpen(false); setData(null); setError(""); setNotice("");
    try { setData(parseMerchantSettings(await requestSettings(uid))); }
    catch (err) { setError(err instanceof Error ? err.message : "Unable to load settings."); }
    finally { running.current=false; setBusy(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current || !eligible || !open) return;
    const form=event.currentTarget;
    let body: string;
    try { body=JSON.stringify(merchantSettingsBody(data,protocol,new FormData(form))); }
    catch (err) { form.reset(); setOpen(false); setError(err instanceof Error ? err.message : "Invalid configuration."); return; }
    // Secrets are not React state, browser storage, or query parameters.
    form.reset(); setOpen(false); setData(null); setError(""); setNotice("");
    running.current=true; setBusy(true);
    try {
      assertMerchantSaved(await requestSettings(uid,body));
      setNotice("Configuration saved. Merchant verification is required; checkout remains disabled.");
      setData(parseMerchantSettings(await requestSettings(uid)));
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to confirm the save. Refresh before retrying."); }
    finally { body=""; running.current=false; setBusy(false); }
  }
  return (
    <section data-finance-panel="" className="rs-feature-card space-y-4" aria-label="Merchant payment settings">
      <div className="flex items-start gap-3">
        <div className="rs-feature-icon"><CreditCard size={24}/></div>
        <div><h3 className="text-lg font-bold">Merchant payment settings</h3>
          <p className="mt-1 text-sm opacity-70">Connect your own approved merchant account for rent or service payments.</p></div>
      </div>
      <div className="rounded-xl border border-[var(--border)] p-4 space-y-2">
        <div className="flex items-center justify-between gap-2"><h4 className="font-semibold">bKash merchant account</h4><span className="text-xs">Checkout disabled</span></div>
        <p className="text-sm">{data ? (data.status === "pending_verification" ? "Saved — verification pending" : "Not configured") : "Configuration status not loaded"}</p>
        {data?.merchantReference && <p className="break-all text-xs opacity-70">Merchant reference: {data.merchantReference}</p>}
        <p className="text-xs opacity-70">Nagad and DBBL are not available for production payments yet.</p>
      </div>
      <button type="button" className={buttonClass} onClick={()=>void refresh()} disabled={busy}><RefreshCw size={16}/>{busy?"Working...":"Refresh merchant status"}</button>
      {data?.revision && <MerchantControls key={data.revision} uid={uid} merchantUid={uid} revision={data.revision}/>}
      {data && !eligible && <p className="flex items-start gap-2 rounded-xl border border-[var(--border)] p-3 text-sm"><LockKeyhole size={18} className="shrink-0"/>Merchant onboarding is currently unavailable. Do not enter or share real API credentials until secure onboarding opens.</p>}

      {!eligible && (
        <div className="rounded-xl border border-[var(--border)] p-4 space-y-4">
          <h4 className="font-semibold">Available payment methods</h4>

          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--border)] p-3">
              <strong>bKash</strong>
              <p className="text-xs opacity-70">Authorization pending</p>
            </div>
            <div className="rounded-xl border border-[var(--border)] p-3">
              <strong>Nagad</strong>
              <p className="text-xs opacity-70">Coming soon</p>
            </div>
            <div className="rounded-xl border border-[var(--border)] p-3">
              <strong>DBBL</strong>
              <p className="text-xs opacity-70">Coming soon</p>
            </div>
          </div>

          <h4 className="font-semibold">bKash merchant configuration</h4>

          <label className="block space-y-1 text-sm">
            <span>Merchant reference</span>
            <input className={fieldClass}
              placeholder="Merchant reference"
              disabled />
          </label>

          {credentialFields.map(field => (
            <label key={field} className="block space-y-1 text-sm">
              <span>{labels[field]}</span>
              <input className={fieldClass}
                type="password"
                placeholder={labels[field]}
                disabled />
            </label>
          ))}

          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" disabled />
            <span>I am authorized to use this merchant account.</span>
          </label>

          <button type="button" className={buttonClass} disabled>
            <LockKeyhole size={16}/>
            Save for verification
          </button>

          <p className="text-xs opacity-70">
            Configuration is locked until official provider authorization.
            Do not enter real credentials.
          </p>
        </div>
      )}
      {eligible && !open && <button type="button" className={buttonClass} disabled={busy} onClick={()=>{setError("");setNotice("");setOpen(true);}}>{data?.revision?"Update merchant configuration":"Configure merchant account"}</button>}
      {eligible && open && <form method="post" autoComplete="off" className="space-y-3" onSubmit={save}>
        <p className="text-sm">Use only API credentials issued for your own authorized business merchant integration. Updating configuration disables checkout until re-verification.</p>
        <label className="block space-y-1 text-sm"><span>Merchant reference</span><input className={fieldClass} name="merchantReference" defaultValue={data?.merchantReference} required minLength={3} maxLength={80} pattern={String.raw`[A-Za-z0-9_\-]{3,80}`} autoComplete="off"/></label>
        {credentialFields.map(field=><label key={field} className="block space-y-1 text-sm"><span>{labels[field]}</span><input className={fieldClass} name={field} type="password" required maxLength={512} autoComplete="new-password" spellCheck={false} autoCapitalize="none"/></label>)}
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="consent" value="yes" required/><span>I am authorized to use this merchant account and understand that saving does not enable payments.</span></label>
        <div className="flex flex-wrap gap-2"><button type="submit" className={buttonClass} disabled={busy}>Save for verification</button><button type="button" className={buttonClass} onClick={()=>setOpen(false)}>Cancel</button></div>
      </form>}
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <p className="text-xs opacity-70">Payments will become available only after independent merchant verification and official gateway integration.</p>
    </section>
  );
}
