# RentShare BD
## University project report

**Submission date** · 13 December 2026  
**Domain** · Housing, shared living and household services in Bangladesh  
**Deliverable** · Full-stack web application with a local evaluation environment

### Abstract

RentShare BD brings rental listings, roommate selection, household costs and service arrangements into one application. A tenant can find a property, agree on terms with the owner, request a service and review the resulting charges. A landlord or provider can trace an invoice to the arrangement that created it. An authorized reviewer can examine a dispute without having authority to invent a successful transaction. The submission demonstrates these relationships locally using Firebase emulators. External payment execution remains closed pending bKash authorization.

### Problem and objectives

A property advertisement, negotiation, agreed rent and subsequent bill can describe the same relationship at different times. If a listing changes, the participants still need to know which amount they accepted. Roommates have a related need to distinguish household expenses from the amounts individually owed. The project addresses these problems by preserving the agreement, recording consent to changes and separating household calculations from verified payment records.

The objectives were to make the principal workflows usable from a phone or desktop, define permissions for each participant, retain evidence for billing decisions and prevent an unresolved payment from being presented as settled. The design also supports independent administrative review while keeping merchant credentials out of the client’s normal read path.

### Method and design

The project uses a role-based Next.js application backed by Firebase Authentication and Firestore. The browser subscribes to permitted marketplace and conversation records. Operations that require consistency across documents use authenticated server routes and Firestore transactions. Accepted terms, invoice versions, disputed balances and verified ledger entries have distinct records. The design lets a later reviewer reconstruct what a participant accepted even after a listing or service changes.

For example, a landlord can accept a rental request and propose a tenancy. When the tenant confirms, the system records occupancy, snapshots the agreed rent and removes the listing from availability. A subsequent invoice identifies the agreement and billing month. Declining the invoice leaves a history of the proposal. Confirming it records acceptance of the charge. A payment receipt requires separate verification.

### Implementation

| Area | Implemented behavior |
| --- | --- |
| Accounts and trust | Email verification, profile setup, role-specific navigation, server-authorized staff tools and restrictions |
| Rental marketplace | Publication, availability, search by location or type, rent filtering, requests, agreement confirmation and mutual termination |
| Shared living | Preference matching, invitation-based conversations, expenses, daily meals and weekly rates |
| Services | Individual or business listing, category-specific publication checks, hiring, subscriptions, completion, cancellation and history |
| Billing | Source-bound invoices, recipient and payer views, version history, controlled historical charges and dispute or refund review |
| Administration | Moderation, account restrictions, identity review, merchant review and financial case handling |
| Operations | Isolated evidence ingestion, statement comparison, recovery scans, acknowledgement tracking and restore exercises |

The final interface changes make property filters resettable, identify the loaded results, connect request shortcuts, preserve access to invoices on cancelled recurring services and add a return path from mobile chat. The invoice client checks the requested period before presenting a historical charge. The submission launcher creates disposable accounts for assessment without requiring a production Firebase project.

### Evaluation

The [acceptance record](evidence/README.md) documents the earlier reviewed source and explains which checks apply to the final edits. There were **238 passing Node tests** and **87 passing Firestore executions**. Sixty financial cases ran in both environments. Browser scenarios covered the three public roles and an administrator in Chromium and WebKit. Automated checks covered selected accessibility rules across 160 layouts. Both earlier production builds passed.

The final edits passed TypeScript and targeted ESLint checks. A separate launcher check compiled the local application, created four profiles, loaded the home page and authenticated the staff account against the local server. These checks give evidence that the university environment starts successfully. The complete browser and regression suites were not repeated on those edits.

### Limitations and conclusion

Property text and rent filters apply to the current set of up to 100 loaded listings. This is bounded discovery. Completeness at national scale, physical-device accessibility, production contention and real user outcomes have not been established. Local Auth verification does not measure email delivery. Hosted photos, identity evidence, AI access and actual operations infrastructure require separate configuration.

The project can be assessed locally from the supplied archive. It preserves a clear distinction between agreement, charge, payment evidence and settlement. Direct payment must ultimately reach each landlord’s or service provider’s own verified merchant account. The provider contract, approved integration and independent confirmation of those transfers remain external requirements. The application cannot execute them in this submission.

### Supporting materials

- [User guide](USER_GUIDE.md) and [feature matrix](FEATURE_LIST.md)
- [System architecture](SYSTEM_ARCHITECTURE.md) and [database schema](DATABASE_SCHEMA.md)
- [Testing evidence](evidence/README.md) and [provider requirements](PAYMENT_PROVIDER_REQUIREMENTS.md)
