# Software Requirements Specification

**Project:** UPRM Weight Gym Operations and Member-Access Platform

**Version:** 0.48 draft, not approved

**Authors:** Carlos J. Pepin Delgado, Pierre G Vales Torres, Viviana V Ramos Vivoni

**Organization:** Department of Computer Science and Engineering, University of Puerto Rico at Mayagüez (UPRM)

**Date:** 2026-11-27

## Contents

<nav aria-label="Contents" markdown="1">

[Overview](#overview) · [Revision history](#revision-history) · [Introduction](#1-introduction) · [Overall description](#2-overall-description)

[System features](#3-system-features) · [Data requirements](#4-data-requirements) · [External interfaces](#5-external-interface-requirements) · [Quality attributes](#6-quality-attributes) · [Languages](#7-internationalization-and-localization-requirements) · [Other requirements](#8-other-requirements)

[Glossary](#appendix-a-glossary) · [Merged and removed requirements](#appendix-b-merged-and-removed-requirements) · [Open items](#summary-of-open-items)

</nav>

## Overview

**What the system does.** A phone-first web app (PWA) for the UPRM Weight Gym. It replaces the paper log and the manual payment check. People create one account, prove they may use the gym (a paid WooCommerce membership or the athlete roster), and do Check In from their phone inside the gym. A Check In opens a facility session that stays open until Staff check the person out, or ends by itself 2 hours after the Check In, and shows a Gym ID that Staff can verify. The app shows estimated occupancy, schedules, notices, facility information and usage statistics.

**Who uses it.**

- **User:** a person with an account. Either a **paid member** (bought a term membership in WooCommerce; students and employees) or an **athlete** (on the department's athlete roster).
- **Staff:** a person at the front desk (often a student) with a personal staff account: own email, own password, role Staff. There is no shared gym account, no PIN and no paper recovery code (E-114).
- **Administrator:** a person from Athletic Activities administration with a personal staff account, role Administrator. The Administrators are the two department secretaries and the department director. The install command creates the first Administrator. Administrators invite Staff by email and deactivate an account when the person leaves (REQ-F-88).
- **Developer:** the project team. Outside the gym roles.

**What each role can do.** The backend enforces this table (REQ-F-52).

| Action | User | Staff | Administrator |
|---|---|---|---|
| Register, sign in, Check In, show the Gym ID, renew, delete own account | Yes | No | No |
| See schedules and notices (signed in; no active gym authorization required, REQ-F-55) | Yes | Yes | Yes |
| See occupancy and facility information (signed in) | Yes | Yes | Yes |
| See facility analytics | Yes | Yes | Yes |
| See active sessions and verify a Gym ID | No | Yes | Yes |
| Staff-assisted Check In; check a person out; end a session early or void it | No | Yes | Yes |
| See a User's waiver and emergency contact | No | Yes | Yes |
| See the athlete roster, read only (REQ-F-49) | No | Yes | Yes |
| Mark a photo as pending when it does not match the person (REQ-F-94) | No | Yes | Yes |
| Enter paper log entries after an outage and void a wrong one (REQ-F-95) | No | Yes | Yes |
| Add, edit and remove athletes by hand (REQ-F-49); academic terms; see the store sync and press "Sync now" (REQ-F-99) | No | No | Yes |
| Schedules, closures, athletes-only slots, notices, facility information, the gym contact number | No | No | Yes |
| Grant or revoke an authorization by hand, also to revoke a refunded membership (REQ-F-87, E-120); release a claimed Authorization Number | No | No | Yes |
| Delete a User's account when the User asks in person (REQ-F-09) | No | No | Yes |
| See the audit log (REQ-NF-39); invite Staff by email and deactivate staff accounts (REQ-F-88) | No | No | Yes |
| Download the athlete roster as Word or PDF (REQ-F-100) | No | No | Yes |
| See the last backup, back up now, download a backup, restore a backup (REQ-NF-06) | No | No | Yes |
| Download the statistics of a chosen period, including the term (REQ-F-101) | No | No | Yes |

**Still open.** Pending requirements: REQ-F-28, F-67, F-68, F-69, F-82, F-91, F-94, REQ-NF-07, NF-09, NF-23, NF-25, NF-28, NF-46, NF-47, NF-53. Details: Summary of Open Items.

## Revision History

<details markdown="1">
<summary>Show revision history</summary>

| Name | Date | Reason For Changes | Version |
|---|---|---|---|
| Team | 2026-10-11 | First draft based on the proposal and the later changes | 0.1 |
| Team | 2026-10-13 | Team answers of 2026-10-13: scope and final priority, registration flows, one gym account with a PIN, no refunds, athletes-only periods, waiver, audit log, quality targets | 0.2 |
| Team | 2026-10-14 | Follow-up answers: audit log retention, photo comparison, in-person athlete registration, PIN timeout, athletes-only notice, analytics open to all roles | 0.3 |
| Team | 2026-10-14 | Design-readiness decisions E-31 to E-47 (`team.md`) | 0.4 |
| Team | 2026-10-14 | Shortened: merged duplicate requirements (Appendix B), moved design details to `docs/design/design-notes.md` and team rules to `context.md`, added the Overview, plain Source labels | 0.5 |
| Team | 2026-10-14 | Design review decisions E-56 to E-60 (`team.md`): PIN state per browser with a PIN version, photos deleted on import undo, email link for "I am an athlete", Staff see the roster read only, gym account recovery code (new REQ-F-89) | 0.6 |
| Team | 2026-10-19 | Design review decisions E-61 to E-92 (`team.md`): mail assumed available, password rules (new REQ-NF-51), 4-digit PIN, one language per account, gym dashboard on its own address, public schedules and notices, banners for Users with no active authorization, one authorization per term, Authorization Number unique per term, Gym ID for athletes, athletes-only colors (new REQ-F-90), registration needs a payment or the roster (new REQ-F-91), recovery code format and "Generate new code", saved import results. Data model rules for the migration (E-93). Review answers E-94 to E-100: only active authorizations count per term, Reinstate after a roster removal by mistake, no store option for athletes, Authorization Number field under both banners, the compromised-password check sends no student data, no minutes left for athletes in the Staff active sessions list, "I am an athlete" under both banners, Reinstate needs a reason and is refused when the person has an active authorization | 0.7 |
| Team | 2026-10-20 | Wireframe decisions E-101 to E-107 (`team.md`): a Lock button returns the Administrator to Staff mode, no separate administration menu screen, welcome and sign-in screens in Spanish before an account exists, the gym account changes its language on the dashboard without the PIN, a "My visits" list of the User's own Check Ins (new REQ-F-92), releasing a number never deletes the account, terms are never deleted | 0.8 |
| Team | 2026-10-25 | CTI meeting answers (M-02, M-09 answered; M-03, M-04, M-06, M-07, M-13, M-16 partly answered): containers and PostgreSQL are the team's choice, the project owner files the VM, domain and VPN requests, mail through the CTI gateway after authorization, backups are the team's decision. New open items for the gym (G-31 to G-37) and the team (E-108 to E-113). Proposed, CTI advice: audit log search and export (REQ-F-93), installer (REQ-NF-52), hand-over documents (REQ-NF-53) | 0.9 |
| Team | 2026-11-04 | Team decisions E-114 to E-126 (`team.md`), after the Athletic Activities meeting: personal staff accounts for Staff and Administrators, with no shared gym account, PIN or recovery code (REQ-F-89 and REQ-NF-48 removed; REQ-F-52, REQ-F-88, REQ-NF-10, REQ-NF-39 rewritten); check-out and a session that ends by itself after 2 hours or at a closure; one athlete roster entered by hand; no in-person registration code (REQ-F-77 removed); photo pending (new REQ-F-94); manual entries from the paper log (new REQ-F-95); student or employee on each order and refunds revoked by hand by an Administrator (E-120, rewritten: the store never shows them); new reports and an end-of-term summary (new REQ-F-96); backups on a second disk every two weeks; Rocky Linux 10 and one install command; own UPRM subdomain; every kind of data kept 5 years; store button, optional English notices, four manuals. Then E-127 and E-128: paid memberships come from the store's REST API, not from an uploaded file (REQ-F-28, F-29, F-30, F-10 rewritten; REQ-F-31 and F-32 removed; new REQ-F-97 to F-99; the import result screen becomes the Store sync screen), and the Authorization Number is a 6-character code that can include letters, unique across all orders | 0.10 |
| Team | 2026-11-05 | Team decisions E-140 to E-144 (`team.md`): Administrators download the athlete roster as Word or PDF (new REQ-F-100); Administrators download the statistics of any period as PDF or Excel (new REQ-F-101), and the end-of-term summary is that download with the term chosen (E-144, REQ-F-96 merged); the period is picked with buttons (day, week, month, term, year) or a free date range (REQ-F-61); a read-only REST API gives statistics with no personal data to other services (new REQ-F-102) | 0.11 |
| Team | 2026-11-05 | Team decisions E-145 to E-151 (`team.md`), from the review of the #13 migrations: retention without blocked database links (REQ-NF-05), void a wrong manual entry (REQ-F-95), sport copied onto each visit (REQ-F-61), student or employee on each manual grant (REQ-F-87), no names in the sync record (REQ-F-99), reactivating a staff account and keeping the last Administrator (REQ-F-88) | 0.12 |
| Team | 2026-11-06 | Team decision E-152 (`team.md`): dates and times follow the Figma wireframes, in the short form of each language (REQ-NF-38 rewritten) | 0.13 |
| Team | 2026-11-06 | Team decision E-154 (`team.md`): API error texts live only in the PWA translation files and the API sends only a code (REQ-NF-34 rewritten) | 0.13 |
| Team | 2026-11-05 | Team decision E-153 (`team.md`), which replaces E-112: registration is one screen with one field; exactly 9 digits is a student number (athlete registration), anything else is an Authorization Number, whose length is not checked (REQ-F-15, REQ-F-71, REQ-F-76, REQ-F-91; REQ-F-10 and the glossary no longer fix the length at 6 characters, E-128) | 0.14 |
| Team | 2026-11-06 | Team decisions E-155 and E-156 (`team.md`): the waiver is accepted with an on-screen checkbox now, and a drawn signature is added for the Final report after research (REQ-F-60); no "15 minutes left" notice | 0.15 |
| Team | 2026-11-07 | User Check In wireframes, E-163 and E-164: elapsed duration, no term on the Gym ID, normal Check In after a visit, offline update time and occupancy on Gimnasio (REQ-F-40, REQ-NF-26) | 0.18 |
| Team | 2026-11-07 | Team decisions E-159 and E-160 (`team.md`): a Spanish / English switch on the welcome screen before sign in, replacing E-103 (REQ-NF-33); the student number has 9 digits, correcting E-153 (REQ-F-15) | 0.19 |
| Team | 2026-11-07 | Team decision E-161 (`team.md`): the athletes-only notice also shows on the Check In screen in the 60 minutes before a period starts, without a session (REQ-F-83) | 0.20 |
| Team | 2026-11-08 | Team decisions E-166 to E-182 (`team.md`): staff password reset by email link (REQ-F-06), Authorization Number lookup ignores letter case (REQ-F-10), Staff approve the new photo of a "photo pending" account (REQ-F-94), a closure ends sessions when it starts (REQ-F-38, REQ-F-55), time inside on the active sessions list (REQ-F-44), Staff and Administrator screens are desktop only (REQ-NF-10), the offline Gym ID card is an exception to WCAG AA text contrast (REQ-NF-13), emergency list of Authorization Numbers (new REQ-F-103), nginx as the proxy | 0.21 |
| Team | 2026-11-08 | Team decisions E-183 and E-184 (`team.md`): schedules and notices require sign in and are no longer public (REQ-F-55); the membership purchase button, the registration prerequisite and the help number move to the number-entry step of N-03 (REQ-F-91) | 0.22 |
| Team | 2026-11-08 | Team decisions E-185 and E-186 (`team.md`): the privacy notice has one public read-only source that Mi cuenta also opens (E-185); the Check In load test peak is 50 in 5 minutes and the stress level is 100, which closes the pending peak number of REQ-NF-50 (REQ-NF-15, REQ-NF-50); the E-153 row above now says the student number has 9 digits, as E-160 decided (REQ-F-15) | 0.23 |
| Team | 2026-11-09 | REQ-NF-33 now follows E-174: the language is chosen on the welcome screen and saved at registration, with no language step; it no longer says the User chooses it when creating the account | 0.24 |
| Team | 2026-11-09 | Team decisions E-187 to E-190 (`team.md`): visible confirmations on the Administrator screens (E-187); error notices use the pink banner and informational notices stay neutral (E-188); the User app is built and tested for phones and the dashboard for desktop (REQ-NF-30, E-189); continuous integration runs the whole suite on every push and main accepts a merge only when it passes (E-190); the athlete roster download has every athlete, active and withdrawn, an Estado column, a title, a "Generado el ..." line and a counter, which widens E-140 (REQ-F-100) | 0.25 |
| Team | 2026-11-27 | Team decisions E-192 to E-196 (`team.md`): the hand browser check before each delivery (REQ-NF-30, E-192); the browser path tests are measured in CI before choosing layers (E-193); a new machine guide requirement (REQ-F-104, E-194); the official waiver with an optional "Observaciones" field and no witness (REQ-F-60, E-195); the roster can be pasted by sport (REQ-F-49, E-196) | 0.26 |
| Team | 2026-11-27 | Team decision E-197 (`team.md`): the security target is OWASP ASVS 5.0.0 level 1 everywhere and level 2 for authentication, sessions, access control and data protection (6.3) | 0.27 |
| Team | 2026-11-27 | Team decisions E-198 to E-202 (`team.md`): backups go to a folder on the server's main disk plus the Friday download, with no second disk (REQ-NF-06, E-198); a restore asks for RESTAURAR, exports the newer audit log entries to a CSV file, restores the audit log with the rest and closes every session (REQ-NF-06, REQ-NF-39, E-199); retention details (REQ-NF-04, REQ-NF-05, E-200); five manuals, all in Spanish and English (REQ-NF-53, E-201); the own-account view and password change for Staff and Administrators (new REQ-F-105, E-202); only the 2 most recent Friday downloads are kept outside the server (REQ-NF-05, REQ-NF-06, E-198); machines and the QR code removed from the facility information (REQ-F-55 (d), REQ-F-59 moved to Appendix B, E-194) | 0.28 |
| Team | 2026-12-09 | Team decisions E-203 to E-205 (`team.md`): only the current photo stays until its authorization is deleted after 5 years, and past-term photos are still deleted when a new one arrives (REQ-NF-04, E-203); each My visits row shows the date, entry time, exit time and duration (REQ-F-92, E-204); the VM disk is 50 GB, not 80 GB, so fewer backup copies are kept if space runs short (REQ-NF-06, E-205) | 0.29 |
| Team | 2026-12-10 | Team decision E-208 (`team.md`): Users see today's analytics and a weekly pattern of average occupancy per hour; Staff and Administrators keep the full statistics (REQ-F-61, E-208) | 0.30 |
| Team | 2026-12-10 | Team decisions E-209 to E-215 (`team.md`): Caddy ends HTTPS in production with a Let's Encrypt certificate (REQ-NF-12, E-209); Docker Engine in development, CI and production (E-210); a restore redoes the staff changes made after the copy and keeps an active Administrator (REQ-NF-06, E-211); roster emails must be institutional and unique (REQ-F-51, E-212); the team keeps its server access after delivery (REQ-NF-23, REQ-NF-53, E-213); a closure can be corrected after it starts or ends (REQ-F-55, E-214); production holds real data only and the demo runs apart with fake data (REQ-NF-29, E-215). The Laravel reference moves to 13.x | 0.31 |
| Team | 2026-12-11 | Team decision E-216 (`team.md`): in the statistics, paper log counts of people without an account add to the visits in the hour their time block starts, in the unclassified group, and not to distinct people or occupancy; the paper log switch starts on (REQ-F-61, REQ-F-95, E-216) | 0.32 |
| Team | 2026-12-11 | Team decision E-142 changed (`team.md`): the statistics period is picked from a list, as the screen does, and the first version said buttons (REQ-F-61) | 0.33 |
| Team | 2026-12-11 | Team decision E-218 (`team.md`): Staff, as well as Administrators, enter paper log entries after an outage and void a wrong one. REQ-F-95 also states the checks built in #87: an active authorization that day, no overlap with another visit, a void reason of at least 10 characters, and no entry or void on a day whose totals are already saved (REQ-F-95, REQ-NF-31, E-218) | 0.34 |
| Team | 2026-12-11 | Team decision E-219 (`team.md`): Staff and Administrators see the email in full on the dashboard, in a person search and on A-09. Registration lookups still mask it (REQ-NF-19, E-219) | 0.34 |
| Team | 2026-12-11 | Team decision E-220 (`team.md`): the statistics API for other services is not built for the final delivery. REQ-F-102 moves to Appendix B as removed, and the Statistics API line leaves 5.2 (E-220) | 0.35 |
| Team | 2026-12-12 | Team decision E-222 (`team.md`): failed User sign-ins and the lockouts they cause go to the audit log with the IP address and browser; a successful User sign-in still does not (REQ-NF-39, changes E-108) | 0.36 |
| Team | 2026-12-11 | Team decision E-223 (`team.md`): every clock time reads `4:00 PM` in both languages, with AM or PM in capitals, no dots and always the minutes, and a time range reads `2:00 PM - 4:00 PM` (REQ-NF-38, changes E-152) | 0.37 |
| Team | 2026-12-12 | Team decision E-224 (`team.md`): CI runs by stage. Pull requests run the backend, frontend checks, secrets scan and Chromium, Android and iPhone; main and a nightly run add Firefox, desktop WebKit and Edge; main requires the `test`, `check`, `e2e` and `gitleaks` checks and uses a merge queue (changes E-190) | 0.38 |
| Team | 2026-12-12 | Team decisions E-225 and E-226 (`team.md`): the machine guide uses Carlos's exercise set, kept outside git, with machine names in English and the steps, muscles and zones in Spanish and English (REQ-F-104, changes E-194); Users see the occupancy by hour on Gimnasio, today's people inside over the usual day, and the separate statistics screen is gone (REQ-F-61, changes E-208) | 0.39 |
| Team | 2026-12-13 | Team decision of 2026-12-13: Staff and Administrator passwords need at least 15 characters, because NIST SP 800-63B-4 asks for 15 when the password is the only factor; User passwords keep 10 (REQ-NF-51, changes E-63) | 0.40 |
| Team | 2026-12-13 | Team decision E-228 (`team.md`): on Gimnasio the by-hour chart shows the seven days in a fixed order, names the average of the last 4 weeks Promedio, and draws every day on one scale up to the occupancy limit of 30 (REQ-F-61, changes E-226 and E-178) | 0.41 |
| Team | 2026-12-13 | Team decision E-229 (`team.md`): the User app keeps its normal colors during an athletes-only period; the notice and the Solo atletas chip show it (REQ-F-90 removed, E-229) | 0.42 |
| Team | 2026-12-11 | Team decision E-221 (`team.md`): an Administrator enters the store key in the app, stored encrypted; only the store address stays in the environment file (REQ-F-28 rewritten, REQ-NF-39 extended; 2.5, 3.5 and 5.2 updated) | 0.43 |
| Team | 2026-12-13 | Team decision E-230 (`team.md`): the waiver signature is drawn on screen as a PNG of at most 100 KB, or typed as a full name by a person who cannot draw, and is kept in the waiver record; Staff do not see it (REQ-F-60, REQ-NF-21, closes the research of E-155) | 0.44 |
| Team | 2026-12-13 | Team decision E-231 (`team.md`): the Administrator adds, edits and deletes the information topics, in Spanish and optional English, and may set an optional contact email (REQ-F-55) | 0.45 |
| Team | 2026-12-13 | Team decision E-233 (`team.md`): saving a pasted list reinstates the withdrawn athletes marked on it, without a typed reason (REQ-F-49, REQ-NF-39, extends E-196) | 0.46 |
| Team | 2026-12-26 | Team decision E-234 (`team.md`): deleting an account keeps its revoked paid authorizations in an empty account, so a refund stays final (REQ-F-09, extends E-207) | 0.47 |
| Team | 2026-12-26 | Team decision E-235 (`team.md`): a restore first saves the present data and puts it back if it fails; the app stays in maintenance if that also fails (REQ-NF-06, extends E-199) | 0.48 |

</details>

## 1. Introduction

### 1.1 Purpose

This document specifies the requirements for the December release of the UPRM Weight Gym Operations and Member-Access Platform. It is for the development team and the professor: it says what to build and how to test it.

The baseline is the proposal, in force until further notice. `docs/context.md` lists what changes it and why. If this document and the proposal differ, this document wins, and the difference must appear in `context.md`.

### 1.2 Document Conventions

- IDs: `REQ-F-NN` (functional) and `REQ-NF-NN` (nonfunctional). An ID is never reused or renumbered. A new requirement takes the next free number. A merged or removed requirement is listed in Appendix B with the place where its rule lives now.
- **Proposal priority:** MVP, Secondary or Stretch from the proposal scope table (Proposal:293-310); N/A if it is not in that table.
- **Final priority:** MVP is High, Secondary is Medium, Stretch is Low. Exceptions: a Secondary or N/A row that an MVP flow needs is High; any other N/A row is Medium. High and Medium are committed for December; High is built first. Low is built only if the rest is complete and tested.
- **Status:** **Clear** (can be built and tested now) or **Pending** (information is missing; the cell names who answers and the question ID in `docs/decisions/`).
- **Source:** **Proposal:LINE** (a line of the proposal, see 1.4); **Team decision** (recorded in `context.md` or `docs/decisions/team.md`); **Review gap** (found in the requirements review, not in the proposal); **Professor feedback** (from the grading comments on the proposal). **CTI advice** (a request or suggestion CTI makes to student projects; CTI did not say it is a condition to get the VM. Rows with this source stay Proposed until the team adopts them).
- **Proposed:** a rule the team suggests that still needs confirmation.
- Terms: "term" means academic term (the proposal says "semester"). "Sign-in session" is the login on a device. "Session" alone is the facility session.

### 1.3 Project Scope

The system is a PWA for the Weight Gym in the UPRM Natatorio Complex. It replaces the paper log and the manual payment check (Proposal:102). It joins accounts, authorization by paid membership or athlete roster, Check In with location, facility sessions that Staff close at check-out or that end after 2 hours, Gym ID, estimated occupancy, schedules and notices, facility information and utilization analytics (Proposal:120, 198).

Out of scope (Proposal:116, 328): payment processing (stays in WooCommerce), other facilities such as the pool, medical records, and capacity-based admission while UPRM has no official policy.

Delivery: demo in December before professors, with the project "complete". "Complete" means all 5 objectives of the proposal (Proposal:123-192) are met, without Stretch (Team decision, E-01). So the roster tool, the gym permissions, schedules and closures, and analytics are committed, although the scope table calls them Secondary (Proposal:305). The roster tool and the Install button (REQ-F-66) move up to the MVP. The classroom demo uses fake data only (E-126).

Stretch features, built only if the committed scope is complete and tested (Proposal:295, 307):

| ID | Requirement | Final priority | Status |
|---|---|---|---|
| REQ-F-67 | The system shall be able to limit admission by capacity, only when UPRM has an official capacity policy. | Low | Pending: UPRM capacity policy (gym) |
| REQ-F-68 | The system shall be able to extend to other facilities, such as the Natatorio. | Low | Pending: rules of those facilities (gym) |
| REQ-F-69 | The system shall be able to predict occupancy when there is enough history. | Low | Pending: how much history is enough (team) |

### 1.4 References

`Proposal:LINE` means a line of `docs/capstone_proposal/main.tex` (v0, frozen), the submitted capstone proposal.

| Document | Location | Note |
|---|---|---|
| Capstone proposal, "UPRM Weight Gym Operations and Member-Access Platform", Pepin, Vales, Ramos, September 29, 2026 | `docs/capstone_proposal/main.tex` | Current baseline. `v0/` is frozen |
| Current context and decisions | `docs/context.md` | What changes the proposal and why |
| Open questions and team decisions | `docs/decisions/` (`cti.md`, `gym.md`, `team.md`) | Questions for CTI, the gym, the team and the professor |
| Design notes | `docs/design/design-notes.md` | Design details moved out of this document |
| SRS Template, `software-documentation` repository | https://github.com/gusonkuntarto/software-documentation/blob/main/Software%20Requirements%20Specification%20(SRS)%20Template.docx | Structure of this document |
| WCAG 2.2, W3C, December 12, 2024 | https://www.w3.org/TR/WCAG22/ | Cited in Proposal:594 |
| Geolocation, W3C | https://www.w3.org/TR/geolocation/ | Cited in Proposal:596 |
| NIST SP 800-63B-4, Digital Identity Guidelines: Authentication and Authenticator Management, final, July 2025 | https://csrc.nist.gov/pubs/sp/800/63/b/4/final | Checked in design for password and session rules. Section 3.1.1.2: password length (REQ-NF-51) |
| Laravel 13.x documentation, Validation, "Validating Passwords" | https://laravel.com/docs/13.x/validation#validating-passwords | Compromised-password check of REQ-NF-51 |
| OWASP Application Security Verification Standard (ASVS), 5.0.0 | https://owasp.org/www-project-application-security-verification-standard/ | Checked in design for authentication and session controls |

## 2. Overall Description

### 2.1 Product Perspective

New product. Today the gym logs on paper, and staff check payment (WooCommerce) or athlete status (department lists) by hand (Proposal:102, 111). There is no count of active users and no usage metrics.

| Related system | Relationship |
|---|---|
| UPRM WooCommerce | Source of truth for payments. The system reads the orders through the store's REST API with a read-only key and does not process payments (Proposal:369-371; E-127) |
| UPR Payment Gateway portal | Where refunds are made, outside WordPress and WooCommerce. The app has no access to it and the team will not ask for it (E-120) |
| Department athlete lists | The department keeps them in Word, one per sport. Administrators enter them by hand into one roster (Team decision, E-116) |
| User's browser | Provides location through the Geolocation API (Proposal:499-503) |
| Outgoing mail server | Sends athlete registration links and password reset links. The team assumes mail is available (E-61). Path: the CTI mail gateway, which authorized the VM as a sender on 2026-12-09 (M-07). The team runs the mail service on the VM (Postfix) and builds the messages |
| CTI VM | Hosts the system in production, running Rocky Linux 10 (E-123) |

### 2.2 User Classes and Characteristics

User types and roles: see the Overview. Some paid members have no institutional email. Athletes do not buy a membership (Proposal:206). Front desk Staff include students (Proposal:118). Estimated use: about 150 people per day (Proposal:104), mostly from the phone (Proposal:198).

### 2.3 Operating Environment

- Client: the User app is a PWA in the browser, on iPhone with Safari and Android with Chrome (E-189). The Staff and Administrator dashboard runs on desktop Chrome, Edge, Firefox and Safari (REQ-NF-30, E-189).
- Production: CTI VM, requested by the project owner with a ticket on the CTI request page. CTI clones a template, typically the same day to about a day, depending on urgency. CTI described no evaluation step (to confirm, M-04, M-05). Operating system: Rocky Linux 10, since CTI is moving its servers to it (E-123). The app gets its own UPRM subdomain and does not replace the department's site (E-124). The owner files a separate domain ticket with the name, and CTI assigns the IP. The name is still to pick.
- Containers: allowed. CTI delivers a plain Linux machine. The install command installs Docker CE (REQ-F-88, E-123); the container engine is the team's choice (M-02, answered).
- Development: `docker-compose` on each member's PC; phone tests through an HTTPS tunnel.
- Answered (CTI, M-01, M-03, M-18): CTI opened ports 80 and 443 to the VM from the internet on 2026-12-09, and Caddy gets and renews a Let's Encrypt certificate (E-209). Whether Users should connect from off campus is a gym question (G-31).
- The team's access to the production server from off campus needs a VPN. The owner requests it with a VPN ticket or an email that lists the team's emails, and answers for those accounts. Whether Users need a VPN was not said (M-01).
- Front desk devices (G-06): a desktop computer. Staff and Administrator screens are desktop only (E-171).

### 2.4 Design and Implementation Constraints

- Frontend: PWA with React, TypeScript and Vite, one codebase for phone and desktop (Proposal:348).
- Backend: Laravel (PHP 8.3 or higher). Decided, not reopened.
- Database: PostgreSQL in a container. CTI leaves the engine to the team (M-09, answered). Why PostgreSQL: `docs/design/design-notes.md`.
- Containers: `docker-compose` with proxy, PHP, PostgreSQL and scheduled tasks.
- Single origin: PWA at `/` and API at `/api` under one name (in use in production, M-03). The gym dashboard is a path under the same name, so there is no second domain request (E-124).
- Production on a CTI VM. CTI does not manage the server or the application.
- The VM arrives as plain Linux with Rocky Linux 10 (E-123). CTI usually creates an account with sudo and gives it to the owner, who passes it to the team or creates another account for them. One install command, run once with sudo by the team or a technician, installs and configures everything else (REQ-F-88, REQ-NF-52).
- No SAML: the system has its own accounts.
- CTI services only. No Supabase and no Vercel (Team decision, E-07). Two exceptions. An external mail provider, used only if CTI does not authorize the VM on its mail gateway (E-61), needs approval (M-11, REQ-NF-09). The compromised-password check of REQ-NF-51 calls haveibeenpwned.com and sends no student data: only the first 5 characters of a hash of the password leave the VM, with no name, email, photo or full password. It is not submitted to M-11 (E-98).
- Personal staff accounts: one per Staff member and Administrator, with a role of Staff or Administrator. There is no shared gym account, no PIN and no paper recovery code (E-114). Staff accounts are separate from User accounts.
- No street address is collected or stored anywhere.
- Minimum cost for the gym; rely on CTI where possible.
- No offline Check In (Proposal:460).

### 2.5 Assumptions and Dependencies

| Depends on | What is assumed | If it fails | Question |
|---|---|---|---|
| CTI | VM, subdomain and HTTPS. Containers are the team's choice (M-02) | No production in December | M-01, M-03, M-04, M-05 |
| CTI | Outgoing mail from the VM. The email-link flows (REQ-F-06, REQ-F-15, REQ-F-80) are built. CTI authorizes the VM as a sender on its mail gateway | The app uses an external mail provider, so account emails leave the CTI VM. That needs approval (REQ-NF-09) | M-07, M-11 |
| Gym | Validates the access, renewal, staff account, exception, privacy and retention rules (Proposal:332) | Pending requirements cannot be closed | G-09 |
| Gym | Provides athlete lists (Word files, entered by hand, E-116), schedules, athletes-only periods, rules, equipment information and a contact number (Proposal:332) | No data for the roster, schedules or information | G-10, G-25, G-28 |
| WooCommerce | The team gets a read-only API key for the wc/v3 orders endpoint, entered by an Administrator in the app (E-221) | No sync and no lookup of new payments | M-12, G-35 (answered by E-221) |
| CTI | The VM can make outbound HTTPS requests to the store. The team checked it from the VM on 2026-12-11: a GET to {store}/wp-json/wc/v3/orders without a key answered 401 (E-127). This is the team's check, not a CTI answer | The app cannot read the store, so new paid members cannot register | M-12 |
| WooCommerce | The store sells memberships only while a term runs. No summer membership unless a summer term is configured | Orders dated outside every term give no authorization (REQ-F-22) | G-26 |
| UPR Payment Gateway | Refunds are made in the gateway portal, outside WordPress and WooCommerce, so the store never shows them: none of the 84 orders read on 2026-11-04 has a refund. The team will not ask for access to the gateway or to Finance systems just for refunds. When the department refunds a membership, an Administrator revokes the authorization by hand (REQ-F-87), with a reason. If a refund is ever recorded in WooCommerce (status `refunded`), the sync revokes it on its own (REQ-F-98) | A refunded member keeps access until an Administrator revokes it | E-120 |
| Professor | Accepts the stack change from the proposal | It would have to be justified or reverted | P-01, P-03 |
| Project owner and gym | Someone looks after the system after December. CTI does not manage or adopt the system (it has no people for it); the owner must set a plan. Part of the install, accounts, adjustments and user orientation after delivery is the owner's | Nobody operates it; if the team does, it conflicts with REQ-NF-23 | G-01, M-16 |
| Project owner (gym director) | Files the VM ticket and the domain ticket on the CTI request page, requests the team's VPN with a VPN ticket or an email listing the team's emails, and passes the sudo account to the team or creates one for them. CTI acts on these requests only when the owner files them | No production in December | M-04, M-05 |

## 3. System Features

### 3.1 Accounts and Sign In

Each person has one account that lasts across terms, separate from the authorization (Proposal:202, 355-357). Acceptance criterion (Objective 1, Proposal:140-144): every case in the controlled dataset returns the expected decision.

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-01 | The system shall keep one account per person, which persists across terms. | MVP | High | Clear | Proposal:202, 355 |
| REQ-F-02 | The User shall be able to create their own account and sign in with email and password. The system shall not use external authentication (SAML). | MVP | High | Clear. `Proposal:120` says "institutional login"; v1 of the proposal must correct it | Proposal:202; Team decision |
| REQ-F-03 | A User account (paid member or athlete) shall have at most one sign-in session. Signing in on another device ends the previous one, and the old device can no longer perform protected actions. There is no inactivity timeout: the sign-in session lasts until the User signs out or signs in elsewhere. A User who loses or changes the phone signs in on the new one; there is no staff process. The rule does not apply to staff accounts. | MVP | High | Clear. To test: cookies in the installed PWA on iPhone (E-17) | Proposal:202, 363; Team decision |
| REQ-F-06 | The User shall be able to reset their password with a link sent to the account email. The answer to a reset request is the same whether or not the email has an account. Staff and Administrators reset their password the same way, from the staff sign-in page, with a single-use link to the account email (E-166). | N/A | High | Clear. Mail assumed available (2.5, E-61) | Review gap; Team decision (E-63, E-166) |
| REQ-F-07 | After 10 failed sign-in attempts, counted per account and per IP address, the system shall make that account or IP address wait, and the wait shall grow with each lockout. The rejection says when to try again. | N/A | High | Clear. Exact waits: design | Review gap |
| REQ-F-09 | A User with no active authorization shall be able to delete their account from the app. An Administrator can do the same deletion when the User asks, after checking the person's identification in person at the gym. The system deletes the personal data and photos from the account and keeps the Check In counts, which are anonymous. The store order stays, as a copy of the store's record (REQ-NF-05), and so does a revoked paid authorization, with no link to the visits, so a refunded number cannot be claimed again (E-234). Audit log entries that mention the user stay for their retention period (REQ-NF-05), and distinct-people counts already computed (REQ-F-61) do not change. | N/A | Medium | Clear | Review gap; Team decision (E-89, E-234) |

Errors not covered above: wrong credentials are rejected without saying whether the email exists; a deletion request with an active authorization is rejected with the reason.

### 3.2 Paid Member Registration

The paid member registers with the Authorization Number, the code in the "Payment Description" of the WooCommerce receipt email (Proposal:204). It can include letters (E-128). The account email is always the payment email of that order. There is no email verification: the number reached the payer by email, and that is the check (E-09). Because the code is short and can be guessed, REQ-F-71 to REQ-F-75 add protections. Registration has one field (E-153): exactly 9 digits is a student number and goes to athlete registration (3.3); the app looks up anything else as an Authorization Number. The app does not check the length of the Authorization Number, because it can change (6 and 7 characters have been seen). A person who just paid registers at once, because the app asks the store for a number it does not have yet (REQ-F-97). Acceptance criterion: Objective 1 (Proposal:140-144), cases of valid, expired and missing membership.

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-10 | The system shall validate the Authorization Number against the membership records read from the WooCommerce store, for the current term only. The app does not check the length of the number, because it can change (6 and 7 characters have been seen, E-153). The number can include letters, and registration accepts letters. The lookup ignores letter case: it turns the typed number to upper case before it compares (E-167). It is unique across all orders, not only per term. If a number matches two orders (a safety check: the unique key and the sync already prevent it), the lookup is denied with the contact number of REQ-F-73. A number the app does not have yet is asked from the store at once (REQ-F-97). | MVP | High | Clear | Proposal:204, 371; Team decision (E-71, E-127, E-128, E-153, E-167). E-128 replaces the per-term rule of E-71 |
| REQ-F-11 | The paid member's account email shall be the payment email of the WooCommerce record. The member shall not type or change it. | MVP | High | Clear | Proposal:204; Team decision |
| REQ-F-13 | On registration, the User (paid member or athlete) shall create a password and give a current photo, taken with the camera at that moment or uploaded as a file. The screen says that the photo cannot be changed later (REQ-F-26). The account and the claim of the Authorization Number or roster record are saved together, in one step, only after the photo is saved. If the photo fails, nothing is claimed and the number or record stays free. | MVP | High | Clear. G-34 answered: the person takes or uploads the photo on their own phone, and Staff do not take photos (E-118) | Proposal:202, 204, 206; Team decision (E-69, E-118) |
| REQ-F-70 | As soon as a valid, unclaimed Authorization Number is entered, the system shall show the payment email of that order masked: the first and last letter before the @ stay visible (for example `m***z@upr.edu`). The athlete's institutional email is masked the same way. | N/A | High | Clear | Team decision (E-72) |
| REQ-F-71 | The system shall limit failed Authorization Number lookups per IP address: when that limit is hit, lookups from that IP address pause for a time. The registration field is one for both kinds of number, so the limits cover it (E-153). A global limit on failed lookups never blocks registrations: it only slows each lookup and writes an alert entry in the audit log for the Administrator. | N/A | High | Clear. Values: design | Team decision (E-53, E-153) |
| REQ-F-72 | The system shall show the same message when an Authorization Number is invalid, already claimed or from an ended term, with the contact number of REQ-F-73. | N/A | High | Clear | Team decision (E-71) |
| REQ-F-73 | When an Authorization Number or a student number does not match a valid record, the system shall show the contact number of someone who can help. | N/A | High | Clear. The number is 265-3866, the office's direct line (gym, G-25). The Administrator can edit it (REQ-F-55) | Team decision |
| REQ-F-74 | An Administrator shall be able to release an Authorization Number claimed by mistake. The release removes only that authorization and both its photos: the term photo and any new photo waiting for approval. The account, its other authorizations and its history stay, also when that claim created the account. A release never deletes the account. If the released authorization was the account's only one, the account stays with no authorization: the person signs in, sees the banner of REQ-F-23 and can claim the correct number. The released number can be claimed again. | N/A | Medium | Clear | Team decision (E-52, E-57, E-87, E-106) |
| REQ-F-75 | If someone else claimed a member's Authorization Number, the real owner shall be able to take the account back with the password reset (REQ-F-06), because the account email is the payment email. If the number was added to an account with another email (REQ-F-78), the reset does not help: the real owner contacts the gym, and the Administrator releases the number (REQ-F-74). | N/A | High | Clear. Mail assumed available (2.5, E-61) | Team decision (E-70) |
| REQ-F-91 | The number-entry step of the registration screen (N-03) shall say, before the person submits a number, that registering needs a paid membership or a place on the athlete roster, and shall show the contact number of REQ-F-73. This step shall also have a "Buy membership" button that opens the WooCommerce store. Welcome (N-01) keeps its original layout; the prerequisite, purchase button and help contact are on number entry. The button does not redirect the person by itself, and it shows only while a term runs and the store address is configured. The store address is a setting. Registration uses the same number-entry screen for paid members and athletes (E-153). | N/A | Medium | Pending: the store address (gym) | Team decision (E-92, E-96, E-126, E-153, E-184) |

Errors not covered above: an Authorization Number from an ended term cannot be used to register (message: REQ-F-72).

### 3.3 Athlete Registration

The athlete registers with the student number, typed in the same field as the Authorization Number (exactly 9 digits, E-153) and looked up in the roster that Administrators enter (Proposal:206). The student number is not secret, so the account is created only after the athlete opens a link sent to the institutional email in the roster. Acceptance criterion: Objective 1, cases of valid and invalid athlete and user with no match (Proposal:142).

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-15 | The athlete shall register with their student number, typed in the one registration field: exactly 9 digits is a student number (E-153). The system looks it up in the athlete roster. The system sends a link to the institutional email in that roster record. On the page the link opens, the athlete sets the password, the photo (REQ-F-13) and the waiver (REQ-F-60), and the system saves them together and creates the account. Link requests are limited per student number: 1 every 5 minutes and 5 per day. This link is the only way for an athlete to register: there is no in-person code. If the link fails, the athlete calls the office at 265-3866. | MVP | High | Clear. Mail assumed available (2.5, E-61) | Proposal:206; Team decision (E-69, E-73, E-117, E-153) |
| REQ-F-17 | Each roster record and each Authorization Number shall be claimable by only one account, also under simultaneous requests. The database enforces this, not only the frontend. | MVP | High | Clear. Design assumes PostgreSQL (team choice, M-09) | Proposal:206, 371, 462, 511 |
| REQ-F-76 | If the student number is not in the roster, the system shall say that the person does not appear as a registered athlete and must go to the Department of Athletic Activities to be registered or to check for an error, with the contact number of REQ-F-73. At registration, the message also says that the student number is only for athletes and that a paid member uses the Authorization Number from the receipt email, with the picture of where to find it. | N/A | High | Clear | Team decision (E-153) |

Errors not covered above: an expired or already used link creates no account (link validity: design); a roster record that is already claimed is refused with the contact number.

### 3.4 Authorization, Academic Terms and Renewal

The authorization says whether the person has access in the current term. A User can have several authorizations over time (Proposal:356, 361). Term dates come from the UPRM academic calendar. An athlete on the roster has nothing to buy or renew: each new term the athlete only uploads a new photo (REQ-F-25). A paid member renews with a new Authorization Number. Acceptance criterion (Objective 1, Proposal:144): every User with a valid authorization is approved and every User without one is denied.

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-18 | If a WooCommerce or roster record cannot be verified, the system shall deny the registration, renewal or Check In that depends on it. | MVP | High | Clear | Proposal:513 |
| REQ-F-19 | The authorization shall be stored separately from the account, and a User can have several authorizations over time, but at most one active authorization per term. A revoked authorization does not block a new grant or claim in the same term. | MVP | High | Clear | Proposal:350, 356; Team decision (E-68, E-94) |
| REQ-F-20 | The User shall be able to move between paid-member and athlete authorization without losing the account or the Check In history, by adding the new authorization from inside the existing account (REQ-F-23, REQ-F-80). The account email does not change, no new account is created, and staff do not merge accounts. | MVP | High | Clear | Proposal:202, 356, 406; Team decision |
| REQ-F-21 | The Administrator shall be able to create and edit academic terms with a start date and an end date from the UPRM academic calendar. Terms never overlap: on save, the system rejects dates that overlap another term. Gaps between terms are allowed. Terms are never deleted. The Administrator fixes a term created by mistake by editing its dates. | N/A | High | Clear | Proposal:350, 361; Team decision (E-48, E-107) |
| REQ-F-22 | Each authorization shall expire at the end of its term, whatever the purchase date. An order belongs to the term that contains its payment date. An order dated outside every term gives no authorization and is counted as skipped on the Store sync screen (REQ-F-99). An athlete authorization also ends when the athlete is removed from the roster (REQ-F-49). A `cancelled` or `refunded` order makes its authorization revoked at the next sync (REQ-F-98). A refund made in the payment gateway portal is revoked by hand (REQ-F-87, E-120). A record belongs to the term it was given, even if the term dates change later. The Administrator can edit a term even when its orders or athletes fall outside the new dates. If the end date changes, the authorizations of that term end on the new date. | MVP | High | Clear. Treated as confirmed by the team: the store sells only while a term runs (G-26) | Proposal:361; Team decision (E-88, E-120) |
| REQ-F-23 | When the authorization expires, the system shall keep the account and disable Check In. A User with no active authorization sees a banner at the top and the Check In button grayed out. If the authorization expired, the banner says so and asks the User to renew. For any other cause (revoked, number released, no current term), the banner says the User has no active authorization and shows the contact number of REQ-F-73. Under both banners the screen shows "I am an athlete" (REQ-F-80) and the Authorization Number field, used to renew, to become a paid member, or to claim a number again after a release (REQ-F-74). If the number cannot be claimed, the User gets the message of REQ-F-72. The User still sees the schedules, notices, facility information and analytics. | MVP | High | Clear. Banner texts: wireframes | Proposal:204; Team decision (E-50, E-67, E-97, E-100) |
| REQ-F-25 | An athlete on the roster shall need no purchase and no Authorization Number in a new term. The only thing the athlete does is upload a new photo (REQ-F-26). The waiver is not asked again. | MVP | High | Clear | Proposal:206, 218, 321; Team decision (E-116) |
| REQ-F-26 | The User shall give a current photo for each term (at registration and at each renewal) and shall not be able to replace it during an active authorization, except when Staff mark it as pending (REQ-F-94). The first time an athlete opens the app during a new term, the system looks up the roster by the student number of the account's last roster claim. If the athlete is still on the roster, the system keeps the same account and history and asks for the new photo before Check In is allowed. That is all the athlete does (E-116). A User with a manual authorization (REQ-F-87) is also asked for the term photo before Check In. | MVP | High | Clear | Proposal:202, 426; Team decision (E-69, E-116, E-118) |
| REQ-F-78 | A signed-in User who enters a valid Authorization Number shall get the new authorization on that account, and no new account is created, even if the payment email is different. This is how a paid member renews. If a person who is not signed in enters a number whose payment email already has an account, the system shows that email masked (REQ-F-70) and asks the person to sign in and add the number from the account. Nothing is claimed. The same applies to an athlete whose roster email already has an account. | N/A | High | Clear | Proposal:320; Team decision (E-70) |
| REQ-F-80 | A signed-in User with no active authorization shall be able to enter a student number ("I am an athlete"). The option is hidden while the User has an active authorization. If the number is in the roster and unclaimed, the system sends a link to the institutional email in that roster record, as in REQ-F-15. It links the record to the account only when the link is opened and the term photo is saved on that page, so there is never an authorization without a photo. Otherwise it shows the message of REQ-F-76. The link request limit of REQ-F-15 applies. | N/A | High | Clear. Mail assumed available (2.5, E-61) | Team decision (E-58, E-68, E-69, E-73) |
| REQ-F-87 | An Administrator shall be able to grant an authorization by hand to an existing account, valid until the end of a chosen term, and to revoke an authorization. It is used for order errors and gives access without a WooCommerce payment record. A revoke is also how the department's refunds are handled, because refunds are made in the payment gateway portal and never reach the store (E-120). A manual authorization counts as a paid member for every rule (E-126); the Administrator picks student or employee on each grant, and statistics count it in that group (E-148). A grant is rejected if the account already has an active authorization for that term (REQ-F-19). A reason of at least 10 characters is required for a grant or a revoke and is logged (REQ-NF-39). The User gives the term photo before Check In (REQ-F-26). | N/A | Medium | Clear | Team decision (E-68, E-69, E-86, E-94, E-120, E-126) |

Errors not covered above: with no term configured for the current date, no new authorization is created. Every Administrator screen shows a notice that no term covers today, and each error caused by it gives that reason (E-85).

### 3.5 WooCommerce Store Sync

WooCommerce stays the source of payments; the system copies only what is needed to authorize (Proposal:369-371). It does not take a file: it reads the store's REST API (wc/v3 orders) with a read-only key that an Administrator enters in the app (E-221). It reads in two ways: at registration, when the app does not have the Authorization Number yet (REQ-F-97), and in a full sync at least 3 times a day that picks up changes to known orders (REQ-F-28). Only orders with status `completed` give access. Each order stores whether the buyer is a student or an employee, for statistics. Refunds are made in the UPR Payment Gateway portal, outside WordPress and WooCommerce, so the store never shows them (none of the 84 orders read on 2026-11-04 has a refund). An Administrator revokes those by hand (REQ-F-87, E-120). A buyer who paid the wrong price is the department's mistake to fix, not a case the app handles. Acceptance criterion, adapted from Proposal:456: reading the same order again creates no duplicates, and a changed order updates the authorization.

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-28 | The system shall read paid memberships from the WooCommerce REST API (wc/v3 orders endpoint) with a read-only key, over HTTPS with Basic authentication, never with the key in the address. The store address lives in the server's environment file. An Administrator enters the key in the app; it is stored encrypted, never returned by any screen or route, never written to the logs, and replaced only after the Administrator's password and a successful test read (E-221). A full sync shall run at least 3 times a day and pick up changes to known orders. Only orders with status `completed` give access. There is no file upload. A second order with the same Authorization Number is rejected (REQ-F-10). | MVP | High | Pending: the read-only key from the store owner. Outbound HTTPS from the VM to the store works (checked 2026-12-11) | Proposal:369, 371; Team decision (E-71, E-127, E-221) |
| REQ-F-29 | Each order shall give the system only these fields: order id, Authorization Number (meta field PGPAY_AUTHNUM of the "UPR Payment Gateway"), buyer name, payment email, product variation (student or employee membership), status and paid date. The term comes from the paid date. The system also stores the time of the last sync of the record. It shall not store the order's student number (the student numbers of athletes come from the roster), address, phone, IP address or marketing fields. | MVP | High | Clear | Proposal:204, 371; Team decision (E-120, E-127) |
| REQ-F-30 | Reading the same order more than once (scheduled sync, "Sync now" or a lookup at registration) shall update or confirm the same record, without duplicates. | MVP | High | Clear | Proposal:371, 456; Team decision (E-127) |
| REQ-F-97 | When a person types an Authorization Number the app does not have yet, the system shall ask the store right then, read the new or changed orders, and retry the lookup, so a person who just paid registers at once. These asks go through the failed lookup limits of REQ-F-71. If the store does not answer, the lookup is denied with a message to try again later and the contact number of REQ-F-73 (REQ-F-18). | N/A | High | Clear. How long to wait for the store: design | Team decision (E-127) |
| REQ-F-98 | When a known order later becomes `cancelled` or `refunded`, the sync shall revoke its authorization. The account and its history stay, and the person sees the banner of REQ-F-23. Refunds made in the payment gateway portal never reach the store, so the sync cannot see them: an Administrator revokes those by hand (REQ-F-87, E-120). | N/A | High | Clear | Team decision (E-120, E-127) |
| REQ-F-99 | The Administrator shall see on the Store sync screen when the last sync ran and its counts (orders created, updated, revoked and skipped), and shall have a "Sync now" button. For each skipped order the record keeps only the order reference and the reason, with no names or emails (E-149). A failed sync changes no record and shows the error with the date of the last good sync. | N/A | High | Clear. Layout: design | Team decision (E-127) |

### 3.6 Check In and Facility Session

The User does Check In from the phone. Location is a Check In condition, not proof of presence, and the User is not tracked (Proposal:210). Acceptance criterion (Objective 2, Proposal:151-155): every valid Check In creates exactly one active session and one Gym ID; invalid ones create no session; duplicates follow the session rule; every session stops counting when Staff check the person out, 2 hours after Check In, or at a closure.

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-33 | The system shall create a session only if the User has a current authorization, location permission is given, the location is inside the gym boundary with enough accuracy, there is a connection, the photo is not marked as pending (REQ-F-94), and the gym is open by its published schedule and closures. Otherwise no session is created and the app shows the cause (outside the boundary, permission denied, location unavailable, accuracy, authorization, new term photo needed, photo pending, connection, gym closed, athletes-only period). The backend reports each cause with a fixed code, and the app writes the text in the account's language. | MVP | High | Clear. Boundary and accuracy: REQ-NF-28. Texts: design | Proposal:210, 458, 460, 573; Team decision (E-74, E-118) |
| REQ-F-36 | A valid Check In shall create exactly one facility session. The session stays open until Staff check the person out, or ends by itself (REQ-F-38). A User never has two active sessions, also under simultaneous requests; the database enforces this, not only the frontend. | MVP | High | Clear. Design assumes PostgreSQL (team choice, M-09) | Proposal:155, 210, 365, 416, 462, 511; Team decision (E-115) |
| REQ-F-37 | If the User already has an active session, another Check In shall return the current session and Gym ID without asking for location or creating a session. Location is asked only when a new session must be created. | MVP | High | Clear | Proposal:365, 416 |
| REQ-F-38 | A session shall end in one of these ways: (a) Staff check the person out at the desk (REQ-F-48); (b) 2 hours after the Check In, by backend time, when nobody closed it, with the note "closed automatically"; (c) a closure, when it starts, or the end of a term ends every active session at once, with the note "closed by closure"; (d) Staff end it early or void it (REQ-F-48). An ended session stops counting toward occupancy. A person may come back the same day: there is no daily limit, and each entry after a check-out counts as a visit. Stepping out briefly (the bathroom, the car) is the same session. The 60 minutes are a guide that Staff apply when the gym is full; the app does not enforce them. | MVP | High | Clear | Proposal:210, 350, 365; Team decision (E-115, E-169) |
| REQ-F-82 | During an athletes-only period, the system shall reject Check In by paid members, including Staff-assisted Check In, with a notice. Athletes can do Check In. | N/A | Medium | Pending: list of periods (gym, G-28) | Team decision (E-49) |
| REQ-F-83 | If an athletes-only period starts within the next 60 minutes, or during a User's active session, the system shall show a notice with the start time of the period, at Check In and while the session is active. Every User sees it, athletes and paid members. An athletes-only period never cuts a session; only a closure or the end of a term ends sessions at once (REQ-F-38). | N/A | Medium | Clear | Team decision (E-76, E-115, E-161) |
| REQ-F-90 | Removed (E-229, 2026-12-13): the User app keeps its colors during an athletes-only period | REQ-F-83 |
| REQ-F-92 | The User shall be able to open a "My visits" list of their own past Check Ins from the account screen, with their full history. Each row shows the date, entry time, exit time and duration of the visit (E-204). The list never shows the location (REQ-NF-03). Check Ins are kept 5 years (REQ-NF-05). | N/A | Medium | Clear | Team decision (E-105, E-125, E-126, E-204) |

### 3.7 Gym ID and Occupancy

The Gym ID is the credential the User shows (Proposal:210). Estimated occupancy is the number of active sessions, not a headcount (Proposal:214). Screens poll the backend; live updates (SSE or WebSockets) are a later improvement, only if CTI allows them and time remains. Acceptance criterion (Objective 3, Proposal:162-166, rewritten for polling): REQ-F-41 and REQ-F-42 hold in every tested state. If live updates are built, the original criterion applies.

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-40 | The Gym ID shall show name, photo, authorization, Check In status and a tag with text and an icon ("Athlete" or "Member"), with a different color for each. Its live indicator shall show elapsed session duration in HH:MM:SS, calculated from the backend Check In time, advancing at most once per second without flashing (WCAG 2.2.2). It shows no countdown. An active session shows "Active session" and the Check In time. When the visit ends, it shows the reason with text and an icon (checked out, "closed automatically" or "closed by closure") and the total duration, which stops advancing. Continue returns to "Registra tu entrada" when access is still valid, for both members and athletes; another entry follows the normal Check In rules. Ending a visit does not revoke an athlete's term authorization. The Gym ID does not display the term or a separate authorized-athlete card without a session. It has no code or QR. | MVP | High | Clear. Tag colors: the team picks them | Proposal:153, 210; Team decision (E-75, E-115, E-129, E-163) |
| REQ-F-41 | Estimated occupancy shall equal the number of open sessions and shall be recalculated after each Check In, check-out, automatic close, closure or Staff correction. Athletes count like everyone else while their session is open. | MVP | High | Clear | Proposal:164-166, 214; Team decision (E-115) |
| REQ-F-42 | User, Staff and Administrator screens shall show the same occupancy value, compared after each screen has updated. | MVP | High | Clear | Proposal:166, 214 |
| REQ-F-43 | The occupancy and active session screens shall update by polling the backend every 20 to 30 seconds. | N/A | High | Clear | Team decision |

### 3.8 Staff Operations

Staff supervise use and handle exceptions (Proposal:210-212, 218). Acceptance criterion (Objective 4, Proposal:177): Staff can perform the defined supervision and correction tasks.

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-44 | Staff shall be able to see active sessions with Check In time, authorization and Gym ID, and to check a person out from the list (REQ-F-48). For every row, paid member or athlete, the list shows the time inside, counted from the Check In time, and never the time left (E-170). An athlete's row also shows "athlete" (REQ-F-40). | MVP | High | Clear | Proposal:218, 322; Team decision (E-99, E-115, E-170) |
| REQ-F-45 | Staff shall verify a Gym ID against backend data, not only the User's screen: they search the person by name in the active sessions list and compare the photo. For an athlete with no open session, Staff check the roster, which they can see read only (REQ-F-49). | MVP | High | Clear | Proposal:210; Team decision (E-59) |
| REQ-F-46 | Staff shall be able to do a Staff-assisted Check In for an authorized User who is present without a phone. It creates the same session and cannot bypass authorization, create a second active session, or be done for a paid member during an athletes-only period. To find a paid member, Staff search the person by name; no receipt or payment confirmation is needed. An athlete gives the student number. In both cases Staff compare the stored photo with the person. | N/A (in the Objective 2 test plan, Proposal:573) | High | Clear | Proposal:212, 573; Team decision (E-49, E-54) |
| REQ-F-48 | Staff shall be able to check a person out at the desk. A check-out ends the session at the time of the exit and is the routine way a session ends. The session stores which staff account marked the exit, and a check-out writes no audit log entry (E-129). Staff shall also be able to end a session early, as a correction, and to void a session created by mistake. A void keeps the record, and the session stops counting in occupancy and analytics. Staff can check out, end or void only active sessions, so past sessions and past statistics do not change. Staff cannot extend a session or create one without authorization. | MVP | High | Clear. Team to decide later: who fixes a mistake found after the session ended | Proposal:210, 218; Team decision (E-80, E-115) |
| REQ-F-94 | Staff shall be able to mark an account "photo pending" when the stored photo does not match the person at the door. While the mark is set, Check In is refused with its own cause code (REQ-F-33), also Staff-assisted Check In. The person uploads a new photo from their own phone; Staff do not take photos (G-34). This is the one case where a photo is replaced during an active authorization, an exception to REQ-F-26. The new photo does not clear the mark: Staff or an Administrator approve it on the person's detail screen, and only then can the person Check In (E-168). | N/A | Medium | Clear | Team decision (E-118, E-168) |
| REQ-F-95 | After an outage, Staff and Administrators shall be able to enter the entries of the paper log as manual entries, each with the person and the entry and exit times (E-218). A visit for a person needs an active authorization of the term of that day, and it cannot overlap another visit of the same person. People without an account are entered only as a count of visits for a time block, with no names, and are left out of distinct-people counts (E-132). Each manual entry writes an audit log entry that names who entered it (REQ-NF-39). Manual entries count in statistics and can be filtered out (REQ-F-61, E-216). Staff and Administrators void a wrong manual entry instead of deleting it, with a reason of at least 10 characters that the audit log entry keeps; a voided entry does not count (E-146, E-218). An entry or a void on a day whose totals the 5-year cleanup already saved is refused, because a saved day is never counted again (E-133). While the app is down, Staff use the paper log and check payment by hand (REQ-NF-31). | N/A | Medium | Clear | Team decision (E-119, E-218) |

### 3.9 Athlete Roster

Change from the proposal: Administrators enter the department's athlete lists by hand into one roster. There is no file import, because the department keeps the lists in Word. There is no separate roster permission and no review step: the audit log records every change (REQ-NF-39) and can filter roster changes, so there is no separate roster report (E-126).

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-49 | Only Administrators shall be able to add, edit and remove athletes in the roster, by hand, one athlete at a time or by pasting one sport's rows, which the system checks and summarizes before saving (E-196). The roster is one list, not one per term, and there is no file import (E-116). An athlete stays on the roster until an Administrator removes them. Staff shall be able to see the roster, read only, and search it by name or student number. If an athlete is removed, the athlete's Gym ID stops being valid at once, the athlete keeps counting in occupancy until the current session ends, and the athlete cannot do another Check In. The removal revokes the athlete's authorization with the reason "removed from roster". If the removal was a mistake, the Administrator uses "Reinstate" on the athlete roster screen, and the revoked authorization becomes active again. Reinstate needs a reason, free text of at least 10 characters, as in REQ-F-87, and is logged (REQ-NF-39). Saving a pasted list also reinstates each withdrawn athlete marked on it, logged without a typed reason (E-233). Reinstate is refused with a message when the person already has an active authorization in that term. | Secondary | High | Clear | Proposal:206, 218; Team decision (E-59, E-93, E-95, E-116, E-196, E-233) |
| REQ-F-51 | Each roster record shall have name, sport, student number and institutional email. The institutional email must end in @ and the configured domain (upr.edu). A student number or an email already on another roster record, withdrawn ones included, is rejected, both on the one-at-a-time form and on the paste (REQ-F-49). | Secondary | High | Clear | Proposal:206; Team decision (E-116, E-212) |
| REQ-F-100 | The Administrator shall be able to download the whole athlete roster as a Word file or a PDF file, with name, sport, student number, institutional email and status (Activo or Retirado). The file has every athlete, active and withdrawn, a title, a "Generado el ..." line with the date and a counter of athletes. Staff cannot download it. | N/A | Medium | Clear | Team decision (E-140) |

### 3.10 Staff Accounts and Permissions

The roles and the permission table are in the Overview. Acceptance criterion (Objective 4, Proposal:173-177, rewritten): every tested action is allowed or denied as in that table. Staff can do the session tasks; Administrators can manage the roster, schedules, closures, staff accounts and backups. The proposal's "Staff access" management is done by inviting and deactivating staff accounts (REQ-F-88).

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-52 | There shall be one personal staff account per Staff member and per Administrator, with an email, a password and a role of Staff or Administrator. A staff account is separate from a User account, so a student employee can have both. There is no shared gym account, no PIN and no paper recovery code. The backend shall allow or deny each action by role, as in the Overview role table, even if the interface shows the action. User accounts cannot perform any gym action, and each role has only the access it needs. | Secondary | High | Clear | Proposal:175-177, 305, 509; Team decision (E-114) |
| REQ-F-88 | The install command shall create the first Administrator (REQ-NF-52). The Administrators are the two department secretaries and the department director. Administrators shall be able to invite Staff by email and to deactivate a staff account when the person leaves. A deactivated account cannot sign in and stays in the audit log; deactivating it ends its open sessions at once (E-130). An Administrator can reactivate a deactivated account, which writes an audit log entry (E-150). The system refuses to deactivate the last active Administrator (E-151). Only Administrators give access by hand after seeing a receipt (REQ-F-87), because desk staff change often. | N/A | High | Clear. How the other Administrators are added is not said (team) | Team decision (E-40, E-114, E-123, E-130) |

### 3.11 Facility Information, Schedules and Notices

Today rules and instructions are given in person or on paper (Proposal:218). The gym asked for notices of schedule changes, closures and maintenance (Proposal:104). Acceptance criterion (Objective 4, Proposal:177): the Administrator can manage schedules and closures.

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-55 | The Administrator shall be able to publish and edit, and every User shall be able to see: (a) schedules, special hours and closures; (b) athletes-only slots; (c) maintenance notices and other updates; (d) facility information as topics the Administrator adds, edits and deletes, each with a title and text in Spanish and optional English; the first topics are rules, towel and footwear (including the Crocs and flip-flop restriction) (E-231); (e) the gym contact number of REQ-F-73 and an optional contact email (E-231). The regular weekly schedule is written once, and special hours and closures are added for their dates. Schedules and notices require sign in as a User, Staff member or Administrator; a User does not need an active gym authorization to read them. They are available on Gimnasio for Users and in the staff dashboard menu, and are absent from N-01 and signed-out routes. The contact number remains available before sign in. The notice editor tells the Administrator not to put sensitive data in notices. A closure ends the active sessions when it starts, not when it is published (REQ-F-38, E-169). To correct a closure, the Administrator may move one that has started to a later date, or extend one that has ended (E-214). Occupancy and analytics need sign in (REQ-F-61). The machines and how to use them are in the machine guide (REQ-F-104, E-194, E-225). | Secondary | Medium | Clear | Proposal:104, 218; Team decision (E-66, E-90, E-169, E-183, E-194, E-214, E-225, E-231) |
| REQ-F-58 | Texts the gym writes (rules, notices, closures, information) shall have a Spanish version and may have an English version. The English text of a notice is optional: if there is no English version, the Spanish text is shown. The team translates the initial texts and the gym approves them. | N/A | Medium | Clear | Team decision (E-126) |

### 3.12 Membership and Safety Records

Digital records that replace paper, only as Athletic Activities needs them (Proposal:220). The system is not a medical records system (Proposal:328).

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-60 | When the account is created, the User shall accept a liability waiver and give an emergency contact (name and phone). The system stores them with full name and email from the payment record (paid member) or the roster (athlete). Without the waiver the account is not created. The waiver is accepted once and stays valid while the account exists, even if the text changes; the record stores which version of the text was accepted (E-134). No street address or documents are collected. The waiver is the Athletic Activities department's official text, with an English translation the department approves. It has an optional free-text "Observaciones" field. Staff and Administrators can see that field, and the system keeps and deletes it with the waiver. The stored acceptance replaces the paper form's witness (E-195). The User can see and edit the emergency contact at any time, and Staff see the current value. The system stores what is needed to show who accepted and when; the fields are set in design. For the Final report, the User also draws a signature when accepting or, if they cannot draw, types their full name (E-230). | Secondary | Medium | Clear. G-21 answered: no documents; the department sent the waiver text (E-195). On-screen accept now; drawn signature for the Final report (E-155) | Proposal:220, 466; Team decision (E-79, E-134, E-155, E-195) |

### 3.13 Utilization Analytics

Analytics are facility statistics with aggregated counts only, no names. This changes the proposal, where only the Administrator reviews them (Proposal:220). Acceptance criterion (Objective 5, Proposal:188): every metric equals its expected value on controlled historical datasets.

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-61 | Staff and Administrators shall be able to see for a chosen period, picked from a list with day, week, month, term and year or with a free range from one date to another (E-142): (a) visits per day and per hour, also by week and month, with the peak hour; (b) high- and low-use periods; (c) estimated occupancy over time; (d) average and maximum occupancy; (e) use by athletes, student members and employee members, as three groups (REQ-F-29); manual authorizations (REQ-F-87) count as paid members for every rule (E-126); (f) distinct people, counting repeat visits once; (g) visits per sport, from the sport copied onto each visit at Check In (E-147). A re-entry after a check-out counts as a new visit (REQ-F-38). Manual entries from the paper log (REQ-F-95) are counted and can be filtered out; the filter starts with them in. A count of people without an account adds to the visits in the hour its time block starts, in the unclassified group, and not to distinct people or occupancy (E-216). Voided sessions do not count. A period with no data shows zero, not an error. A User shall be able to see on Gimnasio, for each of the seven days of the week in a fixed order, the average occupancy in each opening hour over the last 4 weeks (Promedio), and for today the people inside in each hour so far over that average, with the busiest hour marked. Every day uses one scale up to the occupancy limit of 30, higher only on a day that passes it, so days compare. A member is never shown an athletes-only hour as the busiest hour of today. Paper log counts of people without an account are left out of today (E-208, E-226, E-228). | Secondary | Medium | Clear. Manual authorizations count in the group the Administrator picked (E-148) | Proposal:186-188, 220; Team decision (E-82, E-115, E-119, E-121, E-126, E-216, E-226, E-228) |
| REQ-F-101 | The Administrator shall be able to download the statistics of REQ-F-61 for the chosen period as a PDF file (charts and totals) or an Excel file (the numbers). The download uses the same period as the screen. Other roles see the statistics on screen only. | N/A | Medium | Clear | Team decision (E-141, E-142) |
| REQ-F-103 | An Administrator shall be able to add by hand an Authorization Number that the store data does not have, with the payment email, the name, student or employee, and a reason of at least 10 characters. The entry is valid for the current term only, is marked manual and writes an audit log entry (REQ-NF-39). Only Administrators can add it. The person registers with that number the normal way (REQ-F-10). When the store sync reads the same number, it recognizes the entry and does not reject it as a repeated number (REQ-F-29). | Secondary | Low | Clear | Team decision (E-172) |
| REQ-F-104 | Every User shall be able to open a machine guide from Gimnasio: a list of the gym's machines with a body-zone filter and a search by name, and a page per machine with its animation, numbered steps and the muscles it works. Machine names stay in English; steps, muscles and zones show in the User's language. An Administrator shall be able to add and remove machines only from the machines in a fixed exercise set, kept outside the code; nobody uploads images or writes text in the app. Staff see the list. A credits line for the set is added when the team has it (E-194, E-225). | Secondary | Medium | Clear | Team decision (E-194, E-225) |
| REQ-F-105 | Staff and Administrators shall have an own-account view in the dashboard that shows their own email and role and lets them change their own password while signed in, by giving the current password and a new one that meets REQ-NF-51. | Secondary | Medium | Clear | Team decision (E-202) |

### 3.14 PWA Installation

Chrome does not always show the install prompt, and on iPhone the app is installed by hand from Share (tested by the team).

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-F-66 | The PWA shall have its own "Install" button in Chromium-based browsers and a help text for installing on iPhone. In browsers without the install event, the button does not appear. N-09 install help opens once right after the account is created and from the "Instalar app" row in Mi cuenta (U-03). If the app is already installed, N-09 shows the installed state. Welcome has no Install button (E-165). | N/A | High | Clear. To test: cookies in the installed PWA on iPhone (E-17) | Team decision (E-165) |

## 4. Data Requirements

The logical data model is in `docs/design/design-notes.md`.

### 4.1 Data Dictionary

Only items not defined by a requirement.

| Element | Definition | Format or values |
|---|---|---|
| Authorization Number | Code issued with the membership purchase, shown as "Authorization Number" in the Payment Description of the receipt email and kept in the meta field PGPAY_AUTHNUM of the order | Length not checked (6 and 7 characters have been seen, E-153), letters allowed (3 of 69 real orders end in a letter, E-128), letter case ignored (E-167). Unique across all orders, not only per term (E-128) |
| Receipt email fields | The receipt also has a Reference Number (15 hexadecimal characters), an account number, a transaction date and an amount | Not used for registration. The account number shall not be stored |
| Student number | Student identifier at UPRM | Exactly 9 digits is read as a student number at registration (E-153); roster format TBD (gym) |

### 4.2 Reports

| Report | Content | Who sees it |
|---|---|---|
| Utilization analytics | REQ-F-61 | Every signed-in role |
| Statistics of a chosen period, the end-of-term summary included | REQ-F-101. A download, PDF or Excel | Administrator |
| Athlete roster | REQ-F-100. A download, Word or PDF | Administrator |
| Audit log | REQ-NF-39 | Administrator |
| Store sync | REQ-F-99, REQ-F-22. When the last sync ran and its counts (created, updated, revoked, skipped). Layout: design | Administrator |
| Roster changes | No separate report. The audit log filters roster changes (REQ-NF-39, E-126) | Administrator |

### 4.3 Data Acquisition, Integrity, Retention, and Disposal

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-NF-01 | The database shall be the source of truth, and backend time shall decide the expiration of sessions and authorizations. | N/A | High | Clear | Proposal:350 |
| REQ-NF-03 | Location shall be used only for Check In and shall not be stored as movement history. The validation result may be stored. | N/A | High | Clear | Proposal:210, 511 |
| REQ-NF-04 | The system shall keep only the current photo of each person. When the photo for a new term is uploaded, the previous term's photo is deleted (E-135). The current photo stays with its authorization, and is deleted with that authorization 5 years after it was created, also while the account is active (REQ-NF-05, E-200). The release of a number still deletes both photos with its authorization: the term photo and any new photo waiting for approval (REQ-F-74). | N/A | Medium | Clear | Proposal:511; Team decision (E-125, E-200, E-203) |
| REQ-NF-05 | The system shall keep every kind of data for 5 years: the current photo (older photos are deleted sooner, REQ-NF-04), waivers, emergency contacts, visits (Check Ins), the record of each store sync (REQ-F-99) and the audit log, IP address included, also when an entry mentions a deleted user. This replaces the end-of-term rule for the audit log. How the 5 years are counted (E-131): a User account is deleted, with the anonymizing of REQ-F-09, 5 years after its last sign-in or Check In; while it is active, each visit, sync record and audit log entry is deleted 5 years after it was created, a roster record removed by an Administrator is deleted 5 years after its removal (E-136), authorizations (with their term photo), store orders and paper log counts are deleted 5 years after they were created, except that a store order still used by a newer authorization stays until that authorization is deleted, a staff account is deleted 5 years after its last deactivation (E-145), and the current waiver and emergency contact stay. An account unused for 5 years is anonymized even if an authorization is still marked active, and a past-term athlete authorization can remain with no roster record after the roster record is deleted (E-200). Deleted data can remain in the backup copies for up to 4 weeks (REQ-NF-06). The downloads kept outside the server follow the same rule: only the 2 most recent are kept (E-198). Daily statistics totals, with no personal data, are kept forever (E-133). CTI advice: the team wrote a storage growth estimate for the gym and UPRM (E-111, redone on 2026-11-05 with the 5-year rule). | N/A | Medium | Clear | Proposal:328, 466; Team decision (E-125, E-131, E-135, E-145, E-200) |
| REQ-NF-06 | The system shall make an automatic backup of the database and the files every two weeks, to a folder on the server's main disk; the VM has one 50 GB disk and no second disk. The two most recent backups are kept, or fewer if the disk runs short of space (E-205). Losing the whole VM loses those backups too, so the Administrator downloads a backup every Friday, and that download is the only copy outside the server. The Administrator keeps only the 2 most recent downloads outside the server and deletes the oldest when saving a new one (E-198). The Administrator panel shall show the date of the last backup and have buttons to make a backup now, to download a backup and to restore a backup already on the server. A downloaded backup is an encrypted file that needs a password to open (E-137). A restore asks the Administrator to type RESTAURAR. Before it starts, the audit log entries created after the copy are exported to a CSV file in the backup folder. Then everything is restored, the audit log included, every session is closed and the cache is emptied, and the Administrator sees the result after signing back in (E-199). A restore redoes the staff promotions, demotions, deactivations and password resets made after the copy, and never leaves the app without an active Administrator (E-211). Before a restore changes anything, the system saves the present data in an encrypted file on the server; if the restore fails, it puts that data back, and if that also fails the app stays in maintenance until a server command puts it back (E-235). A restore is tested before each milestone and once a year (REQ-NF-53). The install command can also restore a backup on a new server (REQ-NF-52). | N/A | Medium | Clear. The written disaster recovery plan is REQ-NF-53 | Proposal:468, 513; Team decision (E-198, E-199, E-211, E-235; replace E-122) |
| REQ-NF-07 | Real WooCommerce data (the read-only key and the orders it returns) shall be used only to test the integration: with permission, only the needed fields, outside git and synced folders, and deleted when the test ends. Development uses fake data. | N/A | Medium | Pending: CTI and team, M-17 | Team decision |
| REQ-NF-09 | Student data shall not be sent to external services without approval. | N/A | High | Pending: CTI, M-11 | Team decision |

## 5. External Interface Requirements

### 5.1 User Interfaces

Screens by role follow the Overview table. Detailed screen design: design phase.

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-NF-10 | The interface shall be a mobile-first PWA with one codebase for phone and desktop. Staff and Administrators use a gym dashboard on a path under the same name as the app (E-124), with its own sign-in page; the User sign-in page has no link to it. Each person signs in with their own staff account (REQ-F-52). Staff land on the dashboard. Administrator items are shown only to Administrators, and the backend decides each action by role. There is no PIN dialog, no Lock button, no "Administrator mode" bar and no administration menu screen. A Staff sign-in ends after 2 hours without a person tapping or typing, and an Administrator sign-in after 20 minutes; automatic refreshes of the screen do not count as activity (E-130). Staff and Administrator screens are designed for a desktop browser only, with no phone layout (E-171). | N/A | High | Clear. Team to confirm: the dashboard is a route of this same codebase, not a separate app | Proposal:198, 348; Team decision (E-65, E-102, E-114, E-124, E-130, E-171) |

### 5.2 Software Interfaces

- WooCommerce: REST API, wc/v3 orders endpoint, read only, over HTTPS, with a key an Administrator enters in the app, stored encrypted (REQ-F-28, REQ-F-97, E-221). The VM needs outbound HTTPS to the store (2.5).

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-NF-11 | Location shall come from the browser's standard Geolocation API, and Check In shall handle the permission state and the reported accuracy. | N/A | High | Clear | Proposal:499-503 |

### 5.3 Communications Interfaces

- Outgoing mail: needed for athlete registration (REQ-F-15, REQ-F-80) and password reset (REQ-F-06, REQ-F-75). Development uses a fake mail server. The team assumes the app has mail (E-61). Production uses the CTI mail gateway as relay; CTI authorized the VM on 2026-12-09. The mail service on the VM (Postfix) sends through the gateway. The sender is a no-reply address at the app's domain name, which needs no mailbox (E-126); the owner may ask for another address. SPF is published for gimnasiopesas.uprm.edu (2026-12-09). DKIM: Pending, CTI (M-07).
- Real client IP address behind the proxy: `docs/design/design-notes.md`.

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-NF-12 | All traffic shall go over HTTPS, also in development tests on the phone. The Geolocation API requires it. | N/A | High | Clear. In production Caddy ends HTTPS with a Let's Encrypt certificate (E-209) | Proposal:332; Team decision (E-209) |

## 6. Quality Attributes

### 6.1 Usability

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-NF-13 | The User, Staff and Administrator interfaces shall meet the applicable WCAG 2.2 level AA criteria, except the offline Gym ID card, which keeps Figma's faded look and so falls below 1.4.3 text contrast (E-180). | N/A | High | Clear | Proposal:490-494 |
| REQ-NF-14 | Gym ID states and other key states shall be shown with text or an icon, not only with color. | N/A | High | Clear | Proposal:494 |

### 6.2 Performance

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-NF-15 | The system shall serve about 150 people per day. This is an assumption: the real numbers are unknown, and measuring them is one purpose of the app. | N/A | High | Clear. Peak and stress numbers for the Check In load test: E-186 (REQ-NF-50) | Proposal:104 |
| REQ-NF-16 | The Check In button shall be usable in under 3 seconds on mobile data on a mid-range phone. | N/A | High | Clear. Test phone and network: design | Proposal:433; Team decision |

### 6.3 Security

Authentication rules (passwords, sessions, attempt limits) are checked in design against NIST SP 800-63B-4 and OWASP ASVS (see 1.4). The app meets ASVS 5.0.0 level 1 everywhere and level 2 for authentication, sessions, access control and data protection (E-197).

Attempt limits: REQ-F-07 (sign in), REQ-F-15 (athlete link requests), REQ-F-71 (Authorization Number lookups).

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-NF-19 | From the Staff dashboard, Staff shall be able to see a User's photo, authorization, waiver acceptance and emergency contact, and no other sensitive data. Staff and the Administrator see the student number in full on every screen they use. A person search also shows each match's email in full, to tell apart two people with the same name. | N/A | High | Clear | Proposal:466; Team decision (E-81, E-219) |
| REQ-NF-20 | Photos shall be stored in private storage, reachable only through the backend according to role. | N/A | High | Clear | Proposal:466, 511 |
| REQ-NF-21 | The system shall store only these personal data: account email, password, chosen language, the fields of REQ-F-29 and REQ-F-51, the term photo, the waiver with its signature and optional observations, and the emergency contact (REQ-F-60), the audit log fields (REQ-NF-39), and the name, email, password and language of staff accounts (REQ-F-88). Attempt counters keyed by IP address and email are temporary and are discarded when the wait ends. | N/A | High | Clear | Proposal:466; Team decision (E-91) |
| REQ-NF-23 | Developers shall be outside the gym roles and shall not have routine access to safety or emergency data in production. | N/A | High | Decided: the team keeps its SSH, sudo and VPN access after delivery, to maintain the server, and has no Administrator account in the app, so this requirement holds for access in the app (E-213). Pending: whether CTI finds team members with sudo on the VM acceptable (M-16). The two department secretaries look after the system after December (gym, G-01). The access process is answered: CTI gives a sudo account to the owner, who passes it on | Proposal:437, 509; Team decision (E-213) |
| REQ-NF-24 | Uploaded photos shall be JPEG, PNG or HEIC, up to 10 MB. The server converts them to JPEG, shrinks them to about 0.5 MB (about 1,200 pixels on the long side, E-138) and strips location metadata. | N/A | High | Clear | Review gap; Team decision |
| REQ-NF-25 | The system shall show a privacy notice in Spanish and English before collecting personal data. The team drafts it. | N/A | High | Pending: gym approves the text (G-24) | Team decision |
| REQ-NF-51 | Passwords of User accounts shall have at least 10 characters, and passwords of staff accounts (Staff and Administrators) at least 15, and the system shall accept at least 64. There are no composition rules (no required mix of letters, numbers or symbols). When a password is set or changed, the system checks it against known compromised passwords with an external service (haveibeenpwned.com, through Laravel's `uncompromised` rule, which uses the k-anonymity model; see 1.4) and rejects a compromised one. The check sends only the first 5 characters of a hash of the password. No student data leaves the VM, so the check is not submitted to M-11 (2.4). The staff minimum is 15 because NIST SP 800-63B-4, section 3.1.1.2, asks for at least 15 characters when the password is the only factor, and the professor asked for stricter rules for Administrators. | N/A | High | Clear. A test covers the case when the external service does not answer | Team decision (E-63, E-98; team decision of 2026-12-13) |

### 6.4 Other Quality Attributes

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-NF-26 | Sign in, authorization, facility sessions, the one-device rule and Gym ID verification shall require a connection. Without one, no session is created, and the app does not show a stored Gym ID or occupancy as if it were current. The app shows a banner at the top that says the data is not current. Schedules, notices, facility information and analytics already loaded stay on screen, each with the time it was last updated. Occupancy shows no number. The Gym ID says it is not valid now, shows its last successful update time, and stops its elapsed-duration indicator. | N/A | High | Clear | Proposal:460; Review gap; Team decision (E-77, E-163) |
| REQ-NF-28 | The location boundary, the accepted accuracy and the gym coordinates shall be set with tests inside and around the gym on iPhone and Android. | N/A | High | Partly set: the gym coordinates are the center of the Natatorio from OpenStreetMap (way 221073606, 18.2163759, -67.1437808); the team confirms them and the accuracy inside the gym | Proposal:435, 458 |
| REQ-NF-29 | The location boundary shall be configurable per environment. In production it shall never be more than 50 meters from the gym coordinates (REQ-NF-28). The December demo runs in a separate environment with the classroom boundary and fake data, on a team member's computer or the team's remote test machine; production holds real data only (E-215). | N/A | High | Clear. The 50 meters can change after the gym is measured; the classroom must be farther than 50 meters from the gym | Review gap; Team decision (E-42, E-215) |
| REQ-NF-30 | The main flows of the User app shall pass on iPhone with Safari and Android with Chrome. The main flows of the dashboard shall pass on desktop Chrome, Edge, Firefox and Safari (one browser per engine: Chromium, Gecko, WebKit). Before each delivery a person checks by hand: Safari on a real iPhone with the app installed, Chrome on Android, Samsung Internet and the browser on the front desk computer (E-192). Desktop browsers are not a target for the User app (E-189). | N/A | High | Clear | Proposal:464; Team decision (E-189, E-192) |
| REQ-NF-31 | When the system is down, Staff shall use the paper log and check payment by hand. Up to one week down is acceptable. When the app is back, Staff or an Administrator enters the paper entries (REQ-F-95). | N/A | Medium | Clear | Review gap; Team decision (E-119, E-218) |

## 7. Internationalization and Localization Requirements

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-NF-33 | The interface shall be in Spanish by default, and English shall be available for all texts. Each account stores one language. The User chooses it on the welcome screen, which offers Spanish or English before an account exists. The device keeps the choice and uses it on the screens before sign in, and registration saves it to the account without another language step. The User can change it later in the profile preferences. After sign in, the account language applies. Each staff account stores its own language, changed in the account's preferences on the dashboard. The User app has no language button in the top bar. | N/A | High | Clear | Team decision (E-64, E-104, E-114, E-159, E-174) |
| REQ-NF-34 | All frontend and backend texts shall be in translation files from the start. API error texts shall live only in the PWA translation files, and the API shall send only a code. The backend shall translate what does not pass through the PWA, such as emails. | N/A | High | Clear | Team decision (E-154) |
| REQ-NF-35 | Emails shall be sent in the language chosen by the User. | N/A | High | Clear | Team decision |
| REQ-NF-36 | The page language attribute shall change together with the texts (WCAG 3.1.1). | N/A | High | Clear | Review gap |
| REQ-NF-37 | Expiration, term boundaries and analytics (day, week, month) shall use the `America/Puerto_Rico` time zone. | N/A | High | Clear | Review gap |
| REQ-NF-38 | Dates and times shall be shown in the short form of the account language, as in the wireframes, in Puerto Rico time (REQ-NF-37). Spanish: `5 nov 2026, 8:30 AM`; English: `Nov 5, 2026, 8:30 AM`. A time from today shows `Hoy` or `Today` instead of the date. In both languages a clock time has AM or PM in capitals with no dots and always the minutes (`4:00 PM`), and a time range reads `2:00 PM - 4:00 PM`, with a hyphen and AM or PM on both ends (E-223). | N/A | High | Clear | Team decision (E-22, E-152, E-223) |

## 8. Other Requirements

### 8.1 Audit

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-NF-39 | The system shall record in the audit log each: Staff correction (end early, void), Staff-assisted Check In (as an exception), roster change, term or schedule change, store sync (each run, from a scheduled run or "Sync now", with its counts, and each authorization it revokes, REQ-F-98), replacement of the store key (without its value, E-221), release of a claimed Authorization Number, manual grant or revoke of an authorization (with its reason), Reinstate of an athlete's authorization (with its reason, except from a pasted list, REQ-F-49), manual entry from the paper log (REQ-F-95), and each alert from the global lookup limit (REQ-F-71). Each entry has the staff account that made the change (empty for a system alert, a failed sign-in or a store key saved from the server), time, IP address, device and browser, and the values before and after. The log names the person, because every Staff member and Administrator has their own account. Only Administrators can see the log. Retention: REQ-NF-05. No screen, route or command edits or deletes an entry, not even for the Administrator; entries leave only by the retention rule of REQ-NF-05 (E-108). The one exception is a restore (REQ-NF-06): it brings back the audit log as it was in the copy, and the entries created after the copy are kept in a CSV file in the backup folder (E-199). The sign in and sign out of staff accounts are also logged, and so are failed sign-ins and the lockouts they cause, of staff accounts and Users (E-222). A successful User sign-in is not logged (REQ-NF-21, E-108). | N/A | High | Clear | Proposal:212, 513; Team decision (E-108, E-114, E-199, E-221, E-222, E-233) |
| REQ-F-93 | The Administrator shall be able to search the audit log by staff account, by date range and by action (for example roster changes, which replaces a separate roster report, E-126), and export the result to a CSV or Excel file. | N/A | Medium | Clear | CTI advice; Team decision (E-108) |

### 8.2 Testing

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-NF-40 | There shall be automated unit or database tests for authorization and sessions. | N/A | High | Clear | Proposal:515 |
| REQ-NF-41 | There shall be integration tests from sign in to session creation. | N/A | High | Clear | Proposal:515 |
| REQ-NF-42 | Tests shall show that simultaneous Check In requests and repeated Authorization Number or roster claims produce at most one session or one claim. | N/A | High | Clear | Proposal:462, 573 |
| REQ-NF-43 | Location and PWA behavior shall be tested on real phones. | N/A | High | Clear | Proposal:515 |
| REQ-NF-44 | Each test plan case shall be linked to an objective and shall use controlled datasets. | N/A | High | Clear | Proposal:515, 573-575 |
| REQ-NF-49 | Before the release, gym staff and real users (paid members and athletes) shall run the main flows on their own phones and computers: registration, Check In, Gym ID, Staff-assisted Check In and store sync. The gym records whether each flow is accepted. | N/A | High | Pending: who takes part and when (gym) | Professor feedback |
| REQ-NF-50 | A load test shall run simultaneous Check Ins at the peak of 50 in 5 minutes and at the stress level of 100 in 5 minutes (E-186). At most one session per User shall be created and the occupancy shall stay correct. | N/A | High | Clear. Peak and stress numbers: E-186 | Professor feedback |

### 8.3 Legal, Intellectual Property and Privacy

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-NF-46 | Ownership and license of the team's work shall follow UPRM and Capstone policies before a long-term institutional deployment. User and institutional data are not intellectual property of the project. | N/A | Medium | Pending: professor and UPRM, P-05 | Proposal:334-338 |
| REQ-NF-47 | Handling of student data shall comply with the laws and policies UPRM determines apply. FERPA probably applies to UPRM (indication, not confirmed). | N/A | High | Pending: UPRM through CTI, M-15 | Team decision |

### 8.4 Deployment and hand-over

| ID | Requirement | Proposal priority | Final priority | Status | Source |
|---|---|---|---|---|---|
| REQ-NF-52 | The team shall deliver one install command. The team or a technician runs it once, with sudo, on a Rocky Linux 10 server. It installs Docker CE, sets the firewall and SELinux, starts the app, creates the first Administrator (REQ-F-88) and schedules the backups (REQ-NF-06). The same command, with a backup, restores the system on a new server. Administrators never use Docker or the server. | N/A | Medium | Clear | Team decision (E-123); CTI advice |
| REQ-NF-53 | The team shall deliver five manuals: User, Staff, Gym Administrator, Developer and Operations (E-201). All five manuals are each in Spanish and English (E-126, E-201); the User, Staff and Gym Administrator manuals are web pages built from Markdown. The Developer manual explains how the code is organized and changed. The Operations manual is a runbook for whoever the university IT office sends; it is kept private, outside the public repository. The Gym Administrator manual is written for the department's secretaries, has a "Si algo falla" section, and explains how to revoke a refunded membership by hand, with a reason (REQ-F-87, E-120), and how to read and use the Store sync screen (REQ-F-99). Proposed, CTI advice: a written disaster recovery plan agreed with the owner (what data is backed up, how often, where copies are kept, and the restore steps), and the step-by-step procedures the gym follows (first account, backups). | N/A | Medium | Pending: the written disaster recovery plan (team, owner, E-110). The team keeps its server access after delivery (E-213) | Team decision (E-126, E-201, E-213); CTI advice |

## Appendix A: Glossary

| Term | Definition |
|---|---|
| Academic term (term) | Period of the UPRM academic calendar with configured start and end dates. The proposal says "semester". A summer term exists only if configured |
| Accuracy | How precise the phone's reported location is, in meters. Check In needs enough accuracy (REQ-NF-28) |
| Administrator | Person with a personal staff account and the Administrator role. The two department secretaries and the department director |
| API | Application Programming Interface: how the frontend talks to the backend, under `/api` |
| Athletes-only period | Schedule slot when only athletes can do Check In |
| Athletic Activities | UPRM Department of Athletic Activities, owner of the need |
| Audit log | Record of gym actions with the staff account, time, IP address, device and what changed |
| Authorization | Permission to use the gym in one term: from a paid order, the roster, or granted by hand |
| Authorization Number | Code (6 or 7 characters seen, length not checked), letters allowed, issued with the membership purchase in WooCommerce and sent by email to the payer. Unique across all orders. Used to register and renew |
| Boundary | Area around the gym inside which Check In is allowed |
| Check In | Action with which the User opens a facility session |
| Check-out | Staff action that ends a person's session at the exit (REQ-F-48) |
| Claim | Linking an Authorization Number or roster record to one account. Each can be claimed once |
| CSV | Comma-Separated Values: text file with values separated by commas |
| CTI | Centro de Tecnologías de Información, the UPRM technology office (https://www.uprm.edu/cti/) |
| DKIM | DomainKeys Identified Mail: signature that proves an email came from an authorized domain |
| DNS | Domain Name System: translates domain names to addresses |
| Estimated occupancy | Number of active facility sessions. Not a headcount |
| Facility session (session) | Period from a valid Check In until Staff check the person out, 2 hours pass ("closed automatically"), or a closure that starts, or the end of a term, closes it ("closed by closure") (REQ-F-38) |
| FERPA | Family Educational Rights and Privacy Act: U.S. federal law that protects students' education records |
| Staff account | Personal account of a Staff member or an Administrator, with email, password and a role. Separate from a User account |
| Gym ID | Screen in the PWA with name, photo, authorization, an "Athlete" or "Member" tag, Check In status, the Check In time (no countdown, E-129) and a moving clock. No code or QR |
| HTTPS | Encrypted HTTP |
| Manual authorization | Authorization an Administrator grants by hand, until the end of a chosen term, for order errors (REQ-F-87). It counts as a paid member for every rule |
| Manual entry | Paper log entry that Staff or an Administrator types into the app after an outage, with the person and the times (REQ-F-95) |
| MVP | Minimum Viable Product: scope validated first (Proposal:295) |
| Paid member | User with a term membership paid in WooCommerce |
| Photo pending | Mark Staff set on an account whose photo does not match the person. Check In is refused until the person uploads a new photo (REQ-F-94) |
| PWA | Progressive Web App: web app that can be installed on the phone |
| Reinstate | Administrator action that makes the revoked authorization of an athlete removed from the roster by mistake active again (REQ-F-49) |
| REST API | Way for one program to read data from another over HTTPS. The app reads the store's orders this way (REQ-F-28) |
| Release | Administrator action that frees a claimed Authorization Number so it can be claimed again |
| Renew | Getting an authorization for a new term on the same account |
| Roster | The one list of the department's athletes, entered by hand by Administrators. Not one list per term (REQ-F-49) |
| SAML | Security Assertion Markup Language: signing in through an external provider |
| Secondary | Scope planned after the MVP in the proposal (Proposal:295). Committed for December (1.3) |
| Sign-in session | A device signed in to an account. Not the same as a facility session |
| SMTP | Simple Mail Transfer Protocol: protocol for sending email |
| SPF | Sender Policy Framework: DNS record that says which servers can send email for a domain |
| Staff | Gym staff, including front desk students, with a personal staff account and the Staff role |
| Staff-assisted Check In | Check In that Staff do for a User who is present without a phone |
| Store sync | Reading the orders of the WooCommerce store: at least 3 times a day, with "Sync now", and at registration for a number the app does not have yet (REQ-F-28, REQ-F-97, REQ-F-99) |
| Stretch | Scope done only if the committed scope is complete and tested (Proposal:295) |
| TBD | To Be Determined: missing information |
| UPRM | University of Puerto Rico at Mayagüez |
| User | Person with an account: paid member or athlete |
| VM | Virtual Machine |
| Void | Staff correction for a session created by mistake. The record stays, and the session stops counting in occupancy and analytics |
| Waiver | Liability waiver the User accepts once, when the account is created |
| WCAG | Web Content Accessibility Guidelines |
| WooCommerce | Commerce system on WordPress that UPRM uses to charge for memberships |

## Appendix B: Merged and Removed Requirements

IDs that are no longer rows. Old references resolve here.

| ID | What happened | Where the rule lives now |
|---|---|---|
| REQ-F-04 | Merged: protected actions only from the current device | REQ-F-03 |
| REQ-F-05 | Merged: recovery after a lost or changed phone | REQ-F-03, REQ-F-06 |
| REQ-F-08 | Removed: no inactivity timeout for sign-in sessions | REQ-F-03 |
| REQ-F-12 | Removed: no email verification for paid members | 3.2, REQ-F-11 |
| REQ-F-14 | Merged: athlete registers with student number and confirms the email | REQ-F-15 |
| REQ-F-16 | Removed: same response for any student number; replaced by a clear message | REQ-F-76 |
| REQ-F-24 | Merged: paid member renews with a new Authorization Number | REQ-F-78 |
| REQ-F-27 | Removed: refunds and cancellations do not exist. Changed by E-120: refunds happen in the payment gateway portal, outside the store, and an Administrator revokes them by hand; the sync revokes a `cancelled` or `refunded` order | 2.5; REQ-F-22, REQ-F-87, REQ-F-98 |
| REQ-F-31 | Removed (E-127, 2026-11-04): re-importing a corrected file and undoing an import are gone, because there is no file to load. A changed order updates its record at the next sync, and a cancelled or refunded one is revoked | REQ-F-28, REQ-F-98 |
| REQ-F-32 | Merged (E-127, 2026-11-04): the API sync, once a Stretch item, is now the way the system reads the store | REQ-F-28, REQ-F-97 |
| REQ-F-34 | Merged: location asked only for a new session | REQ-F-37 |
| REQ-F-35 | Merged: reasons a Check In creates no session | REQ-F-33 |
| REQ-F-39 | Merged: new Check In allowed after expiry | REQ-F-38 |
| REQ-F-47 | Merged: Staff-assisted Check In logged as an exception | REQ-NF-39 |
| REQ-F-50 | Removed: no designated roster Staff and no review step | REQ-F-49, REQ-NF-39 |
| REQ-F-53 | Merged: only PIN holders change the PIN. Now removed with REQ-NF-48 | None (E-114) |
| REQ-F-54 | Removed: Administrator manages athlete authorizations | REQ-F-49, REQ-F-87 |
| REQ-F-56 | Merged: maintenance notices | REQ-F-55 (c) |
| REQ-F-57 | Merged: facility information | REQ-F-55 (d) |
| REQ-F-59 | Removed (E-194, 2026-11-27): the machine guide shows no QR code | REQ-F-104 |
| REQ-F-62 | Merged: high- and low-use periods | REQ-F-61 (b) |
| REQ-F-63 | Merged: occupancy over time | REQ-F-61 (c) |
| REQ-F-64 | Merged: average and maximum occupancy | REQ-F-61 (d) |
| REQ-F-65 | Merged: paid members versus athletes | REQ-F-61 (e) |
| REQ-F-77 | Removed (E-117, 2026-11-04): the in-person registration code is gone. Athletes register only with the link sent to the roster email; if it fails they call the office at 265-3866. Replaces E-62 | REQ-F-15 |
| REQ-F-79 | Merged: Authorization Number field when there is no active authorization | REQ-F-23 |
| REQ-F-81 | Merged: athletes have no time limit; occupancy undercounts them. Replaced by E-115: athletes count like everyone else while their session is open | REQ-F-38, REQ-F-40, REQ-F-41 |
| REQ-F-84 | Merged: mark a slot as athletes only | REQ-F-55 (b) |
| REQ-F-85 | Merged: Staff see waiver and emergency contact | REQ-NF-19 |
| REQ-F-86 | Merged: distinct people | REQ-F-61 (f) |
| REQ-F-89 | Removed (E-114, 2026-11-04): the paper recovery code is gone. Every Staff member and Administrator has a personal account, so there is no shared gym account to recover | REQ-F-52, REQ-F-88 |
| REQ-F-96 | Merged (E-144, 2026-11-05): the end-of-term summary is the statistics download with the term chosen | REQ-F-101 |
| REQ-F-102 | Removed (E-220, 2026-12-11): no statistics API for other services in the final delivery. Not enough time, and not needed for the minimum product | REQ-F-61, REQ-F-101 |
| REQ-NF-02 | Merged: uniqueness and one active session enforced in the database | REQ-F-17, REQ-F-36 |
| REQ-NF-08 | Merged: development uses fake data | REQ-NF-07; `context.md` section 3 |
| REQ-NF-17 | Merged: each role has only the access it needs | REQ-F-52 |
| REQ-NF-18 | Moved: server credentials outside the repository (team rule) | `context.md` section 3 |
| REQ-NF-22 | Merged: developer role outside the gym roles | REQ-NF-23 |
| REQ-NF-27 | Merged: no stale data shown as current; the service worker detail moved | REQ-NF-26; `docs/design/design-notes.md` |
| REQ-NF-32 | Moved: reproducible migrations, separate development and production configuration (team rule) | `context.md` section 3 |
| REQ-NF-45 | Moved: changes enter `main` through reviewed pull requests (team rule) | `context.md` section 3 |
| REQ-NF-48 | Removed (E-114, 2026-11-04): there is no PIN. Administrator actions are allowed by role | REQ-F-52, REQ-NF-10 |

## Summary of Open Items

Not discussed in the CTI meeting: the HTTPS certificate and single origin (M-03), disk encryption (M-13), backup retention (M-06), external services (M-11), FERPA (M-15), real data on team PCs (M-17), ports, monitoring and cost.

| Open item | Who answers | Question | Blocks |
|---|---|---|---|
| DKIM for the sender domain: who sets it (SPF published 2026-12-09) | CTI | M-07 | REQ-F-06, F-15, F-75, F-80 |
| VM: approval conditions, early access | CTI | M-04, M-05 | 2.3, 2.4 |
| Users off campus and allowed networks | Gym, then CTI | G-31, M-01 | REQ-NF-16, NF-26, 2.3 |
| Outbound HTTPS from the VM to the store: the team checked it from the VM on 2026-12-11 (a GET without a key answered 401); CTI has not answered. Who issues the WooCommerce key is answered by E-221 | CTI | M-12, G-35 (answered by E-221) | REQ-F-28, F-97 |
| External services approval | CTI | M-11 | REQ-NF-09 |
| Disk encryption and other CTI storage (data on the VM disk: answered) | CTI | M-13 | REQ-NF-20 |
| Backups: method decided, a folder on the server's main disk every two weeks plus the Friday download (E-198), and the restore (E-199). Still open: the written disaster recovery plan; CTI snapshots not discussed | Team, owner, CTI | M-06, E-110 | REQ-NF-06, NF-53 |
| FERPA | UPRM through CTI | M-15 | REQ-NF-47 |
| Real data limits | CTI, team | M-17 | REQ-NF-07 |
| Server administrator access: process answered; whether team members with sudo is acceptable | CTI, owner | M-16 | REQ-NF-23 |
| Letter case of the Authorization Number (resolved: ignore case, E-167) | Team | E-128, E-167 | REQ-F-10 |
| Store address (a setting) | Gym | E-92, E-126 | REQ-F-91 |
| Dashboard: same codebase or separate app | Team | E-65 | REQ-NF-10 |
| Name of the app's UPRM subdomain (the dashboard is a path under it, E-124) | Team, owner | E-124 | REQ-NF-10, 2.3 |
| Who fixes a session mistake found after the session ended | Team | E-80 | REQ-F-48 |
| Staff account password follows REQ-NF-51 (assumed) | Team | E-63 | REQ-NF-51 |
| Photo pending: does the new photo clear the mark by itself, or do Staff approve it (resolved: Staff approve it, E-168) | Team | E-118, E-168 | REQ-F-94 |
| Content and file format of the end-of-term summary (resolved: the statistics download with the term chosen, E-144) | Team | E-141, E-144 | REQ-F-101 |
| How statistics show manual authorizations (resolved: the Administrator picks student or employee, E-148) | Team | E-126, E-148 | REQ-F-61 |
| When the 5 years start and what happens to data after them (resolved: E-131 and E-136; daily totals kept forever, E-133) | Team, UPRM | E-125, E-131 | REQ-NF-05 |
| Store sells only during terms; summer | Gym | G-26 | REQ-F-21, F-22 |
| Athletes-only periods | Gym | G-28 | REQ-F-55, F-82 |
| How the other Administrators are added (resolved: an Administrator invites them by email, E-114); staff session limits (resolved: 2 hours for Staff and 20 minutes for Administrators without activity, deactivation ends sessions at once, E-130) | Team | E-114, E-130 | REQ-F-88 |
| Safety records | Gym | G-21 | REQ-F-60 |
| Privacy notice approval | Gym | G-24 | REQ-NF-25 |
| UPRM confirmation of the 5-year retention rule (the storage estimate is redone, E-111, 2026-11-05) | UPRM | E-111, M-15 | REQ-NF-05 |
| Front desk devices (answered: a desktop computer, E-171) | Gym | G-06 | 2.3 |
| Busiest hour | Gym | G-05 | REQ-NF-15 |
| Availability | Gym | G-07 | REQ-NF-31 |
| Who looks after the system (CTI says it is the owner's question) | Gym | G-01 | REQ-NF-23, NF-31 |
| Location boundary values | Team | None (measure at the gym) | REQ-NF-28 |
| Cookies on iPhone | Team | E-17 | REQ-F-03, F-66 |
| Rubric, deliverables, stack approval | Professor | P-01 to P-03 | 1.3, 2.4 |
| License | Professor, UPRM | P-05 | REQ-NF-46 |
| Stretch inputs | Gym, team | None | REQ-F-67 to F-69 |
| Design details: sign-in waits, lookup limits, link validity, concurrency test number, error texts, Store sync screen layout | Team | Design phase | REQ-F-07, F-15, F-28, F-33, F-71, NF-15 |
