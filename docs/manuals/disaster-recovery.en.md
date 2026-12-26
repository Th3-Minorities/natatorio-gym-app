# Disaster recovery plan

For the director of the Weight Gym and for the person who looks after the server. It says what to do in three cases: the app or its data is damaged, someone breaks into the server, or the server is lost and must be set up again.

Print it and keep one copy at the gym office and one with the person responsible for the server. Do not keep it only on the server.

[Versión en español](disaster-recovery.es.md)

## Who to call

| Role | Name | Phone or email |
|---|---|---|
| Gym director | ____ | ____ |
| Administrator who downloads the Friday copy | ____ | ____ |
| Person responsible for the server | ____ | ____ |
| After-hours contact | ____ | ____ |
| University IT office (CTI) | ____ | ____ |

The gym director is the one who talks to CTI: to report a problem with the network, the domain, the web ports or email, and to ask for a new server. The [Administrator manual](admin.en.md#message-for-the-it-office-cti) has a message ready to send.

## What is saved

Each copy holds the whole database (accounts, authorizations, visits, the roster, schedules, notices and the audit log) and every photo.

| Copy | When | Who makes it | Where it is kept | How many |
|---|---|---|---|---|
| Automatic | The app checks every night at 2:00 AM and makes one when the newest copy is 14 days old | The app | `~/backups` on the server's disk | The 2 newest, counting the manual ones |
| Manual | When an Administrator clicks **Back up now**, and before each app update | An Administrator, or the update | `~/backups` on the server's disk | Same as above |
| Friday download | Every Friday | An Administrator ([steps](admin.en.md#download-the-friday-copy)) | The Administrator's computer, outside the server | The 2 newest |

The Friday download is the only copy outside the server. If the server's disk is lost, the copies in `~/backups` are lost with it.

Not in any copy: the server's settings files and the exercise set of the machine guide. The store key is in the copy, but a new server cannot read it. After a reinstall, the person responsible for the server puts these back.

## Who can open the copies

The copies hold personal data and photos of every person.

- Copies on the server are encrypted with the app's key (`APP_KEY` in `~/app/backend/.env` on the server). Only Administrators can restore or download them, from the **Backups** screen.
- The Friday download is encrypted with a password the Administrator types when downloading (at least 10 characters). Without that password nobody can open it, not even the team that built the app. Keep the password apart from the file.

## How much data can be lost

- **Server still works:** the app goes back to the newest copy on the server. With the Friday routine, that copy is at most a week old. Without it, up to 14 days.
- **Server lost:** the app goes back to the last Friday download, so up to a week of data is lost. If a Friday was missed, more.

Anything entered after the copy must be entered again. Visits made while the app is down go on the paper log and are entered later ([staff manual](staff.en.md#enter-the-paper-log-in-the-app)).

Nobody has timed a restore yet. Write the time of the first yearly test here: ____

## Case 1: the app or the database is damaged

The app shows errors, or data is wrong or missing.

1. The staff switch to the paper log ([staff manual](staff.en.md#if-the-app-does-not-work)).
2. If the dashboard opens, an Administrator downloads a copy from **Backups** before anyone touches the server.
3. If only the data is wrong, an Administrator restores the newest good copy: [Restore a copy](admin.en.md#restore-a-copy).
4. If the app broke right after an update, the person responsible for the server goes back to the earlier version: [Update and roll back](../../README.md#update-and-roll-back). To undo the database changes too, restore the copy the update made.
5. If the dashboard does not open and the server cannot be fixed, follow case 3.

## Case 2: someone broke into the server

There are changes nobody on the team made (check the **Audit log**), unknown accounts, or CTI warns about the server.

1. The gym director tells CTI at once. The staff switch to the paper log.
2. Do not trust the server or the copies on it. Use the last Friday download from before the break-in.
3. The gym director asks CTI for a new server, and the person responsible for the server restores that copy on it, as in case 3. A restore signs everyone out.
4. On the new server, save the store key again with a new key made in the store: [Replace the store key](admin.en.md#replace-the-store-key).
5. Everyone on the team changes their password. This needs the server's email to work.
6. Leave the old server off until CTI says what to do with it.

## Case 3: the server is lost and must be set up again

The hardware failed, the disk was lost, or the server must be reinstalled.

1. The staff switch to the paper log.
2. The gym director asks CTI for a new server, or for the same one wiped clean. The requirements are under "Before you start you need" in [Production (CTI VM)](../../README.md#production-cti-vm).
3. The Administrator gives the person responsible for the server the last Friday download and its password.
4. The person responsible for the server sets up the new server and loads the copy: [Restore on a new server](../../README.md#restore-on-a-new-server). It asks for the password before it installs anything.
5. The person responsible for the server saves the store key again and copies in the machine guide's exercise set.
6. Everyone signs in with the password they had when the copy was made. Then the staff enter the paper log sheets.

## Restore test, once a year

Once a year, the person responsible for the server restores the last Friday download on a test machine, following [Restore on a new server](../../README.md#restore-on-a-new-server), and checks that an Administrator can sign in and that the latest visits are there. Write it down:

| Date | Copy used | Who did it | Time it took | Result |
|---|---|---|---|---|
| ____ | ____ | ____ | ____ | ____ |

## Keep this plan up to date

Read it again when the director, the Administrators or the person responsible for the server change, and fill in the names above.
