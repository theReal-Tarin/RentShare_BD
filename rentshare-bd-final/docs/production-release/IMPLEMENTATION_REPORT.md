# RentShare BD RC2.1 implementation report

13 December 2026 · Private acceptance only

## Current release identity and recovery

The original development repository at `[private development repository]` remains on `feature/rentshare-v2`, commit `ae322b7c130e224289e1cb87d9c40aae6e397c46`, with owner edits. All 127 covered owner files matched the installed release hashes, and the detailed Git status matched the prior saved inventory. The export is an independent source tree. No publication branch, push or deployment was created.

The current working release is `RentShareBD-RC2.1-source`. It is an exported source tree. No publication branch has been established. The original RC2.1 manifest matched 137 inputs before edits. Work had expanded the export to 142 files and reported 224 Node passes. All 142 hashes matched before this continuation. The private recovery checkpoint also holds the preceding verifier, installer, verifier README, pinned manifest and acceptance report. The current manifest covers 146 source paths. The independent verifier now accepts `--source` to validate the actual tree without applying the older overlay. It stages only expected inputs and excludes local configuration, caches, binaries, installed packages and generated output.

## Current implementation and limits

- The default Next production build generates Tailwind utilities from the application sources before bundling. The development loader and independent Webpack build remain available. Compiled styles and security responses were checked on both builders.
- Registration and both main and scoped financial interfaces run against demo Auth and Firestore. The authenticated role suite checks property availability, rental proposals, mutual termination, service listing and hiring, cancellation, retained terms, corrections, disputes, redacted receipts and staff restrictions. Synthetic receipt data exists only in the disposable emulator. Google popup code initializes on explicit selection, preserving the SDK storage order.
- Accessible navigation supports Escape, focus restoration and a focusable page heading. The app honors reduced motion during section changes. Dashboard and service text contrast was adjusted following browser measurements.
- Reservations and settlement revalidate current terms, binding to a merchant revision and checkout claim, and consistency on replay. Refund verification binds proof timing to the original independent approval. Restricted reviewers cannot authorize posting. Concurrent checks cover duplicate and conflicting evidence. All provider entry points stay closed.
- Arrears ingestion now verifies the actual archived agreement and acknowledgement bytes against separate signed commitments. The accepted terms, service definition, participant roles, review and disqualifying records are checked transactionally. There is no approved production custodian.
- Signed ledger and statement files arrive through separate inboxes. A third key attests the cutoff, row count, digest and payment and refund totals. Missing files create holds. Batch commitments protect against conflicting reuse. Feed authenticity still depends on independent custodians and complete period delivery.
- A bounded foreground operator continues after capped scans. It retains ambiguous locks and permits a distinct audit event after a newer inconclusive observation. Delivery requires separate incident signatures and reports outstanding or invalid acknowledgements. Encrypted local recovery preserves verified receipts. A separate emulator export/import exercise covers Firestore, Auth and a linked local asset. No external notification service, remote data connector, scheduler or managed backup was provisioned.

## Retained RC2 changes

- Invoice lists now filter live mode in the query before taking a page. Confirmation requires matching history action and actor. A reservation or hold disables correction in projections. The write checks also inspect refunds and open cases.
- Production bootstrap refuses emulator routing, demo project IDs and a client/server project mismatch. Strict session time, byte length and UTF-8 checks apply before processing. Invoice and onboarding changes require the live switch to be explicitly false.
- Merchant review remains separate from merchant ownership. Only an eligible independent review with evidence can be recorded. Staff cannot approve their own configuration. A restricted reviewer blocks a later dispatch. Local suspension and revocation cannot substitute for provider actions.
- Read-only invoice, status, review and ledger lookups avoid unnecessary writer contention. Relevant writes use at most five SDK attempts. Retryable transaction bodies contain no provider I/O. An ambiguous client response requires a fresh read. Unclaimed expiry now updates the invoice. Claimed or uncertain attempts retain their lock.
- Receipt checks cross-reference immutable financial history, the consumed query, the attempt, the reference claims, both ledger sides and the original settlement. Refunds also require the corresponding completed support case and request ID. A resolved dispute can be followed by a separate full refund request. Prior cases are archived with increasing versions. A corrected invoice can receive a new case.
- Financial controls have keyboard focus indicators, wrapping, theme-specific error colors and mobile sizing. A stale user cannot trigger a saved receipt handler after sign-out. Component tests check payment and refund record text in memory.
- A standalone static release check, suggested indexes, dedicated browser acceptance harness, expanded rules and transaction tests and a smaller audit dependency tree are included. See CHANGELOG.md for exact paths.

## Boundaries

The existing billing model covers Dhaka calendar rent, fixed accepted terms, subscription terms and completed service proposals. Missing records never establish debt. Historical issuance requires independently reviewed, current outstanding evidence and full-period terms. Only the demo importer exists. No approved production evidence source or ingestion service has been connected. Renewal needs a new accepted term. Partial periods and partial refunds remain outside the implemented policy.

An invoice confirmation, internal review, browser redirect or callback never marks a payment successful. The hard provider gate rejects all six worker operations. Recipient-specific collection is pending written approval and a reviewed adapter. No real payment, provider proof or live merchant activation occurred. No production resource was accessed or changed.
