"""Writes the plan for ZAP's authenticated scan of the API (#88), on a local copy seeded with `php artisan db:seed --force`.

An Administrator and a User sign in on one session; the plan sends that session with every request, lists the API
requests to seed the scan, and runs ZAP's active scan on them: every GET address of the API (an id in the address
is 1), and the writes listed below with a valid body. Left out: sign-in and sign-out, so the scan keeps its session;
backup download and restore, because a restore replaces the database; account deletion. Never run it against production:
it refuses any address other than localhost or 127.0.0.1 unless --allow-remote is added. plan.yaml holds a live session
cookie; it and routes.json are in .gitignore.

  docker compose -p <project> exec -T app php artisan route:list --path=api --json -v > routes.json
  python3 tests/security/zap-api-plan.py http://localhost:<APP_PORT> routes.json plan.yaml
  docker run --rm --network host -v "$PWD:/zap/wrk:rw" zaproxy/zap-stable zap.sh -cmd -autorun /zap/wrk/plan.yaml
"""
import json, re, sys, urllib.parse, urllib.request
from http.cookiejar import CookieJar
ARGS = [a for a in sys.argv[1:] if a != '--allow-remote']
B = ARGS[0]; routes = json.load(open(ARGS[1], encoding='utf-8-sig')); out = ARGS[2]
if urllib.parse.urlsplit(B).hostname not in ('localhost', '127.0.0.1') and '--allow-remote' not in sys.argv:
    sys.exit(f'{B} is not localhost or 127.0.0.1. The scan writes data: add --allow-remote only for a local copy on another address.')
jar = CookieJar(); op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
def tok(): return urllib.parse.unquote(next(c.value for c in jar if c.name == 'XSRF-TOKEN'))
def send(m, p, body=None):
    h = {'Accept': 'application/json', 'Content-Type': 'application/json', 'Referer': B + '/', 'Origin': B}
    if any(c.name == 'XSRF-TOKEN' for c in jar): h['X-XSRF-TOKEN'] = tok()
    r = urllib.request.Request(B + p, data=json.dumps(body).encode() if body is not None else None, method=m, headers=h)
    return op.open(r).status
send('GET', '/api/sanctum/csrf-cookie')
assert send('POST', '/api/staff/sign-in', {'email': 'admin@example.com', 'password': 'password'}) == 200
assert send('POST', '/api/user/sign-in', {'email': 'user@example.com', 'password': 'test-user-password-129'}) == 200
assert send('GET', '/api/staff/me') == 200 and send('GET', '/api/user/me') == 200
cookie = '; '.join(f'{c.name}={c.value}' for c in jar)
reqs = []
for r in routes:
    if r['method'].split('|')[0] == 'GET' and r['uri'] != 'api/sanctum/csrf-cookie':
        reqs.append({'url': f"{B}/{re.sub(r'{[^}]+}', '1', r['uri'])}", 'method': 'GET'})
filters = '?from=2026-01-01&to=2026-12-31&action=staff.sign_in&account=1'
q = {'api/staff/audit-log': filters,
     'api/staff/audit-log/export': filters, 'api/staff/roster/download': '?format=pdf'}
for r in reqs:
    for k, v in q.items():
        if r['url'] == f'{B}/{k}': r['url'] += v
posts = [('POST', 'api/staff/people/search', {'search': 'ana'}), ('POST', 'api/staff/sessions/search', {'search': 'ana'}),
         ('POST', 'api/staff/users/search', {'search': 'ana'}), ('POST', 'api/staff/roster/search', {'search': 'a', 'status': 'active'}),
         ('POST', 'api/staff/check-in', {'user_id': 1}),
         ('POST', 'api/staff/schedule', {'type': 'closure', 'starts_at': '2027-01-10 08:00', 'ends_at': '2027-01-10 10:00', 'text_es': 'Cerrado', 'text_en': 'Closed'}),
         ('POST', 'api/staff/notices', {'text_es': 'Aviso', 'text_en': 'Notice', 'shown_from': '2027-01-10'}),
         ('POST', 'api/staff/claims/lookup', {'number': 'A123'}),
         ('PUT', 'api/user/emergency-contact', {'emergency_contact_name': 'Ana', 'emergency_contact_phone': '787-555-0100'}),
         ('PATCH', 'api/user/locale', {'locale': 'es'}), ('POST', 'api/user/renewal/lookup', {'authorization_number': 'A123'})]
sent = {(m, u) for m, u, _ in posts}
excluded = re.compile(r'api/(staff|user)/sign-(in|out)|api/staff/backups/|api/user/account')  # excludePaths below
skipped = [f"{m} {r['uri']}" for r in routes for m in [r['method'].split('|')[0]]
           if (m != 'GET' or r['uri'] == 'api/sanctum/csrf-cookie' or excluded.match(r['uri'])) and (m, r['uri']) not in sent]
for m, u, b in posts:
    d = {'url': f'{B}/{u}', 'method': m}
    if b is not None: d['data'] = json.dumps(b)
    reqs.append(d)
hdr = lambda n, v: {'description': n, 'matchType': 'REQ_HEADER', 'matchString': n, 'matchRegex': False, 'replacementString': v}
plan = {'env': {'contexts': [{'name': 'api', 'urls': [B + '/api'], 'includePaths': [B + '/api/.*'],
                              'excludePaths': [B + '/api/(staff|user)/sign-(in|out).*', B + '/api/staff/backups/.*', B + '/api/user/account.*']}],
                'parameters': {'failOnError': True, 'progressToStdout': True}},
        'jobs': [{'type': 'replacer', 'rules': [hdr('Cookie', cookie), hdr('X-XSRF-TOKEN', tok()), hdr('Referer', B + '/'), hdr('Origin', B),
                                                 hdr('Accept', 'application/json'), hdr('Content-Type', 'application/json')]},
                 {'type': 'requestor', 'requests': reqs},
                 {'type': 'activeScan', 'parameters': {'context': 'api', 'maxScanDurationInMins': 60}},
                 {'type': 'report', 'parameters': {'template': 'traditional-md', 'reportDir': '/zap/wrk', 'reportFile': 'zap-api-local'},
                  'risks': ['high', 'medium', 'low', 'info']}]}
json.dump(plan, open(out, 'w', encoding='utf-8'), indent=1)
print(len(reqs), 'requests')
print(f'Left out {len(skipped)} routes:')
print('\n'.join('  ' + s for s in skipped))
