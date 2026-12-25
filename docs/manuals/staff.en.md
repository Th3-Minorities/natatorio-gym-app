# Front desk staff manual

For the people who work at the front desk of the UPRM Weight Gym. It explains how to use the dashboard on the front desk computer and what to do if the app does not work.

[Versión en español](staff.es.md)

## Your account

Each team member has their own account. An Administrator invites you.

### The first time

1. Open the invitation email and click the link.
2. On **Create your password**, type a password of at least 15 characters twice.
3. Click **Create password**.

If the link no longer works, ask an Administrator to send you a new invitation.

### Sign in and out

1. On the front desk computer, open `https://gimnasiopesas.uprm.edu/staff`.
2. Type your email and password and click **Sign in**.
3. When your shift ends, click **Sign out**, at the bottom of the menu on the left.

If you go 2 hours without using the dashboard, the session closes on its own and you see **Session expired**. Sign in again.

If you forgot your password, click **Forgot your password?**, type your email and click **Send link**. Open the link in the email, type the new password twice and click **Save password**.

If you see **Account deactivated**, ask an Administrator to check your access.

## The menu

The menu on the left has four screens for the staff:

- **Active sessions:** who is inside now. It is the first screen after you sign in.
- **Find a person:** to check in someone who does not have their phone.
- **Athlete roster:** the list of athletes, read only.
- **Manual entries:** to enter the paper log in the app after it was down.

The **General** items are read only for the staff:

- **Schedules:** the gym's hours, closures and special hours.
- **Notices** and **Information:** what members read in the app, including the gym's contact.
- **Machines:** the machines in the guide.
- **Statistics:** visits and occupancy for a term, a year or custom dates.

## Active sessions

This screen shows how many people are inside and the list of people who did Check In. For each person you see the name, the Check In time, the time inside and the type of authorization.

To find someone, type their name in **Search by name**.

### Record a check-out

Do it when the person leaves.

1. Find the person in the list.
2. Click **Check out**.
3. Confirm with **Yes, check out**.

If nobody checks the person out, the session closes on its own 2 hours after Check In.

### See a person

Click a person's name to open **Person and session**. There you see their photo, their student number if they are an athlete, whether their authorization is active, the term, when they accepted the release, their emergency contact and their session.

From that screen you can:

| Button | When to use it |
|---|---|
| **Check out** | The person leaves. The visit is kept |
| **End early** | To correct a session that should have ended earlier. The session ends now and the visit is kept with its real length |
| **Void** | To correct a wrong Check In. The session does not count in occupancy or in visits |
| **Mark photo pending** | The photo does not belong to the person (see below) |

Each button asks you to confirm. If you see **The session changed**, another computer already changed that session: click **Refresh data** before going on. Your action was not applied.

## Assisted Check In

Use it when an authorized person arrives without their phone.

1. Open **Find a person**.
2. Type the member's name, or the full student number for an athlete. Click **Search**.
3. If several people have that name, click **Select** next to the person in front of you.
4. Compare the account photo with the person.
5. If it is the same person, click **The photo matches · Continue**, then **Confirm Check in**.
6. If it is not the same person, click **The photo does not match** (see Photo pending).

For an athlete you can also open **Athlete roster**, search by name or student number and click **Check in** on their row. It takes you to the same photo check.

### When the entry cannot be recorded

| The screen says | What it means |
|---|---|
| No current authorization | The account has no active access. Send the person to the Administration |
| The term photo is missing | The person must upload the term photo from their phone (**Update photo** in Check-in). The staff do not take photos |
| Photo pending an update | The photo is marked as pending |
| Gym closed | No entry can be recorded while the gym is closed |
| Athletes-only hours | A member must wait for general hours |
| Session: Active since (time) | The person is already inside. **View session** opens their session |

If you see **We could not confirm the entry**, refresh the data and check whether the session already exists before you try again.

## Photo pending

Mark the photo as pending when the account photo is not of the person in front of you.

1. On **Person and session**, click **Mark photo pending**. During an assisted Check In, click **The photo does not match**.
2. Confirm.

From then on the person cannot Check In, either with their phone or with your help. The mark does not end a session they already have open.

When the person uploads a new photo from their phone, **Find a person** and **Person and session** show the saved photo and the new one side by side. Compare them with the person in front of you, click **Approve new photo** and confirm with **Approve photo**. The app deletes the old photo for good and the person can Check In again.

If the person uploads another photo before you confirm, the app says so and shows the newer one: look at it again. If you do not approve, the mark stays and the person can upload another photo.

## If the app does not work

First check:

1. That the computer has internet: open another web page.
2. That the address is `https://gimnasiopesas.uprm.edu/staff`.
3. Close the tab, open it again and sign in.

If the app still does not open, tell an Administrator and use the paper log.

### The paper log

While the app does not work, record each entry by hand, as before the app:

1. Check access by hand: the payment receipt with the authorization number for a member, or the athlete list for an athlete.
2. Write down, for each person:
   - the full name,
   - the authorization number or the student number,
   - the date,
   - the entry time,
   - the exit time.
3. Keep the sheets. When the app is back, enter them in the app (see below), then give them to an Administrator, who keeps them.

The app can be down for up to one week without causing a serious problem. If it takes longer, the Administrator follows the "If something fails" section of the [Administrator manual](admin.en.md).

### Enter the paper log in the app

When the app is back, copy each line of the sheets:

1. Open **Manual entries** in the menu and click **New entry**.
2. If the person has an account in the app, pick **With account**. Type their name or student number and pick them from the list.
3. For people with no account, pick **Without account** and enter only how many came in that time block, with no names.
4. Fill in the date and the times, and click **Save**.

Keep in mind:

- A person with an account needs active access on that day. If the app says they had none, enter them with **Without account**.
- A visit cannot overlap another visit of the same person.
- Each entry and each void is written to the audit log with your name.

### Void a wrong entry

1. In **Manual entries**, find the entry and click **Void**.
2. Write the reason, at least 10 characters, and click **Void entry**.

The entry stays in the list as voided and stops counting in the statistics. Nothing is deleted.
