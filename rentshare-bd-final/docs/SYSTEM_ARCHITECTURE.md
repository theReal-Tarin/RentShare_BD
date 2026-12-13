# System architecture

RentShare BD is a single Next.js application. The React interface and route handlers ship together. The browser uses Firebase Authentication and the Firestore client SDK. Sensitive operations pass through authenticated server endpoints that use the Firebase Admin SDK.

```text
Browser
  ├── React views and dashboard state
  ├── Firebase Auth ────────────── verified identity and ID token
  ├── Firestore client ─────────── Firestore rules ── permitted records
  └── Next.js /api + ID token
        ├── Session, restrictions, role and participant checks
        ├── Rental, service, moderation and invoice handlers
        ├── Firestore transactions ────────────────── protected records
        └── Payment worker ── provider gate CLOSED

Isolated operator tools ── signed input checks, comparisons and recovery
```

## Source map

All application paths below are relative to `rentshare-bd/app/`. The sibling `audit/` and `local/` directories have their own dependency boundaries.

| Layer | Main files | Responsibility |
| --- | --- | --- |
| Entry and session | `page.tsx`, `components/UserDashboard.tsx`, `lib/firebase.ts` | Sign-in, theme, verification and profile completion |
| Navigation | `components/DashboardShell.tsx` | Role-specific views, alerts, mobile menu and switching into a conversation |
| Housing | `components/PropertyMarketplace.tsx`, `components/RentalAgreements.tsx`, `api/rental-agreements/route.ts` | Listings, requests, accepted terms and occupancy |
| Shared living | `lib/roommateMatching.ts`, `lib/chat.ts`, `lib/householdFinance.ts`, `lib/weeklyMealRate.ts` | Match ranking, membership, expense sharing and meals |
| Services | `lib/serviceCatalog.ts`, `components/HomeServices.tsx`, `components/ServiceArrangements.tsx` | Catalog, publishing, requesting, hiring and ending work |
| Server access | `lib/firebaseAdmin.ts`, `lib/secureRequest.ts`, `lib/financeAccess.ts` | Admin SDK initialization, input constraints, session checks and participant authorization |
| Invoicing | `api/production-payment-invoices/route.ts`, `lib/productionInvoicePolicy.ts`, `lib/historicalBilling.ts` | Eligible source terms, charge identity, consent, versions and historical evidence |
| Finance | `components/FinancePanels.tsx`, `api/production-finance/route.ts`, `api/payment-ledger/route.ts` | Participant status, cases, recovery, verified records and receipts |
| Merchant boundary | `lib/productionPaymentVault.ts`, `lib/merchantControl.ts`, `lib/paymentWorker.ts`, `lib/providerGate.ts` | Credential encryption, recipient revision, restrictions and unconditional provider refusal |

## How data moves

1. **Sign-in.** A verified email and an application profile identify a public role. Administrative access requires a separate server-side UID allowlist. Menu visibility is a convenience. Firestore rules and server handlers enforce access independently.
2. **Housing.** A tenant sends a request against an available listing. After the owner accepts, a separate tenancy proposal needs tenant confirmation. A transaction creates occupancy, snapshots billing terms and removes availability. A mutually approved end releases occupancy and preserves history.
3. **Services.** The service catalog determines pricing, work mode and review requirements. The service API checks the publisher and allowed publication state. The hiring API checks both sides and the arrangement state. Completed jobs and recurring terms have distinct billing periods. Official utility directory entries have no private hire flow.
4. **Billing.** A recipient requests an eligible charge for a source and period. The server rechecks current authority and terms on mutation. An invoice identifier binds purpose, source and period. Version checks reject stale decisions. Historical issuance also requires signed intake and a current, independent review. A financial hold prevents conflicting actions.
5. **Collection.** Financial amounts are stored in integer paisa. The internal model binds an attempt to one payer, invoice, recipient and merchant revision. Evidence-backed posting and paired records are separate from a confirmed charge. The worker cannot contact a payment provider. There is no pooled platform merchant or local success button.

## Storage and operations

[Firestore rules](audit/firestore.rules) constrain direct client access. Server-managed finance and agreement collections deny direct client access. The server must validate each privileged request because Admin SDK operations do not use those client rules. The [schema](DATABASE_SCHEMA.md) describes collection relationships and the [index file](firestore.indexes.json) lists proposed composite definitions separately from the emulator configuration.

`audit/operator.mjs` and its supporting modules handle controlled local evidence intake, reconciliation, recovery and acknowledgement. Their inputs include independently signed records and coverage information. They run outside the web request path. The local recovery exercises use disposable data. No scheduler, production message destination, real statement source or managed backup service is provisioned here.

## Execution boundaries

| Environment | Firebase binding | Payment state |
| --- | --- | --- |
| University launcher | Temporary application copy with an explicit loopback origin and fixed Auth and Firestore emulator hosts under `demo-rentshare-campus` | Invoice review enabled locally. External execution, credential entry and historical issuance closed. |
| Application source | Production initialization checks project consistency and refuses emulator hosts in production. It requires separately supplied Firebase configuration. | Provider gate always refuses execution. Merchant secrets require a server-only encrypted vault. |
| Acceptance tools | Separate isolated fixtures for testing, never mounted by the launcher | Prior tests use synthetic inputs to evaluate invariants. They supply no provider evidence. |

The launcher copies the application sources and dependencies into a private temporary directory, replaces only the Firebase connection bindings in that copy and retains the server restriction check. It starts local emulators with the supplied rules, then serves the temporary build on `127.0.0.1`. It never creates a cloud project. Normal shutdown removes the temporary workspace. No generated build is part of the submission.
