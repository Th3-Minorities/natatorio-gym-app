# Questions for the Team

**What:** open questions the team answers itself, questions for the professor or advisors, and team process items.
**For:** the three team members.
**How to use:** write the answer in the Answer row and fill Answered by and Date. Then update the status of each requirement in Affects in `docs/requirements/SRS.md`.

<nav aria-label="On this page" markdown="1">

**On this page**

[Scope](#scope-and-priorities) · [Accounts](#accounts-and-sign-in) · [Occupancy and Gym ID](#occupancy-and-gym-id) · [Data and security](#data-and-security) · [Testing](#quality-location-and-testing) · [Design reviews](#decisions-from-the-design-readiness-review-2026-10-14) · [CTI](#questions-after-the-cti-meeting) · [Athletic Activities](#decisions-after-the-athletic-activities-meeting-2026-11-04) · [WooCommerce](#woocommerce-import) · [Questions for advisors](#questions-for-the-professor-or-advisors) · [Team process](#team-process-not-requirements)

</nav>

| Section | Total | Answered | Open |
|---|---|---|---|
| Requirement questions | 16 | 16 | 0 |
| Decisions from the design-readiness review | 29 | 29 | 0 |
| Decisions from the design review (2026-10-17 and 2026-10-19) | 40 | 40 | 0 |
| Decisions from the wireframe stage (2026-10-20) | 7 | 7 | 0 |
| Questions after the CTI meeting (E-108 to E-113; E-110 is partly decided) | 6 | 5 | 1 |
| Decisions after the Athletic Activities meeting (2026-11-04) | 38 | 38 | 0 |
| Decisions from the dashboard base (2026-11-06) | 2 | 2 | 0 |
| Decisions from the welcome-screen review (2026-11-08) | 2 | 2 | 0 |
| Decisions from the PR #143 review and the flow tests (2026-11-09) | 4 | 4 | 0 |
| WooCommerce import | 1 | 1 | 0 |
| Questions for the professor or advisors | 5 | 0 | 5 |
| Team process (not requirements) | 6 | 3 | 3 |
| Total | 156 | 147 | 9 |

## Scope and priorities

### E-01: What "complete" means in December (merges E-02)

| Field | Value |
|---|---|
| Question | What does "complete" mean for the December demo? A: MVP only. B: MVP plus the Secondary items that Objectives 4 and 5 test (roster, permissions, schedules, closures, analytics). C: all 5 objectives, without Stretch. |
| Affects | REQ-F-49 to REQ-F-65 Roster, permissions, information and analytics |
| Feature | 1.3 Project Scope, 2.5 Assumptions and Dependencies |
| Why we ask | The scope table lists these items as Secondary, but Objectives 4 and 5 give them acceptance tests. Until this is decided, the final priority of every requirement stays TBD. Confirm with the professor (P-01). |
| Answer | C: all 5 objectives, without Stretch. Roster, permissions, schedules, closures and analytics are committed for December. This also resolves the conflict between the scope table and Objectives 4 and 5. See SRS 1.3 and 2.5. |
| Answered by | Team |
| Date | 2026-10-13 |

### E-03: Final priority of each requirement (merges E-04, E-19)

| Field | Value |
|---|---|
| Question | Approve the final priority (High, Medium, Low) of every requirement. Settle these two first. 1: Does the roster tool move up to the MVP? 2: Do the Install button and the iPhone help text go into the MVP? |
| Affects | All requirements; REQ-F-49 Only PIN holders change the roster; REQ-F-66 Install button and iPhone help |
| Feature | 1.2 Document Conventions, 3.9 Athlete Roster, 3.14 PWA Installation |
| Why we ask | Every row has final priority TBD. Without the roster tool athletes cannot register, yet the proposal lists it as Secondary. |
| Answer | Final priority follows the rule MVP = High, Secondary = Medium, Stretch = Low; rows with no proposal priority are High if an MVP flow needs them, otherwise Medium. 1: yes, the roster tool moves up to the MVP. 2: yes, the Install button and the iPhone help text are in the MVP. |
| Answered by | Team |
| Date | 2026-10-13 |

### E-07: Supabase out of the plan

| Field | Value |
|---|---|
| Question | Do we confirm that Supabase is out of the plan? A: confirm now. B: wait for CTI's answers on containers (cti.md, M-02) and the VM (cti.md, M-04). |
| Affects | None directly. Closes the open item in 2.4 |
| Feature | 2.4 Design and Implementation Constraints |
| Why we ask | The recorded decision is that Supabase comes back only if CTI gives no VM or no containers. The SRS still lists the confirmation as open. |
| Answer | Yes. Supabase and Vercel are out of the plan. Use CTI services only. |
| Answered by | Team |
| Date | 2026-10-13 |

## Accounts and sign in

### E-09: Verify the paid member email

| Field | Value |
|---|---|
| Question | Do we check the paid member's email before creating the account? A: no, we trust the payment email. B: yes, with the same email link the athlete gets. |
| Affects | REQ-F-12 Verify paid member email (now Removed); REQ-F-11 Account email is the payment email |
| Feature | 3.2 Paid Member Registration |
| Why we ask | An earlier decision said "it is verified" but gave no flow. B needs outgoing mail (cti.md, M-07). If the gym lets members change the email (gym.md, G-02), B is required. |
| Answer | A: no email verification. The account email is always the payment email from the WooCommerce record, and the member does not type it. The Authorization Number arrives by email to the payer, which serves as the check. The system shows the payment email masked (for example `c***@upr.edu`). REQ-F-12 is Removed and REQ-F-11 is Clear. |
| Answered by | Team |
| Date | 2026-10-13 |

### E-10: Same response for any student number

| Field | Value |
|---|---|
| Question | Do we confirm that registration shows the same response whether or not the student number is in the roster? |
| Affects | REQ-F-16 Same response for any student number (now Removed); REQ-F-76 Message for athletes not in the roster |
| Feature | 3.3 Athlete Registration |
| Why we ask | The student number is not secret, so a different response would show who is an athlete. The cost is that a user who mistypes the number gets no clear error. |
| Answer | No. An athlete not in the roster gets a clear message: they do not appear as a registered athlete and must go to the Department of Athletic Activities to be registered or to check for an error, plus a contact number. REQ-F-16 is Removed and replaced by REQ-F-76. |
| Answered by | Team |
| Date | 2026-10-13 |

### E-30: Is the Authorization Number unique?

| Field | Value |
|---|---|
| Question | Is the Authorization Number unique across orders? It may be a card approval code, which can repeat. Check it with a real Export Orders file. |
| Affects | REQ-F-10 Validate Authorization Number against imports; REQ-F-17 One account per roster record or number |
| Feature | 3.2 Paid Member Registration, 4.1 Data Dictionary |
| Why we ask | Registration uses only the Authorization Number, which has 6 digits in the sample receipt. If two orders can share a number, the lookup can match the wrong order. Also asked in gym.md, G-19. |
| Answer | Answered by a read of all 84 store orders on 2026-11-04: the number is the gateway field PGPAY_AUTHNUM, 6 characters that can include letters, and no value repeats. It is unique across all orders (E-128). |
| Answered by | Team |
| Date | 2026-11-05 |

### E-11: Password reset by email

| Field | Value |
|---|---|
| Question | Do users reset a forgotten password on their own with an email link? A: yes. B: no, staff help at the front desk. |
| Affects | REQ-F-06 Password reset by email link; REQ-F-03 Account recovery after a lost phone (was REQ-F-05) |
| Feature | 3.1 Accounts and Sign In |
| Why we ask | A needs outgoing mail (cti.md, M-07). With B, every forgotten password goes through staff (gym.md, G-04). |
| Answer | A: yes, reset by email link (REQ-F-06). It depends on CTI outgoing mail (cti.md, M-07). There is no staff process for a lost phone: the user signs in on the new phone, and the old session ends. |
| Answered by | Team |
| Date | 2026-10-13 |

### E-12: Attempt limit and inactivity timeout

| Field | Value |
|---|---|
| Question | Do we limit failed sign-in attempts and end sessions after inactivity? If yes: how many attempts, how long to wait, and after how much inactivity? |
| Affects | REQ-F-07 Limit failed sign-in attempts; REQ-F-08 End session after inactivity (now Removed) |
| Feature | 3.1 Accounts and Sign In, 6.3 Security |
| Why we ask | Both requirements are new and not approved. A short timeout can sign a user out between Check In and showing the Gym ID at the desk. |
| Answer | Attempt limit: yes. 10 failed attempts, then a wait that grows with each lockout, counted per account and per IP address. Exact waits are set in design. Inactivity timeout: no. The session lasts until the user signs out or signs in on another device. REQ-F-08 is Removed. |
| Answered by | Team |
| Date | 2026-10-13 |

### E-13: One device rule for Staff and Administrator

| Field | Value |
|---|---|
| Question | Does the one-device rule also apply to Staff and the Administrator? A: yes. B: no, only to Users. |
| Affects | REQ-F-03 One sign-in session per account |
| Feature | 3.1 Accounts and Sign In |
| Why we ask | Staff may share a front desk computer or move between a phone and a computer (gym.md, G-06). With A, signing in on one device signs them out of the other. |
| Answer | B: only Users (paid members and athletes). The gym uses one shared gym account, and the rule does not apply to it. |
| Answered by | Team |
| Date | 2026-10-13 |

## Occupancy and Gym ID

### E-05: Polling interval and the Objective 3 test

| Field | Value |
|---|---|
| Question | Do we confirm that screens ask the server for occupancy every 20 to 30 seconds, and rewrite the Objective 3 test to compare values after each screen updates? |
| Affects | REQ-F-42 Same occupancy on every screen; REQ-F-43 Screens update every 20 to 30 seconds |
| Feature | 3.7 Gym ID and Occupancy |
| Why we ask | The proposal asked for optional real time, and SSE did not work through the tunnel. With polling, two screens can differ for up to one interval, so the current test would fail. |
| Answer | Yes. Screens poll every 20 to 30 seconds first. Live updates (SSE or WebSockets) are a later improvement if CTI allows them and time remains. The Objective 3 test compares values after each screen updates; with live updates the original test applies. SSE did not work through the development tunnel and was not tested on the CTI VM. |
| Answered by | Team |
| Date | 2026-10-13 |

### E-06: Gym ID live indicators

| Field | Value |
|---|---|
| Question | What do the Gym ID "live indicators" show without real time? A: minutes left in the session, refreshed on each update. B: a moving element, such as a clock, so staff can tell a live screen from a screenshot. C: both. |
| Affects | REQ-F-40 Gym ID shows session indicators |
| Feature | 3.7 Gym ID and Occupancy |
| Why we ask | The proposal names live indicators but does not define them. Confirm the choice with the gym. |
| Answer | C: both. The minutes left in the session and a moving element such as a clock. |
| Answered by | Team |
| Date | 2026-10-13 |

## Data and security

### E-20: Photo types and size

| Field | Value |
|---|---|
| Question | Which photo file types and what maximum size do we accept? For example JPEG, PNG and HEIC (the iPhone default), up to a set number of MB. |
| Affects | REQ-NF-24 Photo types, size and metadata |
| Feature | 6.3 Security, 4.1 Data Dictionary |
| Why we ask | REQ-NF-24 needs the list and the limit. Rejecting HEIC makes iPhone users convert photos first. |
| Answer | JPEG, PNG and HEIC, up to 10 MB. The server converts the photo to JPEG and strips location metadata. |
| Answered by | Team |
| Date | 2026-10-13 |

Also asked in cti.md: M-17 (limits for real WooCommerce data on team computers; absorbs E-15).

## Quality, location and testing

### E-16: Keep the classroom location out of production

| Field | Value |
|---|---|
| Question | How do we make sure the classroom demo location boundary cannot reach production? For example: production refuses to start with a boundary outside the gym, or the boundary is set only on the server. |
| Affects | REQ-NF-29 Boundary configurable per environment |
| Feature | 6.4 Other Quality Attributes |
| Why we ask | The demo runs in a classroom, not at the gym. If that boundary reaches production, users could do Check In from the classroom. |
| Answer | Production refuses to start if the configured boundary is outside a range around the gym coordinates. The range is 50 meters. The coordinates are measured at the gym (REQ-NF-28). |
| Answered by | Team |
| Date | 2026-10-13 |

### E-17: Who tests on which phone (merges E-18)

| Field | Value |
|---|---|
| Question | Who tests on real phones, and with which ones? 1: location accuracy at the gym, on iPhone with Safari and Android with Chrome. 2: login cookies inside the installed PWA on iPhone. Which member has an iPhone? |
| Affects | REQ-NF-28 Location boundary set with tests; REQ-F-03 One sign-in session per account; REQ-F-66 Install button and iPhone help; REQ-NF-43 Location and PWA tested on phones |
| Feature | 6.4 Other Quality Attributes, 3.14 PWA Installation, 8.2 Testing |
| Why we ask | Tests so far used only a Samsung phone at home. Cookie behavior inside the installed PWA on iPhone is not verified. Gym access for the tests is asked in gym.md, G-08. |
| Answer | Closed: not a requirement. All three members can test on iPhone, Android, Mac and other computers, and the team can test inside and around the gym whenever it wants. The cookie test inside the installed PWA on iPhone is still to be done. |
| Answered by | Team |
| Date | 2026-10-13 |

### E-21: PWA performance target

| Field | Value |
|---|---|
| Question | Which performance measure and value must the PWA meet on phones? For example: time until the Check In button can be used, measured on a mid-range phone on mobile data. |
| Affects | REQ-NF-16 PWA performance target on phones |
| Feature | 6.2 Performance |
| Why we ask | The proposal names performance but gives no number, so REQ-NF-16 cannot be tested. |
| Answer | The Check In button is usable in under 3 seconds on mobile data on a mid-range phone. |
| Answered by | Team |
| Date | 2026-10-13 |

### E-22: Date and time format

| Field | Value |
|---|---|
| Question | Which date and time format does each language use? A: Spanish `13/10/2026 3:05 p. m.` and English `10/13/2026 3:05 PM`. B: one format for both, such as `2026-10-13 15:05`. |
| Affects | REQ-NF-38 Date and time format per language |
| Feature | 7 Internationalization and Localization Requirements |
| Why we ask | `10/11` means a different day in each language. REQ-NF-38 needs one written rule. |
| Answer | B, with 12-hour time: ISO date plus 12-hour time with AM/PM, the same in Spanish and English. Example: `2026-10-13 3:05 PM`. |
| Answered by | Team |
| Date | 2026-10-13 |

## Decisions from the design-readiness review (2026-10-14)

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-31 | PIN scope | An entered PIN is active only in the browser or device where it was typed, not for the whole gym account. SRS REQ-NF-48, 3.10. Replaced by E-114. | Team | 2026-10-14 |
| E-32 | PIN inactivity | Only a tap or key press by a person counts as activity. Automatic polling does not. SRS REQ-NF-48. Replaced by E-114. | Team | 2026-10-14 |
| E-33 | Gym ID lookup | Staff verify a Gym ID by searching the person by name in the active sessions list and comparing the photo. The Gym ID has no code or QR. SRS REQ-F-45. | Team | 2026-10-14 |
| E-34 | Order to term | An order belongs to the term that contains its payment date. Assumed: the store only sells memberships while a term runs; no summer membership unless a summer term is configured (gym.md, G-26). Orders dated outside every term are rejected and listed in the import result. SRS REQ-F-22, REQ-F-29. | Team | 2026-10-14 |
| E-35 | Manual authorization | PIN holders can grant an authorization by hand to an existing account, until the end of a chosen term, and revoke one, for order errors. Proposed: a reason is required, and the action is logged with time, IP and reason. SRS REQ-F-87. The PIN holders part was replaced by E-114. | Team | 2026-10-14 |
| E-36 | Check In while closed | Check In is rejected, with a notice, when the gym is closed by its published schedule or a published closure. SRS REQ-F-33 (old REQ-F-35 merged into it), REQ-F-55. | Team | 2026-10-14 |
| E-37 | Waiver | Accepted once, when the account is created, and valid while the account exists. Not repeated each term or when the text changes. Without it the account is not created. Proposed: the User can edit the emergency contact at any time; Staff see the current value. SRS REQ-F-60. | Team | 2026-10-14 |
| E-38 | Athlete photo per term | The first time an athlete signs in during a new term, the app asks for the new photo before Check In is allowed. SRS REQ-F-25, REQ-F-26. | Team | 2026-10-14 |
| E-39 | After 60 minutes | Paid member: the Gym ID shows "expired" with text and icon; nobody has to leave. Athlete: the Gym ID does not expire while the term authorization is active; Staff verify against the roster. Occupancy undercounts athletes who stay longer. SRS REQ-F-38, REQ-F-40, REQ-F-41 (old REQ-F-81 merged into these). Replaced by E-115. | Team | 2026-10-14 |
| E-40 | Gym account creation | The team creates the gym account, its password and the first PIN once with a server install command and gives them to the Administrator. The Administrator then changes both from the app using the current PIN. Changing the password withdraws access when an employee leaves. SRS REQ-F-88, REQ-NF-48. Replaced by E-114. | Team | 2026-10-14 |
| E-41 | Athlete registration flows | Only the email-link flow (REQ-F-15) is built. The in-person flow (REQ-F-77) is built only if CTI confirms there is no outgoing mail. | Team | 2026-10-14 |
| E-42 | Demo environment | The December demo runs in a separate environment with the classroom boundary. Production never carries it. The 50 meter rule stays. SRS REQ-NF-29. | Team | 2026-10-14 |
| E-43 | Registration photo failure | The account and the claim are saved together in one operation only after the photo is saved. If the photo fails nothing is claimed. The Authorization Number is checked and the masked email shown as soon as it is typed. SRS REQ-F-13. | Team | 2026-10-14 |
| E-44 | Athlete removed mid-term | The Gym ID stops being valid at once; the athlete counts in occupancy until the current session ends; no new Check In. SRS REQ-F-49, REQ-F-22. | Team | 2026-10-14 |
| E-45 | Import undo | Any import can be undone at any time. Undo deletes its membership records and dependent authorizations. Accounts and photos stay; people claim again with the corrected file (Proposed). Logged. SRS REQ-F-31. The photos part was replaced by E-57. Replaced by E-127. | Team | 2026-10-14 |
| E-46 | Audit log and deleted users | Entries that mention a deleted user stay intact until the end of their term, then follow the normal retention rule. The distinct people count (REQ-F-61 (f), was REQ-F-86) does not change. SRS REQ-F-09, REQ-NF-05, REQ-NF-39. | Team | 2026-10-14 |
| E-47 | Terminology | Use "term" instead of "semester" except in quotes from the proposal. "Sign-in session" is the login session; "facility session" or "session" is the 60-minute gym session. SRS 1.2. Changed by E-115. | Team | 2026-10-14 |
| E-48 | Term overlap | Terms never overlap: when the Administrator saves a term, dates that overlap another term are rejected. Gaps between terms are fine. SRS REQ-F-21. | Team | 2026-10-14 |
| E-49 | Assisted Check In in athletes-only periods | Staff-assisted Check In follows the athletes-only rule: it is rejected for a paid member during an athletes-only period. SRS REQ-F-46, REQ-F-82. | Team | 2026-10-14 |
| E-50 | User with no active authorization | Sees the status ("expired" or "not on the roster"), the Authorization Number field, the contact number, schedules, notices, facility information and analytics. Cannot do Check In. SRS REQ-F-23. | Team | 2026-10-14 |
| E-51 | PIN warning | The warning after 10 minutes has a "Keep going" button that resets the full 15 minutes. It takes keyboard focus and is read by screen readers (WCAG 2.2.1). SRS REQ-NF-48. Replaced by E-114. | Team | 2026-10-14 |
| E-52 | Release of a wrong claim | When the Administrator releases an Authorization Number claimed by mistake, if that claim created the account, the account is deleted with its photo; if the number was added to an existing account (for example a renewal), only that authorization is removed and the account stays. The number is free again. SRS REQ-F-74. | Team | 2026-10-14 |
| E-53 | Global lookup limit | The per-IP limit stays. The global limit on failed Authorization Number lookups never blocks registrations: it only slows each lookup and leaves an alert entry in the audit log for the Administrator. SRS REQ-F-71, REQ-NF-39. | Team | 2026-10-14 |
| E-54 | Assisted Check In without a phone | For a paid member, Staff search the person by name and compare the stored photo with the person. No receipt or payment confirmation is needed. Athletes still give the student number. SRS REQ-F-46. Changes the answer of gym.md, G-16. | Team | 2026-10-14 |
| E-56 | PIN state | The PIN state and the last person activity live in the session data of that browser, not in table columns. The gym account has a PIN version number; unlocking stores it in the session, and every Administrator request compares both. Changing the PIN raises the version, which closes the PIN in every browser. SRS REQ-NF-48. | Team | 2026-10-14 |
| E-57 | Photos on import undo | Undo deletes the authorizations from that import together with their term photos. Accounts stay; people upload a new photo when they claim again. Releasing a number added to an existing account also deletes that authorization's photo. Replaces the "photos stay" part of E-45. SRS REQ-F-31, REQ-F-74. | Team | 2026-10-14 |
| E-58 | "I am an athlete" | The roster record is linked only after the User opens a link sent to the institutional email in that record, as in athlete registration. The student number alone is not enough because it is not secret. Needs outgoing mail (cti.md, M-07). SRS REQ-F-80. | Team | 2026-10-14 |
| E-59 | Staff see the roster | Staff (no PIN) see the current-term athlete roster, read only, and search it by name or student number. Changing the roster stays with Administrators. Used to verify athletes and for Staff-assisted Check In. The gym must confirm (gym.md, G-09). SRS role table, REQ-F-45, REQ-F-49. | Team | 2026-10-14 |
| E-60 | Gym account recovery | The install command also creates a one-time recovery code, shown once, that the administration keeps on paper. With it, a person sets a new gym password and PIN from the gym sign-in screen; the code is used up and a new one is shown once. Attempts are limited and each use is logged. If the paper is lost, only the server command remains. SRS REQ-F-88, REQ-F-89, REQ-NF-39. | Team | 2026-10-14 |

## Decisions from the design review (2026-10-17 and 2026-10-19)

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-61 | Outgoing mail | From now on the team assumes the app has outgoing mail. CTI mail comes first. If CTI cannot give it, the app uses an external provider, as the proposal allows for a prototype; that sends account emails outside the CTI VM and needs approval (cti.md, M-11). The email-link flows are built. Changes E-41: the in-person flow no longer depends on missing mail (see E-62). SRS 2.1, 2.4, 2.5, 5.3, REQ-F-06, REQ-F-15, REQ-F-75, REQ-F-80. CTI meeting (2026-10-22): CTI described a relay through its mail gateway once it authorizes the VM (cti.md, M-07). The external provider branch applies only if CTI does not authorize it. | Team | 2026-10-17 |
| E-62 | In-person athlete registration | Staff (no PIN) give a one-time code valid for 15 minutes. The athlete fills in the password, photo and waiver on their own phone; Staff do not enter data for the person. The tool stays even with mail. SRS REQ-F-77, role table. | Team | 2026-10-17 |
| E-63 | Password rules and reset | At least 10 characters, at least 64 allowed, no composition rules, and a check against compromised passwords with an external service (Laravel `uncompromised`, haveibeenpwned.com). NIST SP 800-63B-4 asks 15 for single-factor passwords; The team chose 10 for phone use, a recorded deviation. A local list was rejected as more work. The gym account is assumed to follow the same rule. Passwords stay on Laravel's built-in handling. The reset request gives the same answer whether or not the email has an account. SRS REQ-NF-51 (new), REQ-F-06. | Team | 2026-10-17 |
| E-64 | Language | One language per account, not per device. The User picks it when creating the account and changes it in the profile preferences. The gym account has one language for every computer. No language button in the top bar. Still open: the language before sign in, and where the gym account changes it and whether that needs the PIN. SRS REQ-NF-33. | Team | 2026-10-17 |
| E-65 | Gym dashboard | Staff and the Administrator work on a dashboard on its own address, not in the User app. The gym sign-in page lives there, with no link from the User sign-in page. Staff land on the dashboard. Administrator items show to Staff grayed out with a padlock; tapping one asks for the PIN and unlocks it on the same screen. To confirm: the dashboard is a route of the same codebase, and whether a Lock button returns to Staff mode. SRS REQ-NF-10. The PIN part was replaced by E-114. | Team | 2026-10-17 |
| E-66 | Public schedules and notices; contact number | Schedules and notices were public, also before sign in. That access rule is superseded by E-183 (2026-11-08). Occupancy and analytics stay behind sign in. The notice editor warns against sensitive data. The Administrator edits the gym contact number in the facility information editor. SRS role table, REQ-F-55. | Team | 2026-10-17 |
| E-67 | User with no active authorization | A banner on top and Check In grayed out. Expired: the banner asks to renew and shows the Authorization Number field and "I am an athlete". Any other cause (revoked, import undone, number released, no current term): "no active authorization" and the contact number. Final texts go in the wireframes. Changes E-50. SRS REQ-F-23. | Team | 2026-10-17 |
| E-68 | One authorization per term | A User holds at most one active authorization per term. "I am an athlete" shows only to a User with no active authorization, and a manual grant to an account that already has an active one for that term is rejected. A revoked authorization does not count (E-94). SRS REQ-F-19, REQ-F-80, REQ-F-87. | Team | 2026-10-17 |
| E-69 | Photo at registration and in a new term | The photo is taken at that moment or uploaded, and the screen says it cannot be changed. The athlete sets password, photo and waiver on the link page, saved together; with "I am an athlete" the photo is saved on the link page, so there is never an authorization without a photo. A new term starts at the first app open: the roster is looked up by the student number of the last claim, the account and history stay, and the new photo is asked before Check In. A User with a manual authorization gives the photo the same way. Changes E-38. SRS REQ-F-13, REQ-F-15, REQ-F-26, REQ-F-80, REQ-F-87. | Team | 2026-10-17 |
| E-70 | Number for an existing account | Not signed in and the email already has an account: show the email masked and "sign in to add it"; nothing is claimed; same for athletes. Signed in: the number is accepted for that account even if the payment email is different, because having the number is the proof. A real owner who finds the number claimed contacts the gym and the Administrator releases it. SRS REQ-F-78, REQ-F-75. | Team | 2026-10-17 |
| E-71 | Authorization Number per term | Answers part of E-30. The number is unique per term and the same number can appear in another term. Lookups use only the current term's orders. A number from an ended term gets the same message as an invalid or claimed one. Two current-term orders with one number: the lookup is denied with the contact number, and the import rejects the second order. Still open in E-55: the sample file review. SRS REQ-F-10, REQ-F-28, REQ-F-72, 4.1. | Team | 2026-10-19 |
| E-72 | Email mask | First and last letter before the @, for example `m***z@upr.edu`, also for the institutional email. SRS REQ-F-70. | Team | 2026-10-17 |
| E-73 | Athlete link limit | Per student number: 1 link every 5 minutes and 5 per day. SRS REQ-F-15, REQ-F-80. | Team | 2026-10-17 |
| E-74 | Check In rejection causes | The backend returns a fixed code per cause, and the app writes the text in the account's language. Two new causes: location unavailable and new term photo needed. SRS REQ-F-33. | Team | 2026-10-17 |
| E-75 | Gym ID | A tag with text and icon ("Athlete" or "Member") plus a different color for each; the team picks the colors. The clock shows the time with seconds as text, changes at most once per second and never flashes. Athletes never see minutes left; they see "Authorized athlete" and the term. Changes the minutes part of E-06 for athletes. Timing, term display and the post-visit screen are updated by E-163. SRS REQ-F-40. | Team | 2026-10-17 |
| E-76 | Athletes-only period | Every User sees the notice, athletes and paid members. The whole User app changes color during the period; the dashboard does not. Without a connection the app shows its normal colors. The team chooses theme colors that do not clash with the Gym ID tag colors. SRS REQ-F-83, REQ-F-90 (new). Changed by E-229. | Team | 2026-10-17 |
| E-77 | No connection | A banner on top. Loaded content stays, each section with "updated at". Occupancy shows no number. The Gym ID says "not valid now" and the clock stops. SRS REQ-NF-26. | Team | 2026-10-17 |
| E-78 | Recovery code | 12 characters in 3 groups of 4, letters and numbers without look-alike characters, accepted with or without hyphens and in any case. After a use, the person retypes the new code to continue, then signs in again. A "Generate new code" action, for the Administrator with the PIN, voids the old code, shows the new one once and logs only that the code changed. SRS REQ-F-89, REQ-NF-39, role table. | Team | 2026-10-17 |
| E-79 | Emergency contact | The User sees and edits it any time; Staff see the current value. Makes the Proposed part of E-37 final. SRS REQ-F-60. | Team | 2026-10-17 |
| E-80 | Void | Staff end or void only active sessions; past statistics do not change. For later: who fixes a mistake found the next day. SRS REQ-F-48. | Team | 2026-10-17 |
| E-81 | Student number | Shown in full to Staff and the Administrator on every screen they use. Only emails are masked. SRS REQ-NF-19. Changed on 2026-12-11 by E-219: Staff see the email in full in a person search. | Team | 2026-10-17 |
| E-82 | Manual authorizations in statistics | Their own group, next to paid members and athletes. SRS REQ-F-61 (e). Replaced by E-148. | Team | 2026-10-17 |
| E-83 | PIN format | 4 digits on a numeric keypad. The team knows the tradeoff: 10,000 combinations; attempt limits protect the screen, but a stored hash of a 4-digit PIN falls at once if the database leaks. SRS REQ-NF-48. | Team | 2026-10-19 |
| E-84 | Import result and undo | The result (counts plus accepted and rejected orders) is saved with the import and can be opened again later, so rejected names and emails are stored; their retention is pending (REQ-NF-05). Undo is always allowed, also after Check Ins; active sessions count until they end; the confirmation shows counts without blocking. Undo deletes what that import created and does not revert its changes to older records. SRS REQ-F-28, REQ-F-31, REQ-NF-05, 4.2. Replaced by E-127. | Team | 2026-10-19 |
| E-85 | No current term | A notice on every Administrator screen, and the reason in each error. SRS 3.4. | Team | 2026-10-19 |
| E-86 | Reason for a manual grant or revoke | Required, free text of at least 10 characters, written to the audit log. Makes the Proposed part of E-35 final. SRS REQ-F-87. | Team | 2026-10-19 |
| E-87 | Release of a claimed number | Only that authorization and its term photo are deleted, also when the claim created the account and the account has other authorizations. The account and its history stay. Not asked yet: an account whose only authorization is released. Changes E-52. SRS REQ-F-74. | Team | 2026-10-19 |
| E-88 | Editing a term | Allowed even when orders or athletes fall outside the new dates. Records keep their term; the authorizations of the term end on the new end date. Not asked: whether a term can be deleted. SRS REQ-F-22. | Team | 2026-10-19 |
| E-89 | Deletion asked through the Administrator | The person confirms in person at the gym with identification. SRS REQ-F-09. | Team | 2026-10-19 |
| E-90 | Regular schedules | One table: each slot repeats weekly or has a date. The regular schedule is written once, and exceptions are separate rows. SRS REQ-F-55. | Team | 2026-10-19 |
| E-91 | Sign-in data and attempt counters | Sign-in sessions do not keep the IP address or browser. Attempt counters keyed by IP address and email are temporary and are discarded when the wait ends. SRS REQ-NF-21. | Team | 2026-10-19 |
| E-92 | Registration needs a payment or the roster | The welcome and registration screens say up front that registering needs a paid membership or a place on the roster, with the contact number, and offer a way to the WooCommerce store. Athletes do not buy, so the store is for paid members. Open: the store address, and a button or an automatic redirect. SRS REQ-F-91 (new). Placement on Welcome is superseded by E-184; purchase and help are on the unified number-entry step. | Team | 2026-10-17 |
| E-93 | Data model rules for the migration | Where the data model and the admin flows differ, the data model rules. PIN attempt counters live in the `cache` table. The audit log has no `pin_active` field. Imports have no uploaded-by field, because the audit log already records each import with the account and time. Removing an athlete from the roster revokes the authorization with the reason "removed from roster" instead of deleting it, so REQ-F-49 holds. SRS REQ-F-49, REQ-NF-39. | Team | 2026-10-19 |
| E-94 | Revoked authorization and one per term | Only active authorizations count. A revoked one does not block a new grant or claim in the same term, as in the data model unique index. Changes E-68. SRS REQ-F-19, REQ-F-87. | Team | 2026-10-19 |
| E-95 | Athlete removed from the roster by mistake | A "Reinstate" action on the athlete roster screen (A-05) makes the revoked authorization active again and writes an audit log entry. The action needs a reason, free text of at least 10 characters, as in E-86. It is refused with a message when the person already has an active authorization in that term, because the database allows one active authorization per term. SRS REQ-F-49, REQ-NF-39. Changed by E-233 for a pasted list. | Team | 2026-10-19 |
| E-96 | Store option on athlete registration | The athlete registration screen has no store option, because athletes do not buy. A paid member who opens it by mistake goes back to the welcome screen, which has the option. The welcome screen and the paid member registration screen offer the store; showing it only while a term runs stays Proposed (G-26). Changes E-92. SRS REQ-F-91. Placement on Welcome is superseded by E-184; purchase and help are on the unified number-entry step. | Team | 2026-10-19 |
| E-97 | Authorization Number field with no active authorization | The field shows under both banners. A person whose authorization went away with an import undo or a release can claim the number again. A number that cannot be claimed gets the same message with the contact number. Changes E-67. SRS REQ-F-23. | Team | 2026-10-19 |
| E-98 | Compromised-password check | The check is an external call that sends no student data: only the first 5 characters of a hash of the password, with no name, email, photo or full password. The SRS describes it, and the team does not submit it for approval (cti.md, M-11). SRS 2.4, REQ-NF-51. | Team | 2026-10-19 |
| E-99 | Staff active sessions list | For an athlete the list shows "athlete" and the Check In time, with no minutes left. Paid members keep the minutes left. Extends E-75 to Staff screens. SRS REQ-F-44. | Team | 2026-10-19 |
| E-100 | "I am an athlete" under both banners | A User with no active authorization sees "I am an athlete" under both banners, expired or any other cause, as in E-68. Changes E-67. SRS REQ-F-23, REQ-F-80. | Team | 2026-10-19 |

## Decisions from the wireframe stage (2026-10-20)

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-101 | Lock button | While the PIN is open, the dashboard shows an "Administrator mode" bar with a Lock button. One tap returns to Staff mode. The PIN still closes after inactivity, with the warning at 10 minutes. Answers the Lock part of E-65. SRS REQ-NF-10, REQ-NF-48. | Team | 2026-10-20 |
| E-102 | Administration menu screen | Removed. After the PIN, the Administrator stays on the dashboard with the menu unlocked and the "Administrator mode" bar. The other screen IDs keep their numbers, and the removed screen is marked "removed" so references in issues and docs stay valid. SRS REQ-NF-10. | Team | 2026-10-20 |
| E-103 | Language before an account exists | The welcome and User sign-in screens are always in Spanish until the person picks a language when creating the account. A User whose account is in English sees these two screens in Spanish while signed out; the account language applies after sign in. Answers part of E-64. SRS REQ-NF-33. Replaced by E-159 (2026-11-07): a language switch on the welcome screen. | Team | 2026-10-20 |
| E-104 | Gym account language | Changed on the dashboard without the PIN. The control can be a dashboard setting, a button in the dashboard top bar, or both; the wireframe picks the place. The E-64 rule of no language button in the top bar covers the User app only. Answers the rest of E-64. SRS REQ-NF-33. | Team | 2026-10-20 |
| E-105 | "My visits" | The User sees a list of their own past Check Ins on a new "My visits" screen, opened from the account screen. Proposed: each row shows the date and time; changed by E-204 (2026-12-08). The list never shows location (REQ-NF-03). How far back: all history (E-126); retention is 5 years (E-125). The team chose this over the recommendation to leave it for later. SRS REQ-F-92 (new). | Team | 2026-10-20 |
| E-106 | Release of an account's only authorization | The account always stays, with no authorization. Only the authorization and its term photo go. The person signs in, sees the no-authorization banner and can claim the correct number. The team chose this over the recommendation to delete the account when it never had a Check In. Answers the open case of E-87. SRS REQ-F-74. | Team | 2026-10-20 |
| E-107 | Deleting a term | Terms are never deleted. The Administrator fixes a term created by mistake by editing its dates. The term screen has no delete button. Answers the open case of E-88. SRS REQ-F-21. | Team | 2026-10-20 |

## Questions after the CTI meeting

### E-108: CTI's audit log requests

| Field | Value |
|---|---|
| Question | CTI asks every student project for an audit log with these rules. Do we adopt them? (a) No screen, route or command edits or deletes an entry, not even for the Administrator; entries leave only by the retention rule (REQ-NF-05). (b) The Administrator searches the log by account and by date range (by person only if per-person sign-in is adopted, gym.md G-09) and exports the result to CSV or Excel. (c) The gym account's sign in and sign out are logged. User sign-ins stay out, because E-91 and REQ-NF-21 keep no IP per sign-in. |
| Affects | REQ-NF-39; new REQ-F-93 (Proposed) |
| Feature | 8.1 Audit |
| Why we ask | CTI said it always asks every project for such a log. CTI did not say whether it is a condition for the VM. Source: [CTI meeting](https://github.com/Th3-Minorities/natatorio-gym-app/discussions/59). |
| Status | Decided |
| Answer | Yes to all three: (a) no screen, route or command edits or deletes an entry, not even an Administrator; entries leave only by the retention rule (E-131); (b) the Administrator searches by staff account and date range and exports to CSV or Excel (REQ-F-93); (c) staff account sign in and sign out are logged. User sign-ins stay out. Changed on 2026-12-12 by E-222: failed User sign-ins and lockouts are logged. |
| Answered by | Team |
| Date | 2026-11-05 |

### E-109: Backup method

| Field | Value |
|---|---|
| Question | Which backup method do we propose to the owner? A: a second disk on the VM (agreed with whoever creates the VM, so probably in the VM request; it is not outside the VM as REQ-NF-06 asks). B: an Administrator button that downloads one file with the database and the photos (CTI's minimum, daily in the afternoon or on Fridays; the file holds all personal data and photos on a gym computer). C: a scheduled copy to a second server (needs a second server request and a stored remote password). Also: how often, who does it, the acceptable data loss, and how long copies are kept. Decide before the VM request is filed if A is chosen. |
| Affects | REQ-NF-06 |
| Feature | 4.3 |
| Why we ask | CTI said where backups go is the team's decision and that the team must agree the backup and restore procedure with the owner. Source: [CTI meeting](https://github.com/Th3-Minorities/natatorio-gym-app/discussions/59). |
| Status | Decided (E-122) |
| Answer | A: a second virtual disk on the same VM, asked for in the VM request. One copy every two weeks, the 2 most recent kept, plus a Download button and a restore from the panel (E-122). Replaced by E-198 (2026-11-27). |
| Answered by | Team |
| Date | 2026-11-04 |

### E-110: Hand-over package

| Field | Value |
|---|---|
| Question | CTI asks the student groups it works with for an installer script (from a plain Linux machine to a running app with the first account created) and a written disaster recovery plan (what is backed up, how often, how to restore after a corrupted database, a hacked server or a hardware failure). Do we deliver both? Is restore an action inside the app or a step on the server? Do we remove the team's sudo and VPN access at delivery? |
| Affects | REQ-F-88, REQ-NF-06, REQ-NF-23, REQ-NF-31; new REQ-NF-52 and REQ-NF-53 (Proposed) |
| Feature | 2.5, 4.3, 6.3 |
| Why we ask | CTI said it normally asks its groups for both. CTI did not say whether they are conditions for the VM. User and administrator manuals are asked of the director (gym.md, G-36). Source: [CTI meeting](https://github.com/Th3-Minorities/natatorio-gym-app/discussions/59). |
| Status | Partly decided (E-123). Changed by E-213. |
| Answer | Yes to the installer: one sudo command that installs everything on Rocky Linux 10, creates the first Administrator, schedules backups and can restore a backup on a new server (E-123). Restore is also a button in the Administrator panel, from a copy already on the server (E-122). The team keeps its sudo and VPN access after delivery, to maintain the server (E-213). Still open: the written disaster recovery plan. |
| Answered by | Team |
| Date | 2026-11-04 |

### E-111: Storage estimate and VM size

| Field | Value |
|---|---|
| Question | Which VM size do we recommend to the owner, and with what storage estimate? CTI's usual size for web apps is 2 processors, 4 GB of memory and 40 to 60 GB of disk. The estimate uses the size of the files per person, the number of people, and how often files are added. Which cleanup options do we offer the gym and UPRM (each term, each year, or by the User)? The team sets no retention period (gym.md, G-03). |
| Affects | REQ-NF-04, REQ-NF-05 |
| Feature | 2.3, 4.3 |
| Why we ask | CTI said the team defines the size and asked for a growth estimate and a cleanup plan. Source: [CTI meeting](https://github.com/Th3-Minorities/natatorio-gym-app/discussions/59). |
| Status | Decided, redone on 2026-11-05 with a large margin on purpose: running out of disk is worse than asking for too much |
| Answer | We asked for 2 processors, 8 GB of memory, a 60 GB main disk and a 40 GB second disk for backups (E-122). On 2026-11-27 CTI approved 2 processors, 4 GB of memory and one disk, with no second disk, so the backups go to a folder on that disk (E-198). The VM came with one 50 GB disk and more memory and processors than approved (cti.md, M-04).<br><br>The numbers are rounded up on purpose. What we know: the store had 69 paid orders from January to October 2026 (read on 2026-11-04). We do not know how many athletes there are.<br><br>Main disk:<br>- People: we assume up to 500 new people a year, paid and athletes, several times what the store shows. An account and its current photo stay until 5 years after its last use (E-131), so up to 2,500 accounts; we double it to 5,000.<br>- Photos: only the current photo is kept (E-135), and the server shrinks each one to about 0.5 MB when it is uploaded (E-138): 5,000 x 0.5 MB = 2.5 GB.<br>- Database: visits, audit log, orders and daily totals stay under 1 GB for years at the real volume; we count 5 GB.<br>- Linux, containers, images and logs: 20 GB.<br>- Total about 28 GB, which fits in the 50 GB disk.<br><br>Backups (E-198): the 2 most recent copies, each about 8 GB in the worst case (photos plus database), sit in a folder on the same disk. A new copy is written before the oldest is deleted, so up to three copies are on the disk at once: 3 x 8 GB = 24 GB. The worst case is about 28 GB + 24 GB = 52 GB, which does not fit in 50 GB; E-205 says what the team does about it.<br><br>Memory: PostgreSQL about 1 GB, PHP and the queue worker about 1 GB, Linux about 0.5 GB, plus the nightly and backup tasks. 4 GB is enough, and it is what CTI approved (we had asked for 8 GB so a backup or a busy hour never runs short). Processors: the real load is a few requests a second at most, so 2 are enough. |
| Answered by | Team |
| Date | 2026-11-05 |

### E-112: One registration number field

| Field | Value |
|---|---|
| Question | CTI suggested one field, 'registration number': paid members type the receipt number, athletes the student number, and the system looks in the current-term roster first and then in the imported orders. A remark that most likely came from CTI said the current choice of athlete or paid member is fine. Do we adopt it? Check first that a 6-digit Authorization Number cannot be mistaken for a student number, and that the 'not on the roster' message (REQ-F-76) and the lookup limits still work. |
| Affects | REQ-F-15, REQ-F-71, REQ-F-76, REQ-F-91 |
| Feature | 3.2, 3.3 |
| Why we ask | CTI suggested it in the meeting ([CTI meeting](https://github.com/Th3-Minorities/natatorio-gym-app/discussions/59)). |
| Status | Replaced by E-153 (2026-11-05): one field adopted |
| Answer | A: keep two paths. "I paid for a membership" asks only for the Authorization Number from the receipt, with a picture of where it is in the receipt email; "I am an athlete" asks only for the student number. Why: paid members are students too and have a student number, so one field invites them to type it, which looks in the wrong place and shows a confusing error. Each path asks for one number, the right one. |
| Answered by | Team |
| Date | 2026-11-05 |

### E-113: Address of the gym dashboard

| Field | Value |
|---|---|
| Question | REQ-NF-10 puts the gym dashboard on its own address. Is that a second domain name, which needs its own domain request to CTI, or a path under the same name? |
| Affects | REQ-NF-10 |
| Feature | 5.1 |
| Why we ask | CTI said each domain is a separate request filed by the owner. Source: [CTI meeting](https://github.com/Th3-Minorities/natatorio-gym-app/discussions/59). |
| Status | Decided (E-124) |
| Answer | A path under the same name. The app has its own UPRM subdomain and the dashboard lives under it, so there is no second domain request (E-124). |
| Answered by | Team |
| Date | 2026-11-04 |

## Decisions after the Athletic Activities meeting (2026-11-04)

The team met the department on 2026-11-04 and settled the rest as a team the same day. The meeting summary is in [Announcements](https://github.com/Th3-Minorities/natatorio-gym-app/discussions/99); the gym's answers are in `gym.md`.

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-114 | Personal accounts for Staff and Administrators | One account per person with its own email and password and a role of Staff or Administrator. No shared gym account, no PIN and no paper recovery code. The Administrators are the two department secretaries and the department director; they invite Staff by email and deactivate an account when the person leaves. The install command creates the first Administrator. Only Administrators give access by hand after seeing a receipt, because desk staff change often. Replaces E-56, E-60, E-78, E-83, E-101 and the PIN part of E-104. SRS REQ-F-52, REQ-F-88, REQ-F-89 (Removed), REQ-NF-10, REQ-NF-39, REQ-NF-48 (Removed). Data model D13. | Team | 2026-11-04 |
| E-115 | Check-out and the 2-hour close | A session stays open until Staff check the person out at the desk. A session nobody closes ends by itself 2 hours after the Check In, with the note "closed automatically". When a closure is published or the term ends, every active session ends at once with the note "closed by closure". Estimated occupancy counts the open sessions. A person may come back the same day; each entry after a check-out counts as a visit, and stepping out briefly (the bathroom, the car) is the same session. The 60 minutes are a guide Staff apply when the gym is full, not a rule the app enforces. Replaces the 60-minute session. SRS REQ-F-33, REQ-F-36, REQ-F-37, REQ-F-38, REQ-F-41, REQ-F-48, REQ-F-83. Data model D14. | Team | 2026-11-04 |
| E-116 | One athlete roster, entered by hand | The roster is one list, not one per term. Administrators add, edit and remove athletes by hand; there is no file import, because the department keeps the lists only in Word. Each record has name, sport, student number and institutional email. An athlete stays until an Administrator removes them. Staff see the roster read only. At the first app open in a new term, an athlete on the roster only uploads a new photo; the waiver is not asked again. Replaces the per-term roster and the roster import. SRS REQ-F-25, REQ-F-26, REQ-F-49, REQ-F-51. Data model D16. | Team | 2026-11-04 |
| E-117 | In-person registration code | Removed. Athletes register only with the link sent to the roster email; if it fails they call the office at 265-3866. Replaces E-62. SRS REQ-F-77 (Removed). | Team | 2026-11-04 |
| E-118 | Photo that does not match | Staff mark the account "photo pending". It cannot Check In until the person uploads a new photo from their phone. Staff do not take photos. Still open: whether the new photo clears the mark by itself or Staff approve it. Exception to REQ-F-26, which forbids a new photo during an active authorization. Data model D17. | Team | 2026-11-04 |
| E-119 | Paper log during an outage | If the app is down, Staff use the paper log and check payment by hand. Up to one week down is acceptable. When the app is back, only Administrators enter the paper entries as manual entries with the person and the times. Each one writes an audit log entry with who entered it. They count in statistics and can be filtered out. Changed on 2026-12-11 by E-218: Staff enter them too. New requirement. Data model D18. | Team | 2026-11-04 |
| E-120 | Student or employee, and refunds | Each order stores whether the buyer is a student or an employee, from the product variation in the store, for statistics (data model D15). A buyer who paid the wrong price is the department's mistake to fix. Refunds are made in the UPR Payment Gateway portal, outside WordPress and WooCommerce, so the store never shows them: none of the 84 orders read on 2026-11-04 has a refund, a refunded status or a refund note. The team will not ask for access to the gateway or to Finance systems just for refunds. So when the department refunds a membership, an Administrator revokes the authorization by hand in the app (REQ-F-87), with a reason. This is an Administrator task and goes in the Administrator manual. If a refund is ever recorded in WooCommerce, the sync revokes it on its own (E-127). Changes G-22. SRS REQ-F-22, REQ-F-87. | Team | 2026-11-04 |
| E-127 | Paid memberships from the store's API | The app reads the orders from the WooCommerce REST API with a read-only key kept in the server's environment file, instead of an uploaded export file. At registration, when a person types an Authorization Number the app does not have, the app asks the store right then, so a person who just paid registers at once. A full sync runs at least 3 times a day and picks up changes to known orders. Only `completed` orders give access; an order that later becomes `cancelled` or `refunded` loses it. The Administrator sees the last sync and has a "Sync now" button. There is no file upload, re-import or undo. Why: a test read of all 84 orders on 2026-11-04 worked with a read-only key, and it saves the Administrator a manual step. The VM needs outbound HTTPS to the store (to ask CTI). The order's student number is not stored, and address, phone, IP and marketing fields never are. Answers E-55 and #77 question 42. SRS REQ-F-28 to REQ-F-31 (REQ-F-31 Removed). Data model D1, D19. Changed by E-221: an Administrator enters the key in the app; only the store address stays in the environment file. | Team | 2026-11-04 |
| E-128 | Authorization Number format | A code from the UPR Payment Gateway (order field PGPAY_AUTHNUM). The first read showed 6 characters, and 7 have been seen since, so the length can change and registration does not depend on it (E-153). It can include letters: 3 of the 69 paid orders end in a letter. It is unique across all orders, not only per term: no value repeats in the 69. Registration accepts letters (E-153). Changes G-19 and E-71. Data model D1. | Team | 2026-11-04 |
| E-129 | Gym ID time and who checked out | The Gym ID shows no countdown: an active session shows "Active session" and the Check In time. A 2-hour countdown would invite people to stay 2 hours, and a 60-minute one would suggest the session ends there. Staff apply the 60-minute guide from the Check In time on their screen. A check-out writes no audit log entry; the session stores which staff account marked the exit. The audit log stays for changes and corrections (void, early end, manual entry). Refined by E-163. SRS REQ-F-40, REQ-F-48. Data model D14. | Team | 2026-11-04 |
| E-130 | Staff session time limits | A staff sign-in ends after 2 hours without a person tapping or typing; an Administrator sign-in ends after 20 minutes. Automatic refreshes of the screen do not count as activity. Deactivating a staff account ends its open sessions at once. Trade-off the team accepts: on the shared desk computer, a student who leaves without signing out leaves their account open for the next shift for up to 2 hours. SRS REQ-NF-10, REQ-F-88. | Team | 2026-11-05 |
| E-131 | How the 5 years are counted | A User account is deleted 5 years after its last activity (last sign-in or Check In), with the anonymizing of REQ-F-09. While the account is active it stays, and its history is trimmed instead: each visit, sync record and audit log entry is deleted 5 years after it was created. Past-term photos are deleted sooner, when the new photo arrives (E-135). The current waiver, emergency contact and current photo stay while the account is active. A deactivated staff account is deleted 5 years after its last audit log entry. Deleted data can still sit in the 2 backup copies for up to 4 weeks. Refines E-125. The photo rule and the staff account rule are refined by E-200. SRS REQ-NF-04, REQ-NF-05, REQ-F-09. | Team | 2026-11-05 |
| E-132 | Paper log entries for people without an account | When an Administrator enters the paper log, a person with an account gets a manual entry linked to it. People without an account are entered only as a count for a time block (for example 3 visits on Tuesday from 2 to 4), with no names. Counts are part of the visit totals and are left out of distinct-people counts. Changed on 2026-12-11 by E-218: Staff enter them too. Refines E-119. SRS REQ-F-95, REQ-F-61. Data model D18. | Team | 2026-11-05 |
| E-133 | Statistics are never deleted | Before the 5-year cleanup deletes a day's visits (E-131), the app saves that day's totals with no personal data: visits, visits by athletes, student members, employee members and manual entries, visits per sport and the busiest hour. The app counts each day once, just before its first visits go, so late paper log entries and voids (E-146) are already in. If the count fails, the cleanup deletes nothing. These daily totals are kept forever, so the department can compare years after the visits themselves are deleted. Reports older than 5 years read the totals. Changed on 2026-12-10: the first version saved the totals each night. SRS REQ-F-61, REQ-NF-05. Data model D20. | Team | 2026-11-05 |
| E-134 | Waiver text version | Each waiver acceptance stores which version of the text the person accepted. The waiver still stays valid when the text changes (REQ-F-60), but the record shows what each person agreed to. SRS REQ-F-60. Data model D21. | Team | 2026-11-05 |
| E-135 | Past-term photos | When a person uploads the photo for a new term, the photo of the previous term is deleted. Only the current photo is kept: the Gym ID uses no other, and older photos only add privacy risk and disk. Changes E-125 and E-131 for photos. SRS REQ-NF-04. | Team | 2026-11-05 |
| E-136 | Athletes removed from the roster | A roster record removed by an Administrator is deleted 5 years after its removal. Refines E-131. SRS REQ-NF-05. | Team | 2026-11-05 |
| E-137 | Downloaded backups and the store key | A backup downloaded from the Administrator panel is an encrypted file that needs a password to open, because it holds every photo and every person's data. The read-only store key lives only in the environment file of the server and of the lead's computer; it is never shared by chat or committed, the team develops with fake data (#81), and at delivery the key is revoked and a new one is made for the server only. SRS REQ-NF-06, REQ-F-28. Changed by E-221: an Administrator enters the key in the app, stored encrypted. | Team | 2026-11-05 |
| E-138 | Photo size | The server shrinks each uploaded photo to about 0.5 MB (about 1,200 pixels on the long side, JPEG), which is plenty for the Gym ID and the Staff screens. Uploads up to 10 MB are still accepted. It keeps the disk and the backups small. SRS REQ-NF-24. | Team | 2026-11-05 |
| E-139 | Entering the roster | Administrators enter athletes one at a time on the roster screen, with a quick form: after saving, the form stays open and empty for the next athlete, except the sport, which keeps the last value because the lists come by sport. The form shows the current sport large at the top ("Adding athletes of: Volleyball") so nobody forgets to change it. There are about 100 athletes, so no paste or file tool is needed. SRS REQ-F-49. Changed by E-196. | Team | 2026-11-05 |
| E-121 | Reports | Visits per day and per hour with the peak hour; athletes against student members and employee members; visits per sport; and an end-of-term summary the Administrator can download. SRS REQ-F-61 to REQ-F-65 (REQ-F-62 to REQ-F-65 Merged). | Team | 2026-11-04 |
| E-122 | Backups | Automatic copies on a second virtual disk attached to the same VM, asked for in the same CTI request. One copy every two weeks; the 2 most recent are kept. Losing the whole VM loses the copies too; the team accepts that risk. The Administrator panel shows the last backup and has buttons to make a backup now, download one and restore one already on the server. Answers E-109 (option A). SRS REQ-NF-06. Replaced by E-198 (where the copies go) and E-199 (restore). | Team | 2026-11-04 |
| E-123 | Installer and server | The server runs Rocky Linux 10, since CTI is moving to it. One install command, run once with sudo by the team or a technician, installs Docker CE, sets the firewall and SELinux, starts the app, creates the first Administrator and schedules the backups; the same command can restore a backup on a new server. Administrators never use Docker or the server. Answers part of E-110. SRS REQ-F-88. E-210 uses the same engine in development and CI. | Team | 2026-11-04 |
| E-124 | Address | The app gets its own UPRM subdomain and does not replace the department's site. The gym dashboard is a path under the same name, so no second domain request. The name is still to pick. Answers E-113. SRS REQ-NF-10. | Team | 2026-11-04 |
| E-125 | Retention | Every kind of data is kept 5 years, including photos, waivers, emergency contacts, visits and the audit log. Replaces the end-of-term rule for the audit log and the per-term photo deletion. The storage estimate of E-111 must be redone. SRS REQ-NF-04, REQ-NF-05. | Team | 2026-11-04 |
| E-126 | Smaller answers | "Buy membership" button to the store, no redirect, only while a term runs; the store address is a setting. The English text of a notice is optional and Spanish shows when it is empty. Four manuals (User, Staff, Administrator, Developer), each in Spanish and English (now five, E-201). The classroom demo uses fake data only. Users see their full visit history. No separate roster report: the audit log filters roster changes. Manual access counts as a paid member for every rule. Outgoing mail uses a no-reply sender. The team drafts the privacy notice. SRS REQ-F-62 (Merged), REQ-F-82, REQ-F-87, REQ-F-92. | Team | 2026-11-04 |
| E-140 | Downloading the athlete roster | An Administrator can download the whole athlete roster as a Word file or a PDF file, with name, sport, student number and institutional email. Staff cannot download it, because the roster holds personal data. Widened on 2026-11-09: the file also has withdrawn athletes and an Estado column (Activo or Retirado), and shows a title, the line "Generado el ..." with the date, and a counter of athletes. Why: the file mirrors the roster screen, so it must say who is active and who withdrew. Came from the review of PR #143. SRS REQ-F-100. | Team | 2026-11-05 |
| E-141 | Downloading statistics | The statistics of the chosen period download as a PDF file (charts and totals, to read or print) or an Excel file (the numbers, to work with). Only Administrators can download; the other roles see the statistics on screen only. SRS REQ-F-101. | Team | 2026-11-05 |
| E-142 | Choosing the period | The statistics screen has a list (select) for day, week, month, term and year, plus a free range from one date to another, for Staff and Administrators. The same period applies to the screen and to the download. Changed on 2026-12-11: a list instead of buttons, as built in #257. SRS REQ-F-61, REQ-F-101. | Team | 2026-11-05 |
| E-143 | Statistics for other services | A read-only REST API gives the statistics to another service, so the department can build its own charts. It gives counts only, with no names or other personal data, and needs a key. The roster never goes out through it. No service besides the app is expected to connect for now, so how keys are made stays undefined until one is. SRS REQ-F-102. Changed on 2026-12-11 by E-220: the API is not built. | Team | 2026-11-05 |
| E-144 | End-of-term summary | The end-of-term summary is the statistics download (E-141) with the term chosen in the period picker, with the same metrics as the screen. There is no separate report to design. Changes E-121. SRS REQ-F-96 (Merged into REQ-F-101). | Team | 2026-11-05 |
| E-145 | Retention and the database links | Authorizations, store orders, sync records and paper log counts are deleted 5 years after they were created, like visits (E-131). A staff account is deleted 5 years after it was deactivated; an active one is never deleted. By then every visit, audit log entry and paper log entry that names the account is already gone, so no link in the database blocks the deletion, and the links stay strict as a guard. The retention task deletes the history first. Changes D13 ("never deleted"). SRS REQ-NF-05. | Team | 2026-11-05 |
| E-146 | Voiding a wrong paper log entry | An Administrator who types a paper log entry wrong voids it instead of deleting it, so the audit log keeps the trail. A voided entry does not count in statistics, like any voided session. Changed on 2026-12-11 by E-218: Staff void a wrong entry too. SRS REQ-F-95. Data model D18. | Team | 2026-11-05 |
| E-147 | Sport on each visit | Check In copies the athlete's sport from the roster record onto the session, as it already copies student or employee. Visits per sport stay right when an Administrator changes an athlete's sport later or when the record is deleted. The copy is a snapshot of the visit, so it is repeated data on purpose. SRS REQ-F-61 (g). | Team | 2026-11-05 |
| E-148 | Manual access in statistics | When an Administrator grants access by hand, they pick student or employee. A manual authorization then counts in the student members or the employee members group, so statistics keep three groups (athletes, student members, employee members) and E-126 holds. Answers "how statistics show manual authorizations". SRS REQ-F-87, REQ-F-61 (e). | Team | 2026-11-05 |
| E-149 | Skipped orders in the sync record | The record of each store sync keeps the counts and, for each skipped order, only the order reference and the reason. No names or emails: the Administrator finds the order in the store by its reference. SRS REQ-F-99, REQ-NF-21. | Team | 2026-11-05 |
| E-150 | Reactivating a staff account | An Administrator can reactivate a deactivated staff account, for example a student who comes back to work the next term. The person signs in with the same email and password. It writes an audit log entry. The 5 years of E-145 count from the last deactivation. SRS REQ-F-88. | Team | 2026-11-05 |
| E-151 | The last Administrator | The system refuses to deactivate the last active Administrator, so the department never loses access to the Administrator screens. SRS REQ-F-88. | Team | 2026-11-05 |
| E-153 | One registration screen | Registration is one screen with one field where the person types a number. Exactly 9 digits is a student number: only athletes register with one, so the app looks it up in the roster and sends the link to the institutional email of the record (E-58). The app looks up anything else as an Authorization Number, as before. The app does not check the length of the Authorization Number, because the length can change (6 and 7 characters have been seen); letters stay allowed (E-128). A 9-digit number that is not on the roster gets the message of REQ-F-76 and says that the student number is only for athletes and that a paid member uses the Authorization Number from the receipt email, with the picture of where to find it. The app never looks up a 9-digit number as an Authorization Number. The lookup limits (REQ-F-71) cover the one field. Why: fewer screens and fewer choices. Replaces E-112. SRS REQ-F-15, REQ-F-71, REQ-F-76, REQ-F-91. Student number length corrected by E-160 (2026-11-07). | Team | 2026-11-05 |
| E-155 | Waiver signature | For the midterm, the person accepts the waiver with a checkbox on screen, as today. For the Final report, the app also asks for a drawn signature, because the department wants a signature as well as the acceptance. First the team researches how to capture and store it: the screen, the file format, the size, and how it enters the backups. Until then the data model has no signature column. Changed by E-230. SRS REQ-F-60. | Team | 2026-11-06 |
| E-156 | Time left notice | There is no "15 minutes left" notice before the 60-minute use guideline ends. The team proposed it at the CTI meeting; it was never a requirement, and the Gym ID shows no countdown (E-129). The athletes-only notice (REQ-F-83) stays. | Team | 2026-11-06 |

## Decisions from the dashboard base (2026-11-06)

The team settled these while building the dashboard base, after the Athletic Activities decisions above.

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-152 | Date and time format | Dates and times follow the Figma wireframes: the short form of each language, in Puerto Rico time. Spanish `5 nov 2026, 8:30 a. m.`, a time alone `9:28 a. m.`, and a time from today `Hoy, 10:42 a. m.`. English `Nov 5, 2026, 8:30 AM`, `9:28 AM` and `Today, 10:42 AM`. Changes E-22, which used an ISO date with 12-hour time for both languages (`2026-10-13 3:05 PM`). SRS REQ-NF-38. Changed on 2026-12-11 by E-223: Spanish times also read `8:30 AM`. | Team | 2026-11-06 |
| E-154 | One source for error texts | Every `/api` error is `{"error": {"code": "...", "details": {...}, "debug": {...}}}`. There is no `message` field. `details` is optional and `debug` only appears with `APP_DEBUG=true`. For `validation_failed`, `details` maps each field to a list of rule codes in snake_case, for example `{"email": ["required"], "password": ["min"]}`, with no text. The PWA holds the only texts, in `frontend/src/i18n/es.ts` and `en.ts`, under `errors.<code>` and `validation.<rule>`. An unknown code shows the general `bad_request` text, or `server_error` for a 5xx status. An unknown rule shows a general "check this field" text. The backend no longer translates API errors: `backend/lang/*/errors.php` and the `SelectAccountLocale` middleware are removed. The backend translates only what does not pass through the PWA, such as emails (REQ-NF-35), using the account's `locale` when it sends them. A frontend test reads the codes the backend can send and fails if a code has no text in both language files. A backend test checks that codes are snake_case plain strings. Why: the same 13 texts lived in both the backend and the frontend files, a test had to keep them equal, every new code had to be added in two places, and errors raised before the account is known (404, 405, 419) could not follow the account language. The PWA always knows the account language, so it translates. Updates REQ-NF-34 and the error format in `docs/design/api-conventions.md`. Replaces the backend part of issue #97 ("API errors in the account language"). | Team | 2026-11-06 |
| E-157 | Staff dashboard address | The staff dashboard lives at `/staff`, under the app's own name, with no link from the User sign-in. Completes E-124, which left the path name open. It is a route of the same PWA build, not a separate app, which confirms E-65. N-11 (staff sign-in) opens at `/staff`; staff password reset (#84) goes at `/staff/recuperar`. The API keeps its own prefix, `/api/staff/...`, so the proxy rule of D2 does not change. Why: the path matches the role name and the API routes, and the desk computer bookmarks one short address. Decided while building #16. | Team | 2026-11-06 |

## Decisions from the local development research (2026-11-07)

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-158 | Faster local development | The PHP packages (`backend/vendor/`) live in a Docker volume in local development, set in `docker-compose.override.yml`, and the code stays in a normal folder. Each member keeps the clone outside OneDrive. Why: issue #100 measured four setups on Windows. With the volume, the first start took 40 s instead of 398 s and the backend tests 28 to 30 s instead of 105 to 114 s. Keeping the whole repo in WSL was close in speed but does not run as the repo is today (file owner mismatch), needs a new setup on each Windows computer, and does not apply to macOS. Cost: VS Code no longer sees the packages, so PHP autocomplete needs the copy command in the README. Production skips the override file. | Team | 2026-11-07 |
| E-161 | Athletes-only notice before Check In | The Check In screen also shows the athletes-only notice in the 60 minutes before a period starts, even without an active session, as Figma board 04 draws it. Athletes and paid members see it. A paid member can still Check In before the period starts. The notice during an active session stays as it was. Extends E-76. SRS REQ-F-83. | Team | 2026-11-07 |
| E-162 | S-05 roster button and active session | On the athlete roster (S-05), the button that opens the assisted Check In (S-03) is called "Check in", not "Check In this athlete". An athlete who already has an active session shows "Entrada registrada" and the entry time instead of the button. Why: a shorter label, and Staff see who is already inside without opening S-03 (REQ-F-45). Decided in the review of PR #113 (#43). | Team | 2026-11-07 |
| E-165 | How Users reach N-09 Install help | N-09 opens once right after the account is created, and from the "Instalar app" row in Mi cuenta (U-03), as Figma draws it (4099:626, 4453:2499, 4453:2595, 4453:2666). If the app is already installed, N-09 shows the installed state. The welcome screen (N-01) has no Install button. The app icon is the provisional one in Figma 179:6233 until the final logo exists. SRS REQ-F-66. | Team | 2026-11-08 |
| E-185 | Privacy notice for signed-in Users | The privacy notice has one public read-only source that returns its version and whether it is a draft, for anyone, signed in or not. Mi cuenta opens it as N-08 (Figma 4468:2653), and the app keeps the last copy so it shows offline. Registration keeps its own call, which also records that the notice was shown. Why: one source keeps every screen on the same version, and the registration call only answers people without an account. | Team | 2026-11-08 |

## Decisions from the User Check In wireframes (2026-11-07)

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-163 | Gym ID duration and return after a visit | The live indicator is elapsed session duration, HH:MM:SS, from the backend Check In time. It advances at most once per second, without flashing, and stops when the visit ends or the connection is lost. Offline, the card says it is not valid now and shows its last successful update time. The Gym ID does not show the term. After a visit, both members and athletes see the end reason and total duration; Continue returns to Registra tu entrada when access is still valid. Ending a visit does not revoke the athlete authorization. There is no separate authorized-athlete card without a session. Authorization is checked before enabling Check In; no separate Verificando acceso screen is needed. The backend still checks the current rules on submission. Refines E-75 and E-129. SRS REQ-F-40, REQ-NF-26. | Team | 2026-11-07 |
| E-164 | User navigation and occupancy placement | The User app has Gimnasio, Check-in and Mi cuenta tabs. C-01 is on Gimnasio, separate from the U-01 Check-in screen; it remains on the Staff dashboard S-01. Tapping C-01 opens today's analytics, as before. This updates the placement in SM-1 and SM-4; it does not change the occupancy calculation or the 20 to 30 second polling interval. | Team | 2026-11-07 |

## Decisions from the loose-ends review (2026-11-08)

The team settled these while reviewing open items across issues, docs and pull requests.

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-169 | Closures end sessions when they start | A closure ends every active session when the closure starts, not when an Administrator publishes it. A closure published for a later date or hour leaves today's sessions open until it starts. A closure that has already started when it is published ends them at once, with the publish time as their end. A closure that is already over when it is published changes nothing. The note stays "closed by closure". The end of a term still ends every active session. Why: a closure announced days ahead would otherwise send home people who are inside today. Updates E-115. SRS REQ-F-38 (c), REQ-F-55. Data model D14. Refined by E-214. | Team | 2026-11-08 |
| E-177 | Check-out and the last visit | Staff check out only active sessions; an ended one answers 409. `GET /api/user/check-in` returns `session` only while it is active, and `last_session` (id, start, end, end reason) apart. Void sessions never appear, and a session that Staff ended early shows as checked out. The end of a term closes sessions at midnight after the term's last day. Why: Staff cannot change a visit that is already over, and the visit-ended screen needs the reason. Data model D14. | Team | 2026-11-08 |

## Decisions from the Figma review of the sign-in screens (2026-11-07)

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-159 | Language before sign in | The welcome screen has a Spanish / English switch, as Figma draws it (179:6068 and 179:6092). Spanish is the default. The choice stays on the device while the person has no account and applies to every screen before sign in. When the account is created, the language question starts with that choice selected. After sign in the account language applies (E-64). Replaces E-103. SRS REQ-NF-33. | Team | 2026-11-07 |
| E-160 | Student number length | A UPRM student number has exactly 9 digits, and not every one starts with 802. In the one registration field, exactly 9 digits is a student number; anything else is an Authorization Number. Corrects the length first written in E-153. SRS REQ-F-15. | Team | 2026-11-07 |

## Decisions from the loose-ends review (2026-11-08)

The team settled these while reviewing open items across issues, docs and pull requests.

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-166 | Staff and Administrator forgotten password | A Staff member or Administrator who forgot the password asks for a reset on the staff sign-in page. The app sends a single-use link to the account email, and the link opens `/staff/recuperar` (E-157), where the person sets a new password that follows REQ-NF-51. It works like the User reset (E-11, E-63): the answer to the request is the same whether or not the email has a staff account. A deactivated account still cannot sign in afterwards (REQ-F-88). There is no recovery code (E-114). Why: staff accounts already have an email and a password, so the same email link needs no new tool. Closes gap 1 of the administration flows. Built in #84. SRS REQ-F-06. | Team | 2026-11-08 |
| E-167 | Authorization Number and letter case | The lookup ignores letter case. The app turns the typed number to upper case before it compares, and stores Authorization Numbers in upper case, so `ab12c3` and `AB12C3` are the same number. Two store orders whose numbers differ only by case count as a repeated number (E-128): the sync skips the second. Why: people type the code from an email on a phone, where the first letter often comes out in the wrong case, and a failed lookup counts toward the limits (REQ-F-71). Answers the open case question of E-128. Closes gap 22 of the administration flows. SRS REQ-F-10. Data model D1. | Team | 2026-11-08 |
| E-168 | Photo pending: Staff approve the new photo | After the person uploads a new photo for an account marked "photo pending", the mark stays and Check In stays refused (also the Staff-assisted one) until Staff or an Administrator approve the new photo on the person's detail screen (S-02). Approving clears the mark. If they do not approve it, the mark stays and the person can upload another photo. Why: the mark exists because the stored photo did not match the person, so a person checks the new photo and the system does not accept it by itself. Resolves the open part of E-118. S-02 needs a new state in Figma (Final report). SRS REQ-F-94. Data model D17. | Team | 2026-11-08 |
| E-170 | Time inside on the active sessions list | The active sessions list (S-01) shows "Tiempo dentro" (time inside, counted from the Check In time) for every row, paid members and athletes alike, as Figma draws it. It does not show time left before the automatic close. Why: the 60 minutes are a guide that Staff apply when the gym is full (E-115, E-129), so Staff need to know how long each person has been inside. Replaces the paid-member part of E-99. SRS REQ-F-44. | Team | 2026-11-08 |
| E-171 | Staff and Administrator screens: desktop only | The screens marked Desk in the screen map (the Staff and Administrator screens and N-11) are designed and tested for a desktop browser. They have no phone layout and are not checked on real phones. The User app stays phone first (REQ-NF-10). Why: the gym answered that the front desk uses a desktop computer (G-06), and a phone layout for each of these screens costs design and test time for a device nobody at the desk uses. Replaces the "if Staff also use phones" branch of G-06. SRS REQ-NF-10. | Team | 2026-11-08 |
| E-172 | Emergency list of Authorization Numbers | An Administrator can add by hand an Authorization Number that is missing from the store data, for example an order the sync missed or a store that does not answer. The entry has the payment email, the name, student or employee, and a reason of at least 10 characters. It is valid for the current term only, it is marked manual, and it writes an audit log entry. Only Administrators can add it; Staff cannot. The person then registers the normal way (E-153) with that number. When the store sync later reads the same number, it recognizes the entry and does not treat it as a repeated number. Why: a paid member who cannot register because the store data is missing should not wait for a fix. It is not the manual grant (E-126), which gives access to an existing account, and not the paper log (E-119, E-132), which records visits. Final report; no screen is drawn yet. SRS REQ-F-103. | Team | 2026-11-08 |
| E-173 | Proxy: nginx | The proxy container is nginx. It already runs in the docker-compose setup, and Caddy is not used. Where the HTTPS certificate comes from stays open until CTI answers M-03: CTI gives it, or the team adds certbot with a renewal job. Why: Caddy's advantage is automatic certificates, which needs a VM open to the internet and UPRM approval, and neither is known; nginx already works in development. Closes D1 of the architecture notes. Changed by E-209. | Team | 2026-11-08 |
| E-174 | Language chosen on the welcome screen | The person picks Español or English on the welcome screen (A.01). Registration keeps that language and saves it to the account, so there is no language step. They change it later in Ajustes. Why: Figma draws the choice on the welcome screen, and a second step would ask the same thing twice. Replaces the part of E-64 and E-159 that asks for the language when the account is created. | Team | 2026-11-08 |
| E-175 | Registration photo: take or upload | The photo step always offers "Tomar foto" and "Subir foto". Without a camera, or with the camera permission denied, it offers only "Subir foto" and one line that says why. Why: some phones and browsers block the camera, and the person must still be able to finish. | Team | 2026-11-08 |
| E-176 | Draft waiver | Until the Department sends the official waiver, registration shows a draft in Spanish and English, version `borrador-2026-11-08`. Each acceptance stores the version, so acceptances of the draft stay apart from later ones. Why: registration cannot finish without a waiver, and the official text will not arrive before the app is needed. | Team | 2026-11-08 |
| E-178 | Occupancy level on Gimnasio | C-01 shows the exact count of open sessions with a bar and a level. The top of the bar is a setting (`GYM_OCCUPANCY_MAX`, 40 for now) and the level splits it in thirds: Baja, Moderada, Alta. A count over the top shows Alta. Once there are about 8 weeks of visits, the scale comes from the gym's own history: the median and the 90th percentile for each weekday and hour, leaving out closure days and days outside a term, with no exam or recess calendar. Why: UPRM has no official capacity (REQ-F-67), and exam and recess dates change every year. SRS REQ-F-41. The 40 was replaced by E-228: the top is 30. | Team | 2026-11-08 |
| E-179 | The person's own email | The Gym ID and Mi cuenta show the person's own email in full. Masking stays on registration lookups and on Staff screens (E-72, E-81). Changed on 2026-12-11 by E-219: Staff see the email in full in a person search. Why: it is the person's own account, so there is nobody to hide it from. | Team | 2026-11-08 |
| E-180 | Check In and Gimnasio details | "¡Tu entrada quedó registrada!" stays until the person leaves the screen, and "Tu entrada está registrada" shows when they come back to an active session. Times use the 12-hour format of REQ-NF-38 where Figma draws 24 hours. With no earlier data, the occupancy error shows only "Dato no actualizado". Horarios, Avisos and the machine guide show on Gimnasio but are not links until their screens exist. The offline Gym ID keeps Figma's 50% look, although its text contrast is under WCAG AA; REQ-NF-13 records this as its one exception. Why: these are the team's answers to the differences found while building the screens. | Team | 2026-11-08 |
| E-181 | Buy membership on the registration screen | The registration screen shows "¿No tienes membresía? Comprar membresía" under Continuar (Figma 4510:3178) and keeps the button next to the payment help. Both read the same store address setting and show only while a term runs and the address is set. Why: a person with no membership finds the store on the screen where they get stuck. Adds to E-126. | Team | 2026-11-08 |
| E-182 | Administrator role name | The role is called "Administrador" wherever it is named. The menu section keeps the name "Administración". Why: Figma names the role, and the section groups the screens of that role. | Team | 2026-11-08 |

## Decisions from the welcome-screen review (2026-11-08)

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-183 | Schedules and notices require sign in | Remove schedules (C-02) and notices (C-03) from the public welcome screen (N-01) and its signed-out routes. They remain available after sign in, on Gimnasio for Users and in the dashboard menu for Staff and Administrators. A User does not need an active gym authorization to read them. Reading their API data also requires sign in. Purchase and help remain on N-03 at number entry (E-184), and the privacy notice remains available before sign in. Install help follows E-165. Replaces only the public-access part of E-66; notice editing and its warning against sensitive data stay. Confirmed in the #42 wireframe review. SRS role table, REQ-F-55. | Team | 2026-11-08 |
| E-184 | Membership purchase and help on number entry | Keep Welcome (N-01) in its original layout. Put the registration prerequisite, "Buy membership" button and help number 265-3866 on the number-entry step of N-03, before the person submits a number. The prerequisite says registration needs a paid membership or a place on the athlete roster. The store opens only when the person taps the button, only during an active term and when the store address is configured; its URL remains a setting pending from the gym. The main flow is Welcome, number entry, create password, identification photo, waiver, then install help after the account is saved. Existing privacy, language and emergency-contact requirements stay. Updates only the Welcome placement in E-92 and E-96; the store rules of E-126 and the unified field of E-153 stay. Confirmed in the #42 wireframe review. SRS REQ-F-91. | Team | 2026-11-08 |

## Decisions from the load test numbers (2026-11-08)

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-186 | Load test numbers | The Check In load test (REQ-NF-50) uses a peak of 50 Check Ins in 5 minutes and a stress level of 100 Check Ins in 5 minutes. The test passes when each User has at most one session and the occupancy stays correct. Why: the test needs fixed numbers, and about 150 people a day (REQ-NF-15) arrive unevenly. SRS REQ-NF-15, REQ-NF-50. | Team | 2026-11-08 |

## Decisions from the PR #143 review and the flow tests (2026-11-09)

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-187 | Visible confirmations on the Administrator screens | After an Administrator saves a term, saves an athlete, withdraws an athlete, reinstates an athlete or downloads the roster, the screen shows a confirmation that stays visible. It is the card Figma draws (4745:2051 and 4745:2101 to 4745:2125): the term chip and a bold title, not a plain bordered box. It sits in the screen's status region, so screen readers announce it. The same rule applies to any similar confirmation. "Este atleta cambió mientras lo veías. Actualiza la lista." keeps its own error text and uses the pink banner of E-188. Why: the person should see that the action worked, and a text that only screen readers get hides it from everyone else. Came from the review of PR #143. | Team | 2026-11-09 |
| E-188 | Error notices use the pink banner | Error notices use the pink danger banner that N-11 draws (Figma 4039:3904), as "Este atleta cambió mientras lo veías. Actualiza la lista." does on the roster (PR #143) and the server error notice does on the sign-in screen (Figma 4768:4475). Informational notices stay neutral, for example "Iniciaste sesión en otro dispositivo". The sign-in lockout "Espera antes de intentar de nuevo" also stays neutral, as Figma draws it. Why: one color for errors keeps the screens consistent. Came from the reviews of PR #143 and #15 (sign-in). | Team | 2026-11-09 |
| E-189 | Devices: phones for the User app, desktop for the dashboard | The User app (PWA) is built and tested for phones, Android and iPhone; the Staff and Administrator dashboard is desktop only (E-171). Browser support is defined by engine, not brand: Chromium (Chrome, Edge, Brave, Opera, Samsung Internet), WebKit (Safari on Mac and every browser on iPhone, which Apple requires to use WebKit) and Gecko (Firefox). Automated tests run the dashboard on desktop Chrome, Edge, Firefox and WebKit, and the User app on an Android phone profile (Chromium) and an iPhone profile (WebKit); a test that only checks a server rule runs once, on the Android profile; a test that needs two devices pairs a phone with a desktop. Before each delivery a person checks by hand: Brave on a computer and on Android, Samsung Internet, Opera, and real Safari on an iPhone (including the installed app) and on a Mac, because the automated tools cannot run them. Why: the gym desk uses a computer and members use phones; in Puerto Rico, Safari and Chrome make up about 93% of phone browsing and Chrome, Edge, Safari and Firefox about 93% of desktop browsing (StatCounter, October 2025 to October 2026). Came from the #152 flow tests review. SRS REQ-NF-30. | Team | 2026-11-09 |
| E-190 | CI runs the full suite on every push | Continuous integration runs the whole test suite (unit, backend and every browser) on every push to every branch, on every pull request and on main. Runs are never cancelled and no workflow filters by folder. main accepts a merge only when those checks pass. Before each push, a developer runs the unit tests affected by the change through the import graph (`npx vitest run --changed origin/main`) plus the typecheck, never tests picked by hand. Why: a commit that is not tested can break main without anyone noticing, and the browser tests cannot be chosen by change because they drive the app through the browser and never import its code. With the browsers running in parallel the full run takes about 7 to 8 minutes, within the 10-minute build Martin Fowler calls reasonable (https://martinfowler.com/articles/continuousIntegration.html), and GitHub Actions is free for public repositories. Running only affected tests misses resource files and dynamic imports (https://martinfowler.com/articles/rise-test-impact-analysis.html), and filtered workflows leave required checks pending (https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks). Came from the #152 flow tests review. Changed by E-224. | Team | 2026-11-09 |
| E-191 | Browser path tests: full set on one browser per surface | The browser path tests run in full on desktop Chrome for the dashboard and on the Android profile for the User app. Edge, Firefox, Safari on desktop and the iPhone profile run only the main flows, marked with a tag. A path that only checks a server or form rule runs as a backend or unit test instead, or is removed when a lower test already covers it. The CI suite of E-190 keeps running on every browser. Why: browser bugs show up in the main flows, and NIST found that "most software bugs and failures are caused by one or two parameters" (https://csrc.nist.gov/projects/automated-combinatorial-testing-for-software); Google suggests about 10% end-to-end tests (https://testing.googleblog.com/2015/04/just-say-no-to-more-end-to-end-tests.html). Refines E-189. Came from the test strategy review on 2026-11-10, tracked in #186. | Team | 2026-11-10 |

## Decisions from the work split for the Final report (2026-11-27)

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-192 | Manual browser check before each delivery | Before each delivery a person checks by hand: Safari on a real iPhone with the app installed, Chrome on Android, Samsung Internet, and the browser on the gym's front desk computer. Brave, Opera and Safari on a Mac are no longer checked by hand. Why: Brave and Opera use the same engine as Chrome, the automated tests already run Chromium, Firefox and WebKit, and Playwright cannot drive the real Safari (https://playwright.dev/docs/browsers), so the installed app on a real iPhone is the check that finds the most. The front desk computer is where the dashboard is used. Replaces the hand-check list of E-189. Tracked in #174. | Team | 2026-11-27 |
| E-193 | Measure the browser path tests in CI first | The browser path tests run in CI across parallel jobs, and the full run time is measured. If it takes 10 minutes or less, everything runs on every pull request and E-190 stays as it is. If it takes longer, the runs are split in layers and a new decision records how. Why: the layers cannot be chosen without the number, and Martin Fowler keeps the build that runs on every change within a ten-minute guideline (https://martinfowler.com/articles/continuousIntegration.html). Tracked in #187. | Team | 2026-11-27 |
| E-194 | Machine guide | The app has a machine guide: a list of machines with a body-zone filter and a search by name, and a page per machine with its animation, numbered steps, the muscles it works (front and back body diagram) and a short credits line. It shows no location in the gym, no map and no QR code. Administrators add and remove machines only from a fixed set the team prepared; nobody uploads images or writes text in the app. The set comes from the team's own animations, steps and muscle data; the team picks the gym's machines, reviews the steps and writes the Spanish text once, in the set's data file. Why: the gym is small and every machine is in sight, so a map would only need upkeep; chains and exercise apps show the animation, steps and muscles, and organize by body part with a search. Replaces the earlier note that adding and removing machines was not needed yet. Also replaces three items from the machine research of 2026-11-05 (#92): the use of wger, the common mistakes and the staff corrections. Changed by E-225: the set is Carlos's exercise set, not the team's own animations. | Team | 2026-11-27 |
| E-195 | Official waiver in the app | Registration shows the Athletic Activities department's official waiver instead of the draft of E-176. The app keeps who accepted, when, the text version and the drawn signature, which replaces the paper form's witness. The student number on the waiver comes from the account when the person has one; employees do not see that field. The waiver has an optional "Observaciones" field; Staff and Administrators see it on the person's detail screen, and it is kept and deleted with the waiver. The team translates the waiver into English and the department approves the translation before it is used. Why: the department sent its official form, and a person signing alone on a phone has no witness. The "Observaciones" field changes G-21 for that free text, so the privacy notice must mention it. Tracked in #102. | Team | 2026-11-27 |
| E-196 | Entering the athlete roster by sport | On the roster screen the Administrator picks a sport and pastes that sport's rows (name, student number, institutional email) copied from the department's list. The app removes the dashes from student numbers, checks that each email is institutional, flags repeated athletes, and shows a summary before saving. Adding, editing and removing one athlete at a time stays. Why: the department sends the roster as one table per sport, with more than 300 athletes, and typing them one by one is slow and error prone. Extended by E-233. | Team | 2026-11-27 |
| E-197 | Security target: OWASP ASVS 5.0 | The app meets OWASP ASVS 5.0.0 level 1 everywhere, and level 2 for authentication, sessions, access control and data protection. Each of those requirements is checked and the way it was verified is written down. Why: the app keeps photos, location at Check In, student numbers and emergency contacts, and OWASP says "Most applications should be striving to achieve this level of security" for level 2 (https://github.com/OWASP/ASVS/blob/master/5.0/en/0x03-What-is-the-ASVS.md); level 2 everywhere is more than the team can verify before the final delivery. Tracked in #210. | Team | 2026-11-27 |

## Decisions from the 2026-11-27 reviews

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-198 | Backups: where the copies go | Automatic backups every two weeks go to a folder on the server's main disk; the 2 most recent are kept. The VM has one 50 GB disk and no second disk (E-205). The Administrator also downloads an encrypted backup every Friday (E-137); that download is the only copy outside the server. The Administrator keeps only the 2 most recent Friday downloads outside the server and deletes the oldest when saving a new one, because they hold all personal data and photos; the server already keeps 2 copies. The Administrator panel still shows the last backup and has buttons to make a backup now, download one and restore one (E-199). Why: in the 2026-10-22 meeting CTI recommended the download as the minimum, every afternoon or on Fridays, and called a second disk on the same VM the option it likes least; losing the whole VM loses the copies on the server, so the Friday download is what protects the data. Replaces E-122. SRS REQ-NF-06. | Team | 2026-11-27 |
| E-199 | Restoring a backup | A restore uses only a copy already on the server, and the Administrator must type RESTAURAR to start it. Before it starts, the audit log entries created after the copy are exported to a CSV file in the backup folder. Then everything is restored, the audit log included, so the log is the one in the copy. After the restore every session is closed and the cache is emptied, and the Administrator sees the result after signing back in. Why: keeping the audit log table while the rest goes back breaks its link to staff accounts, because an entry can point to an account created after the copy (tested with pg_restore on 2026-11-27); sessions left open would keep an attacker signed in. This is the one exception to REQ-NF-39, which says no command deletes audit log entries. SRS REQ-NF-06, REQ-NF-39. Refined by E-211. Extended by E-235. | Team | 2026-11-27 |
| E-200 | Retention details | E-145 refines E-131. An authorization, with its term photo, is deleted 5 years after it was created, even when the account is active. A staff account is deleted 5 years after its last deactivation (E-150), not after its last audit log entry. A store order that a newer authorization still uses stays until that authorization is deleted. An account unused for 5 years is anonymized even if one of its authorizations is still marked active. After a roster record is deleted (E-136), a past-term athlete authorization can remain with no roster record. The photo part is clarified by E-203 (2026-12-09). SRS REQ-NF-04, REQ-NF-05. | Team | 2026-11-27 |
| E-201 | Five manuals | The team delivers five manuals: User, Staff, Gym Administrator, Developer and Operations. The Gym Administrator manual is for the department's secretaries and has a "Si algo falla" section. The Developer manual explains how the code is organized and changed. The Operations manual is a runbook for whoever the university IT office sends; it is kept private, outside the public repository. All five manuals are in Spanish and English. The User, Staff and Gym Administrator manuals are web pages built from Markdown. Replaces the four manuals of E-126. SRS REQ-NF-53. | Team | 2026-11-27 |
| E-202 | Own account for Staff and Administrators | Staff and Administrators have an own-account view in the dashboard, where each person sees their own email and role and can change their own password while signed in. Why: staff accounts are personal (E-114), so each person can change their own password without asking an Administrator. SRS REQ-F-105, REQ-NF-51. | Team | 2026-11-27 |

## Decisions from the December 2026 reviews

| ID | Topic | Answer | Answered by | Date |
|---|---|---|---|---|
| E-203 | Past-term photos under the 5-year rule | E-135 holds. An authorization stays 5 years after it was created (E-200), but its photo does not stay with it that long: when a newer term photo is uploaded, the older one is deleted (E-135). Only the current photo is deleted with its authorization after 5 years. Why: E-200 said an authorization is deleted "with its term photo", which read as if old photos were kept 5 years. Clarifies E-200. SRS REQ-NF-04. | Team | 2026-12-09 |
| E-204 | What My visits shows | Each row of My visits (U-09) shows one past visit: its date, entry time, exit time and duration. It never shows the location (REQ-NF-03). This is what PR #228 built. Changes the row of E-105, which proposed date and time only. SRS REQ-F-92. | Team | 2026-12-08 |
| E-205 | Backups on a 50 GB disk | The VM has one 50 GB disk (cti.md, M-04); the docs said 80 GB before. The use estimated in E-111, about 28 GB, fits. The worst case with three backup copies on the disk, about 52 GB, does not. The team watches the free space and, if it runs short, has the server keep fewer copies than the 2 of E-198. Why: the estimate is rounded up on purpose, so real use stays well below the worst case, and CTI approved no second disk (E-198). Refines E-198. SRS REQ-NF-06. | Team | 2026-12-09 |
| E-206 | Revoking access while the person is inside | When an Administrator revokes a paid or manual authorization in Accounts (A-08), for example after a refund, a visit already open keeps counting until it ends, as when an athlete is removed from the roster. Athlete authorizations are not revoked in A-08: athletes are removed from the roster (A-05), which can be undone. Why: the person paid for the time already started, and staff are not asked to send anyone out. Settles the open part of G-22. SRS REQ-F-49. | Team | 2026-12-09 |
| E-207 | Releasing a number while the person is inside | When an Administrator releases a wrongly claimed number (A-09), a visit already open keeps counting until it ends, as with a revoke (E-206). Only an active paid authorization can be released: a revoked or expired one keeps its number, so a refunded order cannot be claimed again. Each account has its own Dar acceso manual button in Accounts (A-08). Why: consistent with E-206, and a refund must stay final. Closes open point 12 of the data model. SRS REQ-F-49. Extended by E-234. | Team | 2026-12-09 |
| E-208 | What Users see in analytics | A User sees today's occupancy, visits per hour, the peak hour and the quietest hour. A User also sees a weekly pattern: for each day of the week, the average occupancy in each opening hour over the last 4 weeks. Text under the chart names the quiet hours and the busy hours, using the Baja, Moderada and Alta levels of C-01. With less than 2 weeks of data, the pattern says there is not enough data yet. A User does not see other periods, member groups or sports. Staff and Administrators keep the full statistics of REQ-F-61. Why: Users need to know when to go, and the group and sport numbers are for the gym's reports. Refines E-164. SRS REQ-F-61. Changed by E-226: Users see the occupancy by hour on Gimnasio, and the separate screen is gone. | Team | 2026-12-10 |
| E-209 | HTTPS front: Caddy | In production, Caddy is the HTTPS front. It runs in its own container on the server, gets a Let's Encrypt certificate by itself and renews it while port 443 stays open, and passes every request to the nginx proxy of the app's compose stack. nginx keeps the routing: `/api` to Laravel, the rest to the PWA. Why: CTI opened ports 80 and 443 from the internet on 2026-12-09 (cti.md, M-01, M-18), so the automatic certificate works and the team needs no certbot or renewal job. Changes E-173. SRS REQ-NF-12. Architecture D1. | Team | 2026-12-10 |
| E-210 | Docker Engine everywhere | The project runs on Docker Engine on the server, in CI and on the team's remote test machine. On Windows, each member develops with Docker Engine inside WSL 2. Docker Desktop stays optional, only where its license allows free use. Why: one engine in development, CI and production, so what the team tests is what runs. Podman does not run the project's compose file as it is: the podman-compose 1.5.0 in Rocky Linux's EPEL has no `up --wait`, and its healthcheck support has open bugs; Quadlet does not read compose files. Docker Desktop's subscription agreement (updated 2026-08-26) may require a paid plan for a public university department. Extends E-123. README, Developer manual. | Team | 2026-12-10 |
| E-211 | Restore and staff changes made after the copy | A restore redoes the staff changes made after the copy: promotions to Administrator, demotions to Staff, deactivations and password resets. It never leaves the app without an active Administrator: a demotion or a deactivation that would leave none is skipped. The restore screen lists the accounts it changed. Why: a restore must not give back access that someone lost after the copy, and nobody can manage an app with no active Administrator. Issue #231, built in #244. Refines E-199. SRS REQ-NF-06. | Team | 2026-12-10 |
| E-212 | Institutional email on the roster | An athlete's roster email must end in @ plus the `INSTITUTIONAL_EMAIL_DOMAIN` setting (`upr.edu`), on the one-at-a-time form and on the paste. No two roster records share an email, withdrawn ones included. Why: the paste already checks that each email is institutional (E-196), so both ways of adding an athlete now follow one rule, and a repeated athlete is caught by email as well as by student number. Changes the team's earlier answer on #21, which accepted any domain. SRS REQ-F-51. | Team | 2026-12-10 |
| E-213 | Server access after delivery | The team keeps its access to the server (SSH, sudo and the VPN) after delivery, to maintain it. This replaces the plan in E-110 to remove that access at delivery. The team still has no Administrator account inside the app, so REQ-NF-23 holds for access in the app. Why: CTI does not maintain the server or the app (cti.md, M-04), and Administrators never use Docker or the server (E-123). Changes E-110. SRS REQ-NF-23, REQ-NF-53. | Team | 2026-12-10 |
| E-214 | Correcting a closure | An Administrator may move a closure that has already started to a later date, and may extend a closure that has already ended by giving it a new end in the future. Why: a closure entered with the wrong dates must be fixable after it starts, and each edit leaves an entry in the audit log. Built in #221. Refines E-169. SRS REQ-F-55. | Team | 2026-12-10 |
| E-215 | Real data in production, demo apart | Production holds real data only. The classroom demo runs in a separate environment with fake data, on a team member's computer or on the team's remote test machine. Why: the demo uses the classroom boundary and fake people, and neither may reach production (E-42, E-126). Decides D5 of the architecture notes. SRS REQ-NF-29. | Team | 2026-12-10 |
| E-216 | Paper log in the statistics | In the statistics, a paper log entry for a person with an account counts like any visit. A count of people without an account adds to the visits in the hour its time block starts, in the unclassified group (Sin clasificar), but not to distinct people or occupancy, because nobody knows when each of them came in or left. The switch that leaves the paper log out starts on, and the download follows it. Each day's saved totals (E-133) keep the numbers with and without the paper log, so the switch also works on reports older than 5 years. Why: no number is made up, and the statistics include everything the gym knows unless someone turns the paper log off. Refines E-132. Built in #29. SRS REQ-F-61, REQ-F-95. | Team | 2026-12-11 |
| E-217 | No color change for athletes-only periods | The User app keeps its normal colors during an athletes-only period. Members are already blocked from Check In in that period and see when it ends, and the gym and Staff screens show "Solo atletas ahora". Why: changing every screen's color adds work without telling anyone something new. Decided while reviewing the color options for #203. | Team | 2026-12-11 |
| E-218 | Staff enter the paper log | After an outage, Staff and Administrators enter the paper log entries on the Manual entries screen (A-17), and either one can void a wrong entry. Each add and each void writes an audit log entry with the name of who did it (REQ-NF-39). Why: the Staff at the desk wrote the paper log, so they can enter it as soon as the app is back, without waiting for an Administrator. Changes E-119, E-132 and E-146. Built in #87. SRS REQ-F-95, REQ-NF-31. | Team | 2026-12-11 |
| E-219 | Staff see emails in full | Staff and Administrators see the email in full on the dashboard: in a person search, on Find a person (S-03) and Manual entries (A-17), and on Release Authorization Number (A-09). Registration and renewal lookups still mask it (E-72). Why: there is no reason to hide it from them. Changes E-81 and E-179. SRS REQ-NF-19. | Team | 2026-12-11 |
| E-220 | No statistics API for now | The read-only statistics API for other services (E-143) is not built for the final delivery. The statistics stay in the dashboard and in its download. Why: there is not enough time before the delivery, and it is not needed for the minimum product. Changes E-143. Was #89, closed as not planned. SRS REQ-F-102 removed. | Team | 2026-12-11 |
| E-221 | Store key entered in the app | An Administrator enters the store's read-only key on the Store sync screen (A-07). The app keeps it encrypted in the database and never shows it again: only its last 7 characters, who saved it and when. Replacing it asks for the Administrator's password, tests the new key against the store first, and writes an audit entry without the value. The store address stays in the server's environment file. The key comes from the store account (WordPress) of a department employee, with Read permission only; if that account is deleted or loses its rights, the key stops working and an Administrator enters a new one. Until A-07 is built, `php artisan store:key` on the server saves the key the same way: hidden input, tested against the store, an audit entry with only the last 7 characters and no staff account. Why: a store key does not expire, but it stops working when someone revokes it or its owner leaves, and after delivery nobody with access to the server files will be there to change it. Changes E-127 and E-137. SRS REQ-F-28, REQ-NF-39. | Team | 2026-12-11 |
| E-222 | Failed User sign-ins in the audit log | The audit log keeps each failed User sign-in and each lockout it causes, with the IP address, device and browser, as it does for staff. A successful User sign-in is still not logged, and sign-in sessions still keep no IP address (E-91). Why: repeated failures on a member's account are how a password-guessing attack shows, and OWASP lists missing logs of failed sign-ins as a weakness (A09). Changes E-108 (c). SRS REQ-NF-39. | Team | 2026-12-12 |
| E-223 | Clock times as 4:00 PM | Every clock time in the app reads like `4:00 PM` in both languages: AM or PM in capitals with no dots, always with the minutes. A time range reads `2:00 PM - 4:00 PM`, with a hyphen and AM or PM on both ends. Spanish dates keep their short form, so `5 nov 2026, 8:30 AM` and `Hoy, 10:42 AM`. Why: one way to write a time across the app and both languages, and `a. m.` was hard to read next to a time range. Changes E-152. SRS REQ-NF-38. | Team | 2026-12-11 |
| E-224 | CI runs by stage | Every pull request and every merge queue entry runs the backend tests, the frontend checks, the secrets scan and the browser tests on Chromium, Android and iPhone; the mocked-API screens run once without the Docker stack. Every push to main and a nightly run add Firefox, desktop WebKit and Edge, and the nightly run repeats Chromium to catch flaky tests. Branches are tested through their pull request, a newer push cancels the older pull request run, and docs-only pull requests skip the test jobs while required checks still report. main requires `test`, `check`, `e2e` and `gitleaks`, and merges go through the merge queue. Why: a review of 1,000 runs on 2026-12-12 found that a pull request waited 9 to 42 minutes for about 5 minutes of work, mostly queue time from running every push twice and rebuilding the Docker images in seven jobs. Fowler calls a ten-minute build reasonable and splits slower checks into a later stage (https://martinfowler.com/articles/continuousIntegration.html), and DORA puts the fast feedback loop at about ten minutes (https://dora.dev/capabilities/continuous-integration/). A workflow skipped by path leaves a required check pending, so the skip is done per job (https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks). Changes E-190. | Team | 2026-12-12 |
| E-225 | Machine guide from Carlos's exercise set | The machine guide uses the exercise set Carlos brought: one data file with each exercise's name, body zones, target and secondary muscles and steps in English, and one GIF per exercise. The set stays in the `media/` folder, outside git, and each computer and the server copy it in by hand. The guide starts with the 20 machines the gym has. The Administrator adds machines only from the machines in the set (selectorized, plate and cardio machines) and removes them, and each change writes an audit log entry. Staff see the list without changing it. A User opens the guide from a card on Gimnasio: a list with a body-zone filter and a search by name, and a page per machine with its GIF, numbered steps and the muscles it works on a front and back body drawing. Machine names stay in English, as in the set. Steps, muscles and zones show in Spanish and English; the team wrote the Spanish steps once, in the code. Without the folder the guide still lists the machines by name. Carlos adds the credits for the set later. Why: the set already has the animation, steps and muscles of each machine, so the team only picks the gym's machines and translates the steps. Changes E-194, which said the set came from the team's own animations. Built in #201. SRS REQ-F-104. | Team | 2026-12-12 |
| E-226 | Occupancy by hour on Gimnasio | Users see the occupancy by hour on Gimnasio, and the separate statistics screen is gone. Day chips go from Monday to Sunday, and today's chip says Hoy. For another day the chart shows the usual day: the average occupancy in each opening hour over the last 4 weeks. For today it draws the people inside in each hour so far over the usual day. Two switches, Hoy and Lo normal, turn each layer on or off, and turning both off brings the other one back. Today counts the people inside, like the usual day, so the two compare. Paper log counts of people without an account are left out of today, because nobody knows when each of them came in or left (as E-216 does for occupancy). The chart marks the busiest hour and the hour now. On today's chip a member is never shown an athletes-only hour as the busiest hour; an athlete is. With less than 2 weeks of data only today shows. Why: Users want to know when to go, and today next to a usual day shows if now is busier than normal. Changes E-208, which put today and the weekly pattern on their own screen and counted today's visits per hour. Built in #201. SRS REQ-F-61. The "Lo normal" name and the two switches were replaced by E-228. | Team | 2026-12-12 |
| E-227 | Load test targets | The Check In load test passes when Check In p95 is under 2 s in the peak, stress and burst profiles and under 1% of requests fail. Why: 2 s is the longest wait users accept for a common task (Miller 1968). Refines E-186. SRS REQ-NF-50. | Team | 2026-12-13 |
| E-228 | Occupancy by hour chart and occupancy limit | The day bar on Gimnasio always shows the seven days in a fixed order; with less than 2 weeks of data only today shows, as in E-226. A day the gym does not open shows "Cerrado este día.", and today shows "Hoy el gimnasio está cerrado.". The average layer is named Promedio (the average of the last 4 weeks), and the Hoy and Promedio switches are check boxes. Every day uses one scale up to the occupancy limit, so days compare bar for bar. The limit is 30. Why: 30 people per hour is the published limit (UPRM Actividades Atléticas and Complejo Natatorio, Instagram post of 2025-08-13, https://www.instagram.com/p/DNTC7Q-OIy6/). Replaces the "Lo normal" name and the two-switch wording of E-226 and the 40 of E-178. SRS REQ-F-61. | Team | 2026-12-13 |
| E-229 | Athletes-only period keeps the app's colors | During an athletes-only period the User app keeps its normal colors. The notice with the start time and an icon (REQ-F-83) and the Solo atletas chip on the schedule show the period. Why: the notice and the chip already tell every User that the period is on. Changes E-76. SRS REQ-F-90 (removed). | Team | 2026-12-13 |
| E-230 | How the waiver signature is captured and kept | The User draws the signature with a finger, pen or mouse in a box on the waiver step; a person who cannot draw types their full name instead. The app keeps the drawing as a PNG image of at most 100 KB, or the typed name, in the waiver record, so it enters the backups and is deleted with the account. Staff do not see the signature. Why: drawing on screen needs no extra app, file or library and works the same on Android and iPhone, and the typed name keeps registration open to people who cannot draw (WCAG 2.2). Closes the research of E-155. SRS REQ-F-60, REQ-NF-21. | Team | 2026-12-13 |
| E-231 | Information topics and contact email | The Administrator adds, edits and deletes the information topics, each in Spanish and optional English, and may set an optional contact email shown next to the contact number. Why: a new gym rule needs no code change. SRS REQ-F-55. | Team | 2026-12-13 |
| E-232 | Waiver version not shown | Registration and the Staff screen S-02 show only the date the waiver was accepted, not the waiver version. The server still stores the version with each acceptance (E-134). Why: the version number means nothing to a User or a Staff member. From the PR #358 review. SRS REQ-F-60. | Team | 2026-12-13 |
| E-233 | Withdrawn athlete in a pasted list | Saving a pasted list reinstates each withdrawn athlete marked on it, as "Reinstate" does (E-95) but without a typed reason. Why: an athlete on the coach's list is back on the team. Extends E-196. SRS REQ-F-49, REQ-NF-39. | Team | 2026-12-13 |
| E-234 | A refund outlives the account | When a person deletes their account, a paid authorization that was revoked stays, so its number cannot be claimed again and a refund stays on the Store sync screen. It moves to an empty deleted account, with no photos and no typed reason, and the visits stop pointing to it. A restore does the same with the refunds and deletions made after the copy. It is deleted 5 years after it was created, like any authorization. Why: a refund must stay final (E-207), and the visits must stay anonymous. SRS REQ-F-09. | Team | 2026-12-26 |
| E-235 | A restore that fails | Before a restore changes anything, the app saves the present database in an encrypted file in the backup folder. It is deleted when the restore works. If the restore fails, the app loads that file back and puts the photos back, so nothing is lost. If that also fails, the file stays, the app stays in maintenance, and the person responsible for the server runs `php artisan backups:recover`. A leftover file is deleted after 28 days, except one that a failed recovery still needs. Why: a restore that failed halfway could leave the older data in place of the present data, and opening the app like that would let people work on the wrong data. Extends E-199. SRS REQ-NF-06. | Team | 2026-12-26 |

## WooCommerce import

### E-55: Review the Export Orders example

| Field | Value |
|---|---|
| Question | Review the Export Orders example: columns, how the term is read, and whether the Authorization Number is unique. |
| Affects | REQ-F-28 Load an Export Orders file; REQ-F-29 Fields the import copies; REQ-F-10 Validate the Authorization Number (with E-30) |
| Feature | 3.5 WooCommerce Import, 3.2 Paid Member Registration |
| Why we ask | The team has an example file but cannot share it yet. The import cannot be designed without the real columns. |
| Owner | Team |
| Status | Answered (E-127, E-128) |
| Answer | The orders were read from the store's API instead of an export file. The fields the app needs, where each lives and what it stores are in E-127 and E-128. |
| Answered by | Team |
| Date | 2026-11-05 |

## Questions for the professor or advisors

These are course questions, not requirement questions.

### P-01: Rubric and dates

| Field | Value |
|---|---|
| Question | What is the rubric, and what are the due dates of the midterm report and the final report? |
| Affects | None directly. Sets the limit for E-01 |
| Feature | 1.3 Project Scope |
| Why we ask | The rubric tells us what "complete" must include for the December demo. |
| Answer | |
| Answered by | |
| Date | |

### P-02: SRS, updated proposal, or both (absorbs part of E-07)

| Field | Value |
|---|---|
| Question | Do you ask for an SRS, an updated proposal (v1), or both? |
| Affects | None directly |
| Feature | 1.1 Purpose |
| Why we ask | The SRS already overrides the proposal. If a v1 proposal is required, it must include the stack change and fix "institutional login", as the REQ-F-02 note says. |
| Answer | |
| Answered by | |
| Date | |

### P-03: Approval of the stack change

| Field | Value |
|---|---|
| Question | Does the change from Supabase and Vercel to Laravel, PostgreSQL in a container and a CTI VM need your approval? |
| Affects | None directly |
| Feature | 2.4 Design and Implementation Constraints, 2.5 Assumptions and Dependencies |
| Why we ask | If approval is needed and denied, the team must justify or undo the change. |
| Answer | |
| Answered by | |
| Date | |

### P-04: Course rule on declaring tools

| Field | Value |
|---|---|
| Question | Does the course require a statement of the tools used to produce code and documents? |
| Affects | Nothing in the SRS. Course policy only |
| Feature | None |
| Why we ask | If required, the team must add the statement to its reports. |
| Answer | |
| Answered by | |
| Date | |

### P-05: Code ownership and license

| Field | Value |
|---|---|
| Question | Which Capstone or UPRM policy decides who owns the code and under which license it is released? |
| Affects | REQ-NF-46 Ownership and license follow UPRM policy |
| Feature | 8.3 Legal, Intellectual Property and Privacy |
| Why we ask | REQ-NF-46 stays Pending until the terms are known. They matter before any long-term deployment at UPRM. |
| Answer | |
| Answered by | |
| Date | |

## Team process (not requirements)

These items are about how the team works in the repository. They do not change any requirement.

### E-23: Backend lead

| Field | Value |
|---|---|
| Question | Who leads the backend work? |
| Answer | |
| Answered by | |
| Date | |

### E-24: First backend task

| Field | Value |
|---|---|
| Question | Who builds and who reviews the first backend task: sign in with Sanctum, and a Check In that creates one session, with a test of simultaneous requests? |
| Answer | |
| Answered by | |
| Date | |

### E-26: Issue, branch and PR for these documents

| Field | Value |
|---|---|
| Question | Who opens the issue for these document changes, sets the milestone and the Capstone project, and creates the branch and the PR? |
| Answer | |
| Answered by | |
| Date | |

### E-27: Lines to add to `.gitignore`

| Field | Value |
|---|---|
| Question | Do we add `.env.*`, `!.env.example`, `/data/real/` and `*.sql` to `.gitignore`? (`.env` is already there.) |
| Answer | Yes, all four. The repository is public, so secrets and real data must never be committed. Not applied yet: the change goes in through a pull request, with the skeleton work (#46, #47) or the SRS update branch. |
| Answered by | Team |
| Date | 2026-10-19 |

### E-28: Protection of `main`

| Field | Value |
|---|---|
| Question | When do we turn on protection of `main`: first a required PR with no direct push, then 1 approved review? |
| Answer | Now. `main` requires a pull request and 1 approval from another member, as announcement #51 says. Turned on 2026-10-19. The rule is not enforced for administrators, so Carlos keeps an emergency bypass. |
| Answered by | Team |
| Date | 2026-10-19 |

### E-29: Write access

| Field | Value |
|---|---|
| Question | When do the other two members get write access to the repository? |
| Answer | Now, so they can push branches for #46 to #48 and review pull requests. Both have write access on this repository since 2026-10-19. |
| Answered by | Team |
| Date | 2026-10-19 |
