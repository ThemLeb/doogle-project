# Doogle: meeting sheet for my attorney
Prepared 26 November 2026. Plain language. Bring this, plus `01_attorney_briefing.md`, `02_terms_of_use_DRAFT.md` and `03_privacy_policy_DRAFT.md`.

## Part 1: What I am building (read this out or hand it over)
**Doogle is a free website and phone-friendly app where people in South Africa find odd jobs near them, and where people who need a task done can find a helper.** Think gardening, cleaning, painting, moving, pet care, computer help and general labour.

**How it works.** A person who needs a job done (the "poster") creates an account and posts the task with the pay, place and date. People looking for work (the "job seekers") create a free account with their skills, how far they will travel and when they are free. Doogle's software automatically matches new jobs to suitable nearby job seekers and notifies them. They can apply, the poster picks someone, and they message each other inside Doogle. After the job, both can review each other.

**It is free for everyone.** Nobody pays to sign up, post, apply or be matched. I will earn money later from clearly labelled advertising, business sponsorships and partnerships. I will not sell personal data.

**What Doogle does not do.** It does not employ anyone, set the terms of a job, hold or pay wages, or take a commission. Posters and workers agree between themselves. Users are 18 or older.

**Safety and checks.** Accounts verify email and mobile number. Optional identity and skills verification, with badges that show exactly what was checked. Suspicious listings (asking for fees, bank details, and so on) are held for review. Users can report and block. Exact addresses are shown only to the person chosen.

**Personal data.** Name, email, mobile number, general location, skills and experience, optional ID documents (to be deleted soon after checking), messages and reviews. Hosted on my own PostgreSQL server (location still to be decided). Email and SMS are sent through outside providers (SMS: BulkSMS; email: probably Amazon SES).

**Where I am.** Designs and a working database and sign-up system exist on a test machine. Nothing is live, there are no users, no company has been registered yet [change if untrue], and no money has been earned.

## Part 2: Questions to ask (most important first)
1. **Employment agency registration.** The Employment Services Act covers referring work seekers to employers and matching them, "for gain". Do I count as a private employment agency today? Does advertising revenue count as "gain"? If the 2026 Amendment Bill removes "for gain", would a free platform be covered?
2. **If registration is needed:** What is the process, cost and timing? Is registration open right now? Can I run a small closed test with friends before registering, or is that already an offence? What are the penalties?
3. **Design options.** Would a simple notice board (no automatic matching or notifications) avoid registration? Is it worth designing around this?
4. **Who is the worker?** Are people who do jobs through Doogle independent contractors or employees of whoever posts? Most posters will be households. What about domestic workers, UIF and COIDA? What must my terms say, and where does my own liability start and end?
5. **Personal information law (POPIA).** I must appoint and register an Information Officer: can it be me? What contracts do I need with my email, SMS, hosting and ID-verification providers? What are the rules if a provider is outside South Africa? Are ID numbers or face-matching checks "special" information?
6. **Keeping and deleting data.** I understand registered agencies must keep placement records for three years, but users may ask me to delete their data. How do I reconcile these? Is anonymising enough?
7. **Children.** I plan 18+ only. Is that the safest choice? What would a lawful 15 to 17 option need?
8. **Foreign nationals.** What must I require of posters about work permits, and what must I avoid (such as filtering by nationality)?
9. **Terms and privacy policy.** Will you review and finalise my drafts? What is your fee and timeline? Can you give me a fixed price?
10. **Website and advertising rules.** What does the Consumer Protection Act and the electronic communications law require on my site? What are the marketing and opt-out rules (including the 2026 changes)? What contract do I need for sponsors and advertisers?
11. **My business structure.** Should I register a company before launching? Which type? Do I need insurance (such as cyber or professional indemnity)?
12. **Brand.** Can you check whether the name "Doogle" is free to use, and register it as a trade mark? What about the domain name?
13. **Safety incidents.** If a user is harmed or a scam happens through Doogle, what could I be held responsible for? What should my incident process be?
14. **Next steps.** What should I do before I launch, in what order, and what can wait?

## Part 3: Things to ask about the meeting itself
- What do you need from me before we start (documents, ID, a fee)?
- Is the first conversation free, or should I book a paid scoping hour?
- Who else might I need (tax or accounting adviser, data-protection specialist)?

## Part 4: Facts he may ask me (fill in before the meeting)
- Company name and registration: [none yet / details]
- Where will the server be (city, hosting company)? [   ]
- Launch plan: closed test first? [   ]
- Expected size in year one: [   ]
- Provider accounts opened: BulkSMS [yes], Amazon SES [   ]
- Who will be the Information Officer? [   ]

## Notes (write during the meeting)
