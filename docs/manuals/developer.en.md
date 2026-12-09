# Developer manual

For whoever changes the app's code after the team leaves. It explains how the code is organized, where each setting lives, how to run the tests and how to make and release a change. Installing and running the server is in the Operations manual, which is not public.

[Versión en español](developer.es.md)

## Before you start

- The [documentation guide](../README.md) explains the codes you will see (`REQ-F-12`, `E-31`, `S-01`) and where each document is.
- The [architecture](../design/architecture.md) shows how the pieces connect.
- The [API conventions](../design/api-conventions.md) are the rules for every backend route. Read them before you add a route or a migration.

## How the code is organized

The app has two parts that run in Docker containers:

- **Backend:** Laravel (PHP) with PostgreSQL. It keeps the data and applies the rules.
- **Frontend:** a React and TypeScript PWA, built with Vite. It is the phone app (Users) and the front desk dashboard (Staff and Administrators).

An nginx proxy serves the PWA and sends `/api` to the backend, so the browser sees one address.

| Folder | What it holds |
|---|---|
| `backend/routes/api.php` | Every API route, grouped by role |
| `backend/app/Http/Controllers/` | Take each request and return the answer |
| `backend/app/Services/` | The rules: Check In, sessions, backups, registration, staff accounts, audit log |
| `backend/app/Http/Middleware/` | The checks on each route, such as the role and the staff idle time |
| `backend/app/Models/` and `backend/database/migrations/` | The data and the tables |
| `backend/config/` | The backend settings (table below) |
| `backend/routes/console.php` | The scheduled jobs: closing sessions after 2 hours, backups, deleting expired data |
| `backend/tests/` | Backend tests |
| `frontend/src/user/` | The phone screens |
| `frontend/src/staff/` | The dashboard screens, one folder per screen |
| `frontend/src/components/` and `frontend/src/dashboard/` | Shared pieces and the dashboard menu |
| `frontend/src/i18n/` | Every text, in `es.ts` and `en.ts` |
| `frontend/e2e/`, `frontend/e2e-paths/` | Browser tests |
| `docker/`, `docker-compose.yml` | The containers: proxy, PHP, database |
| `deploy/install.sh` | Installs and updates the production server |
| `.github/workflows/` | The checks GitHub runs on every pull request |

The [documentation guide](../README.md#for-developers-where-the-code-is) has the same list in more detail.

## Run the app on your computer

Follow the [README](../../README.md#local-containers): "Local containers", then "First run, step by step" and "Frontend (React PWA)". In short, you install Docker Desktop and Node 22, start the containers and open <http://localhost:8080>.

For test data, load the fake data:

```powershell
docker compose exec app php artisan migrate:fresh --seed
```

This deletes your local database. Then you can sign in with these fake accounts, all with the password `password`:

| Account | Where it signs in |
|---|---|
| `admin@example.com` | Dashboard, as Administrator: <http://localhost:8080/staff> |
| `staff@example.com` | Dashboard, as Staff |
| `pago-activo@example.com` | Phone app, member with an active membership: <http://localhost:8080/sign-in> |

Emails the app sends (invitations, password links) arrive in Mailpit: <http://localhost:8080/mailpit/>.

## Settings and where each one lives

| Setting | Where it lives |
|---|---|
| Local port, database and mail for the containers | `.env` in the repository root (copy of `.env.example`) |
| Laravel settings: mode, key, mail, store (WooCommerce), session | `backend/.env` (copy of `backend/.env.example`) |
| Check In area (center, radius, accuracy) and occupancy top | `CHECK_IN_*` and `GYM_OCCUPANCY_MAX` in `backend/.env`; read in `backend/config/check_in.php` |
| Backup folder | `BACKUP_PATH` in `backend/.env`; read in `backend/config/backups.php` |
| Athlete link (hours, daily limit), release version and text, privacy notice version | `backend/config/registration.php` |
| Password link expiry (60 minutes) | `backend/config/auth.php` |
| Dashboard idle time (Staff 2 hours, Administrator 20 minutes) | `backend/app/Http/Middleware/EnsureStaffSessionIsActive.php` |
| Time of the scheduled jobs | `backend/routes/console.php` |
| Screen texts | `frontend/src/i18n/es.ts` and `en.ts` |
| Node version | `frontend/.nvmrc` |
| Production server settings | `~/app/.env`, `~/app/backend/.env`, `~/deploy/prod.yml` and `~/edge/Caddyfile` on the server. The [README](../../README.md#production-cti-vm) explains each one |

Never commit a `.env` with real values.

## Run the tests

- Backend: the commands under "Everyday commands" in the [README](../../README.md#everyday-commands). Run the tests and the style check before you open a pull request.
- Frontend: the commands under "Frontend (React PWA)" in the [README](../../README.md#frontend-react-pwa): `npm run lint`, `npm test` and `npm run test:e2e`.
- What each case proves and with which data: the [test plan](../testing/test-plan.md).

GitHub runs the same tests on every pull request (`backend.yml` and `frontend.yml`). The result shows as a check on the pull request.

## Make a change

1. Start from a GitHub issue that says what to change and how to know it is done.
2. Make a branch from `main` named with the issue number, for example `131-fix-occupancy`.
3. Write the code and its tests. If you add a text, put it in `es.ts` and in `en.ts` with the same key. If you add a route or a migration, follow the [API conventions](../design/api-conventions.md).
4. Run the tests for what you touched and the style check.
5. Open a pull request that says `Closes #` and the issue number.
6. Someone else reviews it. When it is approved and the checks pass, it is merged into `main`.

The [documentation guide](../README.md#how-a-feature-gets-built) has these steps with the rest of the project's process.

## Release a change

The server runs what is on `main`. After the change is merged, on the server:

```bash
bash ~/app/deploy/install.sh update
```

It makes a backup, puts the app in maintenance, pulls the new code, runs the migrations and opens the app again. To go back to an older version, and what to do if a step fails, read "Update and roll back" in the [README](../../README.md#update-and-roll-back).

Tell the Administrators before you release: the app is in maintenance while the update runs.
