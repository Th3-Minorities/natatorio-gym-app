#!/bin/bash
# Installs the Playwright browsers given as arguments, with their system packages, in CI.
# It takes about 40 seconds, but apt sometimes hangs until the job's own limit (45 minutes). Stop it and try again.
for try in 1 2 3; do
  timeout --kill-after=10 180 npx playwright install --with-deps "$@" && exit 0
  echo "::warning::The browser install failed or hung (try $try of 3)."
  # apt runs as root, so the timeout cannot stop it, and it would keep the lock.
  sudo pkill -9 -x apt-get || true
  sudo dpkg --configure -a
done
exit 1
