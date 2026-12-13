# Doogle: briefing for an employment-law / data-protection attorney
Prepared 25 November 2026. This is a briefing, not legal advice. Please confirm every statement against the primary sources.

## 1. The business
Doogle is a free, location-based odd-jobs marketplace for South Africa. People who need a task done post it; registered job seekers get matched by skills, distance, availability, category and expected pay, are notified, and apply; the poster picks a person. Nobody pays to join, post, apply or be matched. Revenue is planned from clearly labelled advertising, sponsorships, institutional partnerships and affiliate links. Personal data is not sold, and ad targeting uses category and region only. Doogle does not hold or pay wages, does not set terms of the work and is not a party to the agreement between poster and worker. Accounts are 18+. Users sign up with their own email address and mobile number. Hosting: a self-managed PostgreSQL server (location to be confirmed).

## 2. Questions for you
**Employment Services Act 4 of 2014**
1. Is Doogle a "private employment agency" today? The Act covers services such as referring work seekers to employers and advising employers on available matching work seekers, when done "for gain". Does advertising and sponsorship revenue amount to gain?
2. If the Employment Services Amendment Bill (B16 of 2026) removes "for gain", is a free matching platform clearly covered? What is the expected timetable?
3. Is section 13 registration open, and if so, what is the process, cost and timing? Can Doogle launch before registering, or must it wait? Is there a lawful "notice-board only" design (no matching, no notifications) that avoids registration, and is it worth it?
4. Section 14/15/16/17 obligations (no fees to work seekers, no keeping original ID documents, records for three years, limits on what work-seeker information is processed): how should they shape data retention and profile fields?
5. Foreign nationals: what must Doogle require of posters, and what must Doogle avoid (nationality filtering)?
**Work relationships**
6. Are workers on Doogle independent contractors or employees of the poster? Many posters will be households (domestic work: UIF, COIDA, minimum wage). What should the terms say, and what is Doogle's exposure?
7. Children: the design is 18+ only. Is that the right choice, and what would a lawful 15-17 pathway require?
**POPIA, ECTA and Consumer Protection Act**
8. Information Officer appointment and registration; operator agreements with email, SMS, CAPTCHA, hosting and ID-verification providers; cross-border transfers (section 72).
9. Retention versus deletion: reconcile the three-year placement record requirement with users' deletion requests. Is anonymisation acceptable?
10. Direct-marketing rules (including the April 2026 Consumer Protection Act changes), consent wording, and website disclosures under ECTA.
11. Advertising and sponsorship: labelling rules, advertiser vetting, liability for sponsored content.
**Liability and safety**
12. Limitation-of-liability, disclaimers, safety incidents between strangers, dispute handling, and the wording of "verified" badges so they never overstate what was checked.

## 3. Drafts attached
`02_terms_of_use_DRAFT.md`, `03_privacy_policy_DRAFT.md` (placeholders in [brackets]; items marked [ATTORNEY] are open). The database schema and a plain-language description of how matching works are in the project folder.

## 4. Research sources used (verify before relying)
- Employment Services Act 4 of 2014 text: https://www.parliament.gov.za/storage/app/media/Docs/acts/581145_1.pdf
- Employment Services Amendment Bill B16-2026: https://static.pmg.org.za/B16-2026_Employment_Services.pdf ; committee call for comment: https://www.parliament.gov.za/press-releases/media-statement-employment-and-labour-committee-calls-public-input-employment-services-amendment-bill
- 2018/2019 draft registration regulations and Department notice: https://www.gov.za/sites/default/files/gcis_document/201812/42140rg10902gon1432s.pdf ; https://www.gov.za/news/labour-registration-private-employment-agencies-and-temporary-employment-services-26-feb-2019
- BCEA sections 43-44 (children): https://www.acts.co.za/basic/bcoe97_43__prohibition_of_employment_of_children
- Information Regulator: https://inforegulator.org.za/popia/ ; breach reporting portal: https://eservices.inforegulator.org.za/
Not reviewed: ECTA, Consumer Protection Act text, UIF/COIDA/domestic-worker rules, National Minimum Wage Act.
