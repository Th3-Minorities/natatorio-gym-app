# Wireframe guide

## 1. What this guide is

Use this guide to draw the wireframes for issues #40 to #45. Pick an issue, open its diagrams, and draw the screens in table order with every listed state. If the guide and the [screen map](screen-map.md) disagree, follow the screen map and tell the team.

<nav aria-label="On this page" markdown="1">

**On this page**

[Legend](#2-legend) · [Screen totals](#3-totals) · [Work order](#4-recommended-work-order) · [Issue checklists](#5-the-six-issues) · [Wireframe rules](#6-rules-for-every-wireframe) · [Diagram map](#7-diagram-reading-map) · [Open items](#8-open-items-that-affect-wireframes)

</nav>

## 2. Legend

<details markdown="1">
<summary>Screen IDs, devices, states and codes</summary>

### Screen letters

| Letter | Meaning |
|---|---|
| N | Not signed in: public screens, sign in and registration entry points |
| U | User: a paid member or an athlete, signed in to the User app |
| C | Shared by every signed-in role (C-02 and C-03 require sign in; E-183) |
| S | Staff: a staff account with the Staff role, on the gym dashboard |
| A | Administrator: a staff account with the Administrator role, on the gym dashboard |

### IDs

One letter, a hyphen and two digits, for example `U-01`. IDs never change. A removed screen keeps its number so the other IDs do not shift: A-03 (E-102), A-06 (E-127), N-10, N-12, S-04, A-01, A-02 and A-14 (E-114, E-117) were removed and their IDs are not reused. Do not draw them.

### Device

"Phone" means you design it for a phone first. "Desk" means the gym mostly uses it on the front desk desktop computer, as the gym confirmed (G-06). Desk screens are designed for a desktop browser only, with no phone layout (E-171). "Both" means people use it on phones and on the desk computer.

### Key states

A key state is one version of a screen that you draw on its own. Diagram 7 of the screen map (Standard data states) names the first four; the inventory adds Wait and Special.

| State | What you draw |
|---|---|
| Loading | The screen while data or an action is on its way: a placeholder or a busy button |
| Empty | The screen with nothing to show, for example "no notices". Empty is never an error |
| Error | The message for a failed action or server error, usually with Retry |
| No connection | The persistent top banner; loaded content stays with "not current, updated at TIME"; actions that need the server are disabled with a reason |
| Wait | A limit was reached: "try again at TIME" |
| Special | Anything that only this screen has, for example "link sent to `m***z@upr.edu`" |

### Codes in the tables

| Code | Meaning | Where to find it |
|---|---|---|
| REQ-F-N, REQ-NF-N | A requirement (F functional, NF non-functional) | `docs/requirements/SRS.md` |
| E-N | A team decision, with who decided and when | `docs/decisions/team.md` |
| G-N | A question for the gym, some still open | `docs/decisions/gym.md` |
| M-N | A question for CTI, some still open | `docs/decisions/cti.md` |
| SM-N | A screen map design decision (SM-1 to SM-6, all decided) | [screen map](screen-map.md), "Design decisions to confirm" |
| REG-N | A registration design decision | [registration flows](registration-flows.md) |
| check-in D-N | A Check In design decision | [Check In flows](check-in-flows.md) |
| admin D-N | A staff account and administration design decision | [administration flows](admin-flows.md) |
| WCAG N.N.N | An accessibility rule of WCAG 2.2 | screen map section 11 |

</details>

## 3. Totals

| Issue | Name | Screens |
|---|---|---|
| #40 | Registration screens | 6 |
| #41 | Check In and Gym ID screens | 2 |
| #42 | Sign in and account screens | 12 |
| #43 | Staff screens | 4 |
| #44 | Content screens and analytics | 7 |
| #45 | Administration screens | 9 |
| | Total | 40 |

Changes from the original issue lists: A-03 Administration menu was removed (E-102), and U-09 My visits was added to #42 (E-105). On 2026-11-05 N-04 (athlete registration) left #40 because registration is one screen (E-153). On 2026-11-04 N-10 and S-04 (in-person registration, E-117) left #40, N-12 (recovery code, E-114) left #42, A-01 and A-02 (PIN, E-114) left #43, and A-14 (Security, E-114) left #45. A-15 Staff accounts, A-16 Backups and A-17 Manual entries joined #45. A-06 (file upload, E-127) left #45 and A-07 became the Store sync screen. The total is 40.

## 4. Recommended work order

Proposed; the team can change it.

| Step | Issue | Why at this point |
|---|---|---|
| 1 | #42 Sign in and account | It holds the app frame of screen map diagram 6 (top bar, no-connection banner, bottom tabs, side menu) and the entry screens N-01, N-02 and N-11. Most other flows start from these screens or return to them. |
| 2 | #41 Check In and Gym ID | U-01 is the Check-in tab. C-01 is on Gimnasio for Users and on S-01 for the dashboard (E-164). |
| 3 | #43 Staff | S-01 is the gym dashboard home: the menu with the Staff items and, for Administrators, the Administrator items. S-03, also in #43, opens from S-01, and every A screen opens from the S-01 menu. |
| 4 | #40 Registration | The registration flows end on U-01, drawn in step 2. U-07, in this issue, reuses the Check-in tab; C-01 stays on Gimnasio. |
| 5 | #44 Content and analytics | C-02 to C-05 sit behind the tabs and the dashboard menu, which exist by now. A-10 to A-12 need the S-01 menu from step 3. |
| 6 | #45 Administration | Every A screen opens from the S-01 menu for Administrators from step 3. |

If you work in parallel, the gym dashboard is its own path (E-65, E-124), so one person can take the User app track (#42, #41, #40: 20 screens) and the other the dashboard track (#43, #45, then #44: 20 screens). The User app issues also hold the dashboard sign-in screen (N-11); S-03 belongs to #43. Where a screen links to one that someone else draws, draw the link as a labeled button.

## 5. The six issues

<nav aria-label="Wireframe issues" markdown="1">

[Sign in and account](#issue-42-sign-in-and-account) · [Check In and Gym ID](#issue-41-check-in-and-gym-id) · [Staff](#issue-43-staff) · [Registration](#issue-40-registration) · [Content and analytics](#issue-44-content-and-analytics) · [Administration](#issue-45-administration)

</nav>

The sections follow the order of section 4. In each table, "Who sees it" is the Roles column of the screen map, "What it must show" is its Purpose, and "States to draw" is its Key states. "Comes from" and "Leads to" come from the navigation diagrams; "none drawn" means the diagrams draw no exit for that screen.

### Issue 42: Sign in and account

You draw 12 screens.

Draw the app frame first (screen map diagram 6). It is not one of the 12 screens, but every User screen sits inside it: a top bar with the persistent no-connection banner and no language button, bottom tabs on the phone (Gimnasio, Check-in, Mi cuenta) and the same destinations on wide screens (E-164). Check-in shows U-01 or U-07. Gimnasio holds C-01, the occupancy by hour (C-05 for Users, E-226) and the machine guide card (U-10), and links to schedules, notices and equipment information. Mi cuenta opens U-03, which links to N-08 and, through its Instalar app row, to N-09 (E-165).

| ID | Screen | Who sees it | What it must show | States to draw | Device | Comes from | Leads to |
|---|---|---|---|---|---|---|---|
| N-00 | Página no encontrada | Everyone | An address the app does not have. Already drawn (Figma 4871:5045 phone, 4874:5290 dashboard), not one of the 12. Phone: the compact header without a back arrow, the title, one line and a button to Mi cuenta (Ir al inicio). Dashboard: a full page without the menu, with a compass icon, the same texts and a button to S-01 | Special: signed out, a dashboard address shows N-11. No data, so it works without connection | Both | An address typed or followed that the app does not have | U-03 (phone, Ir al inicio opens Mi cuenta; signed out, that is N-02); S-01 (dashboard) |
| N-01 | Landing | Not signed in | Choose sign in or register; link to N-08; no Install button (E-165); no schedules, notices or links to them (E-183); purchase, registration prerequisite and help contact are on the N-03 number-entry step (E-184) | Loading: app shell. No connection: banner, sign in and register disabled. Signed in: redirect to home. Language: Spanish / English switch, Spanish by default (E-159) | Phone | Opening the app; U-03 Sign out; U-05 after deletion | N-02, N-03, N-08; a signed-in person goes to the home of diagram 2, 3 or 4 |
| N-02 | Sign in | User | Email and password; "Forgot password" link. No link to N-11 (SM-5) | Loading: button busy. Error: wrong credentials, without saying if the email exists (SRS 3.1). Wait: "try again at TIME" (REQ-F-07). No connection: form kept, submit disabled. Special: "you signed in on another device" (REQ-F-03). Language: the choice made on N-01, kept on the device; the account language applies after sign in (E-159) | Phone | N-01; N-03 when the email already has an account; N-07; N-05 when not signed in here; U-01 when signed in on another device | N-06; after sign in: U-01, U-07 or U-02 |
| N-08 | Privacy notice | Everyone | Notice in Spanish and English, shown before any personal data | Loading. Error. No connection: the notice is static text in the app, so it still shows. Text pending G-24 | Phone | N-01; step 1 of N-03; Mi cuenta | none drawn |
| N-09 | Install help | Everyone | Install button in Chromium browsers; iPhone steps with Share | Special: button hidden without the install event; "already installed" when opened as the installed app. Static, works without connection | Phone | Right after the account is created, and from the Instalar app row of U-03 (E-165) | U-03 Account (back arrow, Continuar, Ahora no) |
| N-06 | Forgot password | User | Ask for a reset link | Loading. Error: server error. No connection. Special: the same answer whether the email exists or not: "if that email has an account, we sent a link" (E-63) | Phone | N-02 | Email with reset link, then N-07 |
| N-07 | Set new password | User | From the reset link: new password | Loading: link check. Error: link expired or used; password rules. No connection | Phone | Email with reset link | N-02 |
| U-03 | Account | User | Name, account email (read only), current authorization and term, language choice (C-06), links to U-04, N-09 (Instalar app row), U-09, U-05, U-06 (only without an active authorization), sign out | Loading. Error. No connection: data marked not current | Phone | Mi cuenta, from U-01 or U-07 | U-04, N-09, U-09, U-05; U-06 only without an active authorization; N-01 (Sign out) |
| C-06 | Language setting | Users and staff accounts | Spanish or English for every text. A setting, not a screen. User registration saves the language chosen on Welcome without another question (E-174); it can be changed later in U-03 preferences. No button in the top bar of the User app (E-64). The gym dashboard may have one (E-104) | Special: one language per account, saved on the account for Users and for each staff account, so a change applies on every computer (E-64); page `lang` changes with the texts. On the dashboard the control may be a setting, a button in the dashboard top bar, or both; the wireframe picks the placement (E-104) | Both | N-01 choice and U-03 preferences (Users); the dashboard (staff accounts) | none drawn |
| U-04 | Emergency contact | User | See and edit the emergency contact at any time; Staff always see the current value (E-79, REQ-F-60) | Loading. Error: name or phone invalid. No connection: save disabled | Phone | U-03 | none drawn |
| U-09 | My visits | User | The User's own past Check Ins, newest first, each with date and time. Location is never shown (REQ-NF-03). It shows the full history, kept 5 years (E-126, E-125) | Loading. Empty: no Check Ins yet. Error: message with Retry. No connection: loaded list stays with "not current, updated at TIME"; with nothing loaded, the no-connection message (SM-6) | Phone | U-03 | none drawn |
| U-10 | Machine guide | User | The list of the gym's machines with a body-zone filter and a search by name; a page per machine with its animation, numbered steps and the muscles it works on a front and back body drawing. Names in English; steps, muscles and zones in the User's language (E-225) | Loading. Empty: "no machines in the guide yet". Empty search: "no machine matches". Error. Without the exercise set: names only | Phone | Gimnasio: machine guide card | none drawn |
| U-05 | Delete account | User | Explain what is deleted and kept, confirm | Error: refused with the reason while an authorization is active. No connection: disabled. Special: after deletion, back to N-01 | Phone | U-03; Mi cuenta of a User with no active authorization | N-01 |
| N-11 | Staff sign in | Staff, Administrator | Email and password of a staff account, on the dashboard path with no link from N-02 (SM-5, E-124) | Loading. Error: wrong credentials. Wait: REQ-F-07. No connection. Special: a deactivated account is refused (REQ-F-88) | Desk | Typing the dashboard address; S-01 Sign out | S-01 (correct password) |

#### Open items for this issue

- N-08 privacy notice text: the team drafts it and the gym approves it (G-24). Draw the layout with placeholder text.
- E-184 keeps the original N-01 Welcome layout. Put the registration prerequisite, "Buy membership" button and help number 265-3866 (G-25) on N-03 at number entry. The store address remains a pending setting (E-92); draw a labeled placeholder and show the button only while a term runs.
- N-06 and N-07 use outgoing mail, which the team assumes is available (E-61). Draw them as normal screens. The issue body still says "only with outgoing mail"; that condition no longer applies.
- U-09: the list shows the full history (E-126). Draw a plain list.
- Dashboard language control (E-104): you pick the placement: a dashboard setting, a button in the dashboard top bar, or both. Each staff account has its own language.
- The issue body calls C-06 "Language switch". The screen map calls it "Language setting" and says it is a setting, not a screen. It still counts in the 12.

#### Diagrams to read

- [Screen map](screen-map.md) 1. Public screens; 2. User with an active authorization; 6. Shared screens and the app frame; 7. Standard data states
- [Administration flows](admin-flows.md) 1. Staff account states (N-11)
- [Administration flows](admin-flows.md) 14. Account deletion when a User asks (what U-05 explains is deleted and kept)
- [Check In flows](check-in-flows.md) 4. Facility session states (its notes describe where U-09 reads its data)

#### Done when (from the issue)

- Every screen listed above has a wireframe, phone size first and desktop where it changes
- Another member approved it in a PR

Desk screen in this issue: N-11. Draw it desktop first.

### Issue 41: Check In and Gym ID

You draw 2 screens.

| ID | Screen | Who sees it | What it must show | States to draw | Device | Comes from | Leads to |
|---|---|---|---|---|---|---|---|
| C-01 | Occupancy card | User, Staff, Administrator | Estimated occupancy with "updated at TIME", on Gimnasio for Users and S-01 for the dashboard (E-164) | Loading: placeholder, no number. Empty: 0 is a real value. Error and no connection: number hidden, "not current" with icon (REQ-NF-26). Polls every 20 to 30 s (check-in D6) | Both | Gimnasio tab; S-01 | C-05 Analytics, today (tap) |
| U-01 | Check In and Gym ID | User with active authorization | Check-in tab. Entry button; Gym ID after a valid Check In; visit-ended confirmation | Empty: no session, Check In button. Loading: obtaining location and submitting; authorization is checked before enabling the button, without a separate verification screen. The backend rechecks the current rules on submit (E-163). Error: no authorization, gym closed, athletes-only period, location denied with instructions, location unavailable, low accuracy, outside boundary, new term photo needed and photo pending. No connection: Check In disabled; Gym ID says "not valid now", shows the last successful update time and stops the elapsed duration. Active: Member or Athlete tag with text and icon, Check In time and elapsed HH:MM:SS, no countdown or term on the card. Ended: cause and total duration; Continue returns to Registra tu entrada when access is still valid, for both roles. Roster removal invalidates athlete access. Athletes-only notice includes the start time for both roles (E-163, E-164) | Phone | After sign in (N-02); saved on N-03, N-05, U-02 or U-08; N-05 Continue | U-02 (new term photo or photo pending); Gimnasio (C-01 to C-05); Mi cuenta (U-03); U-07 when authorization ends; N-02 when signed in on another device |

#### Open items for this issue

- Colors of the "Athlete" and "Member" tags and of the athletes-only theme are the team's choice and are not picked yet (E-75, E-76). Draw the tag with its text and icon, and write a note where the color changes. No colors in the wireframe.
- The rejection texts are written later (E-74). Draw each cause with a draft text that names the cause.
- The issue body lists 7 rejection causes. The screen map adds an eighth, "new term photo needed", which opens U-02 (drawn in #40), and a ninth, "photo pending" (E-118), which also leads to U-02. Draw both as U-01 states too.
- The athletes-only periods themselves are not known yet (G-28). Draw the notice with a placeholder start time.

#### Diagrams to read

- [Screen map](screen-map.md) 2. User with an active authorization; 6. Shared screens and the app frame; 7. Standard data states
- [Check In flows](check-in-flows.md) 1. Check In checks before location (the order of the rejection causes)
- [Check In flows](check-in-flows.md) 2. Check In location checks and session creation
- [Check In flows](check-in-flows.md) 6. Gym ID states: paid member; 7. Gym ID states: athlete
- [Check In flows](check-in-flows.md) 8. Athletes-only notice before Check In and during a session, and its part "Theme color during the athletes-only period"
- [Check In flows](check-in-flows.md) 9. Occupancy counting (C-01 polling)

#### Done when (from the issue)

- Every screen listed above has a wireframe, phone size first and desktop where it changes
- Another member approved it in a PR

### Issue 43: Staff

You draw 4 screens.

The gym dashboard is its own path, not part of the User app (E-65, E-124). Draw its frame on S-01: the menu with the Staff items, the Administrator items (shown to Administrators only, E-114), and the C-01 card. The dashboard does not change color during the athletes-only period (E-76).

| ID | Screen | Who sees it | What it must show | States to draw | Device | Comes from | Leads to |
|---|---|---|---|---|---|---|---|
| S-01 | Active sessions | Staff, Administrator | Home of the dashboard. C-01 card, list of active sessions with name, Check In time, authorization, and time inside, counted from the Check In time, for paid members and athletes (E-170; an athlete's row also shows "athlete", E-99); a Check out action on each row (E-115); search by name; the menu shows the Administrator items only to Administrators (E-114) | Loading. Empty: "no active sessions". Error. No connection: list marked not current, actions disabled. Search is a fresh request, never cached. Also draw the menu as an Administrator sees it (screen map diagram 5) | Desk | N-11 (correct password); S-02 or S-03 after their action | S-02, S-03, S-05; C-02 to C-05 (menu); N-11 (Sign out); for Administrators: A-04 to A-13, A-15 to A-17 |
| S-02 | Person and session detail | Staff, Administrator | Photo from the backend, authorization, waiver acceptance, emergency contact, session; Check out, End early and Void with confirm; Mark photo pending (E-118) | Loading: photo. Error: session already ended or changed by another browser. No connection: actions disabled. Special: only active sessions can be checked out, ended early or voided; no list of past sessions, and past statistics do not change (E-80). With a photo pending: the mark shows, and Check In stays off until the person uploads a new photo and Staff approve it; S-02 shows the new photo with an Approve action (E-168) | Desk | S-01 (tap a session); S-03 (open person) | S-01 (Check out, End early, Void or Mark photo pending, after confirm) |
| S-03 | Person lookup and Staff-assisted Check In | Staff, Administrator | Search by name (paid member) or student number (athlete); compare the photo; confirm Check In; link to S-05 to check the roster | Loading. Empty: no match. Error: cause keys (no authorization, photo required, photo pending, gym closed, athletes-only for paid members). No connection: disabled. Special: person already has an active session, shown instead of a new one; opens with the student number filled in after "Check in" on S-05; the student number is shown in full (E-81) | Desk | S-01 (name not in active sessions, or the Assisted Check In button); S-05 (Check in) | S-01 (photo matches, confirm); S-02 (open person); S-05 (check the roster) |
| S-05 | Athlete roster | Staff, Administrator | Read-only list of the roster records; search by name or student number; "Check in" opens S-03 (E-59) | Loading. Empty: "no records". Empty search: no match. Error. No connection: list marked not current, search disabled. Special: an athlete with an active session shows "Entrada registrada" and the entry time instead of "Check in"; no add, edit or remove controls; search is a fresh request, never cached; the student number is shown in full (E-81). Gym still to confirm (G-09) | Desk | S-01 menu: Roster; S-03 (check the roster) | S-03 (Check in, number filled in) |

#### Open items for this issue

- Front desk devices (G-06): the gym uses a desktop computer. Draw Desk only, with no phone layout for Staff and Administrator screens (E-171).
- S-05 waits on the gym's yes (G-09). Draw it anyway; the team decided it (E-59).
- Dashboard language control (E-104): a setting, a button in the dashboard top bar, or both. Pick it together with whoever draws C-06 (#42).

#### Diagrams to read

- [Screen map](screen-map.md) 4. Staff (staff account with the Staff role); 5. Administrator (staff account with the Administrator role); 6. Shared screens and the app frame; 7. Standard data states
- [Administration flows](admin-flows.md) 1. Staff account states (what Staff and Administrators see)
- [Check In flows](check-in-flows.md) 4. Facility session states (Check out, End early and Void)
- [Check In flows](check-in-flows.md) 5. Staff-assisted Check In
- [Check In flows](check-in-flows.md) 11. Staff check-out and photo pending
- [Check In flows](check-in-flows.md) 10. Staff verification of a Gym ID (active sessions list and roster search)

#### Done when (from the issue)

- Each screen has a desktop wireframe with loading, empty, error, no-connection and applicable special states
- Texts are in Spanish, with room for English
- Another member approved it in a PR

All four screens are Desk. Draw them desktop first.

### Issue 40: Registration

Find the six screens, their states and recovery paths under [Registration and authorization (#40)](wireframes.md#registration-and-authorization-40). N-04 (E-153) was removed: do not draw it.

N-03 and N-05 are wizards inside one page: typed data stays in the page until the final save and is lost on reload (REG-8). Draw each step.

| ID | Screen | Who sees it | What it must show | States to draw | Device | Comes from | Leads to |
|---|---|---|---|---|---|---|---|
| N-03 | Register | Not signed in | One number field for paid members and athletes (E-153). Exactly 9 digits is a student number: an athlete gets "link sent" and continues at N-05. Anything else is an Authorization Number, with no length check. Steps for a paid member: privacy notice, number, masked email, password, photo (take it now or upload it; the screen says it cannot be changed), waiver and emergency contact, final save. Registration inherits and saves the language selected on Welcome; there is no additional language step (E-174). At number entry (E-184), a line says registration needs a paid membership or a roster entry, with help number 265-3866 and a "Buy membership" button that opens the store (no redirect, only while a term runs; the address is a setting, E-126) | Loading: lookup when the number is sent, letters allowed (E-128); if the number is not in the app yet, the lookup asks the store right then (REQ-F-97), and if the store does not answer the message says to try again later; slow mode waits (REG-2). Error: one message for an invalid number, a claimed number and a number from an ended term, with contact number (lookup covers the current term only, REG-9); a 9-digit number not on the roster: not on the roster with contact number (REQ-F-76), plus a line that the student number is only for athletes and a paid member uses the Authorization Number from the receipt email, with the picture of where it is; student number: record claimed, link request limit (1 link every 5 minutes and 5 per day for each student number, REG-7); per-IP pause "try again at TIME"; photo rejected, stays on the photo step with data kept in the page, lost if the page closes (REG-8). No connection: data kept in page, submit disabled. Special: "you already have an account, sign in to add it" with the masked email, for example `m***z@upr.edu`; nothing is claimed (REG-4, REG-3); student number: "link sent to `m***z@upr.edu`", first and last letter before the @ (REG-3) | Phone | N-01 | N-08 (step 1); N-02 (email already has an account); email with athlete link, then N-05 (student number); after the save, signed in: U-01, U-07 or U-02 |
| N-05 | Athlete link landing | Not signed in, or a User | Two modes. From an N-03 link: password, photo (take it now or upload it; the screen says it cannot be changed), waiver and emergency contact, one final save. Registration inherits the language selected on Welcome (E-174). No authorization exists without the photo (E-69). From a U-06 link: the photo step, then the roster record is linked to the account that asked and a confirmation (E-58) | Loading: link check. Error: link expired, already used or replaced, record claimed since (REG-6); photo rejected, back to the photo step with data kept. No connection: data kept, submit disabled. Special (U-06 mode): "record linked to the account `m***z@...`" with Continue when that account is signed in here, Sign in otherwise | Phone | Email link sent from N-03 or from U-06 | N-03 mode: home after the save (U-01, U-07 or U-02). U-06 mode: U-01 (Continue) or N-02 (Sign in) |
| U-07 | No-authorization home | User with no active authorization | Banner on top, Check In shown but grayed out, Authorization Number field, I am an athlete, contact number. Same tabs as U-01; the Check-in tab shows U-07 and occupancy stays on Gimnasio (E-164) | Loading. Error. No connection: field disabled. Special: two banners (E-67, REQ-F-23). Expired: "Your authorization has expired. Renew to use Check In." with the Authorization Number field (U-08) and I am an athlete. Any other cause (revoked, number released, athlete removed from the roster, no current term): "You have no active authorization. Contact the gym." with the contact number and the Authorization Number field (E-97, REQ-F-74). A number that cannot be claimed gets the same message with the contact number. I am an athlete shows under both banners (E-100). Contact number pending G-25 | Phone | Sign in or app open with no active authorization; U-01 when the authorization ends | U-08 (number sent, lookup passes); U-07 again (lookup fails or paused); U-06; Gimnasio links (C-01 to C-05); Mi cuenta (U-03, N-08, U-05) |
| U-08 | Renew with Authorization Number | User with no active authorization | After a valid number: masked email, renewal or type change, photo, confirm | Loading: lookup, save. Error: same messages as N-03. A number whose payment email belongs to another account is accepted: having the number is the proof (E-70). No connection: data kept, submit disabled | Phone | U-07 | U-01 (saved) |
| U-06 | I am an athlete | User with no active authorization | Student number, then "check your institutional email". Nothing is linked yet: the record is linked only when the email link is opened at N-05, where the photo is also saved (E-58) | Loading. Error: not on the roster with contact number (REQ-F-76); record claimed; link request limit (1 link every 5 minutes and 5 per day for each student number, REG-7). No connection: submit disabled. Special (end state): "check your institutional email `m***z@upr.edu`" | Phone | U-07; U-03 (only without an active authorization) | End state "check your institutional email"; email link, then N-05 in U-06 mode |
| U-02 | New term photo | Athlete in a new term; manual grant without photo; any User whose photo Staff marked pending | Upload the term photo before Check In. Opens at the first app open in the new term, after the roster is found by the student number of the account's last claim (REG-10). It also opens when Staff mark the photo pending (E-118) | Loading: upload. Error: type or size (REQ-NF-24); record claimed by another account, contact number. No connection: upload disabled. Special (photo pending): the new photo replaces the old one during an active authorization; the upload does not clear the mark: Staff approve the new photo on S-02 (E-168) | Phone | Sign in or app open of an athlete in a new term with the photo owed; U-01 (Check In rejected: new term photo needed or photo pending) | U-01 (saved) |

#### Open items for this issue

- Contact number: 265-3866, the office's direct line (G-25). N-03, U-06, U-07, U-08 and the U-02 error show it.
- Store address (E-92): N-03 has a "Buy membership" button while a term runs, with no redirect (E-126). The address is a setting that is not known yet: draw it with a placeholder address. It is the one registration screen for both kinds of person (E-153).
- The athlete flow uses the link sent by email (N-03, N-05, U-06, E-61). The in-person path was removed (E-117).
- U-07 banner texts are drafts; you write the final wording in the wireframe (E-67).
- N-08 privacy notice text (G-24) appears as step 1 of N-03: use placeholder text.

#### Diagrams to read

- [Screen map](screen-map.md) 1. Public screens; 3. User with no active authorization; 7. Standard data states
- [Registration flows](registration-flows.md) 1. Paid member registration
- [Registration flows](registration-flows.md) 4. Athlete registration by email link
- [Registration flows](registration-flows.md) 6. Renewal and type change with a new Authorization Number
- [Registration flows](registration-flows.md) 7. "I am an athlete" inside the account
- [Registration flows](registration-flows.md) 8. Athlete in a new term

#### Done when (from the issue)

- Every screen listed above has a wireframe, phone size first and desktop where it changes
- Another member approved it in a PR


### Issue 44: Content and analytics

You draw 7 screens.

Every A screen also shows Loading, "No connection: actions disabled", and the notice when no term covers today (E-85).

| ID | Screen | Who sees it | What it must show | States to draw | Device | Comes from | Leads to |
|---|---|---|---|---|---|---|---|
| C-02 | Schedules | User, Staff, Administrator, signed in (E-183) | Regular hours, special hours, closures, athletes-only slots; "open now" or "closed now" | Loading. Empty: "no schedule published". Error. No connection: loaded content stays with "not current, updated at TIME" (SM-6) | Both | Gimnasio: Horarios; dashboard menu | none drawn |
| C-03 | Notices | User, Staff, Administrator, signed in (E-183) | Current maintenance notices and updates | Loading. Empty: "no notices". Error. No connection: loaded content stays with "not current, updated at TIME" (SM-6) | Both | Gimnasio: Avisos; dashboard menu | none drawn |
| C-04 | Facility information | User, Staff, Administrator | The topics the Administrator saved, in creation order (rules, towel and footwear at first), and the contact number and email (the machines are in the machine guide, REQ-F-104) | Loading. No topics. Empty per topic. Error. No connection: loaded content stays with "not current, updated at TIME" (SM-6). No QR code (E-194) | Both | Gimnasio: information and equipment links; dashboard menu | none drawn |
| C-05 | Analytics | User, Staff, Administrator | A User sees it on Gimnasio as the occupancy by hour: a seven-day bar in a fixed order, with Hoy over today, the usual day of each one (the average occupancy in each opening hour over the last 4 weeks), and for today the people inside in each hour over the usual day, with Hoy and Promedio check boxes, on one scale up to the occupancy limit (E-208, E-226, E-228). Staff and Administrators see the full version: a period list with day, week, month, term and year plus a free date range (E-142), a switch that leaves the paper log out (E-216), and metrics (a) to (g) of REQ-F-61: visits per day and per hour with the peak hour, athletes against student members and employee members, visits per sport. Manual authorizations count as paid members for every rule (E-126); how they show is to confirm. Administrators also see a button to download the chosen period as PDF or Excel; the end-of-term summary is this download with the term chosen (REQ-F-101, E-144) | Loading. Empty: zeros, not an error. Error. No connection: charts already loaded stay with "not current, updated at TIME" (SM-6) | Both | Gimnasio (Users); dashboard menu | none drawn |
| A-10 | Schedules editor | Administrator | Regular hours, special hours, closures, athletes-only slots, Spanish and English text. Each slot repeats weekly or has a concrete date: the regular schedule is written once and exceptions are separate entries (E-90) | Loading. Empty. Error: Spanish text missing. No connection: actions disabled. Slot list pending G-28 | Desk | S-01 menu (Administrators) | none drawn |
| A-11 | Notices editor | Administrator | Create, edit, delete notices in Spanish and English. A help text warns against sensitive data (E-66). Readers must sign in (E-183) | Loading. Empty. Error: Spanish text missing. No connection: actions disabled | Desk | S-01 menu (Administrators) | none drawn |
| A-12 | Facility information editor | Administrator | Add, edit and delete information topics (title and text, Spanish and English), with a confirmation before a delete; edit the gym contact number (E-66) and the optional contact email | Loading. Error: Spanish title or text missing; contact number empty or invalid; email invalid. No connection: actions disabled | Desk | S-01 menu (Administrators) | none drawn |

#### Open items for this issue

- The athletes-only periods are not known yet (G-28). Draw the slot type in C-02 and A-10 with placeholder times.
- C-05 metrics (a) to (g) are for Staff and Administrators and are listed in REQ-F-61 in the SRS. Draw aggregated counts only (issue scope). Administrators get one download button (PDF or Excel) for the chosen period; the end-of-term summary is that download with the term chosen (REQ-F-101, E-144).

#### Diagrams to read

- [Screen map](screen-map.md) 2. User with an active authorization (tabs); 4. Staff (menu); 5. Administrator (A-10 to A-12); 6. Shared screens and the app frame; 7. Standard data states
- [Administration flows](admin-flows.md) 16. Schedules, closures, notices and facility information
- [Administration flows](admin-flows.md) 9. No term for the current date (the notice on every A screen)

#### Done when (from the issue)

- Every screen listed above has a wireframe, phone size first and desktop where it changes
- Another member approved it in a PR

Desk screens in this issue: A-10, A-11 and A-12. Draw them desktop first.

### Issue 45: Administration

You draw 9 screens. A-03 (E-102), A-06 (E-127) and A-14 (E-114) were removed: do not draw them.

Every A screen also shows Loading, "No connection: actions disabled", and the notice when no term covers today (every error names that reason, E-85).

| ID | Screen | Who sees it | What it must show | States to draw | Device | Comes from | Leads to |
|---|---|---|---|---|---|---|---|
| A-04 | Academic terms | Administrator | List, create and edit terms. No delete button: terms are never deleted, and a term created by mistake is fixed by editing it (E-107) | Loading. Empty: no terms, notice. Error: dates in wrong order; overlap names the other term. Special: no delete states; an edit is never blocked when records fall outside the new dates; records keep their term and only the end date of their authorization follows the new term end (E-88). No connection: save disabled | Desk | S-01 menu (Administrators) | none drawn |
| A-05 | Athlete roster | Administrator | List, add, edit and remove roster records by hand: name, sport, student number, institutional email. There is no file import (E-116). Athletes are added one at a time with a quick form: after saving, the form stays open and empty for the next athlete, except the sport, which keeps the last value; the current sport shows large at the top ("Adding athletes of: Volleyball") (E-139). Reinstate an athlete removed by mistake | Loading. Empty: no records yet. Error: repeated student number; Reinstate refused when the person already has an active authorization in that term (E-94). Special: the student number is shown in full (E-81); removal confirm says the Gym ID stops being valid at once. Reinstate returns the revoked authorization to active; it needs a reason of at least 10 characters (E-86) and writes an audit log entry (E-95) | Desk | S-01 menu (Administrators) | none drawn |
| A-07 | Store sync | Administrator | See when the last sync ran and its counts (orders created, updated, revoked and skipped), the skipped orders with their reason, and press "Sync now". The read-only key is not shown or edited here (E-127) | Loading: sync running, button busy. Empty: no sync yet. Error: the store did not answer, so nothing changed; show the error and the date of the last good sync. Special: a skipped order shows its reason (outside every term, Authorization Number used by another order, invalid field). No connection: Sync now disabled | Desk | S-01 menu (Administrators) | none drawn |
| A-08 | Accounts | Administrator | Find an account by name or email; see authorizations; grant manual, revoke (each with a reason; revoke is also how a refunded membership is handled, E-120); delete on the User's request after the Administrator confirmed in person, with identification, at the gym (E-89) | Loading. Empty: no match. Error: grant refused (term ended, or the person already has an active authorization in that term, E-94); reason missing or shorter than 10 characters, free text written to the audit log (E-86); delete refused with an active authorization. Special: a manual authorization counts as a paid member for every rule (E-126); the User is asked for the term photo on U-02 before Check In (E-69) | Desk | S-01 menu (Administrators) | none drawn |
| A-09 | Release Authorization Number | Administrator | Type the number; see account, email, claim time; confirm. The confirmation text says that releasing a number never deletes the account: only that authorization and its photos go (the term photo and any new photo waiting for approval) (E-106) | Loading. Empty: number not claimed. Special: the release deletes only that authorization and its photos (the term photo and any new photo waiting for approval); the account, its other authorizations and its history stay, also when the claim created the account and it was the account's only authorization. The person signs in, sees U-07 and can claim the correct number (E-87, E-106, admin D12) | Desk | S-01 menu (Administrators) | none drawn |
| A-13 | Audit log | Administrator | Filter by date, action and staff account; roster changes are one of the filters (E-126). Entry with time, staff account, IP address, device, before and after; lookup alerts | Loading. Empty: no entries for the filter. Error | Desk | S-01 menu (Administrators) | none drawn |
| A-15 | Staff accounts | Administrator | List staff accounts with role and status; invite a Staff member by email (name, email); deactivate an account with confirm (REQ-F-88). Accounts are never deleted | Loading. Empty: only the first Administrator. Error: email already used by a staff account. Special: deactivated accounts stay in the list, marked; an invited account shows "invited" until the person sets a password. No connection: actions disabled | Desk | S-01 menu (Administrators) | none drawn |
| A-16 | Backups | Administrator | The date of the last backup; Back up now; Download a backup; Restore a backup already on the server, with confirm. Two backups are kept (E-198) | Loading. Empty: no backup yet. Error: backup or restore failed. Special: the restore asks to type RESTAURAR and says it replaces everything saved after that backup, audit log entries included (the newer entries are first exported to a CSV file), closes every session and empties the cache (E-199). No connection: actions disabled | Desk | S-01 menu (Administrators) | none drawn |
| A-17 | Manual entries | Staff, Administrator | Enter a paper log entry after an outage: find the person, type the entry time and the exit time (E-119). People without an account are entered only as a count for a time block, for example 3 visits on Tuesday from 2 to 4, with no names (E-132). Void a wrong entry with a reason (E-146). Staff use it too, because they wrote the paper log (E-218) | Loading. Empty: no manual entries yet. Error: exit before entry; overlaps another visit of the person; the person had no active authorization that day; a count of zero visits or a block that ends before it starts; the day's totals are already saved (E-133); the entry is already void; a void reason under 10 characters. Special: each add and each void writes an audit log entry with who did it; a voided entry stays in the list, marked, with its reason; counts are part of the visit totals and left out of distinct-people counts. No connection: actions disabled | Desk | S-01 menu (Staff and Administrators) | none drawn |
| A-18 | Machines | Staff, Administrator | The list of machines the guide shows. The Administrator turns on edit mode to remove a machine or opens Añadir máquinas to add one from the machines in the exercise set; Staff see the list only (E-225) | Loading. Empty: "no machines yet". Error. Saved: "we saved the machines", which can be closed | Desk | S-01 menu (Staff and Administrators) | none drawn |

#### Open items for this issue

- Roster (E-116): draw adding, editing and removing records one by one. There is no upload of a list: the department keeps the lists in Word.
- Store sync (E-127): the orders come from the store's API, so there is no file upload and no import history. Draw A-07 with the last sync, its counts and the Sync now button. How long the saved sync rows are kept (REQ-NF-05) does not change the drawing.
- S-01 to A-17 are Desk, desktop only (E-171).
- A-17 is open to Staff too (E-218). Its menu item goes with the Staff items on S-01, not with the Administrator items.

#### Diagrams to read

- [Screen map](screen-map.md) 5. Administrator (staff account with the Administrator role); 7. Standard data states
- [Administration flows](admin-flows.md) 1. Staff account states
- [Administration flows](admin-flows.md) 4. Invite and deactivate staff accounts (A-15)
- [Administration flows](admin-flows.md) 6. WooCommerce store sync (A-07)
- [Administration flows](admin-flows.md) 8. Academic terms (A-04)
- [Administration flows](admin-flows.md) 9. No term for the current date
- [Administration flows](admin-flows.md) 10. Athlete roster: add, edit, remove (A-05)
- [Administration flows](admin-flows.md) 11. Removing and reinstating an athlete mid-term (A-05)
- [Administration flows](admin-flows.md) 12. Manual grant and revoke of an authorization (A-08)
- [Administration flows](admin-flows.md) 13. Release of a claimed Authorization Number (A-09)
- [Administration flows](admin-flows.md) 14. Account deletion when a User asks (A-08)
- [Administration flows](admin-flows.md) 15. Global lookup limit alert (A-13)
- [Administration flows](admin-flows.md) 18. Manual entries from the paper log (A-17)
- [Administration flows](admin-flows.md) 19. Backups (A-16)

#### Done when (from the issue)

- Every screen listed above has a wireframe, phone size first and desktop where it changes
- Another member approved it in a PR

All nine screens are Desk. Draw them desktop first.

## 6. Rules for every wireframe

- Draw every state in the "States to draw" column, including Loading, Empty, Error and No connection where the column lists them. Diagram 7 of the screen map applies to every screen that loads data.
- Phone first for every N screen except N-11, and for every U and C screen. Desk only for S-01 to S-03, S-05, A-04 to A-13, A-15 to A-17 and N-11 (E-171). C screens are used on both. Draw the other size where the layout changes. S-01, S-05 and A-13 are tables that need a wide layout.
- Write the texts in Spanish and leave room for English. Draft texts are fine where the final wording is still open.
- Leave out colors and final visual design: every issue puts them out of scope. Where the design says a color changes (the athletes-only theme, the "Athlete" and "Member" tags), write a note on the wireframe.
- Show every state with text and an icon, never with color alone (REQ-NF-14, WCAG 1.4.1). For example, the Gym ID states active, visit ended, invalid and no connection each have a text label and an icon.
- Without a connection, a persistent banner in the top bar, with text and an icon, stays while there is no connection. Each section shows "updated at TIME". Loaded content stays with "not current". Occupancy shows no number. The Gym ID shows "not valid now" and its clock stops. Actions that need the server are disabled with a reason (SM-6, E-77). The User app goes back to its normal theme color (E-76).
- The User app has no language button in its top bar (E-64, E-104). User registration (N-03, N-05) saves the language chosen on Welcome without another question (E-174); it can be changed in U-03. Before an account exists, N-01 has a Spanish / English switch, Spanish by default, and the choice applies to the screens before sign in (E-159). The gym dashboard may have a language button in its top bar, a setting, or both; each staff account has its own language (E-104).
- The gym dashboard menu shows the Administrator items only to Administrators. There is no padlock, PIN dialog, Lock button or "Administrator mode" bar (E-114).
- Every A screen shows a notice when no term covers today, and every error names that reason (E-85).
- Registration and renewal lookups mask emails with the first and last letter before the @, for example `m***z@upr.edu` (E-72). Staff and the Administrator see the student number in full on every screen they use (E-81), and Staff see the email in full in a person search (E-219).
- Bottom tabs and the Check In button are at least 24 by 24 CSS pixels, and the fixed tab bar must not cover the focused element (WCAG 2.5.8, 2.4.11). The other screen-specific notes are in section 11 of the screen map.

## 7. Diagram reading map

The design documents hold 55 numbered diagrams. Two are removed and keep their numbers: registration flows 5 and administration flows 5. Check In flows diagram 8 also has an unnumbered part, "Theme color during the athletes-only period", listed here as 8b.

| Document | Diagram | Issues that need it |
|---|---|---|
| [Screen map](screen-map.md) | 1. Public screens | #40, #42 |
| | 2. User with an active authorization | #41, #42, #44 |
| | 3. User with no active authorization | #40 |
| | 4. Staff (staff account with the Staff role) | #42, #43, #44 |
| | 5. Administrator (staff account with the Administrator role) | #43, #44, #45 |
| | 6. Shared screens and the app frame | #41, #42, #43, #44 |
| | 7. Standard data states | all six |
| [Registration flows](registration-flows.md) | 1. Paid member registration | #40 |
| | 2. Authorization Number lookup with limits | not needed now |
| | 3. Final step: photo first, then account and claim | not needed now |
| | 4. Athlete registration by email link | #40 |
| | 5. In-person athlete registration by Staff (removed, E-117) | none |
| | 6. Renewal and type change with a new Authorization Number | #40 |
| | 7. "I am an athlete" inside the account | #40 |
| | 8. Athlete in a new term | #40 |
| | 9. Authorization states | not needed now |
| [Check In flows](check-in-flows.md) | 1. Check In checks before location | #41 |
| | 2. Check In location checks and session creation | #41 |
| | 3. Successful Check In | not needed now |
| | 4. Facility session states | #42 (U-09), #43 |
| | 5. Staff-assisted Check In | #43 |
| | 6. Gym ID states: paid member | #41 |
| | 7. Gym ID states: athlete | #41 |
| | 8. Athletes-only notice before Check In and during a session | #41 |
| | 8b. Theme color during the athletes-only period | #41 |
| | 9. Occupancy counting | #41 |
| | 10. Staff verification of a Gym ID | #43 |
| | 11. Staff check-out and photo pending | #43 |
| [Administration flows](admin-flows.md) | 1. Staff account states | #43, #45 |
| | 2. Backend check on every gym request | not needed now |
| | 3. Install command and first Administrator | not needed now |
| | 4. Invite and deactivate staff accounts | #45 |
| | 5. Recovery with the recovery code (removed, E-114) | none |
| | 6. WooCommerce store sync | #45 |
| | 7. Undo of an import (removed, E-127) | none |
| | 8. Academic terms | #45 |
| | 9. No term for the current date | #44, #45 |
| | 10. Athlete roster: add, edit, remove | #45 |
| | 11. Removing and reinstating an athlete mid-term | #45 |
| | 12. Manual grant and revoke of an authorization | #45 |
| | 13. Release of a claimed Authorization Number | #45 |
| | 14. Account deletion when a User asks | #42 (U-05), #45 (A-08) |
| | 15. Global lookup limit alert | #45 |
| | 16. Schedules, closures, notices and facility information | #44 |
| | 17. Audit log entry and supporting data | not needed now |
| | 18. Manual entries from the paper log | #45 |
| | 19. Backups | #45 |
| [Data model](data-model.md) | 1. All tables and links | not needed now |
| | 2. Accounts and access tables | not needed now |
| | 3. Sessions and schedule tables | not needed now |
| | 4. Content and audit tables | not needed now |
| [Architecture](architecture.md) | 1. System context | not needed now |
| | 2. Containers on one host | not needed now |
| | 3. Development on each member's PC | not needed now |
| | 4. Production and demo | not needed now |
| | 5. Request path: one Check In | not needed now |

### Not needed for wireframes now

These diagrams describe the backend, the database or the servers. The issue names come from the "Start here" announcement (Discussion #51).

- Architecture 1 to 3: the project skeleton (#11, split into #46, #47, #48).
- Architecture 4: production on the CTI VM (#31).
- Architecture 5 and Check In flows 3: Check In with location (#17).
- Data model 1 to 4: the database (#13).
- Registration flows 2 and 3: paid member registration (#22).
- Registration flows 9: authorization status and renewal (#24).
- Administration flows 2, 3 and 17: staff accounts, install command and audit log service (#16); diagram 17 also for the database (#13).

## 8. Open items that affect wireframes

| Open item | Screens | What to do meanwhile |
|---|---|---|
| Store address is a setting and not given yet; the store button opens the store and shows only while a term runs (E-92, E-96, E-126) | N-03, number entry (E-184) | Draw the button with a placeholder address |
| Outgoing mail: assumed available (E-61). CTI described a relay through its mail gateway after it authorizes the VM (M-07); the authorization, SPF and DKIM are still open | N-03, N-05, N-06, N-07, U-06 | Draw the mail flows as the normal path |
| Front desk devices (G-06): a desktop computer (E-171) | S-01 to S-03, S-05, A-04 to A-13, A-15 to A-17, N-11 | Draw Desk only |
| Staff see the roster: gym yes pending (G-09) | S-05, S-03 link to S-05 | Draw it as decided (E-59) |
| Privacy notice text (G-24) | N-08; step 1 of N-03 | Placeholder text |
| My visits range and retention (E-105, REQ-NF-05, G-03) | U-09 | Draw a plain list with no promise about the range |
| Tag colors and athletes-only theme color not picked (E-75, E-76) | U-01 and every User screen | No colors; text and icon, plus a note |
| Dashboard language control placement (E-104) | C-06, S-01 top bar | You pick: setting, top bar button, or both. Each staff account has its own language |
| Order of sign in and photo in N-05 U-06 mode (screen map diagram 3) | N-05 | You pick |
| U-07 banner texts are drafts (E-67) | U-07 | Write the final wording in the wireframe |
| Check In rejection texts written later (E-74) | U-01, S-03 | Draft texts that name each cause |
| Store sync layout: the counts and the skipped orders list (E-127) | A-07 | Draw the screen; the exact columns are your choice |
| Athletes-only periods not given (G-28) | C-02, A-10, U-01 notice | Placeholder times |
| Dashboard in the same codebase as the User app: to confirm (screen map Gaps 11) | S and A screens | No change to the drawings |
| Waiver form: on screen, signature or paper (G-21) | N-03, N-05 | Draw acceptance on screen |
| Users off campus (G-31) | none | Nothing to draw |
| Photo pending: Staff approve the new photo (E-168) | U-02, S-02 | Draw the mark and the upload; the approve state on S-02 is drawn in the Final report |
| End-of-term summary: decided, it is the period download with the term chosen (REQ-F-101, E-144) | C-05 | Draw the download button for Administrators |
| Manual entry for a person with no account: decided, they are entered as a count for a time block, with no names (REQ-F-95, E-132) | A-17 | Draw the Without account form: date, start, end and number of visits |
| One registration field (decided, E-153): exactly 9 digits is a student number, anything else is an Authorization Number. A 9-digit number not on the roster gets a message that the student number is only for athletes and points to the Authorization Number in the receipt email, with a picture of where it is | N-03 | Draw the one field and that message |
| Backups panel: last backup, back up now, download, restore (E-198, E-199) | A-16 | Draw as decided |
