# Feature list and evaluation guide

**Local** means the launcher supplies the needed services. **Conditional** means a prerequisite such as an accepted agreement, an authorized account or verified external evidence must exist. **Closed** means execution is deliberately unavailable.

| Feature | Where to open it | Observable behavior or prerequisite |
| --- | --- | --- |
| Registration and authentication | Create account, Log in, My Profile | Local email registration, verification and profile completion. Use the terminal for a new example address. External OAuth and email delivery require separate setup. |
| Tenant dashboard | Overview → Find a Home | Local search, rental requests, roommate matching, household tools, service hiring and invoice review |
| Landlord dashboard | Overview → My Properties | Local publication, availability, request review, tenancy management and billing |
| Provider dashboard | Overview → My Service Listing | Local listing management, service requests and the Review service invoices shortcut |
| Administrator dashboard | Safety & Reports → Administrator Dashboard | Local staff UID only. The account retains its regular profile. |
| Property listing and search | My Properties or Find a Home | Search loaded listings by title, area, district or type. Filter by district and monthly ceiling. Clear filters restores the loaded set. Photos require hosted media. |
| Rental requests and tenancy | Rental Agreements | Accept or reject requests, propose terms, confirm occupancy, request and decide termination, retain prior terms |
| Roommates | Roommates | Save visibility, budget, district and lifestyle. Matching requires two visible compatible profiles. Adjust weights and inspect reasons. |
| Messaging | Messages | Rental discussions, roommate invitations and eligible service conversations. Mobile navigation returns to the thread list. |
| Household accounting | My Household | Active roommate relationship required. Record bills, daily meals and weekly rates. Inspect each member’s share. |
| Home and utility services | Home & Utility Services | Browse services by category. Official electricity, water and piped gas entries link to outside resources. They cannot be hired as private merchants. |
| Service creation | My Service Listing | Edit coverage, pricing, schedule, consent and visibility. Public eligibility varies by service and review status. |
| Hiring and termination | Manage service requests or My service arrangements | Request, accept, decline, withdraw, cancel or confirm completion where applicable. Review active and previous arrangements. |
| Invoice management | View invoices in an eligible agreement or service | Issue a proposal, confirm or decline, withdraw, reissue and void eligible charges. Status, version and financial locks govern each action. |
| Invoice search | Invoices & payments | Choose issued or received, page through results, look up a reference and inspect versions. |
| Historical billing | Rental month range or service history | Read up to 12 rental months at once and inspect previous terms. New historical issuance remains closed locally. Independent evidence and review are required. |
| Merchant configuration | Landlord or provider → My Profile | Read status and restrictions. Encrypted submission requires HTTPS, an approved vault and enabled onboarding. The launcher leaves onboarding closed. |
| Ledger and payment history | Invoices & payments → Load history | Verified records support receipt downloads. The disposable session begins empty and creates no settlements. |
| Disputes and refunds | Payment status and support, Financial review | Eligible participants may dispute charges. A full refund request requires verified payment. Staff review cannot transfer money. |
| Administrative controls | Safety & Reports | Reports, property visibility, user restrictions, service moderation and merchant or invoice review. Protected document actions require separate configuration. |
| Responsive interface | Open navigation, header, Messages | Mobile drawer, keyboard focus, thread switching and responsive forms. Day, night and system themes. |
| External payment execution | Provider boundary | **Closed** for all accounts. No real or simulated checkout. |

See the [user guide](USER_GUIDE.md) for a walkthrough and the [evidence matrix](evidence/README.md) for the limits of the recorded checks.
