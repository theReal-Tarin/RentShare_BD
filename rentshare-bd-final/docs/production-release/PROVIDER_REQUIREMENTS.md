# bKash integration requirements for RC2.1

13 December 2026 · **Blocked by external provider authorization**

bKash’s [business overview](https://www.bkash.com/en/business) describes gateway and refund products. Its [merchant form](https://www.bkash.com/en/business/merchant) asks about identity, trade licensing and banking. The [online business page](https://www.bkash.com/en/business/online-business) offers a separate onboarding path. The [checkout terms](https://www.bkash.com/en/page/terms-of-use-checkout) describe conditional holds. None of these pages establishes acceptance of the RentShare model. A versioned developer contract for this use case was unavailable during review.

## Evidence and acceptance matrix

| Decision | Published basis or gap | Required before enabling |
| --- | --- | --- |
| Eligible business and recipients | The two onboarding pages collect business information. Eligibility for landlords and service providers is unconfirmed. | Written approval for both use cases, contracting entity, beneficiary scope, KYC process and country or currency limits. |
| Direct settlement | The product overview establishes gateway availability only. | Obtain written permission for independent recipients, unique ownership evidence and settlement destination for each revision. Demonstrate two approved recipients with no cross-routing or platform collection. |
| Merchant secrets | No verified contract for the credential set or delegation model. | Reconcile the provisional vault schema with approved issuance, refresh, storage, expiry, revocation, environment and key rotation rules. Keep submission off. |
| Payment creation | Official version, endpoints, payload, execution and idempotency semantics unconfirmed. | Document the authorized sequence, currency conversion, reference uniqueness, repeat protection, timeout recovery and test vectors. Reserve an immutable invoice, payer and recipient revision before any dispatch. |
| Held or ambiguous funds | Checkout terms allow a hold in some circumstances. | Never treat holds, redirects, invoice confirmation or a customer message as payment. Obtain authoritative status mapping, hold expiry, reversal and completion evidence. Preserve unresolved locks. |
| Redirects and callbacks | No verified notification scheme. | Confirm permitted origins, authentication and replay rules if supported. Test repeated, out-of-order, stale and unauthenticated events. Use independent server confirmation for posting. |
| Settlement and reporting | No statement format, schedule or fee agreement available. | Verify recipient, amount, currency, attempt, invoice version and unique payment reference against independent evidence and both ledger directions. Define cutoffs, reporting access and discrepancy ownership. |
| Refund and dispute | Product availability gives no merchant-specific refund rights. | Verify limits, original binding, request uniqueness, fees, settlement finality and dispute workflow. Current code permits reviewed full refunds only. Partial refunds require design and approval. |
| Certification and launch | No approval, real-money trial or secure host acceptance provided. | Separate environments, test data isolation, approved HTTPS and credential handling, provider certification, owner-authorized controlled real payment and refund, then independent production approval. |

The internal data objects and test identifiers in this repository are RentShare-specific. No provider API URL, signature, grant method, fee, status code or production credential is asserted by this matrix.

## Obtain in writing

1. Confirm that RentShare BD may serve independent landlords and service providers for these use cases. Obtain written onboarding, ownership, delegation, credential handling and direct settlement terms. Funds must go directly to the verified recipient. No platform merchant account or custody.
2. Confirm required business documents, allowed customer flows, authentication model, credential scope, expiry, rotation, revocation and merchant identifier uniqueness. Establish ownership independently of successful API authentication, identity documents and internal admin approval.
3. Obtain official, versioned integration specifications for creation, execution, status and recovery by a stable reference after timeouts. Confirm terminal statuses, supported amounts and currency, customer authentication, error handling, retry limits, rate limits and settlement windows.
4. Obtain callback verification and replay rules, signing key rotation, network requirements, return URLs, correlation identifiers and the authoritative transaction query. A browser redirect, webhook, success message, screenshot or manual transaction ID is insufficient.
5. Confirm refund and dispute authorization, full and partial refunds, irreversible outcomes, reporting, fees, reconciliation exports, charge handling, customer support and breach reporting channels.
6. Obtain separate preproduction access, certification cases, written production approval and merchant-specific consent. Share secrets only through an approved secret-management channel.

## Integration boundary

`app/lib/providerGate.ts` rejects every worker entry. No HTTP handler accepts provider proof, sets an account active or marks invoices paid. A future approved adapter must be reviewed before this gate can change. No environment value can authorize this build.

The names `ownershipProofs`, `authenticatedCallbacks` and `providerChecks` refer to RentShare's private internal records. They are not provider API contracts. A separately controlled writer must independently validate official responses and bind merchant, revision, payer, amount, BDT, invoice version, attempt, reference, timestamps and a stable evidence digest. Prove unique binding of each provider merchant account before activation. Never seed or manually edit these collections to activate a real merchant.

A claimed attempt permits one provider creation call outside Firestore transactions. On an ambiguous result retain the lock and query the provider with the original identifiers. If the provider cannot establish the outcome, hold and escalate. Verify terminal failure before permitting another attempt. Independent refund results must match the exact original transaction and approved full amount. Validate all internal limits and reference formats against approved documentation before enabling anything.

## Evidence required before opening any gate

Track a written scope decision, dated contract version, approval owner, test environment identifier, redacted acceptance results and separate production sign-off. Verify routing for two independently approved recipients and prove that one merchant cannot access the other’s records. Check declined, cancelled, expired, ambiguous, late and duplicate results without collecting twice. Verify full refund settlement and two-sided reconciliation independently. A vendor response does not grant permission to make a real-money test. Secure hosting, owner approval for a controlled test and documented acceptance are separate conditions.

No provider response or merchant approval was supplied as evidence for RC2. No API endpoint, signature scheme, test secret or provider-specific status mapping has been assumed.

## Local engineering boundary on 13 December 2026

The landlord or service provider named on the obligation must own the approved merchant account for that revision. Do not implement collection into a RentShare account, pooled settlement, an alternate recipient or a fallback wallet. Reject any unknown or mismatched beneficiary. Recheck ownership, revocation, amount and destination under the approved contract at dispatch and settlement. Demonstrate separate routing for at least two approved recipients, and test changed credentials, ambiguous responses, duplicates and refund ownership with authorized provider evidence.

The receipt and refund UI was exercised with explicitly synthetic historical records inside demo Firebase only. Independent statement signatures, coverage attestations, incident acknowledgements and archived evidence formats are RentShare test contracts. None establishes an actual provider message, settlement, credential grant, merchant ownership, agreement to act for a recipient or authorization to move funds. No real statement was supplied.

All six worker operations remain closed in deployable code. The controlled tests exercise accounting logic through an isolated test loader. Provider certification, real credentials, approved integration specifications, hosting review, owner sign-off and controlled acceptance remain outstanding. No funded attempt is permitted.
