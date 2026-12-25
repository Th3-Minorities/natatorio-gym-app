# Developer manual

For whoever changes the app's code after the team leaves. It explains how the code is organized, where each setting lives, how to run the tests and how to make and release a change. Installing and running the server is explained in the README, section [Production (CTI VM)](../../README.md#production-cti-vm).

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

The [documentation guide](../README.md#for-developers-where-the-code-is) lists every folder and what it holds: routes, controllers, services, middleware, models, scheduled jobs, screens, texts, tests and containers.

## Run the app on your computer

Follow the [README](../../README.md#local-containers): "Local containers", then "First run, step by step" and "Frontend (React PWA)". In short, you install Docker Engine (inside Ubuntu on WSL 2 on Windows, or directly on Linux) and Node 22, start the containers and open <http://localhost:8080>. Docker Desktop also works if you can use it for free; the README explains why we recommend Docker Engine.

For test data, load the fake data:

```powershell
docker compose exec app php artisan migrate:fresh --seed
```

This deletes your local database. Run it only on your computer, never on the server. Then you can sign in with these fake accounts, all with the password `password`:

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

Follow "How a feature gets built" in the [documentation guide](../README.md#how-a-feature-gets-built): issue, branch, code and tests, pull request, review. Put every new text in `es.ts` and in `en.ts` with the same key. If you add a route or a migration, follow the [API conventions](../design/api-conventions.md).

## Rebuild the printed manuals

The PDFs in `docs/manuals/print/` come from these manuals and from the one-page sheets (the `*.html` files in that folder). After you change a manual or a sheet, build them again on Windows, with Microsoft Edge installed:

```powershell
cd frontend; npm ci; cd ..
py -m pip install markdown qrcode pymupdf
py docs/manuals/print/build.py
```

The script prints the page count of each PDF and stops with an error if a sheet no longer fits on one page. Add a folder at the end (for example `py docs/manuals/print/build.py preview`) to also get a PNG of every page. Commit the PDFs with the change.

## Release a change

The server runs what is on `main`, and it never contacts GitHub or Docker Hub. After the change is merged, make a package of `main` on your computer and copy it to the server ("Make a package" in the [README](../../README.md#make-a-package)). Then, on the server:

```bash
bash ~/app/deploy/install.sh update ~/natatorio-<commit>.tar.gz
```

It makes a backup, puts the app in maintenance, puts in the package's code and images, runs the migrations and opens the app again. It keeps your own changes to the server settings and only updates the ones that still hold an old default, printing each change. To go back to an older version, and what to do if a step fails, read "Update and roll back" in the [README](../../README.md#update-and-roll-back).

If the server is lost, `bash install.sh restore <package> <copy> <domain>` sets up a new server from the last copy downloaded from the Backups screen, with its password. The steps are in "Restore on a new server" in the [README](../../README.md#restore-on-a-new-server).

Tell the Administrators before you release: the app is in maintenance while the update runs.
