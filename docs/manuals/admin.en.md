# Gym Administrator manual

For the secretaries of the Department of Athletic Activities who run the Weight Gym app. It explains the tasks for each term, the team accounts, the backups and what to do if something fails.

[Versión en español](admin.es.md)

## Before you start

- Sign in at `https://gimnasiopesas.uprm.edu/staff` with your email and password. The steps for the first time, a forgotten password and a deactivated account are the same as in the [staff manual](staff.en.md#your-account).
- As an Administrator you see everything the staff see (Active sessions, Find a person, Athlete roster) plus the **Administration** section of the menu. For the staff screens, use the [staff manual](staff.en.md).
- If you go 20 minutes without using the dashboard, the session closes on its own. Sign in again.
- The person who installs the server creates the first Administrator. After that, any Administrator can invite others.

**Notice:** for now email does not leave the server, because the university IT office has not yet authorized it. Until then, in production the athlete registration by email link, the staff invitations and **Forgot your password?** do not work. Meanwhile, the staff register athletes in person and password resets wait. This notice is removed once email works.

## At the start of each term

Do this before the first day of classes:

1. Create the new term (see Terms).
2. Review the athlete roster: add the new athletes and withdraw the ones who left (see Athlete roster).

Without an active term, nobody can get a new authorization. If there is no active term today, the screens say **No active term**.

## Terms

A term is a semester or a summer, with its start and end dates. Authorizations end when their term ends.

### Create a term

1. In the menu, click **Terms**.
2. Click **Create term**.
3. Type the term name, the start date and the end date.
4. Click **Save term**.

The dates cannot overlap another term. If they do, the app tells you which one; fix the dates and save again.

### Correct a term

1. Click **Edit** on the term's row.
2. Change the dates.
3. Click **Save changes**.

The authorizations of that term end on the new end date. Terms are never deleted. To see the earlier ones, click **Show past terms**.

## Athlete roster

The roster is the list of athletes who may use the gym. It is one list that carries over from one term to the next: an athlete stays until you withdraw them. To manage it, click **Manage athletes** in the menu.

### Load the athlete list

When you get the list for a sport:

1. Click **Add athlete**.
2. Type the sport.
3. Type the full name, the full student number (9 digits) and the institutional email of the first athlete.
4. Click **Save and add another**. The sport stays filled in and the form stays open.
5. Repeat steps 3 and 4 for each athlete of that sport.
6. When you are done, click **Close**.

If you see **This number is already on the roster**, that student number belongs to another athlete. Check the number.

The athlete gets access when they register in the app with their student number. The [user manual](user.en.md#register-as-an-athlete) explains how.

### Correct an athlete's details

Click **Edit** on their row, change the details and click **Save changes**.

### Withdraw an athlete

1. Click **Withdraw** on their row.
2. Confirm with **Withdraw athlete**.

Their Gym ID stops working at once and they cannot Check In again. If they are inside, their session stays open until it closes.

To see withdrawn athletes, use the **Withdrawn** filter.

### Reinstate an athlete

1. Filter by **Withdrawn** and click **Reinstate** on their row.
2. Type the reason (at least 10 characters).
3. Click **Reinstate**.

The reason is saved in the audit log. An athlete who already has an active authorization cannot be reinstated.

### Download the roster

1. Click **Download roster**.
2. Choose **Word (.docx)** or **PDF (.pdf)**.
3. Click **Download**.

The file has every athlete, active and withdrawn, with name, sport, student number and institutional email. Keep it somewhere safe: it holds personal data.

## Staff accounts

Each team member has their own account. Never share an account. To manage them, click **Staff accounts** in the menu.

### Add a person to the team

1. Click **Invite**.
2. Type their full name and email.
3. Choose the role: **Staff** for the front desk, **Administrator** for someone who runs the system.
4. Click **Send invitation**.

The person gets an email to create their password. Until then they show as **Invited**. If the email did not arrive, click **Resend invitation**.

### Change the role

Click **Change role**, choose the new role and click **Save**. You cannot change your own role: ask another Administrator.

### Take away a person's access

1. Click **Deactivate** on their row.
2. Confirm with **Deactivate account**.

The person can no longer sign in and their dashboard sign-in ends at once. The account stays on the list as **Deactivated**. To give the access back, click **Reactivate**.

You cannot deactivate your own account. At least one active Administrator must always remain.

## Backups

A backup is a copy of all the app's data and photos. To manage them, click **Backups** in the menu.

The app makes a backup on its own every 2 weeks, at 2:00 AM, and keeps the 2 most recent copies on the server. The screen shows the date of the next automatic backup and how many copies are on the server. The table shows each copy with its date and time in Puerto Rico time; the first row is the last backup.

If the server's disk is lost, the copies kept only there are lost with it. So **every Friday, download a copy** with **Download** and keep it on your computer, outside the server. It is the only copy that survives if the server is lost.

### Make a backup now

Click **Back up now** and wait for it to finish.

### Download the Friday copy

1. Click **Back up now** and wait for it to finish, so the downloaded copy is from today.
2. On the row of the most recent copy, click **Download**.
3. Type a password twice. That password encrypts the file: without it nobody can open it, not even the team that built the app.
4. Click **Download copy**.
5. Keep the file somewhere safe outside the server.
6. Keep only the 2 most recent downloads. When you save a new one, delete the oldest.

Keep the password somewhere safe and apart from the file. It is needed to restore that copy on another server.

### Restore a copy

Restoring replaces **everything** saved after that copy. Do it only if the data was damaged or deleted by mistake. It does not give back what was removed on purpose after that copy: an account a person deleted stays deleted, an access an Administrator revoked stays revoked, an athlete withdrawn from the roster stays withdrawn, an authorization number that was released stays released, and data past its 5-year keep period is deleted again.

1. On the copy's row, click **Restore**.
2. Type `RESTAURAR`.
3. Click **Restore and replace**. Do not close the page.

When it finishes:

- Every session is closed, yours too. Sign in again.
- In **Backups**, the notice **Restored the backup from** and the copy's date shows at the top right. If something failed, **Restore failed** shows instead.
- Password reset links sent before stop working. Anyone who needs one asks for a new one with **Forgot your password?**
- The audit log entries made after the copy are saved in a separate file on the server.

## Schedules

The Administrator loads the gym's hours in **Schedules**, in the menu: the weekly hours, closures and special hours. Without hours, the app shows the gym as closed. If the gym has no weekly hours, the install loads the semester hours, and the Administrator changes them in **Schedules**.

In January the gym opens to everyone. In the app, that only means loading the regular weekly hours in **Schedules**.

## Audit log

The app already records who made each of these changes and when: role changes, deactivated accounts, terms, roster, backups and restores. Nobody can edit or delete those entries. The screen to see them is not in the app yet.

## Not in the app yet

These parts come in a later version, and this manual will be updated with their steps. The ones in the menu do not open yet:

- **Store sync:** bring in the paid memberships from the online store.
- **Accounts:** grant access by hand and revoke access with a reason, also when the Department refunds a membership.
- Release an authorization number that was already used on an account.
- **Notices** and **Information:** the gym's notices and information.
- **Audit log** and **Statistics**.

## If something fails

### What to check

1. Does your computer have internet? Open another web page.
2. Is the address `https://gimnasiopesas.uprm.edu/staff`?
3. Close the tab, open it again and sign in.
4. Try from another computer or from a phone.

If the app does not open anywhere, the server has a problem. You cannot fix that yourself. Until the project is delivered, tell the student team. After delivery, tell the person the Department names, who has administrator access to the server.

Team contact: ____

Person responsible for the server: ____ Phone/email: ____

The university IT office (CTI) only handles the network, the domain, the web ports and email. If the problem is one of those, write to them with the message below.

### What you can do yourself

- Ask the staff to use the paper log (see the [staff manual](staff.en.md#if-the-app-does-not-work)) and keep the sheets.
- If the dashboard opens, download a copy from **Backups** before anyone touches the server.
- Keep the last Friday copy and its password at hand. The person responsible for the server needs them if a new server must be set up.
- If a team member cannot sign in, check their account in **Staff accounts**: it may be deactivated or still waiting on the invitation.
- If no Administrator can sign in, ask the person responsible for the server to create a new Administrator.

### Message for the IT office (CTI)

For network, domain, web port or email problems, copy this message, fill it in and send it:

> Subject: Weight Gym app is down (gimnasiopesas.uprm.edu)
>
> Hello,
>
> The Weight Gym app has not worked since [date and time].
>
> What happens: [for example: the page does not open / it shows an error / it does not let us sign in].
>
> What we tried: another computer and another browser, with the same result.
>
> Meanwhile, the gym is using the paper log. We have the encrypted backup from [date of last Friday] and its password, if needed.
>
> The server steps are in the "Production (CTI VM)" section of the project README: https://github.com/Th3-Minorities/natatorio-gym-app#production-cti-vm
>
> Thank you,
> [Your name], Department of Athletic Activities, [phone]

When the app is back, check that **Active sessions** loads and tell the staff they can stop using the paper log. Then the staff, or you, enter the sheets in **Manual entries** (see the [staff manual](staff.en.md#enter-the-paper-log-in-the-app)).
