# Doogle South Africa compliance review — working checklist

Status: engineering review only; this is not a legal compliance certificate. Last source check: 13 December 2026. A South African lawyer or privacy professional must verify legal applicability against Doogle's actual operating model and current amendments before production launch.

## Intended operating model

Doogle intends to be a free, AI-assisted connection platform for basic local services. It helps users discover and connect with one another. It does not charge users to find work or request a service, submit applications for them, employ or supervise them, arrange payment, or guarantee the outcome of work. Users decide whether to meet, agree on terms, and proceed. Doogle can enforce platform rules, moderate accounts, and block connections.

This product description is not a legal classification. Matching, profiling, moderation, communications, and the real behavior of the service must be reviewed. Terms must not claim that Doogle is never responsible for its own conduct or disclaim rights that cannot lawfully be waived.

## Required review and evidence

| Area | Engineering evidence to maintain | Legal question / owner |
| --- | --- | --- |
| POPIA accountability and lawful processing | Data inventory, purpose and lawful-basis record, privacy notice versions, consent records, operator agreements | Confirm responsible-party/operator roles, lawful bases and notice requirements |
| Minimization and retention | Field inventory, retention schedule, deletion jobs, identity-document decision | Confirm necessity and retention for identity verification and moderation records |
| Data subject rights | Export, correction/deletion/complaint request queue, response records | Confirm timelines, exceptions and PAIA/Information Officer obligations |
| Security safeguards | Access matrix, encryption and secret controls, incident runbook, audit-log controls, vendor review | Validate technical/organizational measures and breach response |
| AI matching/profiling | List of features used, matching rules, model/provider, change log, appeal process | Assess POPIA section 71 and any other obligations for decisions with legal or similarly substantial effects |
| ECTA | Accurate service/provider disclosures, electronic terms and records, privacy/security statements | Review whether Doogle is a supplier or intermediary for relevant provisions and what duties apply |
| Consumer Protection Act | Accurate claims, fair terms, complaints route, no misleading guarantees | Confirm application to Doogle's actual free service and future paid features |
| Employment Services Act | Product diagrams and user flows showing precisely how matching and contact work; no work-seeker fee | Obtain written advice on whether Doogle is a private employment agency or another regulated employment service and whether registration applies |
| AI/support vendors | Data-flow map, contracts, subprocessors, cross-border locations, opt-in and retention settings | Review operator, transfer, consumer and AI/privacy obligations before enabling a third party |

## Product safeguards

- Keep the core connection service free. Never charge a work seeker to apply or connect.
- Make clear that Doogle provides discovery and connection, not employment, supervision, payment, or a guaranteed outcome.
- Do not promise that Doogle has no liability. Review limitations and user notices with counsel.
- Keep precise location and optional profile information private by default. Offer clear public/private controls.
- Do not collect identity documents unless necessity, security, retention, and legal basis have been reviewed. Staging currently does not store documents; an identity request without evidence must not be approved.
- For AI matching, document inputs and purpose; avoid sensitive attributes; provide correction, explanation, and human review/appeal where required.
- Doogle's in-browser help assistant currently routes common topics using fixed rules. User messages remain in the browser and are not sent to an AI provider. Do not describe it as generative AI or promise it can resolve every issue.
- The content and platform rules should be understandable and available in relevant South African languages as the service grows.

## Primary references

- South African Government, [Protection of Personal Information Act 4 of 2013](https://www.gov.za/documents/protection-personal-information-act)
- Information Regulator, [security-compromise guidance](https://inforegulator.org.za/2025/08/19/fact-sheet-handling-of-security-compromises/)
- South African Government, [Electronic Communications and Transactions Act 25 of 2002](https://www.gov.za/documents/electronic-communications-and-transactions-act)
- South African Government, [Consumer Protection Act 68 of 2008](https://www.gov.za/documents/consumer-protection-act)
- Department of Employment and Labour, [Private Employment Agencies and Temporary Employment Services guidance](https://www.labour.gov.za/DocumentCenter/Pages/Private-Employment-Agencies-%28PEA%29-and-Temporary-Employment-Services-%28TES%29.aspx)

Check current amendments, commencement dates, regulations, codes and regulator guidance at the time of legal review. Do not mark an item compliant without evidence and sign-off by its accountable owner.
