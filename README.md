# Natatorio Gym App

[Visit the project website](https://th3-minorities.github.io/natatorio-gym-app/) for the project overview and progress.

To find a document or read an ID like `REQ-F-12`, `E-31` or `S-01`, start with [docs/README.md](docs/README.md).

## Local containers

You need Docker Engine with Docker Compose. We use Docker Engine for development because the same engine runs in CI and on the server. Docker Desktop also works, but its license may require a paid plan for a university department. The [Docker Subscription Service Agreement](https://www.docker.com/legal/docker-subscription-service-agreement) (updated August 26, 2026) says U.S. public education entities "are not entitled to use no-Fee Services", and that people from the same department or research group who use personal accounts for a shared project need "an appropriate paid institutional Service". See also [Docker Desktop license agreement](https://docs.docker.com/subscription/desktop-license/). Use Docker Desktop only if you know your use of it is free.

Pick one setup:

- **Windows:** Docker Engine inside Ubuntu on WSL 2. Follow all the steps below.
- **Linux:** Docker Engine installed directly. Follow the steps below from step 2.
- **Docker Desktop** (Windows or macOS, only if your use is free): install it, start it and clone the repository to a folder outside OneDrive. Then go to "First run, step by step".

### Docker Engine on Windows (WSL) or Linux

1. Windows only: open PowerShell as administrator and run `wsl --install -d Ubuntu-24.04`. Restart if it asks, then open Ubuntu from the Start menu and create your Linux user. From now on, run every command in this README in the Ubuntu terminal. The commands are the same; where the README shows `curl.exe`, type `curl`.
2. Install Docker Engine with the apt repository steps in [Install Docker Engine on Ubuntu](https://docs.docker.com/engine/install/ubuntu/). On another Linux, pick your distribution in the [install guide](https://docs.docker.com/engine/install/).
3. Let your user run Docker without `sudo`:

   ```bash
   sudo usermod -aG docker $USER
   ```

   Then on Windows run `wsl --shutdown` in PowerShell and open Ubuntu again; on Linux, sign out and back in. Check it with `docker run --rm hello-world`.
4. Clone the repository into your Linux home folder and open the `backend` folder to the container's web user (see "Docker Engine on Linux or WSL" under Backend). On Windows, do not clone under `/mnt/c`: Windows folders are slow from Linux and break file permissions.

   ```bash
   git clone https://github.com/Th3-Minorities/natatorio-gym-app.git ~/natatorio-gym-app
   cd ~/natatorio-gym-app
   chmod -R a+rwX backend
   ```

5. Start the stack with "First run, step by step" under Backend.

On Windows, open the addresses below in your Windows browser as usual: WSL passes `localhost` through to Ubuntu.

The proxy is at <http://localhost:8080>. Its published port is bound to this computer's localhost only, not to the local network or public internet. The Mailpit inbox is at <http://localhost:8080/mailpit/>. It only answers on `localhost` or `127.0.0.1`, so the phone tunnel cannot reach it. The proxy image builds the PWA from `frontend/`, so the page at `/` is the PWA. After you change the frontend, run the same command again to rebuild it, or use the dev server below.

Mailpit is only for local development. Before production, disable the `development` profile and set `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD` and `MAIL_SCHEME` in protected environment configuration for the CTI SMTP server or relay. Do not commit production credentials. Use an external mail provider only after approval, since account email addresses would leave the CTI VM. The CTI mail settings are still pending.

To use different local settings, copy `.env.example` to `.env` and edit it before starting the stack. The default database password is for local development only. Do not use it for production.

The database password and the `btree_gist` extension only apply when the database volume is first created. If you change the password in `.env` later, or your volume is older than the extension, the database keeps the old settings. To start over, run `docker compose --profile development down --volumes` and start the stack again. This deletes all local database data and uploaded photos, so only do it with fake data.

Stop the containers and keep the database:

```powershell
docker compose --profile development down
```

Include `--profile development` when stopping the stack so Compose also stops Mailpit. This removes the containers and network, but keeps the PostgreSQL and private-photo data volumes and downloaded images. Images may still appear in Docker Desktop; they are not running containers.

If you started the stack before private photos moved to `/var/www/private`, PHP cannot write to your old photo volume. Delete it once (it only holds fake data): `docker volume rm natatorio-gym-app_private_photos`.

Delete both data volumes too:

```powershell
docker compose --profile development down --volumes
```

## Backend (Laravel API)

The API is in `backend/`. You do not install PHP or Composer on your computer: they run inside the `app` container. Run every command below from the repository root while the stack is up.

Commands in the `app` container run as the `www-data` user, the same user that answers web requests. That way no command creates a file the API cannot write, such as a log file. If a command ever needs root, add `--privileged -u root` (the container drops every capability, and `--privileged` gives them back to that one command): `docker compose exec --privileged -u root app ...`.

- **Your setup is older than this rule** (you ran the commands below before as root): give the files back to `www-data` once, with the stack up:

  ```powershell
  docker compose exec --privileged -u root app chown -R www-data:www-data .
  ```

- **Docker Engine on Linux or WSL** (not Docker Desktop): the repository folder belongs to your user, so `www-data` cannot write to it. Run this once, from the repository root, before step 1 (the clone steps in "Local containers" already do it):

  ```bash
  chmod -R a+rwX backend
  ```

  This opens the folder to every user, which is fine on a development computer and in CI. The CTI production server needs more care: there, give the folder to the right owner instead of opening it to everyone. The install script does that (see Production below).

  Tested on 2026-12-10 with Docker Engine 29 in Ubuntu 24.04 on WSL 2, and in CI on Linux. Two things to expect. Files you add later (new files from your editor or `git pull`) are not writable by `www-data` until you run the `chmod` again. And files the containers create, such as `vendor/` or files from `php artisan make:...`, belong to `www-data`, so you may need `sudo` to edit or delete them on your computer.

### First run, step by step

Step 1 sets up a fresh clone and starts the stack each day.

1. With Docker Desktop, start it first. With Docker Engine, open the Ubuntu or Linux terminal; the engine is already running. Then, from the repository root, start the containers:

   ```powershell
   docker compose --profile development up -d --build --wait
   ```

   With the default `APP_ENV=local`, the app installs the PHP packages when they are missing or `composer.lock` changed, creates `backend/.env` and its key if needed, and runs pending migrations as `www-data` before PHP-FPM starts. Restarts keep the key and data. The first install can take several minutes. Set `APP_ENV=production` in the stack environment to skip this setup in production.

2. Open <http://localhost:8080> for the PWA. Check the API at <http://localhost:8080/api/health> or run this command (on Linux or WSL, `curl` instead of `curl.exe`). You should see `{"status":"ok"}`:

   ```powershell
   curl.exe http://localhost:8080/api/health
   ```

3. Run the tests. They should all pass:

   ```powershell
   docker compose exec app php artisan test
   ```

The tests use their own database, `natatorio_gym_test`, so they never wipe your development data.

Note: if your database volume is older than issue #47, create the test database once. New volumes create it during startup. In Git Bash, run `export MSYS_NO_PATHCONV=1` first:

```powershell
docker compose exec db sh /docker-entrypoint-initdb.d/02-test-database.sh
```

### PHP packages in a Docker volume

Docker Desktop reads files from a Windows folder slowly, and likely from a macOS folder too. Docker Engine in WSL is also slow with a clone under `/mnt/c`, which is why the clone goes in your Linux home folder. To make up for slow folders, `docker-compose.override.yml` keeps the PHP packages (`backend/vendor/`) in a Docker volume instead of your folder. Docker Compose loads that file on its own with any Docker setup, so you do not need to do anything. With Docker Desktop on Windows this cut the first start from about 6 minutes to under a minute and the backend tests from about 110 s to about 35 s.

The cost: VS Code no longer sees the packages, so PHP autocomplete for Laravel classes stops working. To get it back, copy the packages to your folder. Run it again after someone changes `composer.lock`:

```powershell
docker compose cp app:/var/www/html/vendor backend/
```

The copy is only for your editor. The containers always use the volume.

A repo inside OneDrive is slower still. Keep your clone in a normal folder, outside OneDrive.

Production must skip the override file: start the stack there with `docker compose -f docker-compose.yml ...`.

### Everyday commands

| What | Command |
|---|---|
| Run all tests | `docker compose exec app php artisan test` |
| Run one test | `docker compose exec app php artisan test --filter test_health_check_answers_ok_when_the_database_is_reachable` |
| Check code style | `docker compose exec app composer lint` |
| Fix code style | `docker compose exec app vendor/bin/pint` |
| Run new migrations | `docker compose exec app php artisan migrate` |
| Start the database over with fake data | `docker compose exec app php artisan migrate:fresh --seed` |
| After someone changes `composer.json` | `docker compose exec app composer install` |

Run the tests and the style check before you open a PR. CI runs the same ones.

### CI

GitHub runs `.github/workflows/backend.yml` on every pull request and on every push to `main`. Nothing to set up. It builds the same containers, then runs the style check, the migrations, the seeder and the tests, and calls `/api/health` through the proxy. The result shows as a check on the PR. Click "Details" to see which step failed.

API rules, the error format and notes for database work are in `docs/design/api-conventions.md`. Read it before you add a route or a migration.

## Frontend (React PWA)

The PWA is in `frontend/`. Install Node 22 (the version in `frontend/.nvmrc`; `nvm use` picks it). Other versions are refused on purpose, so everyone builds with the same one. Run these from `frontend/`:

```powershell
npm ci            # once, and after package-lock.json changes
npm run dev       # dev server at http://localhost:5173, reloads on save
npm run lint
npm test          # page tests
npm run test:e2e  # browser test through the proxy at http://localhost:8080
```

The dev server sends `/api` to the proxy, so the stack must be up. The browser only sees one origin, which keeps login cookies working. Before the first `test:e2e`, run `npx playwright install chromium` once.

The browser path tests (`npm run test:e2e:paths`) need a stack of their own. How to start it, how to run them, and where each path runs are in the [test plan](docs/testing/test-plan.md#how-to-run-it).

To check the shared pieces and the dashboard shell against Figma, open <http://localhost:5173/component-preview.html> and <http://localhost:5173/dashboard-preview.html> on the dev server. How to use them is in the [frontend base](docs/design/frontend-base.md).

GitHub runs `.github/workflows/frontend.yml` on every pull request: lint, build, page tests, and the browser test against the full stack.

## Test on a phone

Install `cloudflared`, then run this in a second terminal while the stack is up:

```powershell
cloudflared tunnel --url http://localhost:8080
```

Open the HTTPS URL printed by `cloudflared` on the phone. Anyone with that URL can reach the app while the tunnel runs, so use it with fake development data only. The Mailpit inbox is blocked through the tunnel. It is not part of Docker Compose. For production, see Production (CTI VM) below.

## Production (CTI VM)

The production server runs Rocky Linux 10. `deploy/install.sh` sets it up from a plain machine and starts the app. Every part skips what is already done, so you can run it again.

The server never contacts GitHub or Docker Hub. Every install and update starts from a package that you make on your computer and copy to the server over SSH. The package holds the code, all the container images (the app, Postgres and Caddy), the PHP packages and the machine guide media, so the server does not download or build any of them. The package does not hold Docker or the Rocky Linux packages: `install.sh system` downloads those, so the server needs the internet for that step.

Before you start you need:

- A user on the server that can use `sudo` (on the CTI VM, `estudiante`).
- The app's domain (on the CTI VM, `gimnasiopesas.uprm.edu`), pointing to the server, with ports 80 and 443 open from the internet. Caddy needs both to get its certificate from Let's Encrypt.
- Internet access from the server to `download.docker.com` and the Rocky Linux mirrors while `install.sh system` runs (Docker, git, the firewall and SELinux packages). `app`, `update` and `restore` work without it.
- Internet access from the server to Let's Encrypt, for the certificate and its renewals. After the install, the daily security updates of the system also use the Rocky Linux mirrors.
- For email: the university IT office (CTI) has authorized the server on `mail.uprm.edu`, which then takes mail from it on port 25 without a password.

### Make a package

On a computer with git and Docker (Linux, macOS or WSL), in your clone of the repository. Put the machine guide set in `media/` first (`exercises.json` and the `webp` folder): it is not in git, and the package takes the `media/` folder as it is on your computer.

```bash
git fetch origin
bash deploy/package.sh origin/main
scp natatorio-<commit>.tar.gz estudiante@<server SSH address>:
```

`<server SSH address>` is the address you use for SSH (on the CTI VM, its address on the VPN).

`deploy/package.sh` takes a commit (default `HEAD`) and writes `natatorio-<commit>.tar.gz` in the current folder, with that commit's `deploy/install.sh`, its code as a git bundle, its app images (PHP and proxy, built for x86_64 like the CTI VM), the Postgres and Caddy images it uses, its PHP packages (`backend/vendor`, installed by Composer in that PHP image) and a copy of `media/`. Building the images downloads packages from several sites, and one of them is GitHub, which is why it happens on your computer and not on the server.

### Install

1. Take the script out of the package, then prepare the server. It asks for the `sudo` password:

   ```bash
   tar -xzf natatorio-<commit>.tar.gz install.sh
   sudo bash install.sh system "$USER"
   ```

   It turns SELinux on (enforcing), installs Docker and git, locks the Docker packages at their installed versions, opens `http` and `https` in the firewall and closes `cockpit` and `dhcpv6-client`. If anything else is open, it lists it and leaves it, so you can check with CTI. If SELinux was disabled, it stops and says so: run `sudo reboot`, wait a few minutes (the first boot labels every file and restarts once more on its own), sign in again and run the same `sudo bash install.sh system "$USER"`. It may also stop and ask for a reboot to load the kernel modules Docker needs: do the same.

   Sign out and back in, so your user can run Docker.

2. Install and start the app, as your normal user:

   ```bash
   bash install.sh app natatorio-<commit>.tar.gz gimnasiopesas.uprm.edu
   ```

   It puts the package's code in `~/app` (a git folder with no remote), its PHP packages in `~/app/backend/vendor` and its `media/` in `~/app/media`, and writes the secrets to `~/app/.env` and `~/app/backend/.env`. The script never prints them. Both files are readable only by their owner, and `~/app/backend/.env` belongs to the container's web user, so editing it needs `sudo`. It also writes `~/deploy/prod.yml`, the production settings kept outside the code folder. Then it loads the package's images, runs the migrations, starts the app on `127.0.0.1:8080` and starts the HTTPS front (Caddy) from `~/edge`. Caddy gets a certificate from Let's Encrypt and tells browsers to use only HTTPS for the site (HSTS). Emails go out through `mail.uprm.edu`, from `no-reply@gimnasiopesas.uprm.edu`. Backups go to `~/backups`, outside the code folder, so a reinstall or an update never deletes them. Each copy there is encrypted with the `APP_KEY` in `~/app/backend/.env`, so it opens only with that key (see "Restore on a new server"). Each folder the containers use gets the SELinux label for containers (`:z` in the compose files).

3. Create the first Administrator with the command the script prints at the end. It shows the password once. To do it in step 2 instead, set `ADMIN_NAME` and `ADMIN_EMAIL` before the command (`ADMIN_NAME="Full name" ADMIN_EMAIL=name@upr.edu bash install.sh app ...`): the script creates the Administrator and prints the password once on your terminal. If an active Administrator already exists, it says so and goes on.

   If no Administrator can sign in, give an existing active Administrator a new password. It is shown once, and it ends that account's open sign-ins:

   ```bash
   cd ~/app && docker compose -f docker-compose.yml -f ~/deploy/prod.yml exec app php artisan staff:create-admin --reset --email "name@upr.edu"
   ```

   A sign-in lockout by IP address is not cleared. It ends on its own within 15 minutes.

4. Fill in the store address: with `sudo`, edit `~/app/backend/.env` and set `WOOCOMMERCE_URL` (https only). The store's read-only key does not go in this file. Then apply the address. The app reads its settings from a cache that the script builds, so build it again and start a new app container:

   ```bash
   cd ~/app && docker compose -f docker-compose.yml -f ~/deploy/prod.yml run --rm --no-deps app php artisan optimize
   docker compose -f docker-compose.yml -f ~/deploy/prod.yml up -d --force-recreate app
   ```

   Save the store's read-only key with **Replace** on the Store sync screen, or from the server with this command, run after the two above. It asks for the key and secret without showing them, tests them against the store, prints only the last 7 characters and runs the first store sync:

   ```bash
   cd ~/app && docker compose -f docker-compose.yml -f ~/deploy/prod.yml exec app php artisan store:key
   ```

To check it worked: the script ends with `App is up`, and `https://gimnasiopesas.uprm.edu` opens the app with no certificate warning.

Every Docker Compose command in production names both files, so the development override is never loaded:

```bash
cd ~/app && docker compose -f docker-compose.yml -f ~/deploy/prod.yml ps
```

A test machine that the internet cannot reach gets no certificate from Let's Encrypt, and `mail.uprm.edu` does not take its mail. Install it with `TLS_INTERNAL=1 MAIL_MAILER=log bash install.sh app <package> <domain>`: Caddy makes its own certificate (browsers warn about it), and emails are only written to the app log (`docker compose -f docker-compose.yml -f ~/deploy/prod.yml logs app`).

Mail settings live in `~/app/.env`: `MAIL_MAILER` (`smtp` or `log`), `MAIL_HOST` and `MAIL_PORT`. After a change, run the two commands of step 4 in `~/app`.

HSTS starts at one day (`max-age=86400` in `~/edge/Caddyfile`), so a certificate problem in the first weeks does not lock browsers out for long. Once HTTPS has worked for a few weeks, change it to `max-age=31536000` (one year) and run `docker compose restart` in `~/edge`. A Caddyfile written by hand may have no such line: add `header Strict-Transport-Security "max-age=86400"` inside the site block, then run `docker compose restart` in `~/edge`. The same for compression: if the update says the Caddyfile does not compress answers, add `encode zstd gzip` inside the site block.

Docker versions: `system` locks the Docker packages, so `dnf update` never moves Docker to a new version on its own. To move to a newer one, on purpose:

```bash
sudo dnf versionlock delete docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo dnf update docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo bash ~/app/deploy/install.sh system "$USER"
```

The last command locks the new versions.

### Update and roll back

Make a package of the new version and copy it to the server ("Make a package"), then:

```bash
bash ~/app/deploy/install.sh update ~/natatorio-<commit>.tar.gz
```

It checks the package before it stops anything (a damaged or incomplete package ends the update there, with the app still running), makes a backup, puts the app in maintenance, moves the code to the package's commit, puts in its images, PHP packages and media files, runs the migrations (it prints each one) and brings the app back. If a step fails, the app stays in maintenance: fix the cause and run the update again. That second run keeps the backup made before the failed one instead of making a new one, because only the two newest backups are kept.

Media: the package's files replace the files with the same name in `~/app/media`, and files that are only on the server stay. If an older update left `~/app/media` owned by root (Docker makes the folder as root when it is missing at start), the update gives it back to your user.

The update keeps your own changes in `~/deploy/prod.yml`, `~/edge/Caddyfile` and `~/app/.env`. It changes them only where they still hold a default of an older version of the script (a Caddyfile exactly as an older script wrote it, which gets HSTS and loses `tls internal`; `MAIL_MAILER=log` in a `.env` an older script wrote; a backup folder without the SELinux label; a `prod.yml` with no `db` part, which gets the Postgres image of the package; an `~/edge/compose.yml` that names Caddy's Docker Hub image, which gets the one from the package). A file you edited by hand is left as it is, and the update says so. A backup folder line in `prod.yml` with another option instead of `:z` stops the update, which says what to change; the app stays in maintenance until you run it again. It keeps a copy of each changed file next to it (`.bak-<date>`) and prints each change. On a test machine, run it with `TLS_INTERNAL=1 MAIL_MAILER=log` to keep the own certificate and the mail log. To replace `prod.yml` and the Caddyfile with today's defaults, run it with `REWRITE_CONFIG=1`.

A server installed before update packages (December 12, 2026), such as the CTI VM, cloned its code from GitHub and has the old defaults; one installed before December 10, 2026 also does not run SELinux. Bring it up to date once with the script in a new package. Copy the package to the server, then, in the folder where it is:

```bash
tar -xzf natatorio-<commit>.tar.gz install.sh
sudo bash install.sh system "$USER"
bash install.sh update natatorio-<commit>.tar.gz
```

`system` may ask for a reboot: reboot, sign in again and run `system` again before the update. The update also removes the git remote that pointed to GitHub. Later updates use the copy in `~/app/deploy`.

Each update keeps the package's code, images and PHP packages on the server. To go back to the version of a package this server installed before, name its commit: `REF=<old-commit> bash ~/app/deploy/install.sh update ~/natatorio-<any-commit>.tar.gz` (any package works there, for its media files). The commits you can name, with their descriptions: `git -C ~/app for-each-ref refs/packages --format='%(refname:lstrip=2) %(subject)'`. The server keeps the 3 newest packages by commit date, besides the one it runs, and deletes the older ones. For any other version, update with its package. Going back does not undo database changes. For that, restore the backup the update made, from the Backups screen. For a commit with no package installed here, which includes every commit from before update packages (December 12, 2026), the update says so and stops before it changes anything.

### If a restore fails and the app stays in maintenance

Before a restore, the app saves the present data in `~/backups/safety-<date>-<time>.dump.enc`. If the restore fails, it loads that file back by itself and the app opens again. If that fails too, the app stays in maintenance and the app log names the file. Fix the cause first (a full disk, for example), then run:

```bash
cd ~/app && docker compose -f docker-compose.yml -f ~/deploy/prod.yml exec app php artisan backups:recover
```

It asks before it changes anything, puts the data and the photos from before the restore back, and opens the app. If it fails, the file stays and you can run it again. Do not run `install.sh update` or `php artisan up` before it: either one opens the app with the wrong data, and the command refuses to run while the app is open because it would delete what people entered since.

If the server or the container stopped in the middle of a restore, the command says a backup or restore is still running. Delete the file `~/backups/running` and run it again.

### Restore on a new server

If the server is lost, set up a new one from the last copy downloaded from the Backups screen (the Friday copy) and its password:

1. Copy a package to the new server and prepare it as in step 1 of "Install".
2. Copy the file to the new server's home folder, keeping the name the app gave it (`backup-<date>-<time>.tar.enc`), for example with `scp`.
3. Install the app and load the copy:

   ```bash
   bash install.sh restore natatorio-<commit>.tar.gz backup-2026-12-05-140000.tar.enc gimnasiopesas.uprm.edu
   ```

   It asks for the copy's password first, so a wrong password stops it before anything is installed. Type it at that prompt, never as `BACKUP_PASSWORD=... bash install.sh`: a password in the command stays in the shell history. Then it installs the app as in step 2 and loads the copy: the data, the photos and the staff accounts. Everyone signs in with the password they had when the copy was made. Nobody needs a new Administrator.
4. Fill in the store values as in step 4.

It works only on a server with no accounts yet. On a server in use, restore a copy from the Backups screen.

The copies the app keeps in `~/backups` are different from the file you downloaded: they are encrypted with the `APP_KEY` line of `~/app/backend/.env`, not with a password. The new server makes its own `APP_KEY`, and the restore stores the copy again encrypted with it. If that key is lost or replaced, the stored copies cannot be opened, so keep a copy of `~/app/backend/.env` outside the server. To open a stored copy by hand, put the `APP_KEY` value (the whole text after `APP_KEY=`) in a variable and run:

```bash
APP_KEY='<value of APP_KEY>' openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:APP_KEY -in ~/backups/backup-<date>-<time>.tar -out backup.tar
```

A copy made before this change is a plain tar, and it still restores.
