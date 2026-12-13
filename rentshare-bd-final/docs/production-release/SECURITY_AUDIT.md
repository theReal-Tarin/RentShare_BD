# RC2.1 payment security review

**Scope** — Defensive source review and isolated regression tests of the changed payment flows. This is not independent certification or a production security assessment.

## Issues addressed

| Finding | Change | Evidence |
| --- | --- | --- |
| Legacy routes could remain reachable and old records could be confused with real payments | Six legacy methods return 410 outside an explicitly isolated development configuration. Production screens use the new invoice and verified ledger paths. | Production bundle checks, environment guard tests and React rendering. |
| A stored paid row alone could yield a receipt | Ignore legacy entries. Cross-check the confirmed invoice and history, bound attempt, independent query record, consumed evidence, unique transaction and payment references and both ledger sides. | Legacy omission, changed counterpart and missing consumption tests. |
| Duplicate or uncertain operations could cause another attempt | Durable request binding, per-invoice lock, single claim and unique event and transaction records. A claimed attempt cannot be released on timeout alone. | Repeated request, duplicate dispatch, callback tampering, stale recovery and create collision rollback tests. |
| Invoice history and source changes needed stronger enforcement | Check the latest immutable version on mutation. Changes require matching amount, version, party, role and current or reviewed historical terms. Void checks financial holds. | Stale version, authorization, numeric pagination and evidence change tests. |
| Historical debt could be incorrectly inferred | Require a separate accepted snapshot and reviewed proof for the full period. No current-price fallback, missing-month billing or automatic renewal charge. | Ended tenancy, expired service, missing evidence, partial coverage and external payment tests. |
| Merchant credentials needed operational restrictions | Require HTTPS for staging, maintain revision-specific revocations and merchant-wide suspension. Deny suspended rotation and denied revision access. Record independent approval without activation. | Revocation, rotation, stale review, ownership mismatch, self-review and HTTPS tests. |
| Financial admin actions needed separation | Require a recent verified allowlisted admin with a different identity, check restrictions within the transaction, reject extra fields and audit decisions. | Session, role and case version tests. |

## Trust boundaries

- Firebase ID tokens are checked for revocation and verified email. Financial request bodies cannot supply a payer identity, provider response, amount override or authorization flag. Merchant review accepts a target UID but requires role and self-review checks.
- Admin SDK writes require application authorization and limited service identities. Client security rules cannot restrict a privileged service account. Do not give browsers, support operators or generic import jobs write access to proof, approval, credential or settlement collections.
- Credential revisions retain AES-256-GCM context binding. Never log credential material, bearer tokens, callback bodies, service-account keys, keyrings or full request objects. Record only opaque correlation IDs and necessary state changes.
- Audit records and history use create-only writes in application code. They are not tamper-proof against a privileged operator. Add independent, access-controlled retention, alerting and reconciliation before launch.
- Monetary changes use atomic Firestore writes. Provider I/O must stay outside retryable transactions. See [Firestore transaction behavior](https://firebase.google.com/docs/firestore/transaction-data-contention).

## Residual risks

The provider evidence pipeline, provider-side merchant revocation, production IAM, external notification delivery, application-wide abuse controls, browser security review and live datastore recovery have no acceptance evidence. Receipt reads require multiple server reads. Measure latency, quota and cost before exposing the ledger. Add rate limits at a trusted ingress and operator alerts before enabling write flags. Test administrator offboarding, key compromise, a provider timeout and a settlement discovered after suspension.

A local rules backup file in the application root was empty. Do not use it as a rules source. The updated audit rules extend explicit denial for new financial collections and retain default denial. Their deployed state is unknown. No remote rule was changed.

## Findings resolved in this candidate

| Defensive observation | Remediation | Retest |
| --- | --- | --- |
| Filtering after the page boundary allowed legacy documents to influence cursors | Query mode and participant together before limiting. Continue to validate each returned record. | Mixed pages with 30 legacy documents and 31 live documents. |
| Confirmation status could disagree with history actor or action | Match the latest lifecycle action to its authorized actor. Check membership before returning a financial integrity error. | Invalid history returns 409 for participant, 404 for unrelated account. |
| Receipt and replay checks did not compare every required projection | Bind financial history, query consumption, attempt, reference, request ID, refund case and both ledger directions. | Digest mutation, altered reviewer request ID, inconsistent counterpart and replay outcomes rejected. |
| Support state could become inconsistent on expiry or after a closed dispute | Record terminal unpaid status, archive a superseded case, increment versions and reject stale staff actions. | Contending openings leave one hold. A closed dispute can transition to a new refund request. |
| Local emulator routing and malformed session inputs could be accepted if misconfigured | Block demo projects and emulator variables in production bootstrap, require aligned project IDs, reject invalid times, bytes and length headers. | Bootstrap guard and input regression tests. |
| A stale control could download a record after sign-out | Verify the active UID at the moment of download. Reject unknown records and stale responses. | Two record download tests and a session-change test. |

## Registry and test tool review on 13 December 2026

| Scope | Lock entries | Live npm results |
| --- | ---: | --- |
| Application | 639 | Runtime 0, all 0 |
| Firestore test package | 127 | Runtime empty, all 0 |
| Isolated acceptance tools | 597 | Runtime empty, all 0 |

The unpatched tools resolution reported 15 affected packages including indirect dependents, one high and 14 moderate. The preceding cached sample counted advisories and is not comparable. The isolated test lock pins tar 8.1.8, glob 14.0.9, uuid 11.1.1 and OpenTelemetry core 2.12.1. Removing old glob also removed its affected minimatch. Direct dependencies are Firebase CLI 15.39.0, Playwright 1.66.0 and axe-core 4.14.1. These overrides cross major version boundaries and are validated only for the exercised local emulator and browser commands. Never reuse this CLI for production work. Keep the old tree quarantined.

The [npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit/) check sends package metadata to npm and reflects the registry at execution time. Both original package locks are unchanged. Every reviewed lock record uses the npm registry with integrity metadata. Installation scripts were disabled. The verifier checks the reviewed browser tool lock and emulator JAR digests. Reinstall into a private empty location for repeatability. An audit result does not cover all bundled or native code, unsupported dependencies, unreported issues or future advisories. Review unsupported ESLint 9 and deprecated json-ptr and node-domexception dependencies during maintenance.

## Transaction, identity and browser controls

- Require the correct checkout ownership claim for settlement and terminal decisions. Bind collection to current eligible terms, current reviewer access and approved merchant revision. Retain the independent refund approval time. Missing, inconsistent or conflicting financial evidence blocks posting. Legacy paid records alone never create a verified receipt.
- Re-check history, invoice identity, lock binding and open financial cases before recovery. Only never-dispatched eligible reservations can expire. A newer inconclusive check can receive a fresh audit entry. A repeated recovery does not remove a claimed lock.
- The Firestore rules file remains byte-identical to the checkpoint. All 25 explicit recursive denials and the default deny remain in place. Security tests exercise both ordinary and claimed staff client identities. The app authorization layer separately governs Admin SDK writes.
- In WebKit the default Auth initialization attempted to load the Google popup script before selection. The browser harness blocked it. The app now [initializes Firebase Auth explicitly](https://firebase.google.com/docs/auth/web/custom-dependencies) and supplies the popup resolver only on explicit Google sign-in. Local tests cover verified email and password. Google OAuth, email delivery and actual revocation propagation still need authorized acceptance.
- The disposable browser build substitutes only local Firebase wiring and a test entry page. The full production bundle has no acceptance route. The harness blocks nonlocal web requests. Production bootstrap rejects demo and emulator configuration. The compiled financial handlers require authentication or return the retired status.

## Evidence and recovery review

The demo importer verifies exact archived bytes and pinned Ed25519 signatures. Independent inboxes require a signed coverage attestation and exact gross amounts. The operator limits output to approved alert codes. Receipts must match the alert ID and digest and pass a pinned signature check. Recovered receipts are revalidated at their original acceptance time. Files are private, and restore refuses existing targets. No party is automatically cleared by an acknowledgement.

Compromised custodians, privileged writes, incomplete upstream delivery, missing coverage periods, live key custody, IAM, network ingress, authoritative provider evidence, monitoring and remote restore remain external risks. Validate deployed indexes and production contention independently. Local operator files reside on a single host and cannot serve as off-site backups. No external attack testing, production security certification or provider transaction test occurred.
