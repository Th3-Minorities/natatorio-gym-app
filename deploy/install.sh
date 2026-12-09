#!/usr/bin/env bash
# Production install and update for the CTI VM (Rocky Linux 10). Steps and examples: README.md, "Production".
#   sudo bash install.sh system [user]   Docker, git and the firewall. Run once as root.
#   bash install.sh app <domain> [dir]   Clone, secrets, build, start, HTTPS front. Run as the normal user.
#   bash install.sh update [dir]         Backup, new code (REF, default origin/main), build, migrate, start.
# Safe to run again: each step skips what is already done.
#
# Variables that change the defaults, set before the command (for example REF=<commit> bash install.sh update):
#   PROJECT      Docker Compose project name, default natatorio-gym-app. An existing install keeps the one in its .env.
#   APP_PORT     Port of the app on 127.0.0.1, default 8080. An existing install keeps the one in its .env.
#   DEPLOY_DIR   Folder of prod.yml, default ~/deploy.
#   BACKUP_DIR   Folder of the backups, default ~/backups.
#   EDGE_DIR     Folder of the HTTPS front (Caddy), default ~/edge.
#   REPO_URL     Repository to clone, default the project's GitHub repository.
#   NO_EDGE      Set to any value to skip the HTTPS front.
#   REF          What update moves to, default origin/main. Use a commit to go back.
#   MAIL_MAILER  Mailer written to a new .env, default log (smtp once CTI authorizes the VM).
#   ADMIN_NAME, ADMIN_EMAIL  Set both and app creates the first Administrator at the end. The password is shown once, on the terminal.
set -Eeuo pipefail
trap 'echo "install.sh: FAILED at line $LINENO" >&2' ERR

PROJECT=${PROJECT:-natatorio-gym-app}
APP_PORT=${APP_PORT:-8080}
DEPLOY_DIR=${DEPLOY_DIR:-$HOME/deploy}
BACKUP_DIR=${BACKUP_DIR:-$HOME/backups}
EDGE_DIR=${EDGE_DIR:-$HOME/edge}
# Until CTI authorizes the VM on mail.uprm.edu emails go to "docker compose logs app". Later: smtp (see README).
MAIL_MAILER=${MAIL_MAILER:-log}
REPO_URL=${REPO_URL:-https://github.com/Th3-Minorities/natatorio-gym-app.git}
REF=${REF:-origin/main}

die() { echo "install.sh: $*" >&2; exit 1; }
# Port and project name of an existing install come from its .env.
read_env() {
    APP_PORT=$(sed -n 's/^APP_PORT=//p' .env); APP_PORT=${APP_PORT:-8080}
    PROJECT=$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' .env); PROJECT=${PROJECT:-natatorio-gym-app}
}
# Never the development override file: it keeps vendor in a volume and restarts "unless-stopped".
dc() { docker compose -f docker-compose.yml -f "$DEPLOY_DIR/prod.yml" "$@"; }

system() {
    [ "$(id -u)" -eq 0 ] || die "run it with sudo"
    local user=${1:-${SUDO_USER:-}}
    id "$user" >/dev/null 2>&1 || die "name the user that runs the app: sudo bash install.sh system <user>"

    local fresh=
    rpm -q docker-ce >/dev/null || fresh=1
    if [ ! -f /etc/yum.repos.d/docker-ce.repo ]; then
        dnf install -y dnf-plugins-core
        dnf config-manager --add-repo https://download.docker.com/linux/rhel/docker-ce.repo
    fi
    # iptables-nft: without it dockerd stops with "failed to create NAT chain DOCKER ... 'ipv4' is not a valid backend",
    # because firewalld's direct interface calls the iptables command.
    dnf install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin git iptables-nft
    # firewalld has to see the new iptables command. Only on the first install, so running Docker rules are not touched.
    [ -z "$fresh" ] || systemctl restart firewalld
    systemctl enable --now docker
    usermod -aG docker "$user"

    if ! firewall-cmd --permanent --query-service=http >/dev/null || ! firewall-cmd --permanent --query-service=https >/dev/null; then
        firewall-cmd --permanent --add-service=http --add-service=https
        firewall-cmd --reload
    fi
    echo "Done. $user must sign out and back in (Docker group), then run: bash install.sh app <domain>"
}

# Packages, then the folders PHP writes to (folders only: the tracked files inside keep their owner).
# As root in a throwaway container, because the code belongs to the user.
code_setup() {
    dc run --rm --no-deps -u root app sh -c "composer install --no-dev --optimize-autoloader --no-interaction --no-progress \
        && chown -R www-data:www-data vendor /var/www/backups && chmod 700 /var/www/backups \
        && find storage bootstrap/cache -type d -exec chown www-data:www-data {} + \
        && chown www-data:www-data .env && chmod 600 .env"
}

health() {
    grep -q '"status":"ok"' <<<"$(curl -fsS "http://127.0.0.1:$APP_PORT/api/health" || true)" || die "/api/health did not answer ok on port $APP_PORT"
    echo "App is up: http://127.0.0.1:$APP_PORT/api/health answers ok."
}

app() {
    local domain=${1:-} dir=${2:-$HOME/app}
    [ "$(id -u)" -ne 0 ] || die "run app as your normal user, not with sudo"
    [ -n "$domain" ] || die "name the domain: bash install.sh app <domain> [dir]"
    docker info >/dev/null 2>&1 || die "Docker is not reachable: run the system part, then sign out and back in"

    [ -d "$dir/.git" ] || git clone "$REPO_URL" "$dir"
    cd "$dir"
    mkdir -p "$DEPLOY_DIR" "$BACKUP_DIR"

    if [ ! -f .env ]; then
        # A new password would not open the existing database: Postgres keeps the one it was created with.
        if docker volume inspect "${PROJECT}_postgres_data" >/dev/null 2>&1; then
            die "database volume exists but .env is missing: restore .env (POSTGRES_PASSWORD) first"
        fi
        (umask 077; cat > .env <<EOF
COMPOSE_PROJECT_NAME=$PROJECT
# Skips the development setup in the app container (composer, key, migrations on each start).
APP_ENV=production
APP_PORT=$APP_PORT
POSTGRES_DB=natatorio_gym
POSTGRES_USER=natatorio
POSTGRES_PASSWORD=$(openssl rand -hex 24)
# log until CTI authorizes the VM on mail.uprm.edu; then smtp plus MAIL_HOST, MAIL_PORT, MAIL_USERNAME, MAIL_PASSWORD, MAIL_SCHEME.
MAIL_MAILER=$MAIL_MAILER
EOF
        )
        echo "Wrote .env with a new database password."
    fi
    read_env

    if [ ! -f "$DEPLOY_DIR/prod.yml" ]; then
        cat > "$DEPLOY_DIR/prod.yml" <<EOF
# Production additions to docker-compose.yml, kept outside the code folder.
services:
  app:
    image: $PROJECT-php:local
    environment:
      MAIL_MAILER: \${MAIL_MAILER:-log}
    volumes:
      # Backups outside the code folder, so a reinstall or update never deletes them.
      - $BACKUP_DIR:/var/www/backups
  # The scheduler makes the automatic backups, so it needs the same folder.
  scheduler:
    image: $PROJECT-php:local
    volumes:
      - $BACKUP_DIR:/var/www/backups
  proxy:
    image: $PROJECT-proxy:local
EOF
        echo "Wrote $DEPLOY_DIR/prod.yml."
    fi

    dc build

    if [ ! -f backend/.env ]; then
        # Docker's address on the stack network: the proxy sees Caddy's requests coming from it.
        dc up --no-start db
        local gateway
        gateway=$(docker network inspect -f '{{(index .IPAM.Config 0).Gateway}}' "${PROJECT}_default")
        (umask 077; sed -e 's|^APP_ENV=.*|APP_ENV=production|' \
            -e 's|^APP_DEBUG=.*|APP_DEBUG=false|' \
            -e "s|^APP_URL=.*|APP_URL=https://$domain|" \
            -e "s|^TRUSTED_PROXIES=.*|TRUSTED_PROXIES=$gateway|" \
            -e 's|^LOG_LEVEL=.*|LOG_LEVEL=warning|' \
            -e 's|^BACKUP_PATH=.*|BACKUP_PATH=/var/www/backups|' \
            -e "s|^MAIL_FROM_ADDRESS=.*|MAIL_FROM_ADDRESS=\"no-reply@$domain\"|" \
            -e '/^E2E_/d' -e '/browser-test account/d' \
            backend/.env.example > backend/.env
          echo 'SESSION_SECURE_COOKIE=true' >> backend/.env)
        for key in APP_ENV=production APP_DEBUG=false "TRUSTED_PROXIES=$gateway" BACKUP_PATH=/var/www/backups LOG_LEVEL=warning; do
            grep -qx "$key" backend/.env || { rm -f backend/.env; die "backend/.env.example changed: $key not set"; }
        done
        echo "Wrote backend/.env (TRUSTED_PROXIES=$gateway)."
    fi

    code_setup
    dc run --rm --no-deps app sh -c 'grep -q "^APP_KEY=." .env || php artisan key:generate --force'
    dc up -d --wait db
    dc run --rm app php artisan migrate --force
    dc up -d --wait
    health

    if [ -z "${NO_EDGE:-}" ]; then
        mkdir -p "$EDGE_DIR"
        [ -f "$EDGE_DIR/Caddyfile" ] || cat > "$EDGE_DIR/Caddyfile" <<EOF
$domain {
	# Own certificate until CTI opens 80/443 from the internet; then delete this line and Caddy gets one from Let's Encrypt.
	tls internal
	reverse_proxy 127.0.0.1:$APP_PORT
}
EOF
        [ -f "$EDGE_DIR/compose.yml" ] || cat > "$EDGE_DIR/compose.yml" <<'EOF'
name: edge
services:
  caddy:
    image: caddy:2.11.9-alpine
    restart: always
    network_mode: host
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
volumes:
  caddy_data:
  caddy_config:
EOF
        (cd "$EDGE_DIR" && docker compose up -d)
        echo "HTTPS front is up: https://$domain"
    fi

    if [ -n "${ADMIN_NAME:-}" ] && [ -n "${ADMIN_EMAIL:-}" ]; then
        local out
        # The password goes to the terminal only, never to a file. A second run finds the Administrator and goes on.
        if out=$(dc exec -T app php artisan staff:create-admin --name "$ADMIN_NAME" --email "$ADMIN_EMAIL" </dev/null 2>&1); then
            printf '%s\n' "$out"
        elif grep -qF 'An active Administrator already exists.' <<<"$out"; then
            printf '%s\n' "$out"
        else
            printf '%s\n' "$out" >&2
            die "could not create the first Administrator"
        fi
    else
        cat <<EOF

Last step, once: create the first Administrator. The password is shown one time only.
  cd $dir && docker compose -f docker-compose.yml -f $DEPLOY_DIR/prod.yml exec app php artisan staff:create-admin --name "Full name" --email "name@upr.edu"
EOF
    fi
}

update() {
    local dir=${1:-$HOME/app}
    cd "$dir"
    for f in .env "$DEPLOY_DIR/prod.yml"; do [ -f "$f" ] || die "no $f: run install.sh app first"; done
    read_env

    # Checked before anything is stopped, so a network or name error never leaves the app in maintenance.
    git fetch -q origin || die "could not fetch from GitHub: check the network. The app was not touched."
    git rev-parse --verify -q "$REF^{commit}" >/dev/null || die "$REF is not a known commit. The app was not touched."
    git diff --quiet HEAD || die "the code folder has local changes: undo them first. The app was not touched."

    if [ -e backend/storage/framework/down ]; then
        # A stopped update left the app in maintenance. Its backup is the only clean copy (only 2 are kept): do not replace it.
        echo "Kept the backup from the stopped update."
    else
        local out line
        # shellcheck disable=SC2016 # PHP code, not shell.
        out=$(dc exec -T app php artisan tinker --execute '$b = app(App\Services\Backups::class); $b->start("backup");
            try { $n = $b->create(); app(App\Services\AuditLog::class)->recordSystem("backup.create", after: ["name" => $n]); echo "\nBACKUP_OK:$n\n"; }
            finally { $b->finish(); }') || out=
        line=$(printf '%s\n' "$out" | grep -xE 'BACKUP_OK:backup-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}\.tar' | head -n 1) || line=
        [ -n "$line" ] || die "the backup before the update failed"
        echo "Backup made: ${line#BACKUP_OK:}"
    fi

    # If a step below fails, the app stays in maintenance: fix it, then run this again.
    dc exec -T app php artisan down
    git checkout -q --detach "$REF"
    dc build
    code_setup
    dc run --rm app php artisan migrate --force
    # Before "up --wait": the health check fails in maintenance.
    dc run --rm --no-deps app php artisan up
    dc up -d --wait
    health
    echo "Now on $(git log --oneline -1)."
}

case ${1:-} in
    system|app|update) "$@" ;;
    *) sed -n '2,6p' "$0"; exit 1 ;;
esac
