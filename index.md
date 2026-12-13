---
title: Natatorio Gym App
---

An installable web app for the Weight Gym at the UPRM Natatorio Complex, built as a Capstone project for CIIC 4151 at the University of Puerto Rico at Mayagüez.

<nav aria-label="On this page" markdown="1">

**On this page**

[Overview](#overview) · [Progress](#progress) · [Demo](#demo) · [Next semester](#next-semester) · [How it is built](#how-it-is-built) · [Team](#team) · [Manuals](#manuals) · [Resources](#resources)

</nav>

## Overview

<p id="the-problem">The gym uses paper records and checks paid memberships and the athlete roster by hand. The department estimates about 150 people use the gym each day. The app brings both access checks into one place and keeps payments in the gym's online store.</p>

<p id="how-the-app-solves-it">Members register with an Authorization Number from their payment, and eligible users check in from inside the gym. They can show a digital Gym ID and see current occupancy. Staff verify Gym IDs and check people out. Visits close after two hours if they are still open, and the app saves them for usage statistics. Administrators manage the athlete roster, schedules and notices.</p>

## Progress

| Objective | Status |
|---|---|
| 1. Decide who may enter, from paid memberships and the athlete roster | Done. Paid member and athlete registration, renewal for a new term, and one account per Authorization Number. Paid lookups use test orders until CTI opens the connection to the online store |
| 2. Check In that opens a visit and closes it on its own | Done. Check In with location, the Gym ID, Staff check-out, assisted Check In, the 2-hour close and closures. The location boundary is measured at the gym next semester |
| 3. Show the same occupancy estimate across the app | Done. The User app and the Staff dashboard show the same count |
| 4. Tools for Staff and Administrators | Done. Staff and Administrator accounts, the front desk screens, terms and the athlete roster, hours and closures, notices, User accounts and manual access, backups and restore, and the audit log |
| 5. Gym use statistics | Done. Visits by period, busy and quiet hours, occupancy by hour for Users, and a PDF download for Staff and Administrators. They run on test data until the gym reopens |

## Demo

Three recordings of the app running on test data, with no editing and no sound.

### Dashboard (desktop)

Staff check a person out, find a member and check them in after comparing the photo, and look up an athlete on the roster. An Administrator then goes through terms, the athlete roster, Staff accounts, hours and closures, notices, statistics, User accounts, backups and the audit log.

<video controls preload="none" width="100%" poster="media/poster-1.png" src="media/demo-1.webm"></video>

### Paid member (phone)

A member registers with the Authorization Number from their payment, adds a photo, accepts the waiver and adds an emergency contact. They check in from inside the gym and show their Gym ID, and occupancy goes up by one.

<video controls preload="none" width="320" poster="media/poster-2.png" src="media/demo-2.webm"></video>

### Athlete (phone)

An athlete enters their student number, gets a link at their university email and finishes registration. They check in, and the Gym ID shows that they are an athlete and their sport.

<video controls preload="none" width="320" poster="media/poster-3.png" src="media/demo-3.webm"></video>

## Next semester

The gym was closed this semester for renovations, so these wait until it reopens:

- An acceptance test with the gym staff and real users
- Measuring the location boundary inside the gym
- The load test on the CTI server
- The live connection to the online store, once CTI opens access
- A drawn signature on the waiver

## How it is built

The app uses React, TypeScript and Vite, with a Laravel backend and a PostgreSQL database. It runs with Docker Compose, and for the release it moves to a server from CTI, UPRM's technology office.

## Team

- Carlos J. Pepin Delgado
- Pierre G. Vales Torres
- Viviana V. Ramos Vivoni

## Manuals

In Spanish and English, with a printable PDF of each.

| Manual | Español | English |
|---|---|---|
| Users | [Manual](docs/manuals/user.es.md) · [PDF](docs/manuals/print/manual-user.es.pdf) | [Manual](docs/manuals/user.en.md) · [PDF](docs/manuals/print/manual-user.en.pdf) |
| Staff | [Manual](docs/manuals/staff.es.md) · [PDF](docs/manuals/print/manual-staff.es.pdf) | [Manual](docs/manuals/staff.en.md) · [PDF](docs/manuals/print/manual-staff.en.pdf) |
| Administrators | [Manual](docs/manuals/admin.es.md) · [PDF](docs/manuals/print/manual-admin.es.pdf) | [Manual](docs/manuals/admin.en.md) · [PDF](docs/manuals/print/manual-admin.en.pdf) |
| Developers | [Manual](docs/manuals/developer.es.md) · [PDF](docs/manuals/print/manual-developer.es.pdf) | [Manual](docs/manuals/developer.en.md) · [PDF](docs/manuals/print/manual-developer.en.pdf) |

For the front desk: the [desk card](docs/manuals/print/desk-card.es.pdf), the [paper log sheet](docs/manuals/print/paper-log.es.pdf), and the [guide for when the app fails](docs/manuals/print/admin-if-fails.es.pdf) (in English: [desk card](docs/manuals/print/desk-card.en.pdf), [paper log](docs/manuals/print/paper-log.en.pdf), [if the app fails](docs/manuals/print/admin-if-fails.en.pdf)).

## Resources

- [Source code](https://github.com/Th3-Minorities/natatorio-gym-app)
- [Documentation](docs/README.md)

The elevator pitch video and the final slides will be linked here when they are ready.
