# RC2.1 milestone decisions

13 December 2026 · Local acceptance covers the reviewed export. See TEST_RESULTS.md for counts and KNOWN_BLOCKERS.md for release conditions.

| Milestone | Local decision | Evidence and boundary |
| --- | --- | --- |
| 1. Recovery checkpoint | Pass | 142 original inputs and five companion files verified in private storage. |
| 2. Source reconciliation | Pass | All Work hashes matched. Existing implementation retained. Original development status preserved. |
| 3. Test dependencies | Pass | Clean dedicated lock, scripts disabled, two Playwright engines and reviewed JAR. |
| 4. Release verifier | Pass | 146 reviewed source hashes, both requested options, exit 0. |
| 5. Firestore | Pass | Rules 11, merchant 6, invoice 9, financial 61. |
| 6. Authenticated roles | Pass | Four roles in Chromium and WebKit, including denied staff access and logout. |
| 7. Workflows | Pass locally | Service and rental lifecycles, invoice correction, suspension, revocation, disputes, receipts and refund review. Real onboarding and money movement remain closed. |
| 8. Mobile and accessibility | Pass for automation | 160 viewport and theme checks, keyboard interaction and eight touch contexts. Device and assistive technology evaluation still required. |
| 9. Live dependency audit | Pass | Initial tool findings resolved in the dedicated lock. Six npm scopes returned zero findings. |
| 10. Production builds | Pass | Default Turbopack and Webpack each built 25 pages and passed 15 compiled method checks. |
| 11. Historical intake | Pass with synthetic evidence | Actual input bytes, separate signers, matching authority, review, archival binding and replay checks. Approved source absent. |
| 12. Statements | Pass with synthetic feeds | Independent signed inboxes, coverage, totals, freshness and missing-file holds. Live feed and source completeness unverified. |
| 13. Recovery and alerts | Pass locally | Resumable scans, bounded foreground command, local delivery and signed receipt. External responders and unattended production operations unconfigured. |
| 14. Disaster recovery | Pass locally | Source checkpoint, encrypted operator data, fresh Firestore and Auth emulator import and local media integrity. Managed recovery remains open. |
| 15. Concurrency and settlement | Pass on isolated data | Contention, claim binding, idempotent settlement and refund chronology. No provider certification. |
| 16. Engineering corrections | Pass on covered cases | Recovery requeue, receipt and merchant binding, focus, contrast and deferred Google popup initialization. |
| 17. Regression | Pass | 238 Node and 87 emulator executions with shared cases. Both lint targets and TypeScript clean. |
| 18. Documentation | Complete | All eight production documents covered by the manifest. |
| 19. Acceptance report | Complete | Sibling local report with reviewed source identity and redacted test evidence. |

**GO** for continued private testing. **NO-GO** for public traffic, production changes and real payments. The independent production prerequisites remain open.
