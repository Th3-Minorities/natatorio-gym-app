# API Conventions

Rules every backend route follows, so errors and routes look the same across features. Set up in GitHub issue #47. Requirements: REQ-NF-10, REQ-NF-12.

<nav aria-label="On this page" markdown="1">

**On this page**

[Routes](#1-routes) · [Errors](#2-error-format) · [Database](#3-database-work-laravel-defaults-versus-our-data-model) · [Commands](#4-commands) · [CI](#5-ci) · [Staff sign-in](#6-staff-sign-in-roles-and-the-audit-log) · [Staff accounts](#7-staff-accounts-invitations-and-password-reset) · [Check-out](#8-check-out-and-session-end) · [Terms and roster](#9-academic-terms-and-athlete-roster) · [Manual entries](#10-manual-entries-from-the-paper-log)

</nav>

## 1. Routes

- Every backend route is under `/api`. The proxy sends `/api` to Laravel and everything else to the PWA (architecture.md, D2). Routes go in `backend/routes/api.php`, written without the prefix: `Route::get('/health', ...)` answers at `/api/health`.
- Laravel packages that add their own paths (Sanctum) must be moved under `/api` with their prefix setting (D2).
- Paths use lowercase nouns with hyphens: `/api/check-ins`, `/api/schedule-slots/{id}`.
- Requests and responses are JSON. The PWA sends `Accept: application/json`.
- Dates and times in JSON are ISO 8601 in UTC, ending in `Z`, which is Laravel's default (`2026-10-27T01:00:00.000000Z`). The PWA converts them to Puerto Rico time before showing them, in the format of REQ-NF-38 (`5 nov 2026, 8:30 AM` in Spanish, `Nov 5, 2026, 8:30 AM` in English).
- `/api` responses are never cached by the service worker (REQ-NF-26), except the machine guide animations and still frames (`/api/user/machines/{id}/gif` and `/still`), which never change for an id; they use their own versioned cache.
- The Administrator's lookup of a claimed Authorization Number (A-09) is `POST /api/staff/claims/lookup` with `number` in the JSON body, like `POST /api/user/registration/lookup`, and not a `GET` with the number in the address: nginx logs full URLs and the browser keeps them in its history. Administrators only (`auth:staff`, `staff.active`, `role:admin`). A-08 hands the number to A-09 in the browser history entry, not in `/staff/cuentas/liberar`.
- The same rule holds for the two searches that take a student number: S-03's search is `POST /api/staff/people/search` with `search` in the JSON body, and the roster list that S-05 and A-05 search is `POST /api/staff/roster/search` with `status` and `search` in the body. Neither has a `GET` form. Both are for Staff and Administrators. S-05 hands the student number to S-03 in the browser history entry, not in `/staff/buscar`.
- Searches by name or email follow it too: S-01's search is `POST /api/staff/sessions/search` (`GET /api/staff/sessions` is the plain list and takes no search), and A-08's is `POST /api/staff/users/search`, both with `search` in the JSON body.

### Health check

`GET /api/health` answers `200 {"status":"ok"}` when Laravel is running and can reach the database. If the database does not answer, it returns `503` with the code `database_unavailable`. It shows no versions or other internals.

```powershell
curl http://localhost:8080/api/health
```

## 2. Error format

Every error from an `/api` route has this shape, whatever caused it. It carries a code and no text (E-154):

```json
{
  "error": {
    "code": "validation_failed",
    "details": { "email": ["required"], "password": ["min"] }
  }
}
```

| Field | Always there | Meaning |
|---|---|---|
| `code` | Yes | Stable, snake_case, no dots. Start with the feature when it helps: `check_in_location_denied`. The PWA decides what to do and what to show based on this. Once released, a code never changes meaning or name |
| `details` | No | Extra data. For `validation_failed`, it maps each field to a list of rule codes in snake_case, such as `required` or `min`. It holds no text |
| `debug` | Only with `APP_DEBUG=true` | Exception class, message and file, for developers. Never on in production |

The API sends no text for the person. The PWA holds the only texts, in `frontend/src/i18n/es.ts` and `en.ts`, under `errors.<code>` and `validation.<rule>`, and shows them in the account language. If the PWA gets a code it has no text for, it shows the general `bad_request` text, or `server_error` for a 5xx status. For an unknown rule it shows a general "check this field" text.

The backend translates only what does not pass through the PWA, such as emails (REQ-NF-35), using the `locale` of the account it sends to.

The HTTP status still matters (401, 404, 422 and so on). The `code` says exactly which case it is.

### Codes Laravel raises by itself

| Status | Code | When |
|---|---|---|
| 400 | `bad_request` | Malformed request |
| 401 | `unauthenticated` | Not signed in |
| 403 | `forbidden` | Signed in, but not allowed (a Policy said no) |
| 404 | `not_found` | Unknown route or record |
| 405 | `method_not_allowed` | Wrong HTTP method for the route |
| 409 | `conflict` | The data changed in a way that blocks the action |
| 413 | `payload_too_large` | The file or body is too large |
| 419 | `session_expired` | The CSRF token or session expired (Sanctum cookies) |
| 422 | `validation_failed` | A form field is wrong. See `details` |
| 429 | `too_many_requests` | An attempt limit was hit. The `Retry-After` header says how long to wait |
| 503 | `service_unavailable` | The service is down for a moment |
| 500 | `server_error` | A bug or an unexpected failure. The response never shows internals |

### Adding a code for a feature

When a feature has an error the PWA must handle on its own, throw an `ApiException` with a new code:

```php
use App\Exceptions\ApiException;

throw new ApiException('authorization_number_invalid', 422);
```

- Pick a code that names the case, not the screen: `authorization_number_invalid`, not `registration_error`.
- Pass the code as a plain string, as the first argument.
- Add the text to both `frontend/src/i18n/es.ts` and `en.ts`, under `errors.<code>`. A frontend test reads the codes in `backend/app`, `backend/routes` and `backend/bootstrap` and fails if a code has no text in both files. A backend test fails if a code is not snake_case or not a plain string.
- A new validation rule works the same way: add `validation.<rule>` to both files. A rule object is named by its class name in snake_case, for example `password` for `Password::min(15)->uncompromised()`.
- `ApiException` errors are expected, so they are not written to the error log.
- List the new code in the OpenAPI contract for that route.
- Do not use `abort(404, 'text')` to send text to the person: the API sends no text. Use `ApiException`.

The code is in `backend/app/Exceptions/ApiErrorRenderer.php`, and the tests are in `backend/tests/Feature/ApiErrorFormatTest.php`.

## 3. Database work: Laravel defaults versus our data model

Laravel ships its own tables and names. Some of them clash with `data-model.md`. Check this list before writing the first real migration:

- **`users` migration.** Laravel's default (`0001_01_01_000000_create_users_table.php`) adds `name`, `email_verified_at` and `remember_token`, and a plain unique index on `email`. Our model has no name and no email verification, and it needs `locale`, `current_session_id`, `last_signed_in_at`, `deleted_at` and a unique index on `lower(email)`. Nothing is in production yet, so edit that migration in place instead of adding a second one that alters it.
- **Sessions table.** Laravel calls it `sessions`. Our model calls it `sign_in_sessions`, so it is never confused with `facility_sessions` (the gym visits, open until check-out or 2 hours, E-115). Rename it in the migration **and** set `SESSION_TABLE=sign_in_sessions`, or sign in breaks. Never name a table plain `sessions`.
- **Framework tables we keep.** `migrations`, `cache`, `cache_locks`, `jobs`, `job_batches`, `failed_jobs` and `password_reset_tokens`. `data-model.md` lists most of them. Laravel also creates `cache_locks` and `job_batches`. Do not reuse these names for our own tables.
- **Migration file names.** Create them with `php artisan make:migration`, which stamps the current second, instead of typing a date with `000001`: two branches that typed the same prefix run in the order of the rest of the name. Never rename a migration that may have run in production: the `migrations` table keeps the file name, so Laravel would run it again.
- **No `personal_access_tokens`.** That table is for Sanctum API tokens. We use Sanctum cookies (context.md), so do not publish that migration.
- **Time zones.** Laravel runs in `America/Puerto_Rico` (`config/app.php`, REQ-NF-37), so `today()`, `now()` and scheduled task times are Puerto Rico times. Puerto Rico has no daylight saving time. Do not change it back to UTC: from 8 PM to midnight, UTC is already the next day. The PostgreSQL connection uses the same zone (`config/database.php`), because Laravel sends dates without a zone: if the two ever differ, every `timestamptz` is saved hours off. `TimezoneTest` checks both. Laravel also writes a date in the zone of the Carbon it receives, without converting, so a UTC date from the API (`...Z`) would be saved 4 hours late. Every model uses the `SavesDatesInAppTimezone` trait to convert first (`ModelDatesTest` checks that each model has it). The trait does not cover a Carbon passed as a query value, as in `where('starts_at', '>', $carbon)`: convert it first with `->setTimezone(config('app.timezone'))`. In the database, `$table->timestamps()` makes `timestamp` columns without a time zone in PostgreSQL. The model says `timestamptz`, so use `timestampsTz()`, `timestampTz()` and `softDeletesTz()`.
- **Model names.** Laravel guesses the table from the model class. Every model in the data model guesses right (checked: `FacilityInformation` becomes `facility_information`, `AuditLogEntry` becomes `audit_log_entries`). A new model with a different name may not, so set `$table` when in doubt.
- **`settings`.** Its key is `name`, a string. The model needs `$primaryKey = 'name'`, `$incrementing = false` and `$keyType = 'string'`.
- **`btree_gist`.** The Docker init scripts turn it on in a fresh local database. The CTI database will not run those scripts, so the first migration that needs it must also run `CREATE EXTENSION IF NOT EXISTS btree_gist`.
- **Tests.** Tests run on their own database, `natatorio_gym_test`, never on the development one. `tests/TestCase.php` stops any test run whose database name does not end in `_test`.

## 4. Commands

Run them from the repository root while the containers are up:

| What | Command |
|---|---|
| Install PHP packages | `docker compose exec app composer install` |
| Run migrations | `docker compose exec app php artisan migrate` |
| Fresh database with fake data | `docker compose exec app php artisan migrate:fresh --seed` |
| Seed fake data only | `docker compose exec app php artisan db:seed` |
| All tests | `docker compose exec app php artisan test` |
| One test | `docker compose exec app php artisan test --filter test_health_check_answers_ok_when_the_database_is_reachable` |
| Lint (code style) | `docker compose exec app composer lint` |
| Fix code style | `docker compose exec app vendor/bin/pint` |
| Create the first Administrator | `docker compose exec app php artisan staff:create-admin --name="Ana Rivera" --email="ana@example.com"` |
| Give an Administrator a new password | `docker compose exec app php artisan staff:create-admin --reset --email="ana@example.com"` |
| Clear a sign-in lockout | `docker compose exec app php artisan cache:clear` |

`DatabaseSeeder` calls `FakeDataSeeder`, which creates the development accounts (`admin@example.com` and a test User). Each feature adds its own seeder with fake data only, never real student or payment data (context.md, team rules).

## 5. CI

`.github/workflows/backend.yml` runs on every pull request and on every push to `main`. It builds the same images, starts the containers, then runs lint, migrations, the seeder and the tests. At the end it calls `/api/health` through the proxy. If any step fails, the PR shows a red check.

## 6. Staff sign-in, roles and the audit log

Set up in GitHub issue #16. Requirements: REQ-F-07, REQ-F-52, REQ-F-88, REQ-NF-10, REQ-NF-39.

### Staff sign-in

Staff and Administrators sign in with their own staff account (data-model.md, D13). Laravel keeps it on a separate guard, `staff`, on the `staff_accounts` table, so a staff sign-in and a User sign-in never mix.

The PWA calls `GET /api/sanctum/csrf-cookie` first and then sends the `X-XSRF-TOKEN` header on every POST. Sanctum starts a cookie session only when the page calling the API is on the same address as the API. By default (`config/sanctum.php`, `stateful`) that means the address the request came to, which covers the dev server, the phone tunnel and the UPRM subdomain, plus `APP_URL` and the usual localhost addresses. Setting `SANCTUM_STATEFUL_DOMAINS` replaces that whole list, so leave it unset. A page on another site gets no session, and its sign-in answers `419 session_expired`.

| Route | Who | Answer |
|---|---|---|
| `POST /api/staff/sign-in` | Anyone | `200` with `name`, `email`, `role` and `locale` |
| `POST /api/staff/sign-out` | Staff, Administrator | `204` |
| `GET /api/staff/me` | Staff, Administrator | `200` with `name`, `email`, `role` and `locale` |

The sign-in matches the email in any case.

| Status | Code | When |
|---|---|---|
| 422 | `staff_credentials_invalid` | Wrong email or password, an invited account with no password yet, or the email and password of a User account. They get the same answer on purpose, so nobody can test which emails exist |
| 403 | `staff_account_deactivated` | At sign-in, with the right password, for an account an Administrator deactivated |
| 401 | `staff_account_deactivated` | On any later request, when the account was deactivated while signed in |
| 401 | `staff_session_expired` | 2 hours without activity for Staff, 20 minutes for an Administrator |
| 429 | `too_many_requests` | 10 failed tries for that email, or an IP that used up its 100 (see Attempt limit). `Retry-After` gives the seconds to wait |

### Attempt limit

After 10 failed sign-ins for one email in an hour, that email waits (REQ-F-07). The first wait is 1 minute, then 5, then 15, then 60 for each later lockout, and the waits go back to 1 minute a day after the last lockout. An IP has 100 failures that refill evenly over 24 hours; with none left, it waits for the next one. After 100 failed sign-ins in a row the password stops working until a password reset, and one IP adds at most 20 of those 100. A right password resets the count of the email but not the IP's, so one valid account cannot reset the count for guessing others. The counters live in the `cache` table and expire on their own (E-91). An IP is only kept as a keyed hash, with IPv6 counted per /64 (REQ-NF-21).

### Inactivity and automatic refreshes

A staff sign-in ends after 2 hours without activity, an Administrator sign-in after 20 minutes (E-130). Every request counts as activity unless it carries the header `X-Auto-Refresh: 1`. The PWA sends that header on each request the screen makes by itself, like polling, and never on a request a person started with a tap or a key.

When a sign-in times out, the next request gets `401 staff_session_expired`, and the audit log gets a `staff.sign_out` entry with `{"ended_by": "timeout"}`. If no request at all reaches the server, Laravel's own session lifetime (`SESSION_LIFETIME`, 120 minutes) ends the sign-in without an entry, as with a closed browser.

### Roles on routes

Put every gym route in a group with these three middleware, in this order:

```php
Route::middleware(['auth:staff', 'staff.active', 'role:admin'])->group(function () {
    // Administrator actions
});
```

- `auth:staff`: a staff account is signed in. Otherwise `401 unauthenticated`.
- `staff.active`: the account is still active and the sign-in has not timed out.
- `role:staff,admin` or `role:admin`: pick it from the role table in the SRS overview. Any other role gets `403 forbidden`.

`RouteProtectionTest` fails when an `/api` route lacks these checks and is not on its list of public routes. Add a route to that list only when anyone may call it without signing in.

Schedules and notices (C-02 and C-03) require a signed-in User or staff account (E-183, REQ-F-55). Their read routes do not belong on the public-route list. A User does not need an active gym authorization to read them; staff reads follow the checks above.

### Audit log

Gym features write entries with `App\Services\AuditLog`:

```php
public function revoke(Request $request, Authorization $authorization, AuditLog $log)
{
    $before = $authorization->only('status');
    // change the authorization
    $log->record('authorization.revoke', $authorization, $before, $authorization->only('status'), $request->input('reason'));
}
```

The service adds the signed-in staff account, the time, the IP address and the browser. It throws an error when no staff account is signed in, because an entry with no account means a system alert. For alerts the system raises by itself, like the global lookup limit (REQ-F-71), use `recordSystem()`. Name actions `area.verb` in snake_case, like `staff.sign_in`. The model refuses to update or delete an entry (E-108). The retention job (#71) deletes old entries with a query delete, which skips that check.

### Real client IP

nginx passes requests straight to PHP, so Laravel sees the address that connected to nginx. `TRUSTED_PROXIES` lists the proxies in front of nginx that may set the client IP with `X-Forwarded-For`, comma separated. Empty, the default, means no proxy is in front, and Laravel ignores the header. On your own computer every request comes from the Docker gateway (an address like `172.19.0.1`), so audit entries show that address. The phone tunnel should pass on the phone's IP once you add that gateway to `TRUSTED_PROXIES` in your `.env`; nobody has checked it on a phone yet. The production value depends on CTI's answer to M-01 (architecture.md, gaps 5).

### First Administrator

`php artisan staff:create-admin --name="..." --email="..."` creates the first Administrator and prints its password once (REQ-F-88). The account is in Spanish unless you add `--locale=en`. The command refuses when an active Administrator already exists or when another staff account uses the email. Without `--name` or `--email` it asks for them, except with `--no-interaction`. The install script (#66) runs it. The development seeder already creates `admin@example.com`, so on a seeded database the command refuses. With `--reset --email="..."` it gives a new password to that existing active Administrator and prints it once, for when no Administrator can sign in. It takes only `--email`: with `--name` or `--locale` it refuses before changing anything. It refuses an email that is not an active Administrator with a password, and it never changes a role or reactivates an account. The old password stops working, every open sign-in of the account ends, its pending reset links stop working, and its sign-in lockout by email is cleared. A lockout by IP address is not cleared; it ends on its own within 15 minutes. Without `--reset` the command works as before.

## 7. Staff accounts, invitations and password reset

Set up in GitHub issue #84. Requirements: REQ-F-52, REQ-F-88, REQ-NF-39, REQ-NF-51.

### Staff accounts screen

Only an Administrator calls these routes (`auth:staff`, `staff.active`, `role:admin`). Role, deactivate and reactivate answer with that account as `{"account": {...}}`, with `id`, `name`, `email`, `role` (`staff` or `admin`) and `status` (`active`, `invited` or `deactivated`). Resending an invitation answers `204`. Accounts are never deleted. Deactivating an invited account is allowed, and reactivating it shows it as invited again.

| Route | Body | Answer |
|---|---|---|
| `GET /api/staff/accounts` | | `200` with `accounts`: active first, then invited, then deactivated, each group by name |
| `POST /api/staff/accounts` | `name`, `email`, `role` | `201` with the new invited account. It sends the invitation email |
| `POST /api/staff/accounts/{id}/invitation` | | `204`. It sends a new invitation email |
| `PATCH /api/staff/accounts/{id}/role` | `role` | `200` |
| `POST /api/staff/accounts/{id}/deactivate` | | `200`. The account's open sign-ins end at their next request, with `401 staff_account_deactivated` while it stays deactivated, and with `401 unauthenticated` after a reactivation, because each deactivation raises the account's `session_epoch`, which is part of the sign-in fingerprint (see Forgotten password) |
| `POST /api/staff/accounts/{id}/reactivate` | | `200` |

| Status | Code | When |
|---|---|---|
| 422 | `validation_failed` with `email: ["unique"]` | Another staff account has the email, in any case. Two invitations for one email at the same moment get the same answer |
| 403 | `forbidden` | The Administrator making the change lost the role or was deactivated after the request began. The service checks again on locked rows |
| 409 | `staff_account_not_invited` | Resending to an account that is not invited |
| 409 | `staff_role_own_account` | An Administrator changing their own role |
| 409 | `staff_deactivate_own_account` | An Administrator deactivating their own account |
| 409 | `staff_last_administrator` | The change would leave no active Administrator |
| 409 | `staff_account_status_changed` | The account's status changed while the screen showed it, for example someone else deactivated it. The PWA reloads the list |
| 429 | `too_many_requests` | More than 10 invitations or resends in a minute by one Administrator, because each one sends an email |

The audit log gets eight actions in this section: `staff.invite`, `staff.invite_resend`, `staff.invite_accept`, `staff.role_change`, `staff.deactivate`, `staff.reactivate`, `staff.password_reset` and `staff.password_invalidate`. A restore of a backup writes system entries (no actor) for the accounts it changes: `staff.deactivate` for deactivations made after the copy, `staff.password_invalidate` for password resets and accepted invitations made after the copy (the old invitation link is deleted) and `staff.role_change` for the last role an account was given or lost after the copy, all with the reason `Restored from <copy name>`. A demotion or a deactivation is skipped when no other active Administrator would be left, so a restore never leaves the app without one. A role change to the same role writes no entry. The `staff.invite` entry keeps the name and role but not the email, which is already on the account.

A restore also keeps what was removed from User accounts after the copy (#246). An Administrator's deletion already wrote a `user.delete` entry. A person's own deletion now writes one too, as a system entry with only the account id, so the log never holds the deleted data. After pg_restore, in the same transaction as the staff changes, the restore reads those entries (from before it replaced the log) and redoes them. If that transaction fails, the restore runs the migrations and tries once more.

- Redone, from the entries after the copy:
  - `user.delete`: the account is deleted again with the code of a normal deletion (`UserAccountDeletion::anonymize`), even when the copy still has active access for it, because the person asked for the deletion after the copy. The photo files go once the copy's photos folder is in place.
  - `authorization.revoke` and `store_sync.revoke`: the authorization is revoked again with the same reason and its original date. Paid ones are revoked before the account deletions, which keep them. Any other type is skipped if the account's deletion took it.
  - `roster.withdraw`: the athlete is withdrawn again with the code of a withdrawal (`RosterWithdrawal`), which revokes the athlete's active authorizations of the current and later terms with the reason `removed from roster`. An athlete reinstated after the withdrawal (a later `roster.reinstate` entry) is not withdrawn again.
  - `authorization.release`: the authorization is released again with the code of a release (`AuthorizationRelease`). It is deleted, its photo files go with the others once the copy's photos folder is in place, and its number is free again.
  - The five-year cleanup (`data:prune`) runs again at the end, so data deleted for its age after the copy does not come back. The accounts it deletes get a `user.delete` entry too.
- Skipped: an account, athlete or authorization the copy does not have, and an athlete the copy already has withdrawn.
- Each change writes a system entry (`user.delete`, `authorization.revoke`, `roster.withdraw` or `authorization.release`) with the reason `Restored from <copy name>`.
- `last_restore` in the backups list adds `users_deleted`, `authorizations_revoked`, `athletes_withdrawn` and `authorizations_released`: lists of ids, because a deleted account has no name or email to show.
- `prune_ok` is `true` when the cleanup finished. When the database and the photos are restored and only the cleanup after them fails, `last_restore` has `ok: true` and `prune_ok: false`, and the audit entry is `backup.restore` with `prune_ok: false` in its values, not `backup.restore_failed`. When the restore itself fails, `prune_ok` is `null`, because the cleanup did not run.
- `last_restore.rolled_back` is `true` when the restore failed and the data from before it is back, and `false` when it could not be put back. It is absent when the restore worked, when it failed before it changed the database, or when it failed after the copy's photos were in place. With `false`, the app stays in maintenance, so every API route answers 503 `service_unavailable` except the backups list, until `php artisan backups:recover` runs on the server (E-235).

### Invitation link

The email links to `/staff/invitacion?token=...`. The link works once and lasts 7 days. A new invitation replaces the old link, so only the newest email works. The database keeps only a SHA-256 hash of the token.

| Route | Body | Answer |
|---|---|---|
| `POST /api/staff/invitation/validate` | `token` | `200` with `name`, `email` and `role`, for the "Crear tu contraseña" page |
| `POST /api/staff/invitation/accept` | `token`, `password`, `password_confirmation` | `204`. The account becomes active and the person signs in on N-11 |

An unknown, used or expired link, or a link for a deactivated account, gets `422 staff_invite_link_invalid`. They all get the same answer, so the link reveals nothing more. Accepting writes `staff.invite_accept` with no before or after values, and the invited account is the one acting.

### Forgotten password

| Route | Body | Answer |
|---|---|---|
| `POST /api/staff/password/email` | `email` | `200 {"status": "received"}` for any email |
| `POST /api/staff/password/validate` | `email`, `token` | `204` |
| `POST /api/staff/password/reset` | `email`, `token`, `password`, `password_confirmation` | `204` |

- The email links to `/staff/restablecer?token=...&email=...`. It uses Laravel's password broker `staff_accounts`, on the `staff_password_reset_tokens` table. The link lasts 60 minutes, and a second email for the same account within 60 seconds is not sent.
- The server sends the email after it answers, so neither the answer nor its timing says whether the email has an account.
- Only active accounts with a password get an email. Invited people use their invitation. Deactivated people ask an Administrator.
- A wrong, used or expired link gets `422 staff_reset_link_invalid`. A link from the User reset (#15) gets the same answer, because the two keep their tokens in different tables.
- A reset writes `staff.password_reset`, and ends every sign-in of that account, on every device. The `--reset` option of `staff:create-admin` writes the same action with no actor, because nobody is signed in. Each staff sign-in keeps a fingerprint (an HMAC, with the app key, of the password hash and the account's `session_epoch`). When the password changes, or the account is deactivated and then reactivated, the next request from an old sign-in gets `401 unauthenticated`.

### Password rules

A new password, from an invitation or a reset, follows REQ-NF-51. A failure comes back as `validation_failed` with `password: ["password"]`, whether it is too short or leaked, or `["confirmed"]` when the two do not match. The password is accepted when the leak service does not answer.

### Active term

`POST /api/staff/sign-in` and `GET /api/staff/me` also answer with `active_term`: `{"name", "starts_on", "ends_on"}` (dates as `YYYY-MM-DD`) for the academic term that includes today in Puerto Rico, or `null` when none does. The dashboard uses it for the term chip and the "no active term" banner. Editing terms is #21.

### Attempt limits

These routes are public, so each one has its own limit per IP, per minute: 10 for `password/email`, `password/reset` and `invitation/accept`, and 30 for the two `validate` routes. Over the limit, the answer is `429 too_many_requests` with `Retry-After`.
## 8. Check-out and session end

### Check-out

`POST /api/staff/sessions/{session}/check-out` marks the exit of one person. Staff and Administrators can call it (`auth:staff`, `staff.active`, `role:staff,admin`). It needs no body and writes no audit entry (E-129).

- Answer `200` with `{"session": {"id", "started_at", "status", "ended_at", "end_reason"}}`. `status` and `end_reason` are `checked_out`, and `ended_at` is the time of the exit.
- `404 not_found`: the id does not exist or is not a number.
- `422 validation_failed`: the id is 0 or too large.
- `409 conflict`: the session is no longer active. That covers a session already checked out, one whose 2 hours passed, one closed at the end of the term, one ended early or void, and the loser of two check-outs sent at the same moment.
- `401 unauthenticated`: no staff sign-in, or a User account.

### What the User reads

`GET /api/user/check-in` returns `session` only while the visit is active, with `id`, `started_at` and `status`. Otherwise `session` is `null`. It also returns `last_session`, the most recent visit that ended, or `null`: `{"id", "started_at", "ended_at", "end_reason"}`.

- `end_reason` is `checked_out` (also for a visit Staff ended early), `expired` (the app shows "closed automatically") or `closed` (the app shows "closed by closure").
- Void sessions never appear.
- The answer has no countdown and no term.

### Scheduled close

The task `close-facility-sessions` runs every minute and is safe to repeat. An expired session keeps `ended_at` empty in the database, and the API answers with its `ends_at`. A session closed at the end of the term gets the midnight after the term's last day as `ended_at`.

## 9. Academic terms and athlete roster

Set up in GitHub issue #21. Requirements: REQ-F-21, REQ-F-49, REQ-F-51, REQ-F-100, REQ-NF-39.

### Academic terms

Only an Administrator calls these routes (`auth:staff`, `staff.active`, `role:admin`). A term is `{"id", "name", "starts_on", "ends_on", "status"}`, with dates as `YYYY-MM-DD` and `status` worked out against today in Puerto Rico: `active`, `upcoming` or `past`. Terms are never deleted (E-107), so there is no delete route.

| Route | Body | Answer |
|---|---|---|
| `GET /api/staff/terms` | | `200` with `terms`, the latest start date first |
| `POST /api/staff/terms` | `name`, `starts_on`, `ends_on` | `201` with the new `term` |
| `PATCH /api/staff/terms/{id}` | `name`, `starts_on`, `ends_on` | `200` with the `term` |

| Status | Code | When |
|---|---|---|
| 422 | `validation_failed` | `name` is missing or over 50 characters, a date is missing or not `YYYY-MM-DD`, or `ends_on` is before `starts_on` (`ends_on: ["after_or_equal"]`) |
| 422 | `term_overlap` | The dates share a day with another term. `details.term` names it: `{"name", "starts_on", "ends_on"}`. A database constraint gives the same answer when two saves race |

The audit log gets `term.create` and `term.update`. An update keeps only the fields that changed, and a save with no change writes no entry.

### Athlete roster

One list, entered by hand (E-116). An athlete is `{"id", "name", "sports", "student_number", "institutional_email", "status"}`, with `status` `active` or `withdrawn` and `sports` a list of names, empty for an athlete with none (#346). Staff read the list; only Administrators change it.

| Route | Who | Body | Answer |
|---|---|---|---|
| `POST /api/staff/roster/search` | Staff and Administrators | `status` (`active`, `withdrawn` or `all`, `active` by default), `search`, both optional and in the JSON body | `200` with `athletes` by name, `active_count` and `total_count` (every athlete, whatever the filter; for Staff only the active ones). Administrators also get `withdrawn_count` and `sport_count` (sports of the active athletes, in any case), for the numbers under the A-05 title. Staff always get the active athletes, whatever `status` says. `search` matches part of the name, in any case, or part of the student number |
| `POST /api/staff/roster` | Administrators | `name`, `sports` (at least one), `student_number`, `institutional_email` | `201` with the new `athlete` |
| `POST /api/staff/roster/paste/review` | Administrators | `sport`, `rows` (the pasted text) | `200` with `rows` and `counts`. It saves nothing. See Roster paste |
| `POST /api/staff/roster/paste` | Administrators | `sport`, `rows`, the `counts` the review returned and `update` (optional: the `line` of each `different` row to update) | `201` with `saved` (the new athletes), `updated` (the updated athletes), `rows` and `counts`. See Roster paste |
| `PATCH /api/staff/roster/{id}` | Administrators | the same four fields | `200` with the `athlete`. A new `institutional_email` cancels the athlete's unused registration and "Soy atleta" links, which went to the old address |
| `POST /api/staff/roster/{id}/withdraw` | Administrators | | `200` with the `athlete`. It revokes the athlete's active authorizations in terms that have not ended, with the reason `removed from roster`. An open visit stays open until it closes |
| `POST /api/staff/roster/{id}/reinstate` | Administrators | `reason`, 10 to 1000 characters | `200` with the `athlete`. Only the authorizations the withdrawal revoked become active again |
| `GET /api/staff/roster/download` | Administrators | `format`: `docx` or `pdf` | `200` with the file. See below |

The four fields: `name` up to 255 characters, `sports` one or more names from `GET /api/staff/sports` with no repeats, `student_number` exactly 9 digits (E-160) and `institutional_email` a valid email up to 255 characters, saved in lower case. The email must end in `@` plus the `INSTITUTIONAL_EMAIL_DOMAIN` setting (`upr.edu` by default), and no two athletes share an email, withdrawn ones included (E-212). A break gives `institutional_email: ["ends_with"]` or `institutional_email: ["unique"]`.

| Status | Code | When |
|---|---|---|
| 422 | `validation_failed` | A field breaks the rules above, for example `student_number: ["digits"]`, or `reason: ["min"]` |
| 422 | `roster_student_number_taken` | Another athlete has the number, withdrawn ones included. `details.athlete` is `{"id", "name"}` |
| 409 | `roster_status_changed` | Withdrawing an athlete already withdrawn, or reinstating one who is active: someone else changed it. The PWA reloads the list |
| 409 | `roster_reinstate_active_authorization` | The person already has another active authorization in the same term. `details.term` is `{"name"}`. From a pasted list, `details.athlete` is also sent, as `{"id", "name"}` |

The audit log gets `roster.add`, `roster.update`, `roster.withdraw` and `roster.reinstate`. The reinstate entry keeps the reason; one from a pasted list has none. The withdraw and reinstate entries list the authorizations they revoke or restore as `{id: status}`, before and after.

### Roster paste

An Administrator pastes one sport's list (E-196). Each line with text is a row. A line with a tab is split by tabs (a table copied from Word), any other line by commas. Cells can come in any order:

- A cell with `@` is the email, saved in lower case.
- A cell of exactly 9 digits after removing spaces and dashes is the student number.
- A cell of digits of any other length is never part of the name. It is dropped, and when the row has no 9-digit cell the row gets `student_number_digits`.
- The other cells make the name, joined by spaces.

Each row is `{"line", "name", "student_number", "institutional_email", "result", "errors"}`. `result` is one of:

- `new`: the row passes the field rules and is not on the roster. Only these rows are saved.
- `different`: an athlete has the number, or has the email under another number, and at least one field differs or the athlete is withdrawn (the request's `sport` differs when the athlete does not have it, and updating adds it to the ones they have). The row adds `athlete_id` and `differences`: `{field: {"list", "app"}}` for each field that differs, empty for a withdrawn athlete with the same data. It also adds the athlete's `status`, `active` or `withdrawn`.

A row whose athlete is active and has the same four fields is left out of `rows` and of `counts`: the summary reports only what saving would change.
- `repeated`: an earlier row has the same number or email. The row adds `same_as`, that row's line.
- `error`: `errors` lists the codes below, at most one per field.

`counts` is `{"new", "different", "repeated", "error"}`.

| Row code | When |
|---|---|
| `columns` | Two student numbers or two emails in one row. The row gets no other code |
| `name_missing` | No name cell |
| `name_invalid` | The name is longer than 255 characters |
| `student_number_missing` | No cell of digits |
| `student_number_digits` | A cell of digits that is not 9 long, and no 9-digit cell |
| `email_missing` | No cell with `@` |
| `email_not_institutional` | The email does not end in `@` plus the institutional domain |
| `email_invalid` | The email is not valid, or is longer than 255 characters |

The save reads `rows` again inside a lock on the roster table and counts them again. If the counts differ from the `counts` sent, or a line in `update` is not a `different` row, it saves nothing (`roster_paste_changed`). Otherwise, in one transaction, it updates the `different` rows listed in `update` and saves the `new` rows, with the request's `sport`. An update follows the `PATCH /api/staff/roster/{id}` rules and errors, cancels unused links the same way and writes the same `roster.update` entry. A withdrawn athlete in `update` is first reinstated as `POST /api/staff/roster/{id}/reinstate` does, with its errors and its `roster.reinstate` entry but no reason (E-233). Any error there saves nothing. Each new athlete gets a `roster.add` entry. Rows not listed in `update` are never changed.

| Status | Code | When |
|---|---|---|
| 422 | `validation_failed` | `sport` breaks its rule, `rows` is missing or longer than 100,000 characters, or the save's `counts` lacks one of the four keys |
| 422 | `roster_paste_too_many_rows` | More than 500 rows. `details.max` is `500` |
| 422 | `roster_paste_nothing_new` | The save has no `new` row and no line in `update` |
| 409 | `roster_paste_changed` | The counts at save time differ from the `counts` sent, a line in `update` is not a `different` row, or another save took one of the student numbers at the same moment |
| 409 | `roster_reinstate_active_authorization` | A withdrawn athlete in `update` already has another active authorization in the same term. `details.term` is `{"name"}` and `details.athlete` is `{"id", "name"}`. Nothing is saved. If that authorization appears at the same moment, the answer is `roster_paste_changed` |

### Roster download

`GET /api/staff/roster/download?format=docx` or `?format=pdf` builds the whole roster on the server (E-140). A `POST` to the same route with `format` and the filters of `POST /api/staff/roster/search` in the body builds only those athletes (#346). The whole file has every athlete, active and withdrawn, by name, with name, sport, student number, institutional email and status, in the Administrator's language. Staff get `403 forbidden`, so the file never reaches them.

- The answer is the file itself, with `Content-Disposition: attachment` and a name like `roster-atletas-2026-11-08.docx` (`athlete-roster-...` in English), and `Cache-Control: no-store, private`, because it holds personal data.
- PhpWord writes the Word file and Dompdf the PDF. Every value is escaped, and Dompdf loads nothing from outside the page and runs no code.
- The PWA asks with `Accept: application/json`, so a refusal still comes back as an error code.
- A download changes nothing, so it writes no audit entry.

## 10. Manual entries from the paper log

Set up in GitHub issue #87. Requirements: REQ-F-95, REQ-F-61, REQ-NF-39.

### Manual entries

Staff and Administrators call these routes (`auth:staff`, `staff.active`, `role:staff,admin`, E-218). A manual entry is either a visit of a person with an account, saved as a facility session with `entered_by_staff_account_id` set (data-model D18), or a count of visits by people without an account, saved in `manual_visit_counts` (E-132). There is no delete route: a wrong entry is voided (E-146).

| Route | Body | Answer |
|---|---|---|
| `GET /api/staff/manual-entries` | | `200` with `entries`: the 200 newest of both kinds, the latest start first |
| `POST /api/staff/manual-entries` | `kind` (`person` or `count`), `user_id` (only for `person`), `visits` (only for `count`, 1 to 500), `date` (`YYYY-MM-DD`), `start` and `end` (`HH:MM`, Puerto Rico time) | `201` with `entry`: `{"id", "kind"}` |
| `POST /api/staff/manual-entries/visits/{id}/void` | `reason`, 10 to 1000 characters | `200` with `{"voided": true}` |
| `POST /api/staff/manual-entries/counts/{id}/void` | `reason`, 10 to 1000 characters | `200` with `{"voided": true}` |

Each entry is `{"id", "kind", "starts_at", "ends_at", "person", "visits", "status", "entered_by", "void_reason"}`. `person` is `{"name", "email"}` for a visit and `null` for a count. A deleted account has a `null` name and email, and its visit still counts (REQ-F-61). `visits` is set only for a count. `status` is `recorded` or `void`. `entered_by` is the name of the staff account that entered it, and `void_reason` comes from the audit log entry of the void.

A visit takes the person's active authorization in the term that covers `date`, with its type, member group and sport, and gets `status` `checked_out`. A voided visit gets `status` `void`, and a voided count gets `voided_at`. Neither counts in any statistic.

| Status | Code | When |
|---|---|---|
| 422 | `validation_failed` | A field breaks the rules above, for example `end: ["after"]` when the exit is not after the entry, `end: ["before_or_equal"]` when the exit is in the future, or `reason: ["min"]` |
| 404 | `not_found` | The `user_id` has no account or the account is deleted, or the id to void is not a manual entry |
| 409 | `manual_entry_no_authorization` | The person has no active authorization in a term that covers `date` |
| 409 | `manual_entry_overlap` | The visit overlaps another visit of the same person. The one-visit-at-a-time constraint gives this answer |
| 409 | `manual_entry_already_void` | The entry is already void, for example because someone else voided it first |
| 409 | `manual_entry_day_saved` | The day is on or before the last day whose totals the 5-year cleanup saved (E-133). The cleanup never counts a saved day again, so the entry or the void would never reach the statistics. Applies to an add and to a void |

The audit log gets `manual_entry.add`, with the times (and the number of visits for a count), and `manual_entry.void`, with the reason and the status before and after. Each entry names the staff account that did it (REQ-NF-39).

## 11. Machine guide

Set up in GitHub issue #201. Requirements: REQ-F-104, REQ-NF-39. Decision E-225.

The steps, muscles and animations come from the exercise set in the folder that `MACHINE_MEDIA_PATH` names (`/var/www/media` by default, the repository's `media/` folder mounted read only; the set is `machine_guide_webp.7z` in the repository's `WEBP_ASSETS` release, which unpacks to `media/`). The database keeps only which machines the guide shows, with their names and order (`gym_machines`). A machine is `{"id", "name"}`, where `id` is the exercise's UUID in the set.

| Route | Who | Body | Answer |
|---|---|---|---|
| `GET /api/user/machines` | A signed-in User | | `200` with `machines`, in the guide's order. Each one also has `body_parts`, `target_muscles`, `secondary_muscles`, `steps_en` and `steps_es`, so a machine page opens offline too. A step with no Spanish text yet stays in English |
| `GET /api/user/machines/{id}/gif` | A signed-in User | | `200` with the animation (`image/webp`, from `webp/<id>.webp`), kept by the browser for a week. `404` when the set has none for that id |
| `GET /api/user/machines/{id}/still` | A signed-in User | | `200` with the animation's first frame (`image/webp`, `webp/<id>-still.webp`), shown with reduced motion. Same caching and `404` |
| `GET /api/staff/machines` | Staff, Administrator | | `200` with `machines`, in the guide's order |
| `GET /api/staff/machines/{id}/gif` | Staff, Administrator | | Same as the User's animation route |
| `GET /api/staff/machines/catalog` | Administrator | | `200` with `machines`: the machines in the set the Administrator can add, sorted by name, plus any machine the guide already shows |
| `PUT /api/staff/machines` | Administrator | `ids`: the whole list in order, at most 200 UUIDs | `200` with `machines`. Machines left out of `ids` leave the guide |

Without the set, the User's machines have empty zones, muscles and steps, the animation routes answer `404`, and the catalog is empty, so the guide still lists its machines by name.

| Status | Code | When |
|---|---|---|
| 422 | `validation_failed` | `ids` is missing, over 200, has a repeated id or one that is not a UUID, or an id that is neither on the guide nor in the set (`ids.N: ["exists"]`) |

The audit log gets `machines.update` with the list of names before and after, and only when the list changed.

## Store sync (A-07)

| Route | Who | Answer |
|---|---|---|
| `GET /api/staff/store-sync` | Administrators | `200` with `last_sync`, `key` (`last7`, `saved_by`, `saved_at`), `last_error` and `memberships`: `active` and `revoked` counts and `rows` (`authorization_id`, `name` from the store order, `authorization_number`, `order_reference`, `status`, `refunded`, `revoked_at`) for the paid authorizations of the current term, ordered by name |
| `POST /api/staff/authorizations/{id}/revoke` with `refund: true` | Administrators | Same as a revoke, but the stored reason is `order refunded`, the reason the store sync writes for a refunded order; the typed reason goes to the audit log. A-07 lists as refunds the revoked rows with that reason |
