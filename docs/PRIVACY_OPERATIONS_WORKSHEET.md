# Privacy operations worksheet (working document)

This is an internal checklist, not a published privacy notice or legal opinion. Assign an owner and confirm the details before accepting real users. Keep this file private if it is filled with personal names or provider details.

## Accountable people and contact

- Doogle entity/legal name: **[complete]**
- Information Officer and deputy: **[appoint, register, add contact route]**
- Privacy request contact email: **support@atlastechnologygroup.co.za**; establish monitoring and complete the postal address before launch.
- Support response target and escalation owner: **[set]**
- Regulator / PAIA links and current manuals: **[verify and link]**

## Data map to verify against production

| Data | Why it is used | Current storage / recipients | Retention and deletion owner |
| --- | --- | --- | --- |
| Name, email, mobile, account type, adult confirmation | Account and contact | PostgreSQL; email and SMS delivery provider when configured | **[set period / process]** |
| Approximate location, profile, skills, preferences | Job matching | PostgreSQL; location rounded for public job views | **[set period / process]** |
| Exact job coordinates and any address | Job logistics | PostgreSQL; access rules in database views | **[review access and encryption]** |
| Applications, messages, reports, reviews, support | Marketplace operations and safety | PostgreSQL; support/moderation staff as authorized | **[set periods / legal holds]** |
| Session hashes, login IPs and user agents | Authentication and abuse review | PostgreSQL and server logs | **[set short operational period]** |
| Identity-document metadata and storage keys | Verification | Document provider is not connected | Do not collect documents until storage, access, scanning and deletion are ready |
| Verification and job-alert codes | Verify account / reset password | Hashed OTPs in PostgreSQL; delivery provider when configured | Codes expire after 10 minutes; confirm cleanup procedure |

Providers to list and verify: hosting, database/backups, email, SMS, CAPTCHA, error monitoring, analytics, support inbox, file storage, and any staff access tools. Record provider region, subprocessors, contract, access controls, breach contact, deletion process, and cross-border transfer review for each.

## Operating procedures required

- [ ] Publish approved privacy notice and PAIA manual; remove draft labels only after review.
- [ ] Set request intake, identity verification, assignment, response deadline, decision, appeal/escalation and completion records.
- [ ] Set the account deletion/anonymization workflow, legal hold checks, backup expiry behavior and proof of completion. The app currently records requests; it does not execute deletion.
- [ ] Set retention periods for each data class and run scheduled purge jobs with monitored results. Do not assume the migration's starting values are final policy.
- [ ] Train staff on least privilege, confidentiality, report handling, exports and audit logs.
- [ ] Keep a breach register. Document who assesses incidents, contains access, preserves evidence, contacts providers, assesses affected people, and makes required notifications.
- [ ] Review overseas processing and transfers before enabling a provider.
- [ ] Avoid production analytics, session replay, or advertising trackers until their data flows and consent are reviewed.

## App behavior currently implemented

The signed-in privacy center supports a JSON data export and submits correction, deletion and complaint requests for human handling. Signup records required Terms/Privacy acceptance and optional marketing and operational-message consent separately. The current backend does not send queued job alerts by email/SMS, carry out account deletion, or implement a retention scheduler. See `docs/INTEGRATIONS.md` and `backend/README.md` for other gaps.
