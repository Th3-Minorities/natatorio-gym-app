#!/usr/bin/env bash
# Makes the package that deploy/install.sh installs on the server, which never downloads the code or the PHP packages:
#   bash deploy/package.sh [commit]      Default HEAD. Writes natatorio-<commit>.tar.gz in the current folder.
# Run it on a computer with git and Docker (Linux, macOS or WSL). The package holds:
#   install.sh       that commit's deploy/install.sh, to start with on the server
#   code.bundle      that commit and its history (git bundle, ref refs/heads/package)
#   images.tar.gz    the app images (PHP and proxy) built from that commit, and the Postgres and Caddy images it uses,
#                    tagged natatorio-package-<php|proxy|db|caddy>:<commit>
#   vendor.tar.gz    backend/vendor, installed by Composer in that PHP image from that commit's composer.lock
#   media/           a copy of this repository's media/ folder (the machine guide set), when there is one
set -Eeuo pipefail
trap 'echo "package.sh: FAILED at line $LINENO" >&2' ERR

out=$PWD
cd "$(dirname "$0")/.."
sha=$(git rev-parse --verify "${1:-HEAD}^{commit}")
name=natatorio-$(git rev-parse --short=7 "$sha").tar.gz
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

git show "$sha:deploy/install.sh" > "$tmp/install.sh"

# A throwaway repository that borrows this one's objects, so the bundle gets its fixed ref without adding one here.
git init -q --bare "$tmp/repo"
git rev-parse --path-format=absolute --git-common-dir | sed 's|$|/objects|' > "$tmp/repo/objects/info/alternates"
git -C "$tmp/repo" update-ref refs/heads/package "$sha"
git -C "$tmp/repo" bundle create -q "$tmp/code.bundle" refs/heads/package
rm -rf "$tmp/repo"

# The app images of that commit, for the server's processor (the CTI VM is x86_64), with fresh base images.
php=natatorio-package-php:$sha proxy=natatorio-package-proxy:$sha
git archive "$sha:docker/php" | docker build -q --pull --platform linux/amd64 -t "$php" - >/dev/null
git archive "$sha:frontend" | docker build -q --pull --platform linux/amd64 -t "$proxy" - >/dev/null

# The two ready-made images, at the exact version that commit names. They get names of our own, because a pinned digest
# (@sha256:...) is not always found again after docker load.
db=natatorio-package-db:$sha caddy=natatorio-package-caddy:$sha
db_from=$(git show "$sha:docker-compose.yml" | sed -n 's/^ *image: *\(postgres:.*\)/\1/p')
caddy_from=$(sed -n 's/^CADDY_IMAGE=//p' "$tmp/install.sh")
{ [ -n "$db_from" ] && [ -n "$caddy_from" ]; } || { echo "package.sh: no Postgres or Caddy image found in $sha" >&2; exit 1; }
docker pull -q --platform linux/amd64 "$db_from" >/dev/null
docker pull -q --platform linux/amd64 "$caddy_from" >/dev/null
docker tag "$db_from" "$db"
docker tag "$caddy_from" "$caddy"
docker save --platform linux/amd64 "$php" "$proxy" "$db" "$caddy" | gzip > "$tmp/images.tar.gz"

# Composer in that PHP image, with that commit's backend. Files go in and out through tar, so nothing of this computer
# is mounted into the container.
git archive "$sha" backend | docker run --rm -i --platform linux/amd64 -e COMPOSER_ALLOW_SUPERUSER=1 --entrypoint sh "$php" -c \
    'cd /tmp && tar -x && cd backend && composer install --no-dev --optimize-autoloader --no-interaction --no-progress --no-scripts >&2 && tar -czf - vendor' \
    > "$tmp/vendor.tar.gz"

files=(install.sh code.bundle images.tar.gz vendor.tar.gz)
if [ -d media ]; then
    cp -R media "$tmp/media"
    files+=(media)
else
    echo "package.sh: warning: no media/ folder here, so the package has no machine guide set. The server keeps the one it has." >&2
fi
tar -czf "$out/$name" -C "$tmp" "${files[@]}"
echo "Package: $out/$name (commit $sha, $(du -h "$out/$name" | cut -f1))"
