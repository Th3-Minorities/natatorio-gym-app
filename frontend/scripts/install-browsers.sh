#!/bin/bash
# Installs the Playwright browsers given as arguments, with their system packages, in CI.
# It takes about 45 seconds, but the runner's Azure mirror sometimes sends the 220 MB of packages at 200 kB/s.
# Use Ubuntu's own mirror, and stop a slow install and try again. Apt keeps what it already downloaded.
sudo sed -i '/azure/d' /etc/apt/apt-mirrors.txt
for try in 1 2 3; do
  timeout --kill-after=10 180 npx playwright install --with-deps "$@" && exit 0
  echo "::warning::The browser install failed or was too slow (try $try of 3)."
  # apt runs as root, so the timeout cannot stop it, and it would keep the lock.
  sudo pkill -9 -x apt-get || true
  sudo dpkg --configure -a
done
exit 1
