# Registration and authorization flows

These diagrams show how a person gets an account and keeps access to the gym: paid member registration, athlete registration, renewal and type change inside the same account, and the states an authorization goes through. They are the base for building the registration and renewal features (issue #5). Sign in and password reset appear only as context. Screen design and texts are out of scope. Requirements come from `docs/requirements/SRS.md` v0.10, with the team decisions up to E-128, sections 3.1 to 3.5 and 3.12, plus REQ-NF-24 and REQ-NF-25. Entity names follow the logical data model in `docs/design/design-notes.md`.

The diagrams use plain words only. Requirement IDs and decision codes are in the "About this diagram" paragraph under each diagram and in [Traceability](#traceability). Where a diagram draws a decision, that paragraph names the item in [Design decisions to confirm](#design-decisions-to-confirm). The diagrams draw the decided options. The limits and the link validity (REG-1, REG-2, REG-6) are still pending.

Two answers are still pending and touch almost every diagram:

- The contact number (REQ-F-73) is 265-3866, the office's direct line (G-25).
- The address of the store page where members pay is a setting the gym still has to give. The number-entry step of N-03 has a "Buy membership" button and help number 265-3866; Welcome keeps its original layout (E-184). The button opens the store while a term runs, with no redirect (E-126, E-153).

Mail is assumed available (E-61). CTI described a path: the server runs a mail service (CTI suggests Postfix) and sends through CTI's mail gateway once CTI authorizes the VM (M-07, answered in principle). The authorization is still to be requested, and SPF and DKIM were not discussed. If CTI does not authorize the VM, the fallback is an external provider, which needs approval (M-11). Every email link depends on it: athlete registration (diagram 4), "I am an athlete" (diagram 7, E-58) and password reset.

Before an account exists, the welcome screen (N-01) has a Spanish / English switch, Spanish by default (E-159). The choice stays on the device, applies before sign in and is saved to the new account without another language step (E-174). After sign in, the account language applies.

<nav aria-label="On this page" markdown="1">

**On this page**

[Diagrams](#diagrams) · [Design decisions](#design-decisions-to-confirm) · [Open questions](#gaps-and-questions) · [Traceability](#traceability)

</nav>

## Diagrams

<nav aria-label="Diagram topics" markdown="1">

[Paid membership](#1-paid-member-registration) · [Number lookup](#2-authorization-number-lookup-with-limits) · [Athlete email link](#4-athlete-registration-by-email-link) · [Renewal](#6-renewal-and-type-change-with-a-new-authorization-number) · [New term](#8-athlete-in-a-new-term) · [Authorization states](#9-authorization-states)

</nav>

### 1. Paid member registration

**Type:** User flow. **Use it to:** build the paid member registration screens and their error messages.

```mermaid
flowchart TD
  START["Open Register<br/>One field for the number<br/>First line: registering needs a paid membership<br/>or a roster entry. Buy membership button opens the store while a term runs.<br/>The store address is a setting"] --> PN["Privacy notice in Spanish and English<br/>text pending from the gym"]
  PN -->|"Continue"| NUM["Type the number in the one field<br/>Authorization Number: any length, letters allowed<br/>Student number: exactly 9 digits"]
  NUM --> KIND{"Exactly 9 digits?"}
  KIND -->|"yes, a student number"| ATH[["Athlete registration<br/>diagram 4"]]
  KIND -->|"no"| LK[["Authorization Number lookup<br/>diagram 2"]]
  LK -->|"invalid, claimed, ended term or not verifiable"| M1["Same message for all of them,<br/>with the contact number<br/>and a store button while a term runs"]
  LK -->|"paused by the per-IP limit"| M3["Message: try again at TIME"]
  LK -->|"valid, current term, unclaimed"| MASK["Show the payment email masked<br/>for example m***z@upr.edu"]
  MASK --> HAS{"Payment email already<br/>belongs to an account?"}
  HAS -->|"yes"| REN["Message: you already have an account.<br/>Sign in to add this membership.<br/>Nothing claimed"]
  REN --> SI["Sign in, then diagram 6"]
  HAS -->|"no"| PW["Create a password<br/>minimum 10 characters, no mixing rules,<br/>64 or more allowed, compromised passwords refused"]
  PW --> PH["Take a photo now or upload one<br/>JPEG, PNG or HEIC, up to 10 MB.<br/>Screen says it cannot be changed"]
  PH --> WV["Accept the waiver and give an emergency contact,<br/>name and phone"]
  WV --> FIN[["Final step: save photo, then account and claim<br/>diagram 3"]]
  FIN -->|"photo rejected or not saved"| PF["Stay on the photo step, typed data kept in the page,<br/>message with the cause, retry.<br/>Nothing claimed"]
  PF --> PH
  FIN -->|"number claimed meanwhile"| M1
  FIN -->|"saved"| OK["Account email is the payment email.<br/>Paid authorization for the term of the payment date.<br/>Signed in on this device"]
  M1 -.->|"real owner whose number was taken"| RO["Owner takes the account back with password reset<br/>by email to the payment email.<br/>Or an Administrator releases the number"]
```

**About this diagram:** The person is not signed in; the privacy notice (REQ-NF-25, text pending G-24) comes before any field, and password, photo, waiver and emergency contact stay in the page until the final step sends them in one request (REQ-F-13, F-17, F-60, NF-24, F-26). The screen has one field (REG-14, E-153): exactly 9 digits is a student number and continues in diagram 4; the app looks up anything else as an Authorization Number, with no length check. Messages follow REQ-F-72, F-73, F-18 (invalid or claimed), REQ-F-22 with REG-9 (an ended-term number gets the same message), REQ-F-71 (pause), REQ-F-70 with REG-3 (masking), REQ-F-78 with REG-4 (email already has an account) and REG-8 (photo failure). The first line is E-92 and the store button is E-96 and E-126; the photo step is E-69; the password rules are E-63; the language is inherited from Welcome (E-174), which has a language switch, Spanish by default (E-159). The dotted path is REQ-F-75 (needs mail) and REQ-F-74.

Notes: the term comes from the paid date of the order (REQ-F-22). A person who has just paid registers at once: when the number is not in the app yet, the lookup asks the store right then (diagram 2, REQ-F-97, E-127). The member never types or changes the account email (REQ-F-11). Welcome and all screens before account creation use the language chosen with the switch, Spanish by default. The new account stores that choice (E-159, E-174). The store button appears only while a term runs, because the store sells only then (G-26, E-126). The password rule has no mixing rules and allows at least 64 characters. NIST SP 800-63B-4 asks for at least 15 characters for single-factor passwords; the team chose 10 as a documented deviation for phone use. The compromised-password check is an external call that sends only part of a hash. SRS 2.4 and REQ-NF-51 say so (E-98), and a test must cover the case where that service does not answer (#30).

Note on message M1: When a person paid but the receipt never arrived, the message also gives the procedure (call, visit, bring the receipt) in words the gym writes, with the contact number (G-25). Only Administrators add the person by hand after seeing the receipt, because desk staff change often (E-114, REQ-F-87).

### 2. Authorization Number lookup with limits

**Type:** System flow. **Use it to:** write the backend lookup check, its per-IP and global limits, and their tests.

```mermaid
flowchart TD
  IN["App sends the typed number<br/>not exactly 9 digits"] --> FMT{"Anything typed?"}
  FMT -->|"no"| X0["Form error. No lookup, not counted"]
  FMT -->|"yes"| IPP{"Per-IP pause active?<br/>IPv6 counted per /64 prefix"}
  IPP -->|"yes"| X1["Reject: try again at TIME"]
  IPP -->|"no"| SLOW{"Global slow mode on?"}
  SLOW -->|"yes"| WAIT["Slow this lookup, never block it"]
  SLOW -->|"no"| Q
  WAIT --> Q["Find the number in the stored orders<br/>current term, status completed"]
  Q -->|"not found in this term"| ASK["Ask the store right then<br/>admin-flows section 6, same limits"]
  ASK -->|"store did not answer"| SD["Deny: try again later, with the contact number<br/>not counted as a failed lookup"]
  ASK -->|"answered"| Q2{"Found now, current term, unclaimed?"}
  Q2 -->|"no"| FAIL["Same message plus contact number"]
  Q2 -->|"yes"| GOOD["Return the masked payment email.<br/>Not counted"]
  Q -->|"found, already claimed"| FAIL
  Q -->|"more than one order with this number"| DUP["Deny with contact number"]
  Q -->|"found, current term, unclaimed"| GOOD
  FAIL --> CNT["Count one failed lookup<br/>for this IP and globally"]
  DUP --> CNT
  CNT --> T1{"This IP over its limit?"}
  T1 -->|"yes"| P1["Start the per-IP pause"]
  T1 -->|"no"| T2
  P1 --> T2{"Global failures over the threshold?"}
  T2 -->|"yes, slow mode was off"| P2["Turn slow mode on and write one alert<br/>in the audit log"]
  T2 -->|"no, or already on"| RESP["Send the chosen message to the app"]
  P2 --> RESP
```

**About this diagram:** Backend view of one lookup, used by diagrams 1 and 6. The PWA sends the number when the person submits the field (REQ-F-70). The app does not check the length of the number, because it can change (6 and 7 characters have been seen), and the number can include letters (E-128, E-153). Registration has one field (REG-14, E-153): a number of exactly 9 digits is a student number and goes to diagram 4, so this path only receives other numbers. The lookup reads the imported_memberships rows of the current term (REQ-F-10, E-71). When the number is not there, it asks the store right then and looks again, so a person who just paid registers at once (REQ-F-97, E-127). The ask goes through the same limits, which also protect the store (REQ-F-71, with values in REG-1 and REG-2, pending), and the alert goes to audit_log_entries (REQ-NF-39). The Authorization Number is unique across all orders (E-128).

Notes: a claimed number counts as a failure, so the reply and the counting look the same as for an invalid number (REQ-F-72). A number from an ended term is simply not found in the current term (E-71, REG-9). It gets the same message and counts as a failure. If the database or the store cannot answer, the lookup is denied with a "try again later" message and the contact number (REQ-F-18). It is not counted as a failed lookup. Only orders with status `completed` give access, so an order that is still pending in the store gets the same message. When two orders share a number, the lookup is denied with the contact number, and the sync skips the second order with that number (E-128). The read of 84 orders on 2026-11-04 found no repeated value among the 69 paid ones. The lookup turns the typed number to upper case before it compares, so letter case does not matter (E-167).

### 3. Final step: photo first, then account and claim

**Type:** Sequence diagram. **Use it to:** write the final save endpoint, its transaction and the tests for photo failure and a lost race.

```mermaid
sequenceDiagram
  autonumber
  participant P as PWA
  participant A as Laravel API
  participant F as Private photo storage
  participant D as PostgreSQL
  P->>A: Final submit with number or link token, password, photo, waiver, emergency contact
  A->>D: Check the record is still current term and unclaimed
  alt record no longer valid
    A-->>P: Same message as an invalid number, nothing saved
  else record still free
    A->>A: Check type JPEG, PNG or HEIC and size up to 10 MB
    alt photo rejected
      A-->>P: Photo error with the cause, nothing saved
    else photo accepted
      A->>A: Convert to JPEG, shrink to about 0.5 MB and strip location metadata
      A->>F: Save the photo file
      alt photo not saved
        A-->>P: Photo error, retry, nothing claimed
      else photo saved
        A->>D: BEGIN
        A->>D: Insert users row
        A->>D: Insert waiver_acceptances row
        A->>D: Mark the imported_memberships or roster_records row claimed, UNIQUE
        A->>D: Insert authorizations row with type, term and photo
        alt unique violation, another request won
          A->>D: ROLLBACK
          A->>F: Delete the saved photo file
          A-->>P: Same message as an invalid number
        else all rows saved
          A->>D: COMMIT
          A-->>P: Account ready, start a sign-in session on this device
        end
      end
    end
  end
```

**About this diagram:** One request, used by every registration and renewal path (REQ-F-13, F-17, F-60, NF-24; failure messages follow REQ-F-72). Renewal, type change and "I am an athlete" (diagrams 6 to 8) skip the users and waiver_acceptances rows. For athletes the claimed row is in roster_records and the email link is marked used in the same transaction.

Notes: the photo is stored with the authorization, not the account (design-notes.md). The waiver is stored with the full name and email from the payment record or the roster (REQ-F-60). On any failure the PWA returns to the photo step with the typed data kept in the page, and the password stays only in page memory (REG-8).

### 4. Athlete registration by email link

**Type:** User flow. **Use it to:** build the athlete registration screens, the link email and their error messages.

```mermaid
flowchart TD
  START["Registration screen, diagram 1:<br/>the number typed is exactly 9 digits,<br/>so it is a student number"] --> LIM{"Link request limit hit?"}
  LIM -->|"yes"| X0["Message: try again at TIME"]
  LIM -->|"no"| R{"In the roster?"}
  R -->|"no"| X1["You do not appear as a registered athlete.<br/>Go to Athletic Activities. Contact number.<br/>The student number is only for athletes.<br/>A paid member uses the Authorization Number<br/>from the receipt email, with the picture"]
  R -->|"yes, already claimed"| X2["Record already claimed.<br/>Contact number"]
  R -->|"yes, roster email already has an account"| X3["Show the masked institutional email.<br/>You already have an account.<br/>Sign in and use I am an athlete. Nothing claimed"]
  R -->|"yes, unclaimed"| SEND["Send a link to the institutional email in the record.<br/>Show it masked, for example m***z@upr.edu"]
  SEND --> OPEN["Athlete opens the link"]
  OPEN --> V{"Link state"}
  V -->|"expired"| X4["Link expired. No account.<br/>Ask for a new link"]
  V -->|"used or replaced"| X5["Link already used. No account.<br/>Sign in or ask for a new link"]
  V -->|"record claimed since"| X2
  V -->|"valid"| PW["Create a password<br/>same rules as diagram 1"]
  PW --> PH["Take a photo now or upload one.<br/>Screen says it cannot be changed"]
  PH --> WV["Waiver and emergency contact"]
  WV --> FIN[["Final step, diagram 3"]]
  FIN -->|"photo failed"| PH
  FIN -->|"saved"| OK["Account email is the roster email.<br/>Athlete authorization for the term.<br/>Link marked used. Signed in"]
  X4 --> START
```

**About this diagram:** This link is the only way for an athlete to register: there is no in-person code, and if the link fails the athlete calls the office at 265-3866 (E-117). The student number is typed in the one registration field of diagram 1 (REG-14, E-153). Drawn with the decided option of REG-5 (E-69): only the student number is asked before the link; password, photo and waiver come after the link is opened and are saved together, so there is never an authorization without a photo (E-69; REQ-F-15, NF-25, NF-24, F-26, F-60). The language is inherited from Welcome without another step (E-174); Welcome has a language switch, Spanish by default (E-159). The request limit is REG-7 (E-73) and the link rules are REG-6 (pending); messages follow REQ-F-76, F-73, F-18, SRS 3.3 errors and REG-4 (E-70). The first line is E-92. The link needs mail (assumed available, E-61).

Notes: the account exists only after the final step that follows opening the link (REQ-F-15). The final step checks the link again, so a link that expires while the form is open creates no account. Athletes do not buy a membership (REQ-F-25), but the registration screen is the same for both kinds of person, so the store button of diagram 1 stays on it (E-153). A paid member who types a student number gets the message of X1. The account check comes before the claimed check: when the roster email already has an account, the athlete gets X3 even if the record is claimed (E-70).

Note on message X1: an athlete whom no Administrator has entered yet gets this message. Administrators add athletes to the roster by hand (E-116).

Emails come from a no-reply address (E-126). Team proposal: each email carries the gym contact number (G-25).

### 5. In-person athlete registration by Staff (removed)

Removed by E-117 (2026-11-04), which replaces E-62. Staff no longer generate a one-time code, and the athlete screen to type it (N-10) and the Staff screen (S-04) are gone. Athletes register only with the link sent to the roster email (diagram 4); if it fails they call the office at 265-3866. The section number stays so references from issues and docs resolve.


### 6. Renewal and type change with a new Authorization Number

**Type:** User flow. **Use it to:** build the renewal screen for a signed-in User and its error messages.

```mermaid
flowchart TD
  START["Signed-in User opens the app"] --> ACT{"Active authorization today?"}
  ACT -->|"yes"| CI["Normal home and Check In<br/>other issue"]
  ACT -->|"no, it expired"| HOME["Banner: Your authorization has expired.<br/>Renew to use Check In. Check In grayed out.<br/>Authorization Number field, I am an athlete,<br/>schedules, notices, information, analytics"]
  ACT -->|"no, any other cause"| NOA["Banner: You have no active authorization.<br/>Contact the gym. Check In grayed out.<br/>Authorization Number field, I am an athlete,<br/>contact number"]
  HOME --> NUM["Type the new Authorization Number"]
  NOA --> NUM
  HOME --> ATH["I am an athlete<br/>diagram 7"]
  NOA --> ATH
  NUM --> LK[["Authorization Number lookup<br/>diagram 2"]]
  LK -->|"invalid, claimed, ended term or paused"| MSG["Same messages as in diagram 1,<br/>with the contact number"]
  LK -->|"valid, current term, unclaimed"| MASK["Show the payment email masked"]
  MASK --> EM{"Payment email compared<br/>with the account email"}
  EM -->|"same email"| RN["Renewal, no new account"]
  EM -->|"different"| TC["Type change to paid member, accepted without<br/>checking other accounts: the number is the proof.<br/>Account email does not change"]
  RN --> PH["New photo for this term"]
  TC --> PH
  PH --> FIN[["Final step, diagram 3, without the account<br/>or waiver rows"]]
  FIN -->|"photo failed"| PH
  FIN -->|"number claimed meanwhile"| MSG
  FIN -->|"saved"| OK["New paid authorization active.<br/>Same account and Check In history"]
```

**About this diagram:** The User is signed in and has no active authorization (REQ-F-23). A person has at most one active authorization per term, and a revoked one does not block a new grant or claim in the same term (E-68, E-94). So "I am an athlete" and the Authorization Number field show only in this state. The two banners (E-67) cover expired, and every other cause: revoked, number released or no current term. Both banners show the Authorization Number field (E-97), so a person whose authorization a release removed can claim a number again (REQ-F-74); "I am an athlete" shows under both banners (E-100). A paid member renews this way (REQ-F-78), and an athlete who becomes a paid member uses the same field (REQ-F-20); the lookup is REQ-F-70, F-71, F-72 and the final step is REQ-F-13, F-17, F-26, NF-24.

Notes: the photo cannot be replaced while an authorization is active (REQ-F-26), except when Staff mark it as pending (REQ-F-94, diagram 9). The waiver is not asked again (REQ-F-60). The banner texts are drafts; the final wording is written in the wireframes (REQ-F-23, E-67). Under the other-cause banner, a number that cannot be claimed gets the same message with the contact number (E-97). A signed-in User who types a number whose payment email belongs to another account is accepted (E-70): the number reached an email the person gave, so having it is the proof. The risk is that this holds only if numbers cannot be guessed (E-30), so the lookup limits of diagram 2 still apply. A real owner who finds the number already claimed contacts the gym, and an Administrator can release it (REQ-F-74). A release never deletes the account, even when the number was its only authorization: the person signs in, lands on this screen under the "no active authorization" banner, and can claim the correct number (E-106).

### 7. "I am an athlete" inside the account

**Type:** User flow. **Use it to:** build the "I am an athlete" screen, its link email and its error messages.

```mermaid
flowchart TD
  START["Signed-in User with no active authorization<br/>taps I am an athlete"] --> SN["Type the student number"]
  SN --> LIM{"Link request limit hit?"}
  LIM -->|"yes"| X0["Message: try again at TIME"]
  LIM -->|"no"| R{"In the roster?"}
  R -->|"no"| X1["Not a registered athlete message,<br/>with contact number"]
  R -->|"yes, already claimed"| X2["Record already claimed, contact number"]
  R -->|"yes, unclaimed"| LNK["Send a link to the institutional email in the record.<br/>Show it masked, for example m***z@upr.edu.<br/>Nothing linked yet"]
  LNK --> OPEN["User opens the link"]
  OPEN --> V{"Link state"}
  V -->|"expired"| X3["Link expired. Nothing linked.<br/>Ask for a new link"]
  V -->|"used or replaced"| X4["Link already used. Nothing linked"]
  V -->|"record claimed since"| X2
  V -->|"valid"| PH["Take a photo now or upload one.<br/>Screen says it cannot be changed.<br/>Unless the account already has one for this term"]
  PH --> FIN[["Final step, diagram 3: save photo,<br/>then claim and athlete authorization"]]
  FIN -->|"photo failed"| PH
  FIN -->|"record claimed meanwhile"| X2
  FIN -->|"saved"| OK["Athlete authorization active. Link marked used.<br/>Account email does not change"]
  X3 --> SN
```

**About this diagram:** Decided in E-58 (REG-12): typing the student number links nothing; the roster record is linked only when the link sent to its institutional email is opened (REQ-F-80, REQ-F-15). The link works like the athlete registration link (single use, expires, stored hashed, requests limited; REG-7 is decided, REG-6 is pending) and needs mail (assumed available, E-61). The photo is saved together with the claim on the link page, so there is never an authorization without a photo (E-69). The account already has its password and waiver, so the link page asks only for the photo. Messages follow REQ-F-76 and F-73; the account email does not change (REQ-F-20).

Emails come from a no-reply address (E-126). Team proposal: each email carries the gym contact number (G-25).

### 8. Athlete in a new term

**Type:** User flow. **Use it to:** build the new-term photo prompt and the check that matches the new roster record.

```mermaid
flowchart TD
  START["Athlete opens the app for the first time in a new term,<br/>still signed in or signing in again"] --> T{"Is a term configured for today?"}
  T -->|"no"| X0["Banner as in diagram 6.<br/>No active authorization, no Check In"]
  T -->|"yes"| M{"Still on the roster: record with the student number<br/>of the account's last athlete claim?"}
  M -->|"no"| X1["Banner as in diagram 6.<br/>Not a registered athlete message with contact number"]
  M -->|"yes, claimed by another account"| X2["Contact number.<br/>Administrator checks the claim"]
  M -->|"yes, unclaimed"| PH["Ask for the new term photo.<br/>Check In stays off until it is saved"]
  PH --> FIN[["Final step, diagram 3: save photo,<br/>then claim and athlete authorization"]]
  FIN -->|"photo failed"| PH
  FIN -->|"saved"| OK["Athlete authorization for the new term.<br/>Same account and history. Check In allowed"]
```

**About this diagram:** An athlete on the roster has nothing to renew (REQ-F-25). The only thing the athlete does is upload a new photo before Check In (REQ-F-26, E-116); the waiver is not asked again. Drawn with the decided option of REG-10 (E-69): at the first app open in the new term, the roster is looked up by the student number of the account's last athlete claim. The account and its history are kept (REQ-F-20). The no-term case follows SRS 3.4 errors and the not-on-roster case REQ-F-23 and F-76. A paid member in a new term just sees "expired" and uses diagram 6.

### 9. Authorization states

**Type:** State diagram. **Use it to:** write the authorization status rules, the release action and the revoke by the store sync, and their tests.

```mermaid
stateDiagram-v2
  direction LR
  state "deleted with its term photo" as deleted
  [*] --> active : paid claim, athlete claim, or manual grant by an Administrator (audit for manual)
  active --> expired : term end date passes, any type
  active --> revoked : Administrator revokes (any type, also for a refund), the sync sees the order cancelled or refunded (paid type) (audit), or an Administrator removes the athlete from the roster (athlete type) (audit)
  revoked --> active : Administrator reinstates a roster removal (audit, reason)
  active --> deleted : paid type, number released (audit)
  expired --> deleted : paid type, number released (audit)
  expired --> [*]
  revoked --> [*]
  deleted --> [*]
  note right of deleted
    The account always stays.
    After a release the person lands
    on U-07 and can claim the right number.
    A new claim needs a new photo.
  end note
```

**About this diagram:** One row in authorizations; types are paid, athlete and manual. A person has at most one active authorization per term (E-68, E-94). Transitions marked "audit" write an audit_log_entries row (REQ-NF-39); claims made by the User are not gym actions and write no audit entry. Release (REQ-F-74) deletes the authorization together with both its photos, row and file: the term photo and any new photo waiting for approval (E-57). The import undo that did the same was removed by E-127. The account always stays, also when the deleted authorization was its only one (E-106). Removing an athlete from the roster does not delete anything: the authorization becomes revoked with the reason "removed from roster" (E-93). An Administrator can undo a mistaken removal with Reinstate (E-95).

| Transition | Rule |
|---|---|
| to active | Paid: diagram 1 or 6 (REQ-F-13, F-78). Athlete: diagram 4, 7 or 8 (REQ-F-15, F-25, F-80). Manual: REQ-F-87, audit, reason required as free text of 10 characters or more (E-86). A manual grant is rejected when the person already has an active authorization for the term (E-68, E-94). The User gives the term photo before Check In, as an athlete does (E-69). Reinstate also leads here, see the reinstate row |
| active to expired | End of the term, whatever the purchase date (REQ-F-22). When an Administrator edits the term, the authorization end date follows the new term end (E-88). Backend time decides (REQ-NF-01). Account stays, Check In off (REQ-F-23). No audit entry |
| active to revoked | Administrator revokes by hand (REQ-F-87). Audit, reason required (E-86). This is also how the department's refunds are handled, because refunds are made in the UPR Payment Gateway portal and the store never shows them (E-120) |
| active to revoked, order cancelled or refunded | The store sync sees a known order become `cancelled` or `refunded` (REQ-F-98, E-127). The reason is "order cancelled" or "order refunded". The account and its history stay. Audit (no staff account for a scheduled run) |
| active to revoked, removed from roster | Administrator removes the athlete from the roster (REQ-F-49, F-22). The reason is "removed from roster" (E-93). Gym ID stops being valid at once; the current facility session keeps counting until it ends, and there is no new Check In. Audit (roster change) |
| revoked to active, reinstate | Administrator uses Reinstate on A-05 for an athlete removed from the roster by mistake (E-95). The revoked authorization goes back to active. Audit entry. The reason is required, free text of 10 characters or more, the same rule as a manual grant (E-86, E-95). Reinstate is refused with a message when the person already has an active authorization in that term (E-94). The athlete does not claim the record again. Saving a pasted list also reinstates each withdrawn athlete marked on it, without a typed reason (E-233). |
| to deleted, release | REQ-F-74. Only that authorization and both its photos (row and file) are deleted: the term photo and any new photo waiting for approval. The account and history always stay (E-87, E-57), also when the claim created the account and it was the account's only authorization (E-106). The person signs in, lands on U-07 and can claim the correct number (diagram 6). The number can be claimed again, with a new photo. Audit |

Notes: the data model does not store expired: it is computed from the term end date (data-model section 2). Photo pending is a mark on the authorization, not a status: Check In is refused while it is set (REQ-F-94, E-118). A `cancelled` or `refunded` order makes its authorization revoked at the next sync (REQ-F-98, E-120, E-127). A refund made in the payment gateway portal never reaches the store, so an Administrator revokes it by hand. Manual and athlete authorizations have no imported membership, so release and the sync revoke do not apply to them.

## Design decisions to confirm

REG-1, REG-2 and REG-6 are still **Proposed**; they wait on the team. REG-3, REG-4, REG-5, REG-7, REG-8, REG-9, REG-10, REG-12, REG-13 and REG-14 are **Decided**. REG-11 was decided (E-62) and then removed by E-117. Each decided item keeps its options for the record and says which option was chosen and why. No standard was cited for the pending values because none was checked for this document.

### REG-1: Per-IP limit on failed Authorization Number lookups (REQ-F-71)

**Pending.** How many guesses one IP gets. The chance that one guess hits a valid, unclaimed, current-term number is about U / 1,000,000, where U is how many such numbers exist. U is unknown; 300 is used below only as an example.

| Option | What it means | Tradeoff |
|---|---|---|
| A | 10 failures in 15 minutes, then a 15-minute pause | Up to about 960 guesses a day per IP, about 0.3 hits a day at U = 300. Few real users ever see a pause |
| B | 5 failures in an hour, then pause until the hour ends | About 120 guesses a day per IP, about 0.04 hits a day. Easy to explain |
| C | 5 free failures, then a pause that doubles after each further 5 failures (15 min, 30 min, 1 h, ... up to 24 h). Resets after 24 hours without failures | About 35 guesses a day per IP, about 0.01 hits a day. Same idea as the growing wait of REQ-F-07, so one mechanism can serve both |

Recommendation: C. It gives the fewest guesses and a real user who mistypes 1 to 3 times never sees it. Many campus users may share one public IP, but only failures count, so a shared IP is rarely paused. In all options, IPv6 addresses are counted per /64 prefix, because one device can use many addresses inside a /64.

### REG-2: Global slow-down on failed lookups (REQ-F-71, E-53)

**Pending.** The global limit must never block, only slow, and must write an alert entry.

| Option | What it means | Tradeoff |
|---|---|---|
| A | While slow mode is on, the server waits N seconds before answering each lookup | Simplest. Each waiting request holds a PHP worker. A flood can fill every worker and stop the whole app, which is a block in practice |
| B | While slow mode is on, the server answers "check again in N seconds" with a signed ticket. The PWA waits and resends by itself. The server answers only tickets at least N seconds old | No worker is held while waiting. A little more code in the API and the PWA |

Proposed values for both: slow mode turns on when there are more than 100 failed lookups in 10 minutes across all IPs, N = 3 seconds, and it turns off when the count falls below the threshold. One alert entry is written each time slow mode turns on, not one per lookup. Recommendation: B. Honest limit: slowing each lookup does not stop an attacker who uses many IPs in parallel; the per-IP limit and the alert do the real work.

### REG-3: Masking format for emails (REQ-F-70)

**Decided (E-72): B.** The mask shows the first and last letter of the part before the @, for example `m***z@upr.edu`. It also applies to the institutional email shown after the athlete link is sent. The earlier recommendation was A.

| Option | Example for `carlos@upr.edu` | Tradeoff |
|---|---|---|
| A | First character, always 3 stars, full domain: `c***@upr.edu` | Matches the SRS example. Fixed stars hide the length. The domain helps the member recognize the email |
| B | First and last character, full domain: `c***s@upr.edu` | Easier to recognize; shows one more character |
| C | Also mask the domain: `c***@u***.edu` | Shows less; harder to recognize |

How a local part of one or two characters is masked is not decided yet.

### REG-4: Record whose email already has an account, person not signed in (REQ-F-78)

**Decided (E-70): A.** Show the masked email and "you already have an account, sign in to add it". Nothing is claimed. The same rule applies to athletes. Why: it is consistent with E-69, so there is never an authorization without a photo.

| Option | What it means | Tradeoff |
|---|---|---|
| A | Show the masked email and "you already have an account, sign in to add this membership". Nothing is claimed until the person signs in and runs diagram 6 | Keeps one path for renewals, and the new term photo is taken in the same step (REQ-F-26). One more step for the member |
| B | Attach the authorization right away without sign in. Ask for the photo at the next app open before Check In | Fewer steps. Safe, because access goes to the payer's account, but it needs an "active without photo" case that every Check In path must check |

For athletes, if the roster email already has an account, the athlete signs in and uses "I am an athlete" (diagram 4).

### REG-5: Where athletes enter password, photo and waiver (REQ-F-15)

**Decided (E-69): B.** Only the student number before the link; the page opened from the link asks for password, photo and waiver. This follows from E-69 (everything is saved together on the link page) and the screen map draws it the same way; the team did not answer it directly. Why: the person who sets the password is the one who reads the institutional email.

| Option | What it means | Tradeoff |
|---|---|---|
| A | Before the link: the athlete fills everything, the server keeps it as a pending registration, and opening the link creates the account | One sitting. But anyone can type an athlete's student number, which is not secret, and set the password and photo. If the real athlete then opens the link, the account belongs to that other person. Also stores photos of people not yet checked, which needs a cleanup task |
| B | After the link: only the student number before; the page opened from the link asks for password, photo and waiver | The person who sets the password is the one who reads the institutional email. No pending personal data. The athlete may switch device between steps |

Drawn in diagram 4.

### REG-6: Athlete link validity

**Pending.**

| Option | Validity | Tradeoff |
|---|---|---|
| A | 1 hour | Short exposure. Students who do not check institutional email right away must ask again |
| B | 24 hours | Covers checking email later the same day. The link only works for the holder of the institutional mailbox |
| C | 7 days | Fewest repeat requests; a forgotten link stays usable for a long time |

Recommendation: B. In every option the link is single use, a new link cancels the earlier one, the token is stored hashed, and it is checked again in the final step.

### REG-7: Limit on athlete link requests (not in the SRS)

**Decided (E-73): A.** At most 1 link every 5 minutes and 5 a day per student number. The registration screen and the "I am an athlete" screen get a "link request limit" state. Why: it stops someone from flooding an athlete's mailbox by typing the student number.

| Option | What it means | Tradeoff |
|---|---|---|
| A | Per student number: at most 1 link every 5 minutes and 5 a day | Stops someone from flooding an athlete's mailbox by typing the student number |
| B | No limit, as the SRS is today | Less code. Any visitor can make the system send many emails to one athlete and spend the CTI mail quota |

### REG-8: What the user sees when the photo or the final step fails (REQ-F-13)

**Decided (team, 2026-10-17): A.** One submit at the end. On failure the person returns to the photo step with the typed data kept in the page, sees the cause and retries. Closing the page loses the data, and the number stays free. The password is kept only in page memory, never in browser storage. Why: it is the simplest option and nothing is stored on the server until the end.

| Option | What it means | Tradeoff |
|---|---|---|
| A | One final request with everything (diagram 3). On failure the user stays on the photo step with the typed data kept in the page, sees the cause (wrong type, over 10 MB, could not be read, server error) and retries. Closing the page loses the data; the number stays free | Simplest. Nothing stored on the server until the end. The photo error shows only at the end |
| B | Upload the photo first to a temporary area, get a reference, and send the rest with that reference at the end | Photo errors show earlier. Needs temporary files and a task that deletes abandoned ones |

### REG-9: Message for an Authorization Number from an ended term (SRS 3.2 errors)

**Decided (E-71): A.** The same message as an invalid or already claimed number. The lookup reads the current term's orders. The message can still carry the contact number and a button to the store while a term runs (Proposed, E-92, E-96). Why: the system should not keep track of every number ever used. A number that is not valid now is simply not valid. (E-128 made the number unique across all orders, but the lookup still answers only for the current term.)

| Option | What it means | Tradeoff |
|---|---|---|
| A | Same message as REQ-F-72 | Reveals nothing. A member with an old receipt does not learn why |
| B | Specific message: this membership was for a term that ended, buy a new one, plus the contact number | Helps real members. It confirms that an old number existed, which gives a guesser nothing to claim |

In both options it counts as a failed lookup (diagram 2).

### REG-10: How an athlete's new-term roster record reaches the account (REQ-F-25, F-26)

**Decided (E-69): A.** At the first app open in the new term, look up the roster by the student number of the account's last athlete claim and ask for the new photo before Check In. Why: no returning User may lose their visit history across terms, and A keeps the same account and history. Option C can split accounts.

| Option | What it means | Tradeoff |
|---|---|---|
| A | At the first app open in the new term, match the roster record by the student number of the account's last athlete claim, then claim it together with the new photo (diagram 3) | Same atomic step as registration. That student number was proven by the email link before. An athlete who never opens the app has no new-term authorization |
| B | When the Administrator saves the new roster, link existing accounts by student number automatically, with no photo yet; Check In stays off until the photo is uploaded | Staff see the athlete as authorized even before the athlete opens the app. Adds an "active without photo" case |
| C | Match by institutional email equal to the account email | Fails for accounts whose email is a payment email (REQ-F-20), and when the roster email changes |

Drawn in diagram 8. Under E-116 the roster is one list, so the same record serves every term; only the authorization and the photo are new each term. See the Gaps note about Staff-assisted Check In.

### REG-11: In-person athlete registration, where the athlete enters the data (REQ-F-77)

**Removed (E-117, 2026-11-04).** The in-person code is gone, so there is no choice to make. Athletes register only with the link sent to the roster email. If it fails, they call the office at 265-3866.


### REG-12: Email link for "I am an athlete" (REQ-F-80)

**Decided (E-58):** the system sends a link to the institutional email in the roster record and links the record only when the link is opened, with the same link mechanism as athlete registration; it needs outgoing mail, which is assumed available (E-61). Drawn in diagram 7.

### REG-13: Language of the welcome and sign-in screens

**Decided (E-159, refined by E-174; replaces E-103).** Welcome (N-01) has a Spanish / English switch, Spanish by default. The choice stays on the device and applies before sign in. Registration saves that choice to the account without another language step. After sign in, the account language applies and can be changed in Ajustes. Drawn in diagrams 1 and 4; diagram 5 is removed.

### REG-14: One registration number field (E-153)

**Decided (E-153, 2026-11-05): B, one field.** The person types a number in one field. Exactly 9 digits is a student number: the app looks it up in the roster and continues the athlete flow (diagram 4). The app looks up anything else as an Authorization Number (diagram 2), with no length check, because the length can change (6 and 7 characters have been seen); letters stay allowed (E-128). Why: fewer screens and fewer choices. Replaces E-112, which had kept two paths earlier the same day.

| Option | What it means | Tradeoff |
|---|---|---|
| A | Keep two paths (E-112, replaced): "I paid for a membership" asks for the Authorization Number, "I am an athlete" for the student number | Each path asks for one number, but there are two screens and one more choice. Paid members are students too and have a student number, so a separate path avoids a wrong number |
| B | One field (CTI suggested it); the system tells the two kinds apart by the number: exactly 9 digits is a student number, anything else is an Authorization Number | One screen and fewer choices. No lookup in both places. A paid member may type a student number: a 9-digit number that is not on the roster gets the message of REQ-F-76 and says that the student number is only for athletes and that a paid member uses the Authorization Number from the receipt email, with the picture of where to find it. The lookup limits (REQ-F-71) cover the one field |

## Gaps and questions

1. **REQ-F-80 lets anyone take an athlete's record.** Resolved by E-58: the record is linked only after the link sent to its institutional email is opened.
2. **"First time they sign in during a new term" (REQ-F-26, E-38) does not fit REQ-F-03.** Sign-in sessions have no inactivity timeout, so an athlete may never sign in again. Resolved (E-69): the trigger is the first app open in the new term, and the roster is looked up by the student number of the last claim (REQ-F-26).
3. **REQ-F-78 does not say what happens when the person is not signed in**, and the athlete flow has no matching rule for a roster email that already has an account. Resolved (E-70, REG-4).
4. **A signed-in User enters a number whose payment email belongs to another account.** Resolved (E-70): the number is accepted without checking the payment email. Diagram 6 draws it.
5. **REQ-F-75 does not cover every case.** When a signed-in User with a different email attaches a number (type change, REQ-F-20), the real owner cannot use password reset, because the payment email is not that account's email. Only the release by an Administrator (REQ-F-74) helps. E-70 makes this case more likely. Whether the release is enough is still open.
6. **Two orders with the same Authorization Number** (REQ-F-10, E-30, G-19). Decided (E-128, which replaces E-71): the number is unique across all orders. Diagram 2 denies the lookup with the contact number when two orders match, and the sync skips the second one. Resolved by the read of 84 orders on 2026-11-04: no value repeats among the 69 paid ones.
7. **No limit on athlete link requests.** Resolved (E-73, REG-7).
8. **Two active authorizations in the same term.** Resolved (E-68, E-94): one active authorization per User per term. A revoked one does not block a new grant or claim. "I am an athlete" shows only when the User has no active authorization, the Authorization Number field is hidden for an active one, and a manual grant is rejected when the person already has an active one (REQ-F-19, F-80, F-87).
9. **Deleted authorizations and analytics.** Release (REQ-F-74) deletes authorizations. In the data model a facility session points only to the User. The paid versus athlete split in REQ-F-61 (e) then needs the facility session to keep the authorization type it was created with. Resolved in the data model: `facility_sessions.authorization_type` keeps the type.
10. **Staff-assisted Check In for an athlete in a new term** (REQ-F-46) who has not opened the app: with REG-10 option A there is no new-term authorization or photo yet, so Staff cannot check them in. Gym to say if that is acceptable. Staff can see the athlete on the roster, which is one list across terms (E-59, E-116), but that alone does not give an authorization, and Staff do not take photos (E-118), so the athlete opens the app and uploads the new photo first.
11. **Athlete removed from the roster by mistake** (REQ-F-49): the authorization becomes revoked with the reason "removed from roster" (E-93). Resolved (E-95): an Administrator uses a Reinstate action on A-05, which returns the revoked authorization to active, writes an audit entry and requires a reason of 10 characters or more, as in E-86 (decided). It is refused with the message "this person already has an active authorization this term" when the person already has an active authorization in that term, for example a paid number claimed after the removal (E-94, E-95); the Administrator revokes the other one by hand if needed. The athlete does not claim the record again.
12. **Link tokens and one-time codes have no entity** in the logical data model (design-notes.md). Resolved (data-model D9, decided by the team 2026-10-19): an email_links table stores the athlete link and the "I am an athlete" link, each with hash, expiry and single use. The in-person code that was a third type was removed by E-117.
13. **A manual authorization is created without a photo** (E-69, diagram 9), while registration never creates an authorization without one (E-69, E-70). The User gives the term photo before Check In. Check In stays off for it until the photo is saved.
14. **Release of a number that was the account's only authorization** (REQ-F-74). Resolved (E-106): the account always stays, without an authorization. The person signs in, sees U-07 and can claim the correct number. Only the authorization and both its photos are deleted: the term photo and any new photo waiting for approval.
15. **Waiver.** Resolved (G-21, 2026-11-04): (a) read and accept on screen, which counts as the signature. The department sends the waiver text. The record stores the account, the time and the version of the text accepted (E-134). Options (b) finger signature and (c) a signed paper are not used.

## Traceability

<details markdown="1">
<summary>Show traceability tables</summary>

| Requirement or decision | Where it appears |
|---|---|
| REQ-F-10 | 2. Authorization Number lookup with limits |
| REQ-F-97 | 1. Paid member registration (notes); 2. Authorization Number lookup with limits (ask the store) |
| REQ-F-98 | 9. Authorization states (revoked by the sync) |
| REQ-F-11 | 1. Paid member registration |
| REQ-F-13 | 1, 3, 4, 5, 6, 7, 8 (final step) |
| REQ-F-15 | 4. Athlete registration by email link; 7. "I am an athlete" inside the account; 9. Authorization states |
| REQ-F-18 | 1. Paid member registration; 2. Authorization Number lookup with limits; 4. Athlete registration by email link |
| REQ-F-20 | 6. Renewal and type change with a new Authorization Number; 7. "I am an athlete" inside the account; 8. Athlete in a new term |
| REQ-F-22 | 1. Paid member registration; 2. Authorization Number lookup with limits (ended term is not found); 9. Authorization states |
| REQ-F-23 | 6. Renewal and type change (banners); 8. Athlete in a new term; 9. Authorization states |
| REQ-F-25 | 8. Athlete in a new term; 9. Authorization states |
| REQ-F-26 | 1, 4, 6, 7, 8 (photo per term) |
| REQ-F-31 (removed) | Import undo removed by E-127; the transition is gone from 9. Authorization states |
| REQ-F-60 | 1. Paid member registration; 3. Final step: photo first, then account and claim; 4. Athlete registration by email link |
| REQ-F-70 | 1. Paid member registration; 2. Authorization Number lookup with limits; 6. Renewal and type change |
| REQ-F-71 | 2. Authorization Number lookup with limits; 1 and 6 (pause message) |
| REQ-F-72 | 1. Paid member registration; 2. Authorization Number lookup with limits; 3. Final step |
| REQ-F-73 | 1, 2, 4, 6, 7, 8 (contact number, pending G-25) |
| REQ-F-74 | 1. Paid member registration (dotted path); 6 (notes); 9. Authorization states |
| REQ-F-75 | 1. Paid member registration (dotted path, needs mail) |
| REQ-F-76 | 4. Athlete registration by email link; 7. "I am an athlete" inside the account; 8. Athlete in a new term |
| REQ-F-77 (removed) | 5. In-person athlete registration by Staff (removed by E-117) |
| REQ-F-78 | 1. Paid member registration; 6. Renewal and type change; 9. Authorization states |
| REQ-F-80 | 7. "I am an athlete" inside the account (email link, E-58); 9. Authorization states |
| REQ-F-91 | 1. Paid member registration; 4. Athlete registration by email link (upfront line and contact number; the store option is on diagram 1 only, E-96) |
| REQ-NF-24 | 1. Paid member registration; 3. Final step; 4, 6 |
| REQ-NF-25 | 1. Paid member registration; 4. Athlete registration by email link |
| REQ-NF-51 | 1. Paid member registration; 4. Athlete registration by email link (password rules and compromised-password check, E-63, E-98) |
| Also shown: REQ-F-17, F-49, F-87, NF-39 | 3. Final step (F-17); 9. Authorization states (F-49, F-87, NF-39); 2 and 5 (NF-39) |
| E-56 (PIN state) | Not in this file |
| E-57 (photos on release; the import undo was removed by E-127) | 9. Authorization states |
| E-58 ("I am an athlete" by email link) | 7. "I am an athlete" inside the account; REG-12; Gaps 1 and 12 |
| E-59 (Staff see the roster read-only) | Gap 10 |
| E-60 (recovery code) | Not in this file |
| E-61 (mail assumed available) | intro; 1, 4, 7; REG-12 |
| E-62 (Staff one-time code) | Replaced by E-117: 5 (removed); REG-11 |
| E-63 (password rules) | 1, 4 |
| E-64, E-174 (language inherited from Welcome and saved at account creation) | 1, 4 |
| E-67 (banners for a User with no active authorization) | 6 |
| E-103 (N-01 and N-02 in Spanish before an account exists; replaced by E-159) | intro; 1, 4; REG-13 |
| E-106 (account kept when a release removes the only authorization) | 6 (notes); 9. Authorization states; Gap 14 |
| E-68, E-94 (one active authorization per User per term) | 6, 7, 9; Gaps 8, 11 |
| E-69 (photo with the registration, athlete data after the link, new term, manual grant photo) | 1, 4, 7, 8, 9; REG-5; REG-10; Gaps 2, 13 |
| E-70 (email already has an account; number accepted for another account's email) | 1, 4, 6; REG-4; Gaps 3, 4 |
| E-71 (ended-term number gets the same message; "unique per term" replaced by E-128) | 1, 2, 6; REG-9; Gap 6 |
| E-72 (email mask) | 1, 4, 7; REG-3 |
| E-73 (athlete link request limit) | 4, 7; REG-7; Gap 7 |
| E-84 (undo, replaced by E-127), E-86, E-87, E-88 (reason, release, term edit) | 9. Authorization states |
| E-92 (upfront line) | 1, 4; intro |
| E-93 (roster removal revokes with a reason) | 9. Authorization states; Gap 11 |
| E-95 (Reinstate on A-05) | 9. Authorization states; Gap 11 |
| E-96 (store placement superseded by E-184) | 1, 4; intro |
| E-97 (Authorization Number field under both banners) | 6 |
| E-98 (compromised-password check described as an external call) | 1 (notes) |
| E-100 ("I am an athlete" under both banners) | 6 |
| REG-8 (failure returns to the photo step, team 2026-10-17) | 1, 3 |
| Data-model D9 (email_links table, team 2026-10-19) | Gap 12 |
| E-116 (one roster; only a new photo each term) | 8. Athlete in a new term; REG-10 |
| E-117 (no in-person code) | 4. Athlete registration by email link; 5 (removed); REG-11; Gap 12 |
| E-118, REQ-F-94 (photo pending) | 6 (notes); 9. Authorization states |
| E-120 (refunds: manual revoke, or the sync for a `refunded` order) | 9. Authorization states (revoke rows and notes) |
| E-127 (paid memberships from the store's API; lookup asks the store) | 1 (notes), 2, 9. Authorization states |
| E-128 (Authorization Number with letters, unique across all orders; length not checked) | 1, 2; REG-14; Gap 6 |
| E-153 (one registration screen and field) | 1, 2, 4; REG-14 |
| E-159 (Spanish / English switch on Welcome, refined by E-174) | intro; 1, 4; REG-13 |
| E-160 (a student number has exactly 9 digits) | 1, 2, 4; REG-14 |
| E-184 (purchase, prerequisite and help on number entry; original Welcome layout) | 1; intro |

</details>
