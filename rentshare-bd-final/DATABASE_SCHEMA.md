# RentShare BD | Firestore database schema

**RC2.1 · University submission · 13 December 2026**

RentShare BD uses Firebase Authentication for sign-in and Cloud Firestore for application state. The authenticated user ID connects profiles to properties, service arrangements, household records and invoices. The database stores document references as IDs. Rules and server transactions enforce relationships, ownership and valid changes.

This document describes the application source, including restricted financial paths. It contains no exported user records. The accompanying `firestore.indexes.json` is a candidate configuration for review. No deployed database, index inventory or IAM policy was inspected.

## 1. Reading the schema

- Braces identify variable path segments. A slash after a document ID introduces a subcollection. Fields shown are the principal fields used by the application. Optional fields vary by state and schema version.
- `uid` means a Firebase Authentication user ID. IDs, names, statuses and currency codes are strings. Membership is an array of user IDs. Availability and restriction flags are booleans.
- `amountPaisa`, `monthlyRentPaisa` and `ratePaisa` are integer minor units. For example, BDT 700 becomes 70,000 paisa. Listings use whole-taka prices such as `rent`. Billing records snapshot agreed amounts so listing edits cannot silently reprice an accepted period.
- Client records such as profiles and chat messages use Firestore server timestamps. Financial fields ending in `Ms` are integer Unix milliseconds. Agreement and hiring dates such as `activatedAt`, `startAt` and `endAt` are also milliseconds. The session cutoff `minAuthTime` uses Unix **seconds**. Rental months use Dhaka time.
- Source references below use `app/` within `rentshare-bd/` and the sibling `audit/` directory. API names refer to `app/api/<name>/route.ts`.

## 2. Identity and access

| Document | Key fields and constraints |
| --- | --- |
| `users/{uid}` | A verified user creates their own profile with `uid`, `fullName`, `email`, `phone`, `role` and `createdAt`. The email must match the sign-in token. Direct client changes to the role are denied. |
| `accountRestrictions/{uid}` | Server-managed `disabled`, `minAuthTime`, `updatedBy` and `updatedAt`. A restricted account needs an enabled record and a session newer than the cutoff. |
| `identityVerifications/{uid}` | `requestId`, `method`, `status`, `submittedAt`, `expiresAt` and reviewer metadata. |
| `identityDocuments/{uid}` | Private encrypted `front` and `back` evidence bound to `requestId` and `expiresAt`. The cleanup handler checks the current request before deletion. |

The three profile roles are `tenant`, `landlord` and `service_provider`. Administrator access comes from a server-side UID allowlist. A user cannot select it during registration. Client queries must satisfy the rule for every returned document. Privileged API calls independently check authentication, authorization and relevant business constraints.

**Source** · `audit/firestore.rules` (verified sessions, users and final deny), `app/lib/roles.ts`, `app/lib/financeAccess.ts`, `app/api/admin/route.ts`, `app/api/identity/route.ts`.

## 3. Rental lifecycle

| Document | Relationship and state |
| --- | --- |
| `properties/{propertyId}` | A landlord owns multiple listings through `ownerId`. Each has `title`, `district`, `area`, `type`, `rent`, `description`, `available` and `createdAt`. Moderation can block publication. |
| `rentalRequests/{propertyId}_{tenantId}` | One deterministic request key per property and tenant. Stores `propertyId`, `propertyTitle`, `tenantId`, `landlordId`, `status` and `createdAt`. The landlord can accept or reject a pending request. |
| `rentalAgreements/{requestId}` | Shares the request ID. A proposal records both parties and `monthlyRentPaisa`. Consent, activation and termination use separate fields. The pending termination is bound to `endRequestId`. |
| `rentalAgreements/{requestId}/billingTerms/accepted` | Creation-only snapshot of the property, source, payer, recipient, occupancy confirmation, amount, currency and start time. |
| `rentalOccupancy/{propertyId}` | One active occupancy record per property. Stores `agreementId`, `propertyId`, `tenantId`, `landlordId` and `createdAt`. |
| `propertyReports/{propertyId}_{reporterUid}` | One report per property and reporting user, with category, review status and creation time. |

A tenant's confirmation activates the proposed agreement, creates the terms and occupancy records and hides the property in one transaction. Confirmed termination preserves the ended agreement and invoices, removes occupancy and leaves the property unavailable until the owner republishes it.

**Source** · `audit/firestore.rules` (properties and rental requests), `app/components/PropertyMarketplace.tsx`, `app/api/rental-agreements/route.ts`, `app/api/admin/route.ts`.

## 4. Service marketplace and moderation

| Document | Relationship and state |
| --- | --- |
| `serviceProviders/{uid}` | A provider's listing binds their UID to provider kind, service type, location, pricing, availability, verification revision and moderation state. |
| `serviceHiringRequests/{requestId}` | Links `hirerId` and `providerId` to a snapshot of listing terms, `serviceMode`, `status`, request expiry, start and end times. A renewal points to the previous request through `renewalOf`. |
| `serviceHiringPairs/{pairId}` | SHA-256 of the JSON array `[hirerId, providerId]` selects the current pointer. The transaction checks `currentRequestId` before another request or renewal. |
| `serviceHiringRequests/{requestId}/billingTerms/accepted` | Creation-only agreed amount, parties, service type and term boundaries for a monthly hire or subscription. One-off jobs follow the completion flow. |
| `businessVerifications/{uid}` and `serviceCredentialVerifications/{uid}` | Review state includes `requestId`, `reviewKind`, `subject`, `status`, `submittedAtMs` and `reviewDeadlineMs`. |
| `businessVerificationDocuments/{uid}` and `serviceCredentialDocuments/{uid}` | Separate private evidence tied to the review request and verification revision. Cleanup queries the deadline. |
| `serviceReports/{reportId}` and `serviceModerationAudit/{auditId}` | The report ID hashes the reporter, provider and listing version. Staff decisions generate separate audit records. |

Tenants and landlords can hire providers. Providers publish listings. The server derives expiry from the request deadline or recurring term boundary, so a stored active status alone does not establish present eligibility. Official utilities use the directory flow.

**Source** · `app/lib/serviceCatalog.ts`, `app/api/home-services/route.ts`, `app/api/service-hiring/route.ts`, `app/api/service-moderation/route.ts`, `app/api/service-verification/route.ts` and its `admin/route.ts`.

## 5. Roommates, messages and household accounting

| Document | Relationship and state |
| --- | --- |
| `roommateProfiles/{uid}` | Tenant-controlled `nickname`, `district`, `area`, budget bounds, preferences, `active` and `updatedAt`. Searches select active profiles in a district. |
| `conversations/{chatId}` | Two-member `members` array, `kind`, initiator, recipient, `referenceId`, `label`, `status` and creation time. Rental and service IDs use their request IDs with a kind prefix. Roommate IDs encode both participants. The server creates service conversations. |
| `conversations/{chatId}/messages/{messageId}` | Participant-authored `senderId`, `text` and `createdAt`. Sending requires an active conversation. Service chats also require an eligible arrangement. Client edits and deletion are denied. |
| `households/{chatId}` | An active roommate conversation supplies the household ID, name and two members. The record identifies its creator and creation time. |
| `households/{chatId}/expenses/{expenseId}` | `title`, `category`, `amountPaisa`, `date`, `month`, `recordedBy`, `status` and `createdAt`. The server reserves `service_{requestId}` for a linked service expense. A household's paid marker is bookkeeping only. |
| `households/{chatId}/mealLogs/{date}_{uid}` | One count per member and date, with month and update time. Valid counts run from 0 through 10. |
| `households/{chatId}/mealRates/{weekId}` | A rotating manager records `week`, `ratePaisa`, `setBy` and `createdAt` for the current week. The rate is immutable. |

**Source** · `audit/firestore.rules` (roommate profiles, conversations and households), `app/components/RoommateMatching.tsx`, `app/components/ChatPanel.tsx`, `app/components/HouseholdPanel.tsx`, `app/api/service-hiring/route.ts`.

## 6. Merchant, invoice and settlement records

All paths in this section deny direct client access. The server checks the authenticated party, role and record bindings before returning a restricted view. The intended recipient is the verified landlord or service provider who owns the merchant account. The provider worker remains **disabled**. A stored mode of `live`, a merchant review or a confirmed invoice provides no proof of payment.

### Merchant ownership and historical obligations

Let `M` denote `paymentSettings/{ownerUid}/methods/bkash`.

| Document | Purpose |
| --- | --- |
| `M/liveConfig/current` | Points to the current merchant revision. Staging writes `pending_verification` with `enabled` false. |
| `paymentCredentials/{ownerUid}/methods/bkash/liveRevisions/{revision}` | Immutable encrypted credential revision bound to the owner, method and merchant reference. |
| `M/liveVerification/{revision}`, `M/ownershipProofs/{revision}`, `M/reviewDecisions/{revision}` | Distinct verification request, independent ownership evidence and staff decision. Each must match the merchant revision. |
| `M/controls/suspension` and `M/revocations/{revision}` | Owner-level suspension and revision-specific revocation checks. |
| `reviewedObligations/{invoiceId}` and `…/intake/{evidenceDigest}` | A reviewed historical obligation and its immutable intake stamp. The isolated operator checks two signers, archived source and acknowledgement digests, accepted terms, exclusions and expiry. |

**Source** · `app/lib/productionMerchantRevisions.ts`, `app/lib/merchantControl.ts`, `app/lib/historicalBilling.ts`, `audit/signed-operations.mjs`.

### From invoice to paired ledger entries

The invoice ID is the lowercase SHA-256 hex digest of the UTF-8 JSON array `["live-invoice-v1", purpose, sourceId, period]` serialized by `JSON.stringify`. Rent uses a `YYYY-MM` period. A service uses `term` or `job`. Reissuing a charge preserves its identity and advances its version.

| Document | Purpose |
| --- | --- |
| `paymentInvoices/{invoiceId}` | Schema 2 stores purpose, source, period, payer and recipient UIDs, amount, currency, status, revision, version and timestamps. Proposal states include `proposed`, `confirmed`, `declined` and `withdrawn`. Financial state is tracked separately. |
| `paymentInvoices/{invoiceId}/history/{version}` | An append-only snapshot with action and actor is created atomically with each invoice transition. |
| `paymentRequests/{requestHash}`, `paymentLocks/{invoiceId}`, `liveAttempts/{attemptId}` | A payer-specific idempotency key resolves to an attempt. One lock protects an invoice version. An attempt binds amount, payer, recipient, merchant revision, provider IDs and dispatch state. |
| `authenticatedCallbacks/{digest}` and `consumedCallbacks/{digest}` | Callback hints and replay claims. A callback can request a status check. |
| `providerChecks/{digest}` and `consumedChecks/{digest}` | Independent status observations and their recorded outcomes. The worker checks identity, ownership binding and timing before applying a result. |
| `verifiedSettlements/{invoiceId}`, `verifiedRefunds/{invoiceId}`, `financialReferences/{referenceHash}` | A payment and any full refund have separate receipts. Unique reference claims prevent a second posting of the same event. |
| `paymentInvoices/{invoiceId}/financialHistory/{entryId}` | Immutable settlement or refund event with attempt ID, invoice version, time and evidence digest. |
| `paymentLedgers/{uid}/verifiedEntries/{entryId}` | One entry per participant for each verified event. Payments are outgoing for the payer and incoming for the recipient. Refunds reverse both directions. |
| `financialCases/{invoiceId}`, `…/history/{requestId}`, `financialHolds/{invoiceId}` | Versioned dispute or refund review, previous cases and the associated hold. |
| `paymentAuditLogs/{eventId}` | Server-only audit events for merchant controls, attempts, reviews, evidence intake and recovery. |

Recovery can expire an unused reservation after the stale interval. Ambiguous dispatch retains the lock and requires reconciliation. A valid receipt requires consistent invoice history, evidence, unique references, attempt state and both ledger entries. The design does not establish provider authorization or real settlement.

**Source** · `app/lib/productionInvoicePolicy.ts`, `app/api/production-payment-invoices/route.ts`, `app/api/production-finance/route.ts`, `app/lib/financialRecords.ts`, `app/lib/paymentWorker.ts`, `app/lib/providerGate.ts`, `audit/recovery.mjs`.

## 7. Operational and legacy collections

Private quota records use `aiUsage`, `imageUsage`, `serviceVerificationUsage`, `serviceHiringUsage`, `serviceReportUsage` and `paymentGatewayUsage`. The responsible server routes select user, day, global or onboarding keys. These records control usage and contain no settlement authority.

Rules also protect legacy `sandboxWallets`, `paymentTransactions`, `paymentEvents`, `paymentLedgers/{uid}/entries` and the old method documents. The legacy payment handlers return HTTP 410 outside the isolated development configuration. Legacy balances and ledger entries cannot substitute for verified receipts. The rules reserve `serviceVerificationDocuments` while the current review code uses separate business and credential document collections.

**Source** · `audit/firestore.rules`, `app/lib/legacyPaymentIsolation.ts`, `app/lib/paymentSettlement.ts`, `app/api/payment-invoices/route.ts`, `app/api/production-payment-settings/route.ts`, `app/api/ai/route.ts`, `app/api/upload/route.ts`.

## 8. Query and index inventory

The five definitions in `firestore.indexes.json` use collection scope. The first two retain the existing finance proposal. The last three are optional candidates for repeated equality filters. Firestore can merge compatible equality indexes, so five definitions do not imply five missing remote indexes. The implicit document-name order follows the final ascending field. See [Firestore index types and ordering](https://firebase.google.com/docs/firestore/query-data/index-overview).

| Collection | Query and limit | Candidate fields in order | Source |
| --- | --- | --- | --- |
| `paymentInvoices` | Outgoing, `payerUid == uid` and `mode == live`. Order by document name ascending, resume after ID, read 26 for a 25-row page. | `payerUid ASC`, `mode ASC` | `production-payment-invoices`, function `listInvoices` |
| `paymentInvoices` | Incoming, `recipientUid == uid` and `mode == live`. Same cursor and page size. | `recipientUid ASC`, `mode ASC` | `production-payment-invoices`, function `listInvoices` |
| `rentalRequests` | Tenant's accepted requests, up to 100 | `tenantId ASC`, `status ASC` | `rental-agreements`, GET |
| `rentalRequests` | Landlord's accepted requests, up to 100 | `landlordId ASC`, `status ASC` | `rental-agreements`, GET |
| `roommateProfiles` | `active == true` and `district == searchDistrict`, up to 100 | `active ASC`, `district ASC` | `app/components/RoommateMatching.tsx` |

### Queries served by standard indexes

These queries depend on default single-field or document-name indexing. Keep the corresponding modes available when reviewing any existing exemptions. Separate rows in a dashboard can come from separate queries. Combining those fields into a composite would describe a different query.

| Access pattern | Required field or order | Source |
| --- | --- | --- |
| Property listing and requests | `properties.ownerId == uid` or `available == true`. `rentalRequests` and `rentalAgreements` use `landlordId` or `tenantId`. Each list caps at 100. | `PropertyMarketplace.tsx`, `rental-agreements`, `ai` |
| Member lists | `members array-contains uid` on `conversations` (100) and `households` (50). No additional sort or filter. | `ChatPanel.tsx`, `HouseholdPanel.tsx`, `ServiceArrangements.tsx` |
| Messages and household data | One chat's `messages.createdAt DESC` (100). One household's `expenses.month` or `mealLogs.month` equality (200 each). `mealRates.week` between inclusive lower and upper bounds on the same field (6). | `ChatPanel.tsx`, `HouseholdPanel.tsx` |
| Service listings and arrangements | `serviceProviders.available == true` (50). `serviceHiringRequests` filters on `hirerId` or `providerId` (50). | `home-services`, `service-hiring` |
| Admin summary | Counts for users and properties, plus property availability, active roommate profiles and open property reports. Separate lists use `createdAt DESC` on users, properties and property reports (50 each). | `admin` |
| Service moderation | `serviceHiringRequests.createdAt DESC`, `serviceModerationAudit.createdAt DESC`, `serviceProviders.updatedAt DESC` or `serviceReports.status == open` (50 each). | `service-moderation` |
| Review queues | `identityVerifications.method == nid-document` (50). `businessVerifications` and `serviceCredentialVerifications` filter by status (25 each). | `identity`, `service-verification/admin` |
| Expiry cleanup | `identityDocuments.expiresAt <= now`. Business and credential document collections use `reviewDeadlineMs <= now`. Each range query reads up to 20. | `identity`, `service-verification/admin` |
| Ledger and recovery | Per-user `verifiedEntries` ordered by document name ascending, read 11 for a 10-row page. `paymentLocks` uses the same order in 50-row batches. Each resumes with `startAfter`. | `payment-ledger`, `audit/recovery.mjs` |

Document lookups, including version history and billing periods with deterministic IDs, require no additional field index. No application query uses `collectionGroup()`. Nested lists address one known parent. The JSON property `collectionGroup` names the collection ID and `queryScope` selects `COLLECTION`. The template adds no collection-group indexes, TTL policies or single-field exemptions. See the [Firebase index configuration format](https://firebase.google.com/docs/reference/firestore/indexes).

### Release boundary

`audit/firebase.json` intentionally references the rules alone. `audit/release-check.mjs` checks the invoice proposal and rejects automatic inclusion of a partial index specification. Keep this template separate. Before any authorized deployment, compare it against the full target inventory, preserve unrelated definitions and exemptions, and validate all query paths and pagination in an approved environment. The [Firestore emulator documentation](https://firebase.google.com/docs/emulator-suite/connect_firestore) explains why a successful local query cannot certify deployed composite index readiness.
