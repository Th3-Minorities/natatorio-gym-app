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
2. In **Sport**, open the list and check the athlete's sport. You can check more than one.
3. Type the full name, the full student number (9 digits) and the institutional email of the first athlete.
4. Click **Save and add another**. The sports stay checked and the form stays open.
5. Repeat steps 3 and 4 for each athlete of that sport.
6. When you are done, click **Close**.

If you see **This number is already on the roster**, that student number belongs to another athlete. Check the number.

The athlete gets access when they register in the app with their student number. The [user manual](user.en.md#register-as-an-athlete) explains how.

### Paste the roster

If a sport's list comes in a document, you can paste all of it instead of adding the athletes one by one.

1. Click **Paste roster**.
2. In **Sport**, choose the list's sport. If it is not there, choose **+ Add sport**, type the name and click **Add**.
3. Copy the list's rows and paste them in **Paste the rows**. Each row has the name, the student number (9 digits) and the institutional email, in any order. A table copied from Word works, and so do rows split by commas. The header row does not count.
4. On the right, the app shows what saving would do:
   - **New**: not on the roster yet. They are added with that sport.
   - **Different data**: already on the roster, but with another name, number or email, or without that sport. Each one shows the list's value (**List:**, or **Adds:** for the sport) and the one **In the app:**. To leave one as it is, clear its **Update** mark.
   - **Repeated**: rows with the same number or the same email as an earlier row. Only the first one counts.
   - **With errors**: rows with a missing or wrong value. They show their row number and the error, and they are not saved. Fix them in the pasted text and the app checks them again.
5. At the bottom, the app says how many athletes will be added and how many will be updated. Click **Save changes**.

Athletes already on the roster with the same data do not show in any group. When an athlete is updated, the list's sport is added to the ones they already have: none is taken away. You can paste up to 500 rows at a time.

If you see **The roster changed while you were reviewing the list. Review the rows again.**, someone changed the roster in the meantime. Check the groups and click **Save changes** again.

To go back without saving, click **Athlete roster**, above the title.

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

## Accounts

In **Accounts** you give or take away a person's access. This is for memberships and athletes who already have an account. To manage them, click **Accounts** in the menu. The screen shows the active term.

1. Type a name or email in **Find an account by name or email**.
2. The account shows its **Authorizations by term**, with the source, the status and **Valid until**.

### Give manual access

1. Click **Give manual access** next to the account.
2. Choose the term in **Term not yet ended**.
3. Choose **Student** or **Employee**.
4. Type the **Required reason** (at least 10 characters). It is saved in the audit log.
5. Click **Give manual access**.

Access lasts until the end of the term. The person must upload this term's photo from their phone before Check In: the account shows **Photo required** until then. An account can have only one active authorization per term. If the term already ended, the app says **Term ended** and you can click **Change term**.

### Revoke access

Do it when the Department refunds a membership, or when access was given by mistake.

1. Click **Revoke** on the authorization's row.
2. Type the **Required reason** (at least 10 characters).
3. Click **Confirm revocation**.

The Gym ID stops being valid and the person cannot Check In again. An open visit counts until it ends. The authorization and its history are kept, and the number is not freed. Refunds are made in the payment portal, not in the app.

### Release an authorization number

Use it when someone claimed a number from the wrong account. Once released, the right person can claim it.

1. Find the account that claimed the number and click **Release number** on its active authorization.
2. On **Release Authorization Number**, if the number is not filled in, type it in **Authorization Number** and click **Find number**.
3. Check the account that claimed it.
4. Click **Release authorization**, then **Confirm release**.

Only that authorization and its photos are deleted. The account, its other authorizations and its history are kept.

## Store sync

**Store sync** brings in the paid memberships from the online store. The store syncs on its own at least three times a day. To manage it, click **Store sync** in the menu.

The screen shows the **Current term**, the **Last sync** and the **Store key**. Click **Details** to see how many memberships the last run created, updated and revoked. Orders the sync **Skipped** (for example, a payment date outside every term) are listed under **Skipped orders**.

### Sync now

Click **Sync now** and wait for it to finish.

### Record a refund

When the Department has already refunded an order in the payment gateway:

1. In **Memberships**, click **Mark refund** on the order's row.
2. Check the order and the person.
3. Keep or change the reason (at least 10 characters) and click **Record refund**.

Access is revoked and the number is not freed. The refund shows in **Recorded refunds**.

### Replace the store key

1. Click **Replace** next to **Store key**.
2. Paste the **Consumer key** and the **Consumer secret** of a read-only WooCommerce key.
3. Type **Your password**.
4. Click **Test and save**. The app tests the key with the store before saving it.

## Backups

A backup is a copy of all the app's data and photos. To manage them, click **Backups** in the menu.

The app makes a backup on its own every 2 weeks, at 2:00 AM, and keeps the 2 most recent copies on the server. The screen shows the date of the next automatic backup and how many copies are on the server. The table shows each copy with its date and time in Puerto Rico time; the first row is the last backup.

If the server's disk is lost, the copies kept only there are lost with it. So **every Friday, download a copy** with **Download** and keep it on your computer, outside the server.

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
- In **Backups**, the notice **Restored the backup from** and the copy's date shows at the top right. If something failed, **Restore failed** shows instead and the data stays as it was before the restore.
- If the app does not open again, call the person responsible for the server. Do not restore another copy.
- Password reset links sent before stop working. Anyone who needs one asks for a new one with **Forgot your password?**
- The audit log entries made after the copy are saved in a separate file on the server.

## Schedules

The Administrator loads the gym's hours in **Schedules**, in the menu: the weekly hours, closures and special hours. Without hours, the app shows the gym as closed. If the gym has no weekly hours, the install loads the semester hours, and the Administrator changes them in **Schedules**.

In January the gym opens to everyone. In the app, that only means loading the regular weekly hours in **Schedules**.

### Add a schedule

1. In the menu, click **Schedules**, then **Add schedule**.
2. Choose the **Type**: **Regular hours**, **Special hours**, **Closure** or **Athletes only**.
3. Regular hours repeat every week: choose the **Day**, the **Start time** and the **End time**. Special hours and closures have dates: fill in **Starts** and **Ends**. For **Athletes only**, choose in **When it applies** between **Every week** and **On set dates**.
4. Type the **Text in Spanish** (for a closure, the **Reason for the closure in Spanish**). The **Text in English** is optional.
5. Click **Save**.

A closure ends the open visits when it starts. To change or remove one, click **Edit** or **Delete** on its row. Visits that a closure already ended stay ended.

## Notices and information

The notices and the gym information are what every account reads in **Gym**. The Staff see them in the menu too, but only the Administrator changes them.

### Notices

1. Click **Notices**, then **Create notice**.
2. Type the **Text in Spanish**. The **Text in English** is optional.
3. Choose **Show from**. **Show until** is optional: without it, the notice stays until you delete it.
4. Click **Save notice**.

Each row shows its **Status**: **Showing**, **Scheduled** or **Ended**. Use **Edit** or **Delete** on the row. Do not write personal data: every account can read a notice.

### Information

1. Click **Information**.
2. Click **Edit** on a topic, or **Add topic** for a new one. A topic has a **Title in Spanish**, a **Title in English** (optional) and its text.
3. Click **Save**.

To change the phone number, the email and the membership store link, click **Edit contact and store**. The phone also shows before sign in.

## Machines

The machine guide is the list of machines that members read in **Gym**. Click **Machines** in the menu.

1. Click **Edit machines**.
2. Click **Add machine**, search, pick the machines and click **Add selected**. To take one out, click **Remove** on its row.
3. Click **Save changes**. Nothing changes until you do.

## Statistics

**Statistics** shows the visits and the occupancy. The Staff see it too.

- Choose the period: **Term**, **Year** or **Custom** (type the **Start date** and **End date** and click **Apply**).
- The screen shows visits by month, by day and by hour, the peak hour, the busiest day, visits by membership type and by sport, and occupancy.
- To keep a copy, click **Download this period** and choose **PDF** or **Excel**. Only Administrators see the download.

## Audit log

The app records who made each change and when: role changes, deactivated accounts, terms, roster, backups and restores, access given or revoked, released numbers, store sync, schedules, notices and information. Nobody can edit or delete those entries. To see them, click **Audit log** in the menu.

1. Choose the dates in **From** and **To**, and filter by **Action** or by **Staff account** if you need to.
2. Click an entry to see its **Detail**: the person, who did it, when and the reason.
3. To keep a copy, click **Export** and **Download CSV**. The file has the entries that match the filters.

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
