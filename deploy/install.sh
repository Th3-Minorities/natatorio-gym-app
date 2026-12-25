#!/usr/bin/env bash
# Production install, update and restore for the CTI VM (Rocky Linux 10). Steps and examples: README.md, "Production (CTI VM)".
#   sudo bash install.sh system [user]                     Docker, git, firewall and SELinux. Run as root, again after a reboot it asks for.
#   bash install.sh app <package> <domain> [dir]           Code, secrets, images, start, HTTPS front. Run as the normal user.
#   bash install.sh update <package> [dir]                 Backup, the package's code (or REF) and images, migrate, start.
#   bash install.sh restore <package> <backup-....tar.enc> <domain> [dir]   New server only: app, then load a copy from Backups.
# Safe to run again: each step skips what is already done.
# <package> is a natatorio-<commit>.tar.gz made by deploy/package.sh and copied to the server: the server never
# downloads the code, the PHP packages or any container image. Only system needs the internet (Rocky Linux and Docker
# packages). PACKAGE=<file> works too.
#
# Variables that change the defaults, set before the command (for example REF=<commit> bash install.sh update <package>):
#   PROJECT         Docker Compose project name, default natatorio-gym-app. An existing install keeps the one in its .env.
#   APP_PORT        Port of the app on 127.0.0.1, default 8080. An existing install keeps the one in its .env.
#   DEPLOY_DIR      Folder of prod.yml, default ~/deploy.
#   BACKUP_DIR      Folder of the backups, default ~/backups.
#   EDGE_DIR        Folder of the HTTPS front (Caddy), default ~/edge.
#   NO_EDGE         Set to any value to skip the HTTPS front.
#   TLS_INTERNAL    Set to any value on a server the internet cannot reach (a test machine): Caddy makes its own
#                   certificate instead of getting one from Let's Encrypt, and browsers warn about it.
#   MAIL_MAILER     smtp (default) sends through MAIL_HOST; log only writes emails to the app log (test machines).
#   MAIL_HOST, MAIL_PORT  Mail server, default mail.uprm.edu and 25 (it accepts the server's address, no password).
#   MAIL_FROM       Sender, default no-reply@<domain>.
#   DOCKER_VERSION  Docker version for a new install, default 29.10.1. system locks the Docker packages at the installed versions.
#   REF             What update moves to, default the package's commit. To go back, the commit of any package this
#                   server installed before (otherwise update with that commit's package).
#   REWRITE_CONFIG  Set to any value and update rewrites prod.yml and the Caddyfile with today's defaults (old copies kept).
#   BACKUP_PASSWORD Password of the copy for restore. Without it, restore asks for it, which is the safer way. Never type it
#                   in the command (BACKUP_PASSWORD=... bash install.sh): it stays in the shell history. To set it, read it
#                   first without showing it: read -rs BACKUP_PASSWORD && export BACKUP_PASSWORD
#   ADMIN_NAME, ADMIN_EMAIL  Set both and app creates the first Administrator at the end. The password is shown once, on the terminal.
set -Eeuo pipefail
trap 'echo "install.sh: FAILED at line $LINENO" >&2' ERR
# The opened package and restore's opened copy are deleted at the end, also after a failure. Emptied first, so a
# variable of the same name in the environment is never deleted or taken for them.
PKG='' PKG_COMMIT='' tmp=''
trap '[ -z "$PKG" ] || rm -rf "$PKG"; [ -z "$tmp" ] || rm -rf "$tmp"' EXIT

PROJECT=${PROJECT:-natatorio-gym-app}
APP_PORT=${APP_PORT:-8080}
DEPLOY_DIR=${DEPLOY_DIR:-$HOME/deploy}
BACKUP_DIR=${BACKUP_DIR:-$HOME/backups}
EDGE_DIR=${EDGE_DIR:-$HOME/edge}
# What the person asked for, before the default: update keeps an existing "log" only when asked to.
MAIL_ASKED=${MAIL_MAILER:-}
MAIL_MAILER=${MAIL_MAILER:-smtp}
MAIL_HOST=${MAIL_HOST:-mail.uprm.edu}
MAIL_PORT=${MAIL_PORT:-25}
DOCKER_VERSION=${DOCKER_VERSION:-29.10.1}
# The HTTPS front's image. deploy/package.sh reads this line and puts the image in the package.
CADDY_IMAGE=caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
STAMP=$(date +%Y%m%d-%H%M%S)
# This script as it was when it started: update compares it with the new code's copy.
SELF_SUM=$(sha256sum < "$0" 2>/dev/null) || SELF_SUM=
DOCKER_PACKAGES=(docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin)

die() { echo "install.sh: $*" >&2; exit 1; }
# Port and project name of an existing install come from its .env.
read_env() {
    APP_PORT=$(sed -n 's/^APP_PORT=//p' .env); APP_PORT=${APP_PORT:-8080}
    PROJECT=$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' .env); PROJECT=${PROJECT:-natatorio-gym-app}
}
# Never the development override file: it keeps vendor in a volume and restarts "unless-stopped".
dc() { docker compose -f docker-compose.yml -f "$DEPLOY_DIR/prod.yml" "$@"; }

# Opens the package once into a folder of its own: code.bundle (git), vendor.tar.gz (PHP packages), images.tar.gz
# (the app, database and Caddy images), media/.
package_open() {
    [ -z "$PKG" ] || return 0
    # The re-run of update with the new code's script gets the folder the first run opened, so the package is not opened
    # again while the app is in maintenance. Only a folder of this script's own name, so no other folder is ever deleted.
    if [ -n "${UPDATE_NEW_SCRIPT:-}" ] && [[ ${PKG_OPEN:-} == "$HOME"/.package-* ]] && [ -f "$PKG_OPEN/code.bundle" ]; then
        PKG=$PKG_OPEN
        PKG_COMMIT=$(git bundle list-heads "$PKG/code.bundle" refs/heads/package | cut -d' ' -f1)
        return 0
    fi
    { [ -n "${PACKAGE:-}" ] && [ -f "$PACKAGE" ]; } || die "name the package made by deploy/package.sh: bash install.sh $1 natatorio-<commit>.tar.gz ..."
    PKG=$(mktemp -d "$HOME/.package-XXXXXX")
    tar -xzf "$PACKAGE" -C "$PKG" || die "could not open $PACKAGE"
    { [ -f "$PKG/code.bundle" ] && [ -f "$PKG/vendor.tar.gz" ] && [ -f "$PKG/images.tar.gz" ]; } || die "$PACKAGE is not a package made by deploy/package.sh"
    # The PHP packages are opened only after the app is stopped, so a damaged file has to be found here.
    tar -tzf "$PKG/vendor.tar.gz" >/dev/null || die "the PHP packages in $PACKAGE are damaged: copy or make the package again"
    PKG_COMMIT=$(git bundle list-heads "$PKG/code.bundle" refs/heads/package | cut -d' ' -f1)
    [ -n "$PKG_COMMIT" ] || die "$PACKAGE has no code in it"
}

# Everything of the package's commit is kept on the server, so a later REF=<commit> can go back to it: its code in the
# code folder's git (a ref of its own), its images in Docker (tagged with the commit), its PHP packages in DEPLOY_DIR.
# Only the 3 newest packages (by commit date) stay, besides the one the code folder is on and this one.
package_keep() {
    git fetch -q "$PKG/code.bundle" "refs/heads/package:refs/packages/$PKG_COMMIT"
    docker load -q -i "$PKG/images.tar.gz" >/dev/null || die "the images in $PACKAGE are damaged: copy or make the package again"
    mkdir -p "$DEPLOY_DIR"
    cp "$PKG/vendor.tar.gz" "$DEPLOY_DIR/vendor-$PKG_COMMIT.tar.gz"
    local keep head sha
    keep=$(git for-each-ref --count=3 --sort=-committerdate --format='%(refname:lstrip=2)' refs/packages | tr '\n' ' ')
    head=$(git rev-parse -q --verify HEAD || true)
    for sha in $(git for-each-ref --format='%(refname:lstrip=2)' refs/packages); do
        case " $keep$head $PKG_COMMIT " in *" $sha "*) continue ;; esac
        docker rmi natatorio-package-{php,proxy,db,caddy}:"$sha" >/dev/null 2>&1 || true
        rm -f "$DEPLOY_DIR/vendor-$sha.tar.gz"
        git update-ref -d "refs/packages/$sha"
    done
}

# docker-compose.yml mounts media/ into the app. When the folder is missing at "up", Docker makes it as root, and then
# the user cannot write the guide set into it: give it back, as root in a throwaway container (the db image, which runs
# as root and keeps its capabilities).
media_owner() {
    if [ -d media ] && [ -n "$(find media ! -user "$(id -u)" -print -quit 2>/dev/null)" ]; then
        dc run --rm --no-deps -T -u root -v "$PWD/media:/media:z" --entrypoint chown db -R "$(id -u):$(id -g)" /media </dev/null
        echo "Gave $PWD/media back to $(id -un): Docker had made it as root."
    fi
}

# media/ is not in git (the machine guide set): it comes with the package. Its files replace the ones with the same name,
# and files only on the server stay. Done before any "up", so Docker always finds the folder and never makes it as root.
media_update() {
    media_owner
    mkdir -p media
    [ ! -d "$PKG/media" ] || cp -a --remove-destination "$PKG/media/." media/
}

# SELinux enforcing. From "disabled" it takes a relabel of every file at boot, so the script stops and asks for a reboot.
selinux() {
    if ! command -v getenforce >/dev/null || [ ! -f /etc/selinux/config ]; then
        dnf install -y selinux-policy-targeted libselinux-utils policycoreutils
    fi
    case $(getenforce) in
        Enforcing) ;;
        Permissive) setenforce 1 ;;
        *)
            # Permissive for the relabel boot, so a file it missed cannot stop the server from starting; the next run turns it to enforcing.
            sed -i 's/^SELINUX=.*/SELINUX=permissive/' /etc/selinux/config
            # A selinux=0 or enforcing=0 boot option also turns SELinux off or to permissive.
            grubby --update-kernel ALL --remove-args "selinux enforcing"
            touch /.autorelabel
            cat <<EOF

SELinux is disabled on this server. It is now set to turn on at the next boot.
Nothing else was changed. Do this now:
  1. sudo reboot
     The first boot labels every file and then restarts once more on its own. It takes a few minutes.
  2. Sign in again and run the same command: sudo bash install.sh system $1
EOF
            exit 3
            ;;
    esac
    if ! grep -qx 'SELINUX=enforcing' /etc/selinux/config; then
        sed -i 's/^SELINUX=.*/SELINUX=enforcing/' /etc/selinux/config
        echo "SELinux is enforcing, now and after each reboot."
    fi
}

system() {
    [ "$(id -u)" -eq 0 ] || die "run it with sudo"
    local user=${1:-${SUDO_USER:-}}
    id "$user" >/dev/null 2>&1 || die "name the user that runs the app: sudo bash install.sh system <user>"
    selinux "$user"

    local fresh=
    rpm -q docker-ce >/dev/null || fresh=1
    # iptables-nft: without it dockerd stops with "failed to create NAT chain DOCKER ... 'ipv4' is not a valid backend",
    # because firewalld's direct interface calls the iptables command.
    dnf install -y dnf-plugins-core python3-dnf-plugin-versionlock firewalld git iptables-nft
    [ -f /etc/yum.repos.d/docker-ce.repo ] || dnf config-manager --add-repo https://download.docker.com/linux/rhel/docker-ce.repo
    # Before Docker starts, so Docker puts its rules in firewalld.
    systemctl enable --now firewalld
    if [ -n "$fresh" ]; then
        dnf install -y "docker-ce-$DOCKER_VERSION" "docker-ce-cli-$DOCKER_VERSION" containerd.io docker-buildx-plugin docker-compose-plugin
        # firewalld has to see the new iptables command. Only on the first install, so running Docker rules are not touched.
        systemctl restart firewalld
    fi
    # A "dnf update" keeps these versions, so Docker never jumps to a new major version on its own. README: how to move on.
    dnf versionlock add "${DOCKER_PACKAGES[@]}" >/dev/null
    echo "Docker packages locked at: $(rpm -q "${DOCKER_PACKAGES[@]}" | tr '\n' ' ')"

    # Security updates of the system install by themselves once a day (Docker keeps its locked version). A new kernel
    # takes effect at the next reboot, which stays a decision for whoever runs the server.
    dnf install -y dnf-automatic
    sed -i -e 's/^upgrade_type *=.*/upgrade_type = security/' -e 's/^apply_updates *=.*/apply_updates = yes/' /etc/dnf/automatic.conf
    systemctl enable --now dnf-automatic.timer

    # Containers get SELinux labels: each one sees only its own files and the folders shared with it (":z" in the compose files).
    local conf=/etc/docker/daemon.json
    mkdir -p /etc/docker
    if ! grep -qs '"selinux-enabled": *true' "$conf"; then
        python3 - "$conf" <<'EOF'
import json, os, sys
path = sys.argv[1]
conf = json.load(open(path)) if os.path.isfile(path) and os.path.getsize(path) else {}
conf["selinux-enabled"] = True
open(path, "w").write(json.dumps(conf, indent=2) + "\n")
EOF
        echo "Turned on Docker's SELinux support in $conf."
        systemctl is-active -q docker && systemctl restart docker
    fi
    # Docker's network rules need the netfilter modules of the running kernel. Minimal (cloud) images ship only
    # kernel-modules-core, and installing Docker may have brought kernel-modules-extra, where they are, for a newer kernel only.
    if ! modinfo -F filename xt_addrtype >/dev/null 2>&1 && ! dnf install -y "kernel-modules-extra-$(uname -r)"; then
        cat <<EOF

The running kernel lacks the modules Docker needs, and its package is no longer offered. A newer kernel is installed.
  1. sudo reboot
  2. Sign in again and run the same command: sudo bash install.sh system $user
EOF
        exit 3
    fi
    systemctl enable --now docker
    usermod -aG docker "$user"

    # Opens http and https and closes cockpit and dhcpv6-client, which the server does not use. Anything else open is listed, not closed.
    local changed=
    for service in http https; do
        firewall-cmd --permanent --query-service="$service" >/dev/null || { firewall-cmd --permanent --add-service="$service" >/dev/null; changed=1; }
    done
    for service in cockpit dhcpv6-client; do
        ! firewall-cmd --permanent --query-service="$service" >/dev/null || { firewall-cmd --permanent --remove-service="$service" >/dev/null; changed=1; }
    done
    [ -z "$changed" ] || firewall-cmd --reload >/dev/null
    echo "Firewall allows: $(firewall-cmd --list-services)"
    local extra
    extra="$(for service in $(firewall-cmd --list-services); do case $service in ssh|http|https) ;; *) echo "service $service" ;; esac; done; for port in $(firewall-cmd --list-ports); do echo "port $port"; done)"
    [ -z "$extra" ] || echo "The firewall also has these open: $(tr '\n' ',' <<<"$extra" | sed -e 's/,$//' -e 's/,/, /g'). Left as they are, so you can check with CTI whether the server needs them." >&2
    echo "Done. $user must sign out and back in (Docker group), then run: bash install.sh app <package> <domain>"
}

prod_yml() {
    cat <<EOF
# Production additions to docker-compose.yml, kept outside the code folder.
services:
  app:
    image: $PROJECT-php:local
    environment:
      # smtp, or log to only write emails to the app log. The value is MAIL_MAILER in the .env of the code folder.
      MAIL_MAILER: \${MAIL_MAILER:-smtp}
    volumes:
      # Backups outside the code folder, so a reinstall or update never deletes them.
      # ":z" gives the folder the SELinux label of a folder shared by containers (app and scheduler).
      - $BACKUP_DIR:/var/www/backups:z
  # The scheduler makes the automatic backups, so it needs the same folder.
  scheduler:
    image: $PROJECT-php:local
    volumes:
      - $BACKUP_DIR:/var/www/backups:z
  proxy:
    image: $PROJECT-proxy:local
  # The Postgres image of docker-compose.yml, from the package.
  db:
    image: $PROJECT-db:local
EOF
}

caddyfile() {
    local domain=$1 port=$2
    echo "$domain {"
    if [ -n "${TLS_INTERNAL:-}" ]; then
        printf '\t%s\n' "# Own certificate: the internet cannot reach this server, so Let's Encrypt cannot check it. Browsers warn." "tls internal"
    fi
    printf '\t%s\n' "# Browsers use only HTTPS for this site from now on. One day to start: once HTTPS has worked for a few weeks," \
        "# raise it to max-age=31536000 (one year) and run \"docker compose restart\" in this folder." \
        'header Strict-Transport-Security "max-age=86400"' \
        "# Compressed answers (zstd or gzip, whichever the browser takes)." \
        "encode zstd gzip"
    caddy_log
    printf '\t%s\n' "reverse_proxy 127.0.0.1:$port"
    echo "}"
}

# The access log of the site. Caddy rolls the file itself, so it never fills the disk.
caddy_log() {
    printf '\t%s\n' "# Access log, one JSON line per request, in the caddy_data volume: docker compose exec caddy tail /data/access.log" \
        "# Caddy starts a new file at 10 MB and keeps 10 old ones, none older than 90 days." "log {"
    printf '\t\t%s\n' "output file /data/access.log {"
    printf '\t\t\t%s\n' "roll_size 10MiB" "roll_keep 10" "roll_keep_for 2160h"
    printf '\t\t%s\n' "}"
    caddy_log_format
    printf '\t%s\n' "}"
}

# Sign-in, reset and invitation links carry ?token= and ?email=, and the Referer header repeats them, so the log never writes them.
# REQ-NF-21 does not list full IP addresses, so the log keeps only the first 16 bits of IPv4 and 32 of IPv6.
caddy_log_format() {
    printf '\t\t%s\n' "# The links in emails carry a token and an email: the log does not keep them (query values and the Referer header)." "format filter {"
    printf '\t\t\t%s\n' "wrap json" "fields {"
    caddy_log_ip_mask
    printf '\t\t\t\t%s\n' "request>uri query {"
    printf '\t\t\t\t\t%s\n' "delete token" "delete email"
    printf '\t\t\t\t%s\n' "}" "request>headers>Referer delete"
    printf '\t\t\t%s\n' "}"
    printf '\t\t%s\n' "}"
}

caddy_log_ip_mask() {
    printf '\t\t\t\t%s\n' "# Only part of the visitor's IP address: 1.2.3.4 is kept as 1.2.0.0." \
        "request>remote_ip ip_mask 16 32" "request>client_ip ip_mask 16 32"
}

edge_compose() {
    cat <<EOF
name: edge
services:
  caddy:
    # From the package. ${CADDY_IMAGE%%@*} when this file was written.
    image: $PROJECT-caddy:local
    restart: always
    network_mode: host
    volumes:
      # ":z": the SELinux label that lets the container read the file.
      - ./Caddyfile:/etc/caddy/Caddyfile:ro,z
      - caddy_data:/data
      - caddy_config:/config
volumes:
  caddy_data:
  caddy_config:
EOF
}

# PHP packages from the vendor.tar.gz of the code's commit (Composer never runs here, so nothing is downloaded), then the folders
# PHP writes to (folders only: the tracked files inside keep their owner). The cached package and config lists go, as
# Composer's own install does, so Laravel builds them again for these packages.
# As root in a throwaway container, because the code belongs to the user. The app service drops every capability, so
# this container gets back only the ones root needs to write and chown the user's files.
code_setup() {
    dc run --rm --no-deps -T -u root --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER app sh -c "rm -rf vendor && tar -xzf - \
        && rm -f bootstrap/cache/packages.php bootstrap/cache/services.php bootstrap/cache/config.php \
        && chown -R www-data:www-data vendor /var/www/backups && chmod 700 /var/www/backups \
        && find storage bootstrap/cache -type d -exec chown www-data:www-data {} + \
        && chown www-data:www-data .env && chmod 600 .env" < "$DEPLOY_DIR/vendor-$(git rev-parse HEAD).tar.gz"
}

# The images of the code's commit, all from the package: the app's, built by deploy/package.sh (building them here would
# download packages, and the PHP extension build fetches a tool from GitHub), and the database and Caddy ones.
images() {
    local image
    for image in php proxy db caddy; do
        docker tag "natatorio-package-$image:$(git rev-parse HEAD)" "$PROJECT-$image:local"
    done
}

# Laravel's config, route, event and view caches, built from the code and .env of now. After a hand edit of backend/.env,
# run this again (README, "Production (CTI VM)").
optimize() {
    dc run --rm --no-deps app php artisan optimize </dev/null
}

health() {
    grep -q '"status":"ok"' <<<"$(curl -fsS "http://127.0.0.1:$APP_PORT/api/health" || true)" || die "/api/health did not answer ok on port $APP_PORT"
    echo "App is up: http://127.0.0.1:$APP_PORT/api/health answers ok."
}

app() {
    local domain=${1:-} dir=${2:-$HOME/app}
    [ "$(id -u)" -ne 0 ] || die "run app as your normal user, not with sudo"
    [ -n "$domain" ] || die "name the domain: bash install.sh app <package> <domain> [dir]"
    docker info >/dev/null 2>&1 || die "Docker is not reachable: run the system part, then sign out and back in"
    package_open app

    [ -d "$dir/.git" ] || git -c init.defaultBranch=main init -q "$dir"
    cd "$dir"
    package_keep
    # No commit yet: the first run, or one that failed before the checkout.
    git rev-parse -q --verify HEAD >/dev/null || { git checkout -q --detach "$PKG_COMMIT"; echo "Code folder $dir on $(git log --oneline -1)."; }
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
# smtp sends through MAIL_HOST, which accepts mail from this server without a password. log only writes emails
# to "docker compose logs app" (test machines).
MAIL_MAILER=$MAIL_MAILER
MAIL_HOST=$MAIL_HOST
MAIL_PORT=$MAIL_PORT
EOF
        )
        echo "Wrote .env with a new database password (mail: $MAIL_MAILER)."
    fi
    read_env

    if [ ! -f "$DEPLOY_DIR/prod.yml" ]; then
        prod_yml > "$DEPLOY_DIR/prod.yml"
        echo "Wrote $DEPLOY_DIR/prod.yml."
    fi

    images
    # After .env, prod.yml and the images: its chown runs in a container of this stack.
    media_update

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
            -e "s|^MAIL_FROM_ADDRESS=.*|MAIL_FROM_ADDRESS=\"${MAIL_FROM:-no-reply@$domain}\"|" \
            -e '/^E2E_/d' -e '/browser-test account/d' \
            backend/.env.example > backend/.env
          echo 'SESSION_SECURE_COOKIE=true' >> backend/.env)
        for key in APP_ENV=production APP_DEBUG=false "TRUSTED_PROXIES=$gateway" BACKUP_PATH=/var/www/backups LOG_LEVEL=warning; do
            grep -qx "$key" backend/.env || { rm -f backend/.env; die "backend/.env.example changed: $key not set"; }
        done
        echo "Wrote backend/.env (TRUSTED_PROXIES=$gateway)."
    fi

    code_setup
    dc run --rm --no-deps app sh -c 'grep -q "^APP_KEY=." .env || php artisan key:generate --force' </dev/null
    optimize
    dc up -d --wait db
    dc run --rm app php artisan migrate --force </dev/null
    # The semester weekly hours, only when there are none yet (never the demo seed).
    dc run --rm app php artisan schedule:load-base </dev/null
    dc up -d --wait
    health

    if [ -z "${NO_EDGE:-}" ]; then
        mkdir -p "$EDGE_DIR"
        [ -f "$EDGE_DIR/Caddyfile" ] || caddyfile "$domain" "$APP_PORT" > "$EDGE_DIR/Caddyfile"
        [ -f "$EDGE_DIR/compose.yml" ] || edge_compose > "$EDGE_DIR/compose.yml"
        (cd "$EDGE_DIR" && docker compose up -d)
        # The first request fails for about a second while Caddy starts.
        for _ in $(seq 30); do
            curl -skf --resolve "$domain:443:127.0.0.1" "https://$domain/api/health" >/dev/null && break
            sleep 1
        done
        if grep -q '^[[:space:]]*tls internal' "$EDGE_DIR/Caddyfile"; then
            echo "HTTPS front is up with its own certificate: https://$domain"
        else
            echo "HTTPS front is up: https://$domain (the certificate from Let's Encrypt takes up to a minute the first time)"
        fi
    fi

    # restore loads the accounts from the copy.
    [ -z "${RESTORING:-}" ] || return 0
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

# Brings files written by an older install.sh to today's defaults, but only the parts that still hold an old default.
# Everything else in them stays as it is. Each changed file keeps a copy next to it (.bak-<date>).
config_update() {
    local prod=$DEPLOY_DIR/prod.yml
    if [ -n "${REWRITE_CONFIG:-}" ]; then
        cp -p "$prod" "$prod.bak-$STAMP"
        prod_yml > "$prod"
        echo "Rewrote $prod with today's defaults (old copy: $prod.bak-$STAMP)."
    fi

    local mail=smtp
    [ "$MAIL_ASKED" != log ] || mail=log
    if [ "$mail" = smtp ] && grep -qE '^[[:space:]]*MAIL_MAILER: *\$\{MAIL_MAILER:-log\}[[:space:]]*$' "$prod"; then
        cp -p "$prod" "$prod.bak-$STAMP"
        # shellcheck disable=SC2016 # A Docker Compose variable, written as it is.
        sed -i -E 's/^([[:space:]]*MAIL_MAILER:).*/\1 ${MAIL_MAILER:-smtp}/' "$prod"
        echo "Changed $prod: MAIL_MAILER default log -> smtp."
    fi
    if grep -qE '^[[:space:]]*- [^:]+:/var/www/backups[[:space:]]*$' "$prod"; then
        [ -f "$prod.bak-$STAMP" ] || cp -p "$prod" "$prod.bak-$STAMP"
        sed -i -E 's#^([[:space:]]*- [^:]+:/var/www/backups)[[:space:]]*$#\1:z#' "$prod"
        echo "Changed $prod: backup folder shared with the SELinux label (:z)."
    fi
    # A prod.yml from before the package held the database image: without this line a newer Postgres would come from Docker Hub.
    if ! grep -qE '^  db:' "$prod"; then
        [ -f "$prod.bak-$STAMP" ] || cp -p "$prod" "$prod.bak-$STAMP"
        sed -i "s/^services:.*/&\n  db:\n    image: $PROJECT-db:local/" "$prod"
        echo "Changed $prod: the database image comes from the package."
    fi
    # Not grep -q: with pipefail, grep -q quitting early can fail the first grep with SIGPIPE.
    if grep ':/var/www/backups' "$prod" | grep -vE '[:,]z([,[:space:]#]|$)' >/dev/null; then
        die "the backup folder line in $prod needs :z (README). Add it, then run the update again."
    fi

    # Only the .env the old script wrote (it has its "log until CTI authorizes" line): a log set by hand, or by this script on a test machine, stays.
    if [ "$mail" = smtp ] && grep -qx 'MAIL_MAILER=log' .env && grep -q '^# log until CTI authorizes' .env; then
        cp -p .env ".env.bak-$STAMP"
        sed -i -e 's/^MAIL_MAILER=log$/MAIL_MAILER=smtp/' -e '/^# log until CTI authorizes/d' .env
        echo "Changed $PWD/.env: MAIL_MAILER log -> smtp (run with MAIL_MAILER=log to keep log)."
    fi
    # Without them Docker Compose's development default (mailpit) would be used.
    if ! grep -qx 'MAIL_MAILER=log' .env; then
        grep -q '^MAIL_HOST=' .env || { printf 'MAIL_HOST=%s\n' "$MAIL_HOST" >> .env; echo "Added MAIL_HOST=$MAIL_HOST to $PWD/.env."; }
        grep -q '^MAIL_PORT=' .env || { printf 'MAIL_PORT=%s\n' "$MAIL_PORT" >> .env; echo "Added MAIL_PORT=$MAIL_PORT to $PWD/.env."; }
    fi
}

# The same for the HTTPS front. Caddy restarts only when a file changed.
edge_update() {
    [ -z "${NO_EDGE:-}" ] && [ -f "$EDGE_DIR/Caddyfile" ] || return 0
    local file=$EDGE_DIR/Caddyfile changed='' caddyfile_changed='' body
    # First, so with SELinux enforcing the Caddy that checks a changed Caddyfile below can read it.
    if grep -qE '^[[:space:]]*- \./Caddyfile:/etc/caddy/Caddyfile:ro[[:space:]]*$' "$EDGE_DIR/compose.yml"; then
        cp -p "$EDGE_DIR/compose.yml" "$EDGE_DIR/compose.yml.bak-$STAMP"
        sed -i -E 's#(\./Caddyfile:/etc/caddy/Caddyfile:ro)[[:space:]]*$#\1,z#' "$EDGE_DIR/compose.yml"
        echo "Changed $EDGE_DIR/compose.yml: Caddyfile shared with the SELinux label (:z)."
        changed=1
    fi
    # An older script named Caddy's Docker Hub image: use the one from the package, so no update downloads it.
    if grep -qE '^[[:space:]]*image: caddy:' "$EDGE_DIR/compose.yml"; then
        [ -f "$EDGE_DIR/compose.yml.bak-$STAMP" ] || cp -p "$EDGE_DIR/compose.yml" "$EDGE_DIR/compose.yml.bak-$STAMP"
        sed -i -E "s#^([[:space:]]*image: )caddy:.*#\1$PROJECT-caddy:local#" "$EDGE_DIR/compose.yml"
        echo "Changed $EDGE_DIR/compose.yml: Caddy's image comes from the package."
        changed=1
    fi
    # The Caddyfile the old install.sh wrote: one site, maybe "tls internal", and the proxy line, nothing else.
    body=$(sed -e 's/#.*//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e '/^$/d' "$file" | tr '\n' '|')
    local old='^([^ |]+) \{\|(tls internal\|)?reverse_proxy 127\.0\.0\.1:([0-9]+)\|\}\|$'
    if [ -n "${REWRITE_CONFIG:-}" ] || [[ $body =~ $old ]]; then
        local domain port
        if [[ $body =~ $old ]]; then
            domain=${BASH_REMATCH[1]} port=${BASH_REMATCH[3]}
        else
            domain=$(sed -n 's/^\([^ #]\+\) {$/\1/p' "$file" | head -n 1) port=$APP_PORT
            [ -n "$domain" ] || die "could not read the domain in $file: write it by hand (README, Production)"
        fi
        cp -p "$file" "$file.bak-$STAMP"
        caddyfile "$domain" "$port" > "$file"
        echo "Rewrote $file with today's defaults: $(grep -q 'tls internal' "$file" && echo 'own certificate' || echo "Let's Encrypt certificate"), HSTS header (old copy: $file.bak-$STAMP)."
        caddyfile_changed=1
    elif ! grep -q 'Strict-Transport-Security' "$file"; then
        echo "Left $file as it is (it has changes of its own). It has no HSTS header: README, Production, says how to add it."
    fi
    # A Caddyfile from before compression: the line goes in after the site line, and the rest stays as it is. Only when the
    # file starts with its site ("domain {"); a global block or anything else is left to the README.
    if ! grep -qE '^[[:space:]]*encode([[:space:]]|$)' "$file"; then
        if sed -e 's/#.*//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e '/^$/d' "$file" | head -n 1 | grep -qE '^[^ ({]+ \{$'; then
            [ -f "$file.bak-$STAMP" ] || cp -p "$file" "$file.bak-$STAMP"
            sed -i '0,/{[[:space:]]*$/s//{\n\tencode zstd gzip/' "$file"
            echo "Changed $file: compressed answers (encode zstd gzip)."
            caddyfile_changed=1
        else
            echo "Left $file as it is (it has changes of its own). It does not compress answers: README, Production, says how to add it."
        fi
    fi
    # A Caddyfile from before the access log: the log block goes in after the site line, like the compression line above.
    if ! grep -qE '^[[:space:]]*log([[:space:]]|$)' "$file"; then
        if sed -e 's/#.*//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e '/^$/d' "$file" | head -n 1 | grep -qE '^[^ ({]+ \{$'; then
            [ -f "$file.bak-$STAMP" ] || cp -p "$file" "$file.bak-$STAMP"
            # Written back into the same file, so it keeps its owner, mode and SELinux label.
            { sed -n '0,/{[[:space:]]*$/p' "$file"; caddy_log; sed '0,/{[[:space:]]*$/d' "$file"; } > "$file.new"
            cat "$file.new" > "$file" && rm -f "$file.new"
            echo "Changed $file: access log with rotation (/data/access.log in the caddy_data volume)."
            caddyfile_changed=1
        else
            echo "Left $file as it is (it has changes of its own). It has no access log: copy the log block of caddy_log() in this script into the site."
        fi
    fi
    # A log block without the filter (written by an earlier copy of this script): the filter goes in after the "log {" line.
    if grep -qE '^[[:space:]]*log[[:space:]]*\{[[:space:]]*$' "$file" && ! grep -qE '^[[:space:]]*format([[:space:]]|$)' "$file"; then
        [ -f "$file.bak-$STAMP" ] || cp -p "$file" "$file.bak-$STAMP"
        { sed -n '0,/^[[:space:]]*log[[:space:]]*{[[:space:]]*$/p' "$file"; caddy_log_format; sed '0,/^[[:space:]]*log[[:space:]]*{[[:space:]]*$/d' "$file"; } > "$file.new"
        cat "$file.new" > "$file" && rm -f "$file.new"
        echo "Changed $file: the access log no longer keeps tokens and emails of links."
        caddyfile_changed=1
    fi
    # A filter without the IP mask (written by an earlier copy of this script): the mask goes in after its "fields {" line.
    if grep -qE '^[[:space:]]*format[[:space:]]+filter([[:space:]]|$)' "$file" && ! grep -q 'ip_mask' "$file" \
        && grep -qE '^[[:space:]]*fields[[:space:]]*\{[[:space:]]*$' "$file"; then
        [ -f "$file.bak-$STAMP" ] || cp -p "$file" "$file.bak-$STAMP"
        { sed -n '0,/^[[:space:]]*fields[[:space:]]*{[[:space:]]*$/p' "$file"; caddy_log_ip_mask; sed '0,/^[[:space:]]*fields[[:space:]]*{[[:space:]]*$/d' "$file"; } > "$file.new"
        cat "$file.new" > "$file" && rm -f "$file.new"
        echo "Changed $file: the access log keeps only part of each IP address."
        caddyfile_changed=1
    fi
    # A Caddyfile Caddy cannot read would stop the HTTPS front: then the old copy goes back.
    if [ -n "$caddyfile_changed" ] && ! (cd "$EDGE_DIR" && docker compose run --rm caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile </dev/null >/dev/null 2>&1); then
        cp -p "$file.bak-$STAMP" "$file"
        echo "Put back the old $file: Caddy could not read the changed one (it is not restarted for it)."
        caddyfile_changed=''
    fi
    [ -z "$caddyfile_changed" ] || changed=1
    if [ -n "$changed" ]; then
        (cd "$EDGE_DIR" && docker compose up -d --force-recreate)
        # A Caddy that cannot read its files exits and "restart: always" starts it again, so one "running" is not enough:
        # 10 seconds later it must still be its first start.
        sleep 10
        local caddy
        caddy=$(cd "$EDGE_DIR" && docker compose ps -q caddy)
        if [ -z "$caddy" ] || [ "$(docker inspect -f '{{.State.Running}} {{.RestartCount}}' "$caddy")" != "true 0" ]; then
            die "the HTTPS front did not start: see \"docker compose logs caddy\" in $EDGE_DIR (old copies of the files are there as .bak-$STAMP)"
        fi
        echo "HTTPS front restarted."
    fi
}

update() {
    local dir=${1:-$HOME/app}
    cd "$dir"
    for f in .env "$DEPLOY_DIR/prod.yml"; do [ -f "$f" ] || die "no $f: run install.sh app first"; done
    read_env
    package_open update
    [ -z "${UPDATE_NEW_SCRIPT:-}" ] || { update_rest; return; }

    # Checked before anything is stopped, so a package or name error never leaves the app in maintenance. A step that
    # fails stops the script with the ERR trap's line and the command's own message: nothing is stopped yet.
    local ref
    if [ -n "${REF:-}" ]; then
        ref=$(git rev-parse --verify -q "$REF^{commit}") || die "$REF is not a known commit. The app was not touched."
    else
        ref=$PKG_COMMIT
    fi
    git diff --quiet HEAD || die "the code folder has local changes: undo them first. The app was not touched."
    # An older package's code, images and PHP packages are already here (checked below): only the package's own commit is loaded.
    if [ "$ref" = "$PKG_COMMIT" ]; then package_keep; fi
    # Only a commit whose package this server installed has its images and PHP packages here. That also refuses a commit
    # from before packages (December 12, 2026), which would download its code and packages.
    { docker image inspect natatorio-package-{php,proxy,db,caddy}:"$ref" >/dev/null 2>&1 && [ -f "$DEPLOY_DIR/vendor-$ref.tar.gz" ]; } \
        || die "no package of $ref was installed on this server: update with its package instead. The app was not touched."
    # A server first installed with "git clone": from now on its code comes only from packages.
    local remote
    for remote in $(git remote); do
        git remote remove "$remote"
        echo "Removed the git remote $remote: code now comes only from packages."
    done

    if [ -e backend/storage/framework/down ]; then
        # A stopped update left the app in maintenance. Its backup is the only clean copy (only 2 are kept): do not replace it.
        echo "Kept the backup from the stopped update."
    else
        local out line
        # shellcheck disable=SC2016 # PHP code, not shell.
        out=$(dc exec -T app php artisan tinker --execute '$b = app(App\Services\Backups::class); $b->start("backup");
            try { $n = $b->create(); app(App\Services\AuditLog::class)->recordSystem("backup.create", after: ["name" => $n]); echo "\nBACKUP_OK:$n\n"; }
            finally { $b->finish(); }' </dev/null) || out=
        line=$(printf '%s\n' "$out" | grep -xE 'BACKUP_OK:backup-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}\.tar' | head -n 1) || line=
        [ -n "$line" ] || die "the backup before the update failed"
        echo "Backup made: ${line#BACKUP_OK:}"
    fi

    # If a step below fails, the app stays in maintenance: fix it, then run this again.
    dc exec -T app php artisan down </dev/null
    git checkout -q --detach "$ref"
    # The rest runs with the new code's script, so a change to these steps applies in this same update.
    if [ "$(sha256sum < deploy/install.sh)" != "$SELF_SUM" ]; then
        PACKAGE=$PACKAGE PKG_OPEN=$PKG UPDATE_NEW_SCRIPT=1 exec bash deploy/install.sh update "$dir"
    fi
    update_rest
}

update_rest() {
    config_update
    images
    # A new database image (the first package, or a new Postgres) starts here, before the migrations, not after "up".
    dc up -d --wait --no-deps db
    media_update
    code_setup
    optimize
    dc run --rm app php artisan migrate --force </dev/null
    dc run --rm app php artisan schedule:load-base </dev/null
    # A new app container while still in maintenance: in production OPcache never checks the PHP files, so the old one
    # would answer with old code from the new files. No --wait: the health check fails in maintenance.
    dc up -d --no-deps --force-recreate app
    dc run --rm --no-deps app php artisan up </dev/null
    dc up -d --wait
    dc exec -T app sh -c 'touch /var/www/backups/.w && rm /var/www/backups/.w' </dev/null \
        || { dc exec -T app php artisan down </dev/null || true
             die "the app cannot write to /var/www/backups: check the backup folder line in $DEPLOY_DIR/prod.yml (it needs :z, README), then run the update again"; }
    # A new proxy container reads the nginx file of the new code; a running one keeps the file it started with.
    dc up -d --wait --no-deps --force-recreate proxy
    health
    edge_update
    echo "Now on $(git log --oneline -1)."
}

restore() {
    local file=${1:-} domain=${2:-} dir=${3:-$HOME/app}
    { [ -f "$file" ] && [ -n "$domain" ]; } || die "name the copy and the domain: bash install.sh restore <package> <backup-....tar.enc> <domain> [dir]"
    file=$(realpath -- "$file")
    local name
    name=$(basename "$file" .enc)
    [[ $name =~ ^backup-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}\.tar$ ]] || die "keep the name the app gave the file: backup-<date>-<time>.tar.enc"
    package_open restore

    # Opened first, so a wrong password stops here, before anything is installed.
    tmp=$(mktemp -d "$HOME/.restore-XXXXXX")
    [ -n "${BACKUP_PASSWORD:-}" ] || echo "Type the password the copy was downloaded with."
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in "$file" -out "$tmp/$name" ${BACKUP_PASSWORD:+-pass env:BACKUP_PASSWORD} \
        || die "could not open $file: wrong password, or not a copy downloaded from Backups"
    tar -tf "$tmp/$name" database.dump >/dev/null 2>&1 || die "could not open $file: wrong password, or not a copy downloaded from Backups"
    echo "The copy opens. Installing the app."

    # Before app: it would write a new .env and start containers on a server that already has data.
    if [ -e "$dir/.env" ] || docker volume inspect "${PROJECT}_postgres_data" >/dev/null 2>&1; then
        die "this server already has accounts. To go back to a copy on a server in use, use Restore on the Backups screen."
    fi
    RESTORING=1 app "$domain" "$dir"
    local count
    count=$(dc exec -T app php artisan tinker --execute 'echo "\nCOUNT:".(App\Models\StaffAccount::count() + App\Models\User::count())."\n";' </dev/null | sed -n 's/^COUNT://p')
    [ "$count" = 0 ] || die "this server already has accounts. To go back to a copy on a server in use, use Restore on the Backups screen."

    # The copy is stored encrypted with this server's APP_KEY, like every copy the app makes: the plain tar waits only
    # while it is encrypted, then it is deleted (also when the encryption fails).
    local out
    dc exec -T app sh -c "cat > /var/www/backups/$name.plain" < "$tmp/$name"
    # shellcheck disable=SC2016 # PHP code, not shell.
    out=$(dc exec -T app php artisan tinker --execute '$b = app(App\Services\Backups::class); $f = $b->folder()."/'"$name"'";
        $o = fopen("$f.partial", "wb");
        try { $b->writeEncrypted("$f.plain", config("app.key"), $o); } finally { fclose($o); }
        rename("$f.partial", $f); echo "\nSTORED_OK\n";' </dev/null 2>&1) || true
    dc exec -T app rm -f "/var/www/backups/$name.plain" "/var/www/backups/$name.partial" </dev/null
    grep -qx 'STORED_OK' <<<"$out" || { printf '%s\n' "$out" >&2; die "the copy could not be stored encrypted in $BACKUP_DIR; nothing was restored"; }
    # The same restore as the Restore button: database, photos, sessions closed, then migrations for newer code.
    # shellcheck disable=SC2016 # PHP code, not shell.
    out=$(dc exec -T app php artisan tinker --execute '$b = app(App\Services\Backups::class); $b->start("restore", "'"$name"'");
        try { $b->restore("'"$name"'"); app(App\Services\AuditLog::class)->recordSystem("backup.restore", after: ["name" => "'"$name"'"]); echo "\nRESTORE_OK\n"; }
        finally { $b->finish(); }' </dev/null 2>&1) || true
    grep -qx 'RESTORE_OK' <<<"$out" || { printf '%s\n' "$out" >&2; die "the restore failed. The copy is in $BACKUP_DIR; fix the cause and use Restore on the Backups screen, or run this again on a new server"; }
    health
    echo "Restored $name: data, photos and accounts as they were in the copy. Sign in with an Administrator account from the copy."
}

case ${1:-} in
    system) "$@" ;;
    app|update|restore)
        cmd=$1; shift
        if [[ ${1:-} == *.tar.gz ]]; then PACKAGE=$1; shift; fi
        # A full path, because the steps change folders.
        [ -z "${PACKAGE:-}" ] || PACKAGE=$(realpath -- "$PACKAGE")
        "$cmd" "$@" ;;
    *) sed -n '2,9p' "$0"; exit 1 ;;
esac
