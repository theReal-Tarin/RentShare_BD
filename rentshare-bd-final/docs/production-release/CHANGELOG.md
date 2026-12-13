# RC2.1 direct source changes

## 13 December 2026 · Local acceptance continuation

All 142 Work inputs matched before edits. The private checkpoint retains them. The revised source contains 146 reviewed files. The previous installer and earlier release archives remain unchanged.

- Revalidated account access, checkout ownership, contract terms, refund chronology and replay behavior. Corrected repeat recovery after a later unknown observation.
- Bound historical review to archived bytes. Added independent coverage controls, protected inboxes, resumable sweeps, signed alert delivery and encrypted receipt recovery.
- Added a fresh-process datastore restore drill, pinned emulator and test tool inputs, and expanded browser and transaction checks. Fixed contrast, reduced-motion navigation, keyboard focus and unsolicited popup initialization.
- Updated the sibling verifier to detect unreviewed inputs, withhold tools after audit failure, and include datastore recovery. The separate acceptance lock and binaries remain outside the app and audit packages.

| Scope | Path |
| --- | --- |
| Updated | `audit/browser-acceptance.mjs` |
| Added | `audit/datastore-drill.mjs` |
| Added | `audit/operations-cycle.mjs` |
| Updated | `audit/operations.test.mjs` |
| Added | `audit/operator-files.mjs` |
| Updated | `audit/operator.mjs` |
| Updated | `audit/recovery-drill.mjs` |
| Updated | `audit/recovery.mjs` |
| Updated | `audit/roles-browser.mjs` |
| Updated | `audit/run-financial-tests.mjs` |
| Updated | `audit/signed-operations.mjs` |
| Added | `audit/test-integrity.mjs` |
| Updated | `rentshare-bd/app/components/DashboardShell.tsx` |
| Updated | `rentshare-bd/app/components/HomeServices.tsx` |
| Updated | `rentshare-bd/app/components/ServiceArrangements.tsx` |
| Updated | `rentshare-bd/app/layout.tsx` |
| Updated | `rentshare-bd/app/lib/financialRecords.ts` |
| Updated | `rentshare-bd/app/lib/firebase.ts` |
| Updated | `rentshare-bd/app/lib/paymentWorker.ts` |
| Updated | `rentshare-bd/app/lib/recoveryPolicy.ts` |
| Updated | `rentshare-bd/app/page.tsx` |
| Updated | `rentshare-bd/docs/production-release/CHANGELOG.md` |
| Updated | `rentshare-bd/docs/production-release/DEPLOYMENT_GUIDE.md` |
| Updated | `rentshare-bd/docs/production-release/IMPLEMENTATION_REPORT.md` |
| Updated | `rentshare-bd/docs/production-release/KNOWN_BLOCKERS.md` |
| Updated | `rentshare-bd/docs/production-release/MILESTONE_STATUS.md` |
| Updated | `rentshare-bd/docs/production-release/PROVIDER_REQUIREMENTS.md` |
| Updated | `rentshare-bd/docs/production-release/SECURITY_AUDIT.md` |
| Updated | `rentshare-bd/docs/production-release/TEST_RESULTS.md` |
| Updated | `rentshare-bd/tests/payment-release.test.cjs` |

## Earlier direct-source revision

12 December 2026 · Changes since the 137-file RC2.1 checkpoint

The working export now covers 142 inputs. Five paths were added, 26 modified and none removed. The sibling verification directory contains the updated `verify.py` and new `current-source.json`. The original manifest and installer still describe the historical overlay. Always use `--source` for the current working tree.

- Repaired default production CSS compilation, verified both production outputs and removed the remaining lint warnings.
- Added signed historical intake, independent statement comparison, a shared recovery policy, a bounded demo sweeper, private local alerts and an encrypted restoration exercise.
- Expanded role, service, tenancy, accessibility, retry and authorization tests. The rules were not loosened.
- Quarantined the affected browser toolchain. No forced dependency upgrade, deployment or provider operation occurred.

| Change | Path |
| --- | --- |
| Modified | `audit/browser-acceptance.mjs` |
| Modified | `audit/operations.test.mjs` |
| New | `audit/operator.mjs` |
| Modified | `audit/payment-rules.test.mjs` |
| New | `audit/recovery-drill.mjs` |
| New | `audit/recovery.mjs` |
| Modified | `audit/roles-browser.mjs` |
| New | `audit/signed-operations.mjs` |
| Modified | `rentshare-bd/app/api/production-finance/route.ts` |
| Modified | `rentshare-bd/app/components/ProfilePhoto.tsx` |
| Modified | `rentshare-bd/app/components/PropertyPhotos.tsx` |
| Modified | `rentshare-bd/app/components/ServiceArrangements.tsx` |
| Modified | `rentshare-bd/app/globals.css` |
| Modified | `rentshare-bd/app/layout.tsx` |
| Modified | `rentshare-bd/app/lib/historicalBilling.ts` |
| Modified | `rentshare-bd/app/lib/paymentWorker.ts` |
| New | `rentshare-bd/app/lib/recoveryPolicy.ts` |
| Modified | `rentshare-bd/docs/production-release/CHANGELOG.md` |
| Modified | `rentshare-bd/docs/production-release/DEPLOYMENT_GUIDE.md` |
| Modified | `rentshare-bd/docs/production-release/IMPLEMENTATION_REPORT.md` |
| Modified | `rentshare-bd/docs/production-release/KNOWN_BLOCKERS.md` |
| Modified | `rentshare-bd/docs/production-release/MILESTONE_STATUS.md` |
| Modified | `rentshare-bd/docs/production-release/PROVIDER_REQUIREMENTS.md` |
| Modified | `rentshare-bd/docs/production-release/SECURITY_AUDIT.md` |
| Modified | `rentshare-bd/docs/production-release/TEST_RESULTS.md` |
| Modified | `rentshare-bd/next.config.ts` |
| Modified | `rentshare-bd/package-lock.json` |
| Modified | `rentshare-bd/package.json` |
| Modified | `rentshare-bd/tests/check-built-routes.mjs` |
| Modified | `rentshare-bd/tests/finance-render.test.cjs` |
| Modified | `rentshare-bd/tests/payment-release.test.cjs` |

## Earlier RC2.1 overlay history

12 December 2026 · Private update against the exact RC2 source export

The historical overlay changed 23 project files, including all eight release documents. Three new audit files bring the validated source set to 137. No owner files were removed. The installer and verifier are package utilities outside the application tree.

- Financial replay checks reject invalid references, unsafe reservation ages and mismatched proof reuse. Tests cover competing claims, retries and atomic outcomes.
- Browser coverage now includes registration and normal dashboard workflows. The production app has one dashboard main landmark, larger theme controls and a consistent dark variant.
- React and React DOM move together to 19.3.1. Added a registry checker, operational reconciliation tests, closed configuration checks, additional rule cases and lock-warning telemetry.
- Provider access stays disabled. Previous results are historical. The new acceptance limits are in TEST_RESULTS.md.

| Change | Path |
| --- | --- |
| Modified | `audit/browser-acceptance.mjs` |
| New | `audit/dependency-audit.mjs` |
| New | `audit/operations.mjs` |
| New | `audit/operations.test.mjs` |
| Modified | `audit/payment-rules.test.mjs` |
| Modified | `audit/release-check.mjs` |
| Modified | `audit/roles-browser.mjs` |
| Modified | `audit/run-financial-tests.mjs` |
| Modified | `rentshare-bd/app/components/DashboardShell.tsx` |
| Modified | `rentshare-bd/app/globals.css` |
| Modified | `rentshare-bd/app/lib/paymentWorker.ts` |
| Modified | `rentshare-bd/app/page.tsx` |
| Modified | `rentshare-bd/docs/production-release/CHANGELOG.md` |
| Modified | `rentshare-bd/docs/production-release/DEPLOYMENT_GUIDE.md` |
| Modified | `rentshare-bd/docs/production-release/IMPLEMENTATION_REPORT.md` |
| Modified | `rentshare-bd/docs/production-release/KNOWN_BLOCKERS.md` |
| Modified | `rentshare-bd/docs/production-release/MILESTONE_STATUS.md` |
| Modified | `rentshare-bd/docs/production-release/PROVIDER_REQUIREMENTS.md` |
| Modified | `rentshare-bd/docs/production-release/SECURITY_AUDIT.md` |
| Modified | `rentshare-bd/docs/production-release/TEST_RESULTS.md` |
| Modified | `rentshare-bd/package-lock.json` |
| Modified | `rentshare-bd/package.json` |
| Modified | `rentshare-bd/tests/payment-release.test.cjs` |

## Previous RC2 release history

12 December 2026 · Incremental update to the already installed first release

RC2 includes 42 source and documentation files. Seven are new and 35 are modifications. It deletes no files. The assembled validation set contains 121 application files and 13 audit files. The prior removal of the wallet panel is preserved.

The five changed application routes handle invoices, merchant review and settings, ledger and case status. Internal changes cover authorization, evidence integrity, idempotent checks, retryable transactions, account isolation and closed gateway behavior. Client changes cover interaction feedback, role checks, status controls, keyboard focus, mobile sizing and receipt handling.

The audit lock now uses only the Firebase client and rules testing trees. A direct local emulator launcher replaces the earlier CLI-based npm test. The optional browser harness has a separate toolchain. The proposed index file is intentionally excluded from automatic Firebase configuration. The companion package adds a read-only verifier, guarded installer, evidence and file digests.

## Exact RC2 project changes

Paths beginning with rentshare-bd refer to the application. Paths beginning with audit refer to the separate payment-security-audit directory.

| Change | Path |
| --- | --- |
| Added | `audit/browser-acceptance.mjs` |
| Added | `audit/browser-page.fixture` |
| Added | `audit/finance-indexes.proposed.json` |
| Modified | `audit/firestore.rules` |
| Modified | `audit/package-lock.json` |
| Modified | `audit/package.json` |
| Modified | `audit/payment-rules.test.mjs` |
| Added | `audit/release-check.mjs` |
| Modified | `audit/rentshare-invoice-firestore-integration.test.mjs` |
| Added | `audit/roles-browser.mjs` |
| Modified | `audit/run-financial-tests.mjs` |
| Modified | `rentshare-bd/app/api/payment-ledger/route.ts` |
| Modified | `rentshare-bd/app/api/production-finance/route.ts` |
| Modified | `rentshare-bd/app/api/production-merchant-review/route.ts` |
| Modified | `rentshare-bd/app/api/production-payment-invoices/route.ts` |
| Modified | `rentshare-bd/app/api/production-payment-settings/route.ts` |
| Modified | `rentshare-bd/app/components/FinancePanels.tsx` |
| Modified | `rentshare-bd/app/components/PaymentLedger.tsx` |
| Modified | `rentshare-bd/app/components/ProductionMerchantPaymentSettings.tsx` |
| Modified | `rentshare-bd/app/components/ProductionMerchantReview.tsx` |
| Modified | `rentshare-bd/app/components/ProductionPaymentInvoices.tsx` |
| Modified | `rentshare-bd/app/globals.css` |
| Modified | `rentshare-bd/app/lib/financeAccess.ts` |
| Modified | `rentshare-bd/app/lib/financialRecords.ts` |
| Modified | `rentshare-bd/app/lib/firebaseAdmin.ts` |
| Modified | `rentshare-bd/app/lib/merchantControl.ts` |
| Modified | `rentshare-bd/app/lib/paymentWorker.ts` |
| Modified | `rentshare-bd/app/lib/secureRequest.ts` |
| Modified | `rentshare-bd/docs/production-release/CHANGELOG.md` |
| Modified | `rentshare-bd/docs/production-release/DEPLOYMENT_GUIDE.md` |
| Modified | `rentshare-bd/docs/production-release/IMPLEMENTATION_REPORT.md` |
| Modified | `rentshare-bd/docs/production-release/KNOWN_BLOCKERS.md` |
| Modified | `rentshare-bd/docs/production-release/MILESTONE_STATUS.md` |
| Modified | `rentshare-bd/docs/production-release/PROVIDER_REQUIREMENTS.md` |
| Modified | `rentshare-bd/docs/production-release/SECURITY_AUDIT.md` |
| Modified | `rentshare-bd/docs/production-release/TEST_RESULTS.md` |
| Modified | `rentshare-bd/tests/check-built-routes.mjs` |
| Added | `rentshare-bd/tests/finance-interactions.test.cjs` |
| Added | `rentshare-bd/tests/financial-boundaries.test.cjs` |
| Modified | `rentshare-bd/tests/payment-release.test.cjs` |
| Modified | `rentshare-bd/tests/production-invoice-api.test.cjs` |
| Modified | `rentshare-bd/tests/production-payment-settings.test.cjs` |
