# Security testing

The scans, attacks and package audits of the whole app, what each one found, and what we fixed. Issues #210 and #88. Run on 12/08/2026 (Puerto Rico time) on branch `210-security-scans`, starting from `main` at `4031af8`. The attacks on the local copy and the package audits ran again on 12/11/2026 on branch `88-security-scan`, from `main` at `f7bafd8`, to cover what was added after the first run: schedules and closures, notices, facility information, manual access grants, the audit log filters, and the people and roster searches moved to POST.

The saved tool reports are in [evidence/security](evidence/security/). The ZAP reports and [access-control.txt](evidence/security/access-control.txt) are from the second run; [sqlmap-summary.txt](evidence/security/sqlmap-summary.txt) has both runs, the first one with the old `GET` search addresses.

## What we tested, and where

| Target | What ran | Why there |
|---|---|---|
| The production server | OWASP ZAP baseline scan (passive), testssl.sh, response headers with curl | It is live, so only checks that read answers and change nothing. The tools ran on the server itself |
| A local copy of the app, seeded like CI (`php artisan db:seed --force`) | OWASP ZAP baseline and full scan (active, with the browser spider), an authenticated ZAP scan of the API, sqlmap, and the access checks below (`tests/security/access-check.py`) | Active attacks write data and send thousands of requests, so they never run against production |
| The packages | `composer audit` and `npm audit --omit=dev` | Known holes in the libraries the app ships |

Tool versions, first run: OWASP ZAP 2.17.1 (`ghcr.io/zaproxy/zaproxy:stable`), testssl.sh 3.2, sqlmap from PyPI on Python 3.12, Composer 2.8.12, npm from Node 22. Second run: OWASP ZAP 2.17.1 (`zaproxy/zap-stable`), sqlmap 1.10.12.28 from its git repository on Python 3.12, npm 10.9.9 on Node 22.23.5.

On the local copy the sign-in limits were switched off during the attacks (`CACHE_STORE=array` in `backend/.env`), so every payload reached the code instead of being stopped after a few tries. The limits themselves are tested by `StaffSignInThrottleTest` and `UserSignInThrottleTest`.

When these scans ran, the production server used its own certificate (Caddy `tls internal`) on purpose, because CTI had not opened ports 80 and 443 to the internet. testssl.sh therefore reported the certificate chain as not trusted. CTI opened the ports on 2026-12-09, and the server now has a Let's Encrypt certificate (checked on 2026-12-10). testssl.sh has not been run again since.

## Findings

Sorted by severity. "Real issue" says whether it matters for this app.

| # | Severity | Tool | Where | What it means | Real issue | Result |
|---|---|---|---|---|---|---|
| 1 | High | ZAP baseline, rule 20020 | Production, every answer (`Server: nginx/1.27.5`) | nginx 1.27.5 has known holes (ZAP lists 4 high and 22 medium CVEs) | Yes: the proxy serves every request | Fixed: the proxy image is now `nginx:1.30.8-alpine`, and `server_tokens off` hides the version |
| 2 | High | `composer audit` | `laravel/framework` 13.40.0 | CVE-2026-142610: a number with a huge exponent sent to a numeric rule can use up the server | Yes: many inputs use `numeric` (for example the Check In location) | Fixed: Laravel 13.46.0. `composer audit` now finds nothing |
| 3 | Medium | `composer audit` | `laravel/framework` 13.40.0 | 14 medium holes, among them signed links that stay valid after they expire, a validation bypass, a mass assignment bypass and an IP spoofing case in TrustProxies | Yes for the signed links (athlete links, password resets) and validation | Fixed by the same update |
| 4 | Medium | ZAP baseline, rule 10038 | Production, pages | No Content Security Policy, so an injected script would run with no limit | Yes | Fixed: `Content-Security-Policy` with `default-src 'self'`, images also from `data:` and `blob:` (the photo preview), no plugins, no framing |
| 5 | Medium | ZAP baseline, rule 10020 | Production, pages | No protection against another site showing the app in a frame (clickjacking) | Yes | Fixed: `X-Frame-Options: DENY` and `frame-ancestors 'none'` |
| 6 | Medium | curl, ZAP | Production and local, every `/api` answer | `Access-Control-Allow-Origin: *`, Laravel's default. Cookies are not sent with it, but any site could read public API answers | Low risk, no use: the PWA only calls its own address | Fixed: `backend/config/cors.php` turns CORS off; `CorsTest` checks it |
| 7 | Low | ZAP baseline, rule 10036 | Production, every answer | The `Server` header shows the nginx version | Yes, it tells an attacker which holes to try | Fixed with `server_tokens off` |
| 8 | Low | ZAP baseline, rule 10021 | Production, every answer | No `X-Content-Type-Options` | Yes | Fixed: `nosniff` |
| 9 | Low | ZAP baseline, rule 10063 | Production, every answer | No `Permissions-Policy` | Yes | Fixed: camera and location allowed for the app's own address only (registration photo and Check In need them), microphone, payment and USB off |
| 10 | Low | ZAP baseline, rule 10035; testssl.sh | Production | No `Strict-Transport-Security` (HSTS) | Yes | Fixed in `deploy/install.sh`: Caddy, which ends HTTPS, sends `Strict-Transport-Security: max-age=86400` on new installs and on a Caddyfile exactly as an older script wrote it. Production does not send it yet (checked on 2026-12-10): it gets it with the next update, or by hand (README, "Production (CTI VM)"). One day to start, raised to one year once HTTPS has worked for a few weeks (README, "Production (CTI VM)") |
| 11 | Low | ZAP baseline and full scan, rule 90004 | Production and local, pages | No `Cross-Origin-Embedder-Policy`, `-Opener-Policy` or `-Resource-Policy` | No: the app opens no windows on other sites and needs no cross-origin isolation | Stays, for this reason |
| 12 | Low | ZAP API and full scans, rule 10010 | Local, `XSRF-TOKEN` cookie | The cookie is not HttpOnly | No: Sanctum's design. The PWA must read this cookie to send it back as a header, and it holds no session | Stays, for this reason |
| 13 | Low | testssl.sh | Production | Grade B, capped by the certificate chain | No: the own certificate (see above) | The real certificate is live since 2026-12-09. Run testssl.sh again to confirm the grade |
| 14 | Low | ZAP full scan, rule 90027 | Local, images and fonts in `/assets` | "Cookie Slack Detector": the answer is the same with or without some cookies | No: static files do not depend on cookies | Stays, for this reason |
| 15 | Info | ZAP | Production and local | Modern web application, cacheable content, authentication and session requests found | No: descriptions, not problems | None |
| 16 | Info | ZAP full scan (second run), rule 120000 ("Information in Browser localStorage") | Local, `/welcome` | The PWA keeps the chosen language (`user-locale=es`) in the browser | No: a language choice is not personal data | Stays, for this reason |
| 17 | Info | ZAP full scan (second run), rule 10031 | Local, `/privacy%3Flang=es` | ZAP saw the value `es` from the address also in an HTML attribute and suggests trying script there | No: that address serves the same static `index.html` for every path, and its `lang="es"` is fixed in the file, not taken from the address | Stays, for this reason |
| 18 | Low | ZAP API scan (second run), rule 2 | Local, `GET /api/staff/audit-log` and its export | "Private IP Disclosure": an answer holds the private address `10.77.160.1` | No: it is the address that made a staff action, which the audit log keeps on purpose (A09 below). The address is personal data: like every audit log entry it is kept 5 years (E-125), and only Administrators can see it (the audit log addresses answer 403 to the Staff role, see the access checks). On the local copy every request comes from the Docker network | Stays, for this reason |

Not found by any tool: SQL injection, script injection (XSS), path traversal, server errors with details, debug pages, old TLS versions (only TLS 1.2 and 1.3, all ciphers with forward secrecy), and the known TLS attacks testssl.sh checks (Heartbleed, ROBOT, POODLE and others).

Production answers were taken before these fixes were deployed. The fixes went to production on 2026-12-09 (PR #229), and `curl -I` after the deploy shows the five headers and no nginx version.

## Attacks on the local copy

### SQL injection (sqlmap)

sqlmap, level 3, risk 1 (no payloads that change data), against PostgreSQL. Result in [sqlmap-summary.txt](evidence/security/sqlmap-summary.txt): no parameter is injectable, in either run.

| Address | Parameters tested |
|---|---|
| `POST /api/staff/people/search` (signed in) | `search` |
| `GET /api/staff/sessions` (signed in) | `search` |
| `POST /api/staff/roster/search` (signed in) | `search`, `status` |
| `POST /api/staff/check-in` (signed in) | `user_id` |
| `POST /api/staff/sign-in` | `email`, `password` |
| `POST /api/user/sign-in` | `email`, `password` |
| `POST /api/staff/password/validate` | `email`, `token` |
| `POST /api/user/registration/athlete/validate` | `token` |
| `GET /api/staff/users` (signed in, second run) | `search` |
| `GET /api/staff/audit-log` (signed in, second run) | `action`, `account`, `from` |
| `POST /api/staff/claims/lookup` (signed in, second run) | `number` |

Each run also tried the session cookie, `Referer` and `User-Agent`. The second run repeated the signed-in addresses with their current methods (the searches as POST) and checked before and after the runs that the session still answered 200, so every payload reached the code as a signed-in Administrator. In the first run, the `token` runs sent a base request the API answers with 422 (a well-formed token that matches no link), with a 2 second delay so the limit of 30 requests a minute did not answer 429: 268 and 270 requests, all answered 422. The paid registration lookup could not be reached: registration answers `registration_privacy_required` while the privacy notice is a draft. `UserInputsTest` covers its SQL and script inputs.

### Web scanner (ZAP)

- Authenticated API scan: an Administrator and a User signed in on one session; ZAP sent the API requests and ran its active scan on every parameter. First run: 25 requests (GET, POST, PATCH), no high, medium or low finding other than #12; sign-out, backups and account deletion were left out. Second run: 42 requests. They are the 33 GET addresses of the API other than the CSRF cookie one (an id in the address is 1; the searches, the audit log and its export carry filters, and the roster download asks for a PDF), plus 9 writes with a valid body: the people and roster searches, Check In, a new closure, a new notice, an access claim lookup, the emergency contact, the language and a renewal lookup. Left out: sign-in and sign-out, so the scan keeps its session; backup download and restore, because a restore replaces the database; account deletion and the other writes, which the access checks cover by role. 84% of the answers were 2xx, so the session held for the whole scan. No high or medium finding; low only #12 and #18. The plan is written by `tests/security/zap-api-plan.py`. Report: [zap-api-local.md](evidence/security/zap-api-local.md).
- Full scan of the PWA, not signed in, with the browser spider so it follows the React screens. First run: 87 endpoints, nothing high or medium, only findings 11, 12, 14 and 15. Second run: 100 endpoints, 140 rules passed, nothing high or medium; findings 11, 12, 14 to 17. Report: [zap-full-local.md](evidence/security/zap-full-local.md); the rules that passed are in its console output, [zap-full-local-console.txt](evidence/security/zap-full-local-console.txt).
- Baseline scan (passive) of the local copy, second run: 65 rules passed, nothing high or medium, only findings 11 and 15. Report: [zap-baseline-local.md](evidence/security/zap-baseline-local.md); console output with the rules that passed: [zap-baseline-local-console.txt](evidence/security/zap-baseline-local-console.txt).

### Access, sessions and other people's records

The first run used curl on a hand-picked list of addresses. The second run uses `tests/security/access-check.py`, which reads Laravel's route list, so every protected address is tried, including ones added later. All 270 checks matched what was expected: [access-control.txt](evidence/security/access-control.txt). An address a role may use is only called with GET. The script's docstring lists what it changes on the copy: its own sign-ins, the last activity of the stored staff sessions, and one emergency contact it puts back.

| Check | Expected | Got |
|---|---|---|
| All 76 protected addresses (57 Staff, 19 User) with no session | 401 | 401 on all |
| The 57 Staff and Administrator addresses with a User session | 401 | 401 on all |
| The 19 User addresses with a Staff or an Administrator session | 401 | 401 on all |
| The 38 Administrator-only addresses (accounts, terms, backups, roster changes, schedules, notices, access grants, audit log and others) with the Staff role | 403 | 403 on all |
| The GET addresses each role may use | not 401 or 403 | 200, or 404 and 422 for a made-up id or a missing filter |
| A POST without the CSRF token | 419 | 419 |
| A signed-in cookie sent from another site | 401 | 401 |
| The session id changes at sign-in, and the old id no longer works | changed, 401 | changed, 401 |
| A Staff cookie reused after sign-out | 401 | 401 |
| A User cookie reused after sign-out | 401 | 401 |
| A User's first device after the same account signs in on a second one | 401 | 401 (`user_session_replaced`) |
| An Administrator cookie reused after 20 minutes without activity (the script moves the session's last activity back 21 minutes) | 401 | 401 (`staff_session_expired`), and 401 again on the next try |
| A User sends `user_id` or `id` of another person to `PUT /api/user/emergency-contact` | the other person's contact unchanged | unchanged |
| A User adds `?user_id=` or `?id=` of another person to `/api/user/me`, `/api/user/photo` and `/api/user/visits` | the same answer as without it | the same answer (`updated_at` left out, it changes on every request) |

Another person's record by changing an id: the User addresses take no id; each one answers for the signed-in person only (`/api/user/me`, `/api/user/photo`, `/api/user/check-in`), and an id added to the request is ignored (the last two rows above). The addresses with an id (`/api/staff/sessions/{id}`, `/api/staff/people/{id}/photo`, `/api/staff/accounts/{id}/role`) are for Staff, who may see every person by design, and are checked by role above.

The session cookie is HttpOnly. On the local copy it is not Secure, because the local copy runs on plain HTTP; see the follow-ups for production.

## Brute-force policy

Written down because ASVS 6.1.1 asks for it. The code is `SignInThrottle`, used by staff and User sign-in alike; the counters live in the cache table, keyed by a hash of the email.

- **Per email:** 10 failed sign-ins within an hour lock that email. The wait is 1 minute, then 5, then 15, then 1 hour for every later lockout. The lockout count is forgotten a day after the last one. A right password starts the count again.
- **Per IP address:** each address has a bucket of 100 failed sign-ins, whatever the emails, refilled evenly over 24 hours: one failure earned back about every 14.4 minutes (864 seconds). When the bucket is empty that address gets the 429 answer with a `Retry-After` of the seconds until the next failure is earned. Only failures spend it: a right password gives nothing back. This follows Auth0's Suspicious IP Throttling, which throttles an address that fails too many sign-ins in a day and gives 100 as an example of its rate (https://auth0.com/docs/secure/attack-protection/suspicious-ip-throttling). The 1, 5, 15 and 60 minute waits apply to an email only.
- **Hard ceiling:** after 100 failed sign-ins in a row on one account, with no right password in between and whatever the time between them, the password stops being accepted until a password reset. The refusal is the same answer as a wrong password (422, `staff_credentials_invalid` or `user_credentials_invalid`), so it shows no new text. NIST SP 800-63B-4, section 3.2.2, sets 100 as the most failed attempts allowed on one account. One IP address adds at most 20 of those 100 (decided on 2026-12-12), so no single address can lock an account; its later failures still spend its bucket and get the wrong-password answer, and a right password or a finished reset clears each address's share with the count. The shares also expire with the count, a year after its first failure, so they never outlive it. A failure from an address whose bucket was already empty does not count toward these 100. Such a failure only gets past the 429 when several requests arrive at the same time, so a burst from a blocked address cannot add to the ceiling.
- **Password reset:** asking for a link works while the account is locked, and so does using it, because neither goes through the lockout check (OWASP Authentication Cheat Sheet: a lockout must not stop the owner from resetting the password). A finished reset (link used and new password saved) clears that email's failures, wait, lockout count and hard ceiling. Asking for a link clears nothing. The IP counters stay.
- **Reset emails:** at most 5 requests per IP address and hour, whatever the emails, known or unknown. The cap used to count per email, so someone who knew a member's email could use up that member's 5 emails an hour; counted per address, the owner still gets a link from their own address. This is on top of the broker's one email per minute per account. Past the cap no email is sent and the answer is the normal one (200, `{"status":"received"}`), so it does not say whether the account exists.
- **Client address:** the counters use the IP the app sees. Caddy passes the client address in `X-Forwarded-For`, and the app trusts it only from the proxy's address set in `TRUSTED_PROXIES` (`deploy/install.sh` writes the Docker network gateway there).
- **How an address is kept:** never as it is (REQ-NF-21). Every counter above, the per-request limits on /api for guests and on the public link and reset routes, and the registration lookup limit, key an address by a hash made with the app key (`IpKey`), so a cache row cannot be matched to an address without that key, even by trying every IPv4 address. An IPv6 address counts by its first 64 bits (its /64), because one client can pick any address in its /64; so every limit for one address applies to the whole /64.

Tests: `StaffSignInThrottleTest`, `UserSignInThrottleTest`, `StaffPasswordResetTest`, `UserPasswordResetTest`, `IpKeyTest`, `ForgetSignInCountersKeyedByIpTest`, `ForgetRouteLimiterCountersKeyedByIpTest`.

## Package audits

| Audit | Before | After |
|---|---|---|
| `composer audit` (backend) | 16 advisories, all in `laravel/framework` 13.40.0: 1 high, 14 medium, 1 low | none, with Laravel 13.46.0 ([composer-audit.txt](evidence/security/composer-audit.txt)) |
| `npm audit --omit=dev` (what the PWA ships) | none | none |
| `npm audit` (with the development tools) | none | none |
| Second run, 12/11/2026, with the CI commands | | `composer audit`: none. `npm audit --omit=dev --audit-level=high`: none. `npm audit`: none |
| Third run, 12/25/2026, with the CI commands (#402) | `composer audit`: 8 high, in `guzzlehttp/guzzle`, `guzzlehttp/psr7`, six `symfony` packages and `league/commonmark`. `npm audit`: 1 critical, in `vite` (development server only, not in the built app) | none, after updating those packages |

CI now runs both audits and fails on a high or critical advisory: `composer audit` in the backend workflow and `npm audit --omit=dev --audit-level=high` in the frontend workflow. Before the Laravel update, the backend check failed on this branch as expected. The frontend check was proven the same way on 12/11/2026: in a throwaway folder whose only package was `lodash` 4.17.15 (high advisories GHSA-35jh-r3h4-6jhm and GHSA-p6mc-m468-83gw), `npm audit --omit=dev --audit-level=high` ended with exit code 1, which fails the CI step. Medium and low advisories still show in the log without failing the build; we fix those by hand, as above.

## OWASP Top 10 (2025)

Each item, how to repeat the check, and the result. List: https://owasp.org/Top10/2025/

| Item | How to repeat it | Result |
|---|---|---|
| A01 Broken Access Control | The access checks above (`tests/security/access-check.py`); `RouteProtectionTest`, `StaffRolesTest`, `StaffGuardTest` | Pass: every role gets only its own addresses; no User address takes another person's id |
| A02 Security Misconfiguration | ZAP baseline and testssl.sh against the server; `curl -I` on `/`, `/sw.js` and `/api/health` | Fixed in PR #229: headers, nginx version, CORS (findings 1, 4 to 9). HSTS in Caddy for new installs; production after its next update (finding 10). Errors show only a code, never a trace (`ApiErrorFormatTest`; production answers `{"error":{"code":"not_found"}}`) |
| A03 Software Supply Chain Failures | `composer audit`, `npm audit --omit=dev` | Fixed: Laravel updated (findings 2 and 3). CI now fails on a high or critical advisory. Packages are pinned by `composer.lock` and `package-lock.json`, and the Docker images by version |
| A04 Cryptographic Failures | testssl.sh against the server | Pass: TLS 1.2 and 1.3 only, forward secrecy on every cipher. Plain HTTP gets a 308 redirect to HTTPS. Passwords are stored with Laravel's bcrypt hash. Trusted Let's Encrypt certificate since 2026-12-09 |
| A05 Injection | sqlmap and ZAP above; `StaffAccountInputsTest`, `UserInputsTest`, `StaffAccountInjectionTest` | Pass: no SQL or script injection found |
| A06 Insecure Design | Read the limits in `AppServiceProvider` and `config/registration.php`; `StaffSignInThrottleTest`, `UserSignInThrottleTest` | Pass: sign-in, password reset, invitation, athlete link and Check In have per-minute limits, and registration has a global failure limit |
| A07 Authentication Failures | The session checks above (`tests/security/access-check.py`, including an expired Administrator session); `StaffSignInTest`, `UserSignInTest`, `StaffSessionTimeoutTest`, `UserSessionStorageTest` | Pass: new session id at sign-in, sessions end at sign-out, one active User session per account, Staff sessions end after two hours without activity and Administrator sessions after twenty minutes, new passwords are checked against known leaked passwords (`uncompromised()`). Brute-force limits: see the policy above |
| A08 Software or Data Integrity Failures | Read `.github/workflows/` and the image tags in `docker-compose.yml` and the Dockerfiles | Pass: GitHub actions and Docker images are pinned by version tag; a downloaded backup is encrypted with the Administrator's password, and the copies kept on the server are encrypted with the app key, so a copy read off the disk is useless without it (`BackupsTest`). CI also scans the whole git history for leaked secrets with gitleaks (`.github/workflows/secrets.yml`) |
| A09 Security Logging and Alerting Failures | `AuditLogTest` | Partly: staff actions go to an audit log with the client address, and an entry cannot be edited or deleted. Failed sign-ins and lockouts, of Staff and Users, are in the audit log too. Caddy keeps an access log of every request, rotated, for 90 days at most; the tokens and emails of the links in emails and the Referer header are removed from it, and the visitor's IP address is cut to its first 16 bits for IPv4 (1.2.3.4 becomes 1.2.0.0) and 32 bits for IPv6, because REQ-NF-21 does not store full addresses. Nobody is alerted on many failed sign-ins; see the follow-ups |
| A10 Mishandling of Exceptional Conditions | `ApiErrorFormatTest`, `HealthCheckTest`; ZAP found no error with details | Pass: every API error has one format with a code and no internal detail |

## How to run the scans again

On a computer with Docker, against a local copy on `APP_PORT` 8104 (use the app's address instead for the passive checks on the server):

```bash
# Passive scan (safe on production)
docker run --rm --network host -v "$PWD:/zap/wrk:rw" ghcr.io/zaproxy/zaproxy:stable \
  zap-baseline.py -t http://localhost:8104 -I -w zap-baseline.md
# Active scan with the browser spider (local copy only)
docker run --rm --network host -v "$PWD:/zap/wrk:rw" ghcr.io/zaproxy/zaproxy:stable \
  zap-full-scan.py -t http://localhost:8104 -j -m 3 -T 40 -I -w zap-full.md
# Certificate and TLS (production only, the local copy has no HTTPS)
docker run --rm --network host drwetter/testssl.sh:3.2 --quiet <address>:443
# SQL injection on one parameter, with a signed-in session cookie and its CSRF token
sqlmap -u "http://localhost:8104/api/staff/people/search" --data='{"search":"ana"}' -p search --batch --level=3 --risk=1 \
  --dbms=PostgreSQL --cookie="<cookies>" --headers="Referer: http://localhost:8104/
X-XSRF-TOKEN: <token>
Content-Type: application/json
Accept: application/json"
# Access, sessions and other people's records (local copy only; needs python3 and the seeded data)
docker compose exec -T app php artisan route:list --path=api --json -v > routes.json
python3 tests/security/access-check.py http://localhost:8104 routes.json <compose project name>
# Authenticated scan of the API (local copy only)
python3 tests/security/zap-api-plan.py http://localhost:8104 routes.json plan.yaml
docker run --rm --network host -v "$PWD:/zap/wrk:rw" ghcr.io/zaproxy/zaproxy:stable zap.sh -cmd -autorun /zap/wrk/plan.yaml
# Packages
docker compose exec -T app composer audit
cd frontend && npm audit --omit=dev
```

To sign in from a script: `GET /api/sanctum/csrf-cookie` with a `Referer` from the app's address, then `POST /api/staff/sign-in` (or `/api/user/sign-in`) with the `XSRF-TOKEN` cookie value, URL-decoded, in the `X-XSRF-TOKEN` header.

## Follow-ups (not done in this branch)

- Raise HSTS to one year once HTTPS has worked for a few weeks (finding 10).
- Production sets `SESSION_SECURE_COOKIE=true` (checked on 2026-12-09), so the session cookie is never sent over plain HTTP.
- An alert to the Administrators when one address fails many sign-ins (A09).
- The checks of ASVS 5.0 level 1 and 2 that #210 asks for are not in this document.
