# RC2.1 local acceptance evidence

13 December 2026 · **GO for private regression testing only** · **NO-GO for deployment and real payments**

The supported command in DEPLOYMENT_GUIDE.md passed with `--source`, `--browser-tools` and `--audit-registry`. The verifier hashed 146 inputs and staged only those files in a disposable workspace. Node 24.24.0, npm 11.21.3, Java 26.0.1 and Next 16.4.6 ran on macOS arm64. The sibling `RentShareBD-RC2.1/local-evidence/acceptance-13.txt` retains the manifest digest, selected output and measured timing.

## Node suites

| Node suite | Run | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: | ---: |
| `finance-interactions.test.cjs` | 9 | 9 | 0 | 0 |
| `finance-render.test.cjs` | 8 | 8 | 0 | 0 |
| `financial-boundaries.test.cjs` | 6 | 6 | 0 | 0 |
| `payment-release.test.cjs` | 64 | 64 | 0 | 0 |
| `production-invoice-api.test.cjs` | 26 | 26 | 0 | 0 |
| `production-invoice-client.test.cjs` | 11 | 11 | 0 | 0 |
| `production-invoice-policy.test.mjs` | 10 | 10 | 0 | 0 |
| `production-merchant-review.test.cjs` | 11 | 11 | 0 | 0 |
| `production-merchant-revisions.test.cjs` | 12 | 12 | 0 | 0 |
| `production-merchant-settings-client.test.cjs` | 9 | 9 | 0 | 0 |
| `production-merchant-verification.test.cjs` | 6 | 6 | 0 | 0 |
| `production-payment-protocol.test.cjs` | 5 | 5 | 0 | 0 |
| `production-payment-settings.test.cjs` | 14 | 14 | 0 | 0 |
| `production-payment-vault.test.cjs` | 16 | 16 | 0 | 0 |
| `operations.test.mjs` | 31 | 31 | 0 | 0 |
| **Total** | **238** | **238** | **0** | **0** |

Fourteen application suites contributed 207 passes. The operator suite contributed 31. There were no failures, cancellations or skips. Both source packages installed offline with lifecycle scripts disabled and passed npm tree validation. Type generation, TypeScript, full ESLint and scoped ESLint passed with zero lint warnings. Node reported module type detection for direct TypeScript imports. npm reported maintenance deprecations and Next reported an empty build cache.

## Firestore integration

| Isolated demo suite | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Rules | 11 | 0 | 0 |
| Merchant | 6 | 0 | 0 |
| Invoice | 9 | 0 | 0 |
| Financial | 61 | 0 | 0 |
| **Total** | **87** | **0** | **0** |

The financial suite reuses 60 of the Node cases against Firestore and adds a foreground operator exercise. Do not add these counts to the Node total as unique cases. The emulator emitted transaction lock warnings during contention. Per-suite counts are recorded with the final run. No production throughput, index readiness or latency claim follows from this exercise.

Three 64-way in-memory races generated 189 controlled conflicts. Only one reservation effect, dispatch claim and settlement pair were permitted. Five forced conflicts produced no handoff. Emulator paths tested checkout ownership, conflicting proof digests, reviewer restrictions, duplicate posting, terminal outcomes and stale claims. The operator queued a claimed attempt and preserved the lock through local incident delivery and signed receipt replay. No provider network operation ran. The isolated loader supplies synthetic verification conditions to test the accounting code. The release worker gate remains unconditional.

## Builds and HTTP behavior

| Builder | Static pages | Compiled handlers | Browser bundles scanned |
| --- | ---: | ---: | ---: |
| Default Turbopack | 25/25 | 15/15 | 13 |
| Webpack | 25/25 | 15/15 | 43 |

Each production build returned six 410 responses for retired methods and nine 401 responses for protected methods under unauthenticated direct calls. The compiled style checks and selected private marker and retired URL scans passed. The separate 26-page browser build adds an isolated fixture and local Firebase wiring. The fixture is excluded from release source.

## Browser acceptance

Both Playwright Chromium 160.0.8195.19 and WebKit 27.2 ran the workflows from fresh emulator data. Login used email and password. Registration exercised the email gate and local Admin SDK verification. Actual email delivery and third-party OAuth were excluded.

| Identity | Behavior checked in each engine |
| --- | --- |
| Tenant | Registration, profile creation, rental request, agreement confirmation, termination, service hiring and cancellation, invoice decline and confirmation, dispute, receipt and full refund request |
| Landlord | Property publication and availability, proposal, termination, unrelisted property, rent issuance, pending merchant settings, linked history and reciprocal records |
| Service provider | Listing creation and publication, hire acceptance, preserved terms, withdrawal, reissue, confirmed cancellation and reconfirmation, restrictions and local revocation |
| Administrator | Allowlisted access and negative checks for other users, pending merchant inspection, suspension, dispute resolution, stalled attempt review and refund approval hold |

The tests checked 160 viewport and theme combinations across four finance views, four authenticated dashboards and two service views in each engine. Widths were 320, 390, 768 and 1280 CSS pixels with both themes. axe-core 4.14.1 found zero violations under the selected WCAG 2.0 and 2.1 A and AA rules. Keyboard checks included Tab, macOS WebKit Option-Tab, Enter, Escape, focus return and section focus. The suite checked landscape, reduced motion, mobile navigation, disabled checkout, exclusion of a seeded sandbox record, logout and session isolation. Eight additional mobile contexts verified trusted touch input on the theme control and used taps for navigation, history, rotation and logout.

The receipt records were generated only inside the disposable demo. The tests checked downloaded contents and both ledger directions and established that approval alone leaves the refund unposted. No provider statement was fabricated or accepted as real evidence. This is automated browser coverage. Physical devices, assistive technology and end-user evaluation remain separate.

## Signed inputs, dependencies and recovery

- Historical rent and service intake required original bytes and two independent signatures. Tests covered digest mismatch, invalid signatures, inconsistent state and replay. Independently signed ledger, statement and coverage envelopes exercised separate inboxes, missing input holds, exact totals and duplicate commitment protection.
- The live npm audit found zero known vulnerabilities in production and full scopes of all three locks. The audit and tools production graphs are empty. See SECURITY_AUDIT.md for the initial findings and tool-only overrides.
- The 142-file input checkpoint plus five companion files revalidated. The operator archive restored the batch and alert and rejected corruption, a wrong key and overwrite. A separate signed receipt round trip preserved acknowledgement and rejected a different trust key.
- A fresh emulator import verified five Firestore documents, two Auth identities including one disabled, email verification, password sign-in, client denial and one local media asset. Tampered input, the wrong encryption key and an existing restore directory were rejected. No hosted service was restored.
