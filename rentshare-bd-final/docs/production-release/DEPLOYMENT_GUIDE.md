# RC2.1 private release and recovery runbook

13 December 2026 · No production changes authorized

## 1. Verify the current export

Run from the acceptance workspace containing `outputs`. The current source-aware verifier reads the pinned list of 146 hashes. Without `--source` the verifier reconstructs the earlier 137-file overlay. Never apply that installer over this working tree.

~~~sh
SOURCE="$PWD/outputs/RentShareBD-RC2.1-source"
VERIFY="$PWD/outputs/RentShareBD-RC2.1/verify.py"
python3 "$VERIFY" --source "$SOURCE" --offline
python3 "$VERIFY" --source "$SOURCE" --browser-tools "$PWD/work/rc21-acceptance-13/tools" --audit-registry
~~~

Offline source mode uses the local npm cache, skips registry, emulators and browsers, and builds both production bundles. Full mode requires Java, Firestore emulator 1.22.0, a clean reviewed tools lock, Playwright, its Chromium and WebKit binaries in the tools `browsers` directory, axe-core and the Firebase CLI. Use the dedicated tree in the command above. The earlier work/local-acceptance/tools remains quarantined. The verifier checks the revised source, and the harness checks the pinned tool manifests, direct tool versions and JAR digest. A requested audit failure withholds the browser toolchain. Registry and approved binary installation require authorized network access. Runtime tests use only demo projects and local loopback (4187, 8187, 9099, 4400 and 4500 for the browser runner). The full check must pass before sign-off. Never deploy the demo fixture or reuse demo configuration.

The Firestore and Auth recovery rehearsal uses a separate synthetic project on 8287, 9198, 4417, 4517 and 9257. The emulator launcher may also reserve a WebSocket port for Firestore. Close other local emulators before starting. The verifier requires the local npm cache for both source installations. To rebuild the dedicated tools on this Mac, from a private, clean home copy only the reviewed tool package.json and package-lock.json into an empty directory. Verify both digests against `audit/test-integrity.mjs`. Run these steps there.

~~~sh
npm ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org
npm ls --all --offline
npm audit --include=dev --ignore-scripts --registry=https://registry.npmjs.org
PLAYWRIGHT_BROWSERS_PATH="$PWD/browsers" node node_modules/playwright/cli.js install chromium webkit
~~~

Use the existing Firebase CLI only for the tested emulator commands. Tool-specific transitive pins cross major versions and need review on every upgrade. Re-run both browser engines after an update. This tool installation is outside both application packages. Keep the standalone provider worker gate closed and the original Git tree separate from the export.

## 2. Configuration and secrets


Use a separate Firebase project for each permitted environment. Require project identity checks and least-privileged access before serving any requests. No service account, credentials or keyring belong in source, chat, build logs, screenshots or public variables.

| Configuration | Purpose and default |
| --- | --- |
| NEXT_PUBLIC_FIREBASE_API_KEY, NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN, NEXT_PUBLIC_FIREBASE_PROJECT_ID, NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET, NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID, NEXT_PUBLIC_FIREBASE_APP_ID | Client Firebase application configuration, supplied at build time for the intended project. Do not reuse the disposable validation build. |
| FIREBASE_ADMIN_PROJECT_ID, FIREBASE_ADMIN_CLIENT_EMAIL, FIREBASE_ADMIN_PRIVATE_KEY | Current server bootstrap. Supply only through approved server secret injection. Verify that client and server projects match. Restrict runtime IAM. |
| ADMIN_ALLOWED_UIDS | Comma-separated verified staff UIDs. Default empty. Use separate staff identities, recent sign-in, MFA and documented access reviews. |
| PAYMENT_VAULT_NAMESPACE | Stable, unique environment namespace with the configured production prefix. Changing it breaks authenticated decryption. Never share across environments. |
| PAYMENT_VAULT_ACTIVE_KEY_ID, PAYMENT_VAULT_KEYS | Server-only active ID and JSON key map. Each key is independently generated 32-byte material encoded as 64 hexadecimal characters. Never reuse the legacy encryption key. |
| PAYMENT_PRODUCTION_ONBOARDING_ENABLED, PAYMENT_PRODUCTION_INVOICES_ENABLED, PAYMENT_REVIEWED_ARREARS_ENABLED, PAYMENT_REVIEW_ENABLED | Set every flag to the literal string false. Enable no production writes during local validation. Historical eligibility also depends on the trusted evidence path. |
| PAYMENT_LIVE_ENABLED, PAYMENT_SETTINGS_ENABLED, PAYMENT_INVOICES_ENABLED, BKASH_SANDBOX_CONNECTION_ENABLED | Set each to false. The legacy invoice flag must be explicitly false for production invoice operations. The server provider gate remains closed regardless of flags. |
| RENTAL_AGREEMENTS_ENABLED, HOME_SERVICES_ENABLED, SERVICE_HIRING_ENABLED, SERVICE_CATALOG_PUBLISH_ENABLED | Existing source workflow controls. Preserve owner settings. Review upstream eligibility and moderation before enabling in any environment. |
| FIRESTORE_EMULATOR_HOST, FIREBASE_AUTH_EMULATOR_HOST, RENTSHARE_FINANCE_EMULATOR, RENTSHARE_PROJECT_ROOT | Isolated tests only. Remove from any deployed runtime. Do not provision legacy credential keys or sandbox grant settings in production. |

**Key rotation.** Generate new material in the approved secret manager. Add the independent new ID and retain required old IDs. Check that a controlled preproduction revision still decrypts. Change the active write ID, stage a fresh revision, require fresh ownership review and verify audit entries. Retain old read capability only for explicitly authorized historical reconciliation. Never overwrite immutable revisions. Revoke compromised access locally and at the provider, suspend new attempts, preserve original evidence and rotate affected provider, encryption and service credentials separately. Retire an old key only after recovery, retention and dependency reviews.

## 3. Database and hosting

- The candidate rules are in `audit/firestore.rules` in the release file tree. The original app’s empty rules backup is unusable. Compare the actual deployed rules, indexes and overrides against a secured export. Merge changes only after tests and owner authorization. Never replace unrelated rules or indexes with an empty configuration.
- Invoice listing combines payerUid or recipientUid equality with mode equal to live and ascending document ID order. Keep single-field indexes available. The two definitions in audit/finance-indexes.proposed.json are optional candidates for review against actual query plans and [index merging](https://firebase.google.com/docs/firestore/query-data/index-overview). Automatic index merging may already suffice. The file is deliberately absent from firebase.json to avoid treating a partial proposal as the deployed inventory. Merge required additions into the full authorized staging inventory only. Never remove unrelated fields or indexes.
- Ledger reads order verifiedEntries under the authenticated UID by document ID. Historical and versioned reads use direct IDs. Also review participant plus status for rentalRequests, participant reads for serviceHiringRequests, active plus district for roommateProfiles, and existing chat and household queries. Validate both invoice directions, subsequent pages and real index readiness on the approved staging project. [Firestore emulator limitations](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production) prevent using a local pass as proof of indexing or production lock timings.
- All private financial data, accepted contract subcollections, credential revisions, approval records, event claims, evidence, locks and paired ledgers remain inaccessible to client SDKs. Use separate constrained reader, writer and operations identities. Require provider proof provenance before introducing any privileged writer.
- Use the pinned application dependencies and a Next.js Node server runtime. Build from a reviewed clean tree with the correct public values. Keep Cache Components enabled. Avoid incompatible route segment exports. Test the default build and repeat the handler smoke tests. Never host these routes as a static export.
- Terminate HTTPS at a trusted ingress, redirect plaintext traffic before accepting data, preserve the correct URL scheme and reject spoofed forwarding headers. Require no-store on private responses and disable intermediary caching. Check existing CSP directives, add a tested script and connection allowlist, then enable HSTS after HTTPS and recovery tests. Apply request-size, authentication and per-account rate limits. Keep sensitive request bodies out of analytics and tracing.
- The project has no provisioned hosting, queued workers or external monitoring in this release. Estimate database reads, query costs, backups, logs and provider fees. Obtain explicit approval for any service or cost.

## 4. Data and operating procedures

Preserve source and financial state independently. Before a release, secure a consistent backup of data, indexes, rules, configuration versions and key recovery references. Encrypt backups separately and restrict restore access. Set recovery objectives, retention and restore ownership before launch. Restore into a separate restricted project. Verify per-invoice histories, references, payment pairs, refunds, outstanding holds and key access. Reconcile with independent provider statements before opening writes. Never restore an older snapshot over newer financial events without a reviewed reconciliation procedure.

Monitor authentication failures and rate limits, suspended merchant activity, source and credential conflicts, old claims, missing provider checks, duplicate references, unbalanced ledger pairs, delayed refunds, failed audit writes, vault errors, service latency and billing quotas. Alert immediately on any receipt mismatch or a duplicate settlement. Review unclaimed or uncertain attempts after five minutes. Alert on stale recovery work, assign an operator, start an incident record and log only opaque correlation IDs. Match both directions and currency to provider statements every settlement cycle.

For suspected fraud, secret exposure, inconsistent payment state or duplicate debit, stop new creation and refund dispatch, preserve read-only evidence and outstanding locks, isolate affected merchants and restrict compromised identities. Reconcile directly with the provider under the approved process. Do not retry ambiguous creation, erase rows, manually mark paid, issue an unverified refund or collect again. Obtain owner authorization before contacting external parties or changing production resources.

For local recovery use `work/rc21-acceptance-13/checkpoint`. Verify all 147 lines with `shasum -a 256 -c SHA256SUMS` from the checkpoint. Restore its 142 source inputs and five verification/report files to a fresh private directory. Run the restored audit/release-check.mjs against the restored rentshare-bd directory. Compare changes and reapply only reviewed files. Keep the current export and owner tree untouched. The baseline predates these changes. For a future deployed rollback freeze writes and drain workers. Restore only a reviewed, schema-compatible application build that also rejects retired endpoints. Keep newer records and holds. Repeat authentication, receipt, rules and integrity checks. Do not re-enable until owners sign off.

## 5. Launch checklist in order

- [ ] Apply and verify the source update. Confirm the intended Git diff, preserve uncommitted work and check for secrets.
- [ ] Run all four emulator suites and both production builders successfully. Capture clean results and confirm index behavior on approved staging infrastructure.
- [ ] Obtain written bKash authorization and official specifications. Implement independent ownership verification, direct routing, signed callback handling where specified, provider lookup, refunds, reconciliation and operations recovery against that contract.
- [ ] Establish trusted historic evidence ingestion or keep historical issuance disabled. Decide off-platform payment policy, disputed terms, partial periods, refund limits, support and retention.
- [ ] Complete least-privilege IAM, secret rotation, HTTPS, monitoring, cost limits and a tested restore drill. Get separate approval for any paid infrastructure.
- [ ] Pass sandbox certification in an isolated environment, authenticated role testing, browser/mobile/accessibility checks, concurrency and outage drills. Exclude all test data from the real-user system.
- [ ] Finalize public legal notices, responsible operator details and escalation contacts. Obtain independent technical and financial approval.
- [ ] Obtain explicit owner authorization separately for public deployment, production Firebase changes and actual payments. Launch with checkout closed until every independent release condition is satisfied. Monitor any subsequently authorized rollout and reconcile the first transactions before expansion.

## 6. Operational checks and restoration rehearsal

Run node audit/release-check.mjs rentshare-bd from the assembled source root for the offline checks. In a controlled configuration pipeline add --closed-env with the closed flags and aligned project identifiers already injected. It prints no configuration values. It does not contact Firebase or establish that project ownership, IAM, TLS or secret storage are correct. Remove all three emulator host variables, including FIREBASE_DATABASE_EMULATOR_HOST. Never provision a live payment worker in this candidate.

Proposed initial alerts require owner approval and tuning against staging traffic. These thresholds are unprovisioned.

| Signal | Trigger | First response |
| --- | --- | --- |
| Evidence, reference or ledger mismatch | Any confirmed inconsistency | Page financial operations, hold affected accounts, preserve IDs and query history. |
| Stalled reservation or uncertain dispatch | Age over five minutes | Review the bound attempt. Release only a never-claimed reservation. Escalate ambiguous outcomes. |
| Store contention and service errors | Aborts or 5xx above 1% over five minutes, with at least 100 requests | Compare read/write latency, contention, retry counts and quotas. Throttle new work and preserve reconciliation. |
| Secret, staff or environment drift | Any unexpected permission change, emulator setting or non-closed flag | Block rollout and investigate. Rotate affected access using recorded custody procedures. |
| Backup or restore failure | Any failed job, missing scheduled snapshot or unsuccessful integrity check | Escalate to the data owner. Restrict writes until recoverability is established. |

1. Assign a named operator and independent reviewer. Decide the maximum tolerable data loss, recovery time, region, retention, encryption and cost with the owner. Confirm that the chosen backup technology meets them. Do not assume a daily snapshot is sufficient for payment records.
2. Before release, inventory the source checksum, previous compatible build, Firestore rules, full index definitions, authentication settings, identity recovery procedure, key version references and separate media stores. Protect these outside the primary failure domain. Keep credentials out of the inventory.
3. After approval, schedule encrypted backups and verify completion independently. Rehearse restoration into a new isolated project with dispatch and external notifications disabled. Reapply reviewed rules and indexes before permitting any user access. Restore identity mappings and keys through separate access-controlled procedures.
4. Compare counts and per-invoice versions. Validate every unique reference, exact integer amount, opposite ledger directions, matching case and refund IDs, audit continuity, unresolved holds and credential revision availability. Preserve all events newer than the restore point. Resolve differences against authorized independent records. Never invent a successful payment.
5. Measure elapsed recovery time and missing data, record drill evidence, obtain independent review and reject a cutover on unexplained differences. For a schema mismatch freeze writes and use forward repair. Do not erase newly recorded obligations to make an older build run.
6. Before reopening, exercise least privilege, sign-out, restricted accounts, negative checkout, invoice retrieval and receipt integrity on the recovered system. Capture owner authorization for any routing or production traffic change. Reference [Firebase backup guidance](https://firebase.google.com/docs/firestore/backups) when selecting an approved environment.

## 7. Closed deployment profile and reconciliation

Keep `PAYMENT_SANDBOX_CHECKOUT_ENABLED=false` as well as the other eight closed switches. Omit `BKASH_SANDBOX_GRANT_URL`, `PAYMENT_SANDBOX_ALLOWED_UIDS`, payment key material, legacy keys, test project roots, emulator variables and any public secret or token variable. Credentials and the keyring belong only in a later separately approved configuration. Run `node audit/release-check.mjs rentshare-bd --closed-env` on the injected environment before starting a server. Test changes using `node --test audit/operations.test.mjs`. The closed preflight validates deny conditions. It does not verify a real project or a secret manager.

Other application features need separate review. Leave optional integrations disabled when no operator or approved account exists.

| Feature | Configuration to review |
| --- | --- |
| Service listing and contact | SERVICE_MESSAGING_ENABLED and SERVICE_REVIEW_PUBLICATION_ENABLED in addition to the service flags above. Check moderation, permission and abuse limits. |
| Identity and provider documents | IDENTITY_DOCUMENTS_ENABLED, IDENTITY_UPLOAD_ALLOWED_UIDS, IDENTITY_DOCUMENT_KEY, SERVICE_VERIFICATION_ENABLED, SERVICE_VERIFICATION_ALLOWED_UIDS and SERVICE_VERIFICATION_DOCUMENT_KEY. Require independent keys, retention and restricted access. |
| Media | CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET. Supply only to the server. Check upload restrictions, deletion and recovery. |
| AI | AI_ENABLED, AI_ALLOWED_UIDS, AI_DAILY_GLOBAL_LIMIT, AI_DAILY_USER_LIMIT, GROQ_MODEL and GROQ_API_KEY. Keep off without data policy and spend limits. |

The following legacy single-file diagnostic cannot prove source independence. Use the signed comparison in section 9 for a separate-source rehearsal. Use a secured operator workstation. Do not export production records into the repository, logs or chat. After approval, normalize independent evidence in a restricted environment. Run `node audit/operations.mjs /private/path/projection.json` there. The command reads one private regular file of at most 16 MiB with no group or other access. It has no Firebase, payment, network, scheduler or notification client.

- Use a schema 1 JSON object with fields `schema`, `asOfMs`, `backupAtMs`, `restoredAtMs`, `externalReviewed`, `counts` and four arrays. Record UTC milliseconds and an independent expected count for each array. Use consistent keyed pseudonyms of 64 lowercase hex characters for all identifiers and references. Do not provide names, phone numbers, tokens, real references or keys. Pseudonyms still require protection.
- `entries` contains normalized payment and full-refund records with entryId, invoiceId, reference, payerUid, recipientUid, merchantRevision, kind, amountPaisa, currency and mode. Use positive integer paisa, BDT and live mode. A refund also requires originalEntryId. Include the original settlement in the comparison window.
- `postings` contains entryId, invoiceId, ownerUid, direction, kind, currency and amountPaisa for each side. `statement` independently maps entryId, reference, recipientUid, merchantRevision, kind, currency and amountPaisa. The flag externalReviewed records operator attestation only. Never derive the independent statement by copying internal records.
- `attempts` describes outstanding locks with attemptId, invoiceId, updatedAtMs and uncertain. A stale input over 15 minutes, a lock aged five minutes, any uncertain dispatch, an empty period, mismatches, an overdue daily backup or a restore drill older than 90 days calls for review. These proposed intervals require owner approval and do not promise recoverability.
- Exit 0 means only that supplied projections matched. Exit 1 signals a hold. Exit 2 means unusable evidence. Any nonzero exit blocks release. An operator must notify the designated reviewer through an approved private channel, preserve the inputs securely and investigate against source evidence. Never unlock an uncertain payment from this report. Never auto-correct balances. Manual projection preparation and an independent completeness check are required until an approved connector and monitored workflow exist.

## 8. Change control

For each change record the reviewer, source hash, approved project, rollout window, backup timestamp, rules and index versions, secrets version references and stop criteria. Confirm [index readiness](https://firebase.google.com/docs/firestore/query-data/indexing) separately and compare against the [emulator limitations](https://firebase.google.com/docs/emulator-suite/connect_firestore). Review [Firestore backup options](https://firebase.google.com/docs/firestore/backups) and costs before any provisioning. Keep a copy of the last compatible closed application. On a mismatch stop new writes and dispatch, preserve pending attempts, revert application traffic to that approved closed build and recheck authorization and receipts. Do not overwrite current financial history with a stale backup. Reconcile intervening events and request independent sign-off before resuming.

## 9. Local signed operations and recovery

Run from the revised export root. Use disposable, synthetic inputs outside source. Set `umask 077`. Provide an existing operator-owned state directory with mode 0700. Use owner-only 0600, single-link regular input files, at most 16 MiB each. Protect the parent directories. Never include private signing keys or raw provider files in the project.

~~~sh
node audit/operator.mjs compare "$PRIVATE_STATE" "$TRUST_JSON" "$LEDGER_JSON" "$STATEMENT_JSON"
node audit/recovery-drill.mjs
~~~

The operator expects trust records pinned separately for `demo-rentshare-finance`. Each role pin contains a base64url DER Ed25519 public key in `spki` plus `validFromMs` and `validUntilMs`. Require independent custodians, review fingerprints out of band, log version references, remove revoked pins and suspend ingestion on compromise. The reviewer pin also binds `uid` to the independent `adminUids` allowlist.

Each envelope has a base64url `body` and a `signatures` map keyed by role. Sign the exact UTF-8 JSON bytes. Body fields are `schema` (1), `project`, `purpose`, `batch` (64 lowercase hex characters), `issuedAtMs`, `expiresAtMs` and `payload`. Use independent ledger and statement signers and the same batch and cutoff. Maximum lifetime is 15 minutes. The ledger contains `asOfMs`, `backupAtMs`, `restoredAtMs`, `counts`, `entries`, `postings` and `attempts`. The separate statement contains `asOfMs`, `count` and `rows`. Use the exact projections in `audit/signed-operations.mjs`. Independently check the settlement period, missing batches and source totals before relying on the result. Never derive statement rows from the internal ledger.

On an isolated demo host only, start with a clean environment and a fresh emulator. Exclude ambient credentials, cloud project and Firebase overrides. The two database commands require the exact local target below.

~~~sh
export GCLOUD_PROJECT=demo-rentshare-finance FIRESTORE_EMULATOR_HOST=127.0.0.1:8187 PAYMENT_LIVE_ENABLED=false
node audit/operator.mjs import "$PRIVATE_STATE" "$TRUST_JSON" "$EVIDENCE_JSON" "$SOURCE_BYTES" "$ACK_BYTES"
node audit/operator.mjs sweep "$PRIVATE_STATE"
~~~

For `arrears` require two signatures from the evidence custodian and independent reviewer. Bind the original terms and acknowledgement by digest. The review must cover the exact parties, period, source, amount, off-platform reconciliation and no dispute. Expire within 24 hours of review. Reject conflicts and hold exceptions. This writes demo review metadata only. A later invoice still needs its own authorization.

A zero exit on comparison means only that the supplied records match. Exit 1 means hold, and exit 2 means rejection or an execution failure. A failed alert write is reported on stderr. The two evidence files must be distinct private byte streams matching their signed hashes. No production historical data source is configured. Use independent reconciliation even after a valid signature.

## 10. Independent feeds and incident receipts

Use the same isolated operator environment. Give the ledger custodian, statement custodian, coverage signer and incident recipient distinct Ed25519 keys. Provision their pins out of band. Never give a signing key to the importer. Populate three disjoint, private directories for state, ledger and statement. Keep the incident inbox separate.

~~~sh
node audit/operator.mjs ingest "$PRIVATE_STATE" "$TRUST_JSON" "$COVERAGE_JSON" "$LEDGER_DIR" "$STATEMENT_DIR"
node audit/operator.mjs deliver "$PRIVATE_STATE" "$TRUST_JSON" "$SINK"
node audit/operator.mjs watch "$PRIVATE_STATE" "$TRUST_JSON" "$SINK" 1
~~~

Each inbox uses `<batch>.json`. The signed coverage envelope uses purpose `coverage` and payload `asOfMs`, `count`, `paymentsPaisa`, `refundsPaisa` and `statementDigest`. Hash the exact decoded statement body with SHA-256. Match cutoff, counts and separate payment and refund totals. A missing file becomes a hold. Independently check that all required periods have coverage manifests.

Delivery publishes allowed alert codes under `SINK/incoming`. The designated independent recipient signs an `incident` envelope with the alert filename stem as batch, `status` equal to `accepted` and `alertDigest` equal to SHA-256 of the exact incoming JSON bytes. Publish it under `SINK/acks` using the same filename. The maximum signed window is 15 minutes. Re-run delivery, verify both pending and invalid counts are zero, and investigate the financial hold separately. A receipt acknowledges delivery only. Preserve the original outbox. No real recipient or external channel is configured.

The foreground watch runs 1–60 sequential passes, waiting 60 seconds between passes. Each pass reads up to 20 pages of 50 locks, checkpoints the cursor on a capped scan and wraps after the end. On a hold inspect the outstanding alerts and finish scanning. After a crash, repeating a page must preserve already committed results. An expired unused reservation can be released. Claimed or uncertain attempts keep their locks pending independent evidence. Never dispatch from this tool. No system job is installed.

## 11. Restore controls

The operator snapshot includes redacted alerts, committed batch digests and authenticated acknowledgements. Supply separately trusted incident pins when acknowledgements exist. Revalidate each receipt against its alert. A restore starts scanning from the beginning. Keep source data, signing keys and recovery key custody separate. The fixture uses a transient key and deletes synthetic artifacts after validation.

The verifier also exercises [Firebase emulator export and import](https://firebase.google.com/docs/emulator-suite/install_and_configure#export_and_import_emulator_data) with clean processes, private directories and the pinned emulator. It checks data, identity flags, sign-in, access denial and local asset hashes. Hosted media, managed backups, assigned recovery objectives, production key recovery, intervening writes and production-scale timing require a separately authorized rehearsal.
