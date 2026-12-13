# RentShare BD payment provider requirements

**Real-money decision — NO-GO.** RentShare BD supports invoice and financial review workflows. Confirming an invoice records agreement to a charge. It moves no funds. The server rejects all six provider worker operations, and no environment setting can open checkout. A university demonstration should use isolated demo accounts and synthetic records only.

## Who receives the money?

| Charge | Payer | Required settlement destination |
| --- | --- | --- |
| Rent | Tenant | The verified merchant account of the landlord on the rental agreement |
| Service | Tenant or landlord who hired the provider | The verified merchant account of the provider on that service arrangement |

Each payment attempt must bind the payer, recipient, invoice version, amount in paisa, BDT currency, merchant identifier and approved credential revision. Missing, stale, suspended, revoked or conflicting ownership evidence must stop collection. RentShare BD must never receive, pool or redirect these funds. A saved merchant configuration remains pending. An administrator’s review alone cannot activate it.

## What the local implementation demonstrates

- **Historical billing.** A previous full rental month or expired recurring service term requires archived accepted terms, payer acknowledgement, an independent review of outside payments and fresh signed evidence of an undisputed outstanding amount. The isolated importer checks the source and acknowledgement files against their signed digests. Missing invoices never establish a debt.
- **Settlement.** Local tests exercise duplicate protection and paired ledger entries. A redirect, screenshot, callback or manually supplied transaction reference cannot establish payment. An uncertain result keeps the invoice locked pending an independent status check.
- **Disputes and refunds.** A dispute places collection on hold. The payer may request a full refund against a verified settlement. A separate administrator reviews the request. Recording a refund requires independent evidence tied to the original transaction, approved request and full amount. Partial refunds are outside this release.

Synthetic receipts and signed test statements demonstrate application behavior only. They establish no merchant ownership, provider approval or actual transfer.

## Prerequisites for a future bKash integration

1. Obtain written authorization covering both recipient types, direct settlement, merchant consent, ownership verification and delegated credential use.
2. Obtain the official versioned contract for authentication, creation, status queries, duplicate handling, callbacks, recovery, settlement, refunds and statements. Confirm fees, limits, reporting cutoffs and escalation contacts.
3. Build and review the adapter against that contract. Secure hosting, HTTPS, restricted access, key rotation, revocation, monitoring and recovery must pass review.
4. In an authorized test environment, demonstrate separate routing for two approved recipients, including cross-account rejection, duplicate and delayed responses, timeout recovery, full refunds and reconciliation against independently sourced statements.
5. Retain redacted results and provider certification. Obtain written provider approval and separate owner authorization before any controlled funded test. Require a separate production release decision afterward.

Source references within the application include `app/lib/providerGate.ts`, `app/lib/paymentWorker.ts`, `app/lib/historicalBilling.ts`, `app/api/production-finance/route.ts` and `docs/production-release/PROVIDER_REQUIREMENTS.md`.
