"""Access, session and record-ownership checks against a local copy of the app (#88).

Run on the machine with the stack, after `php artisan db:seed --force`:
  docker compose -p <project> exec -T app php artisan route:list --path=api --json -v > routes.json
  python3 tests/security/access-check.py http://localhost:<APP_PORT> routes.json <project>

Prints one line per check: what was sent | expected | got. The last line counts the mismatches.
Requests to a route the role may use are sent only for GET, so the run changes no data other than its own sign-ins
and one emergency contact it puts back. Never run it against production.
"""

import json
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from http.cookiejar import CookieJar

BASE, ROUTES, PROJECT = sys.argv[1], sys.argv[2], sys.argv[3]
ADMIN = ('staff', 'admin@example.com', 'password')
STAFF = ('staff', 'staff@example.com', 'password')
USER = ('user', 'user@example.com', 'test-user-password-129')
OTHER_USER = ('user', 'sin-autorizacion@example.com', 'password')
lines, failures = [], 0


class Client:
    def __init__(self, same_site=True):
        self.jar = CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        self.same_site = same_site

    def cookie(self, name):
        return next((c.value for c in self.jar if c.name == name), None)

    def send(self, method, path, body=None, csrf=True):
        headers = {'Accept': 'application/json', 'Content-Type': 'application/json'}
        if self.same_site:
            headers['Referer'] = BASE + '/'
        token = self.cookie('XSRF-TOKEN')
        if csrf and token:
            headers['X-XSRF-TOKEN'] = urllib.parse.unquote(token)
        data = json.dumps(body).encode() if body is not None else None
        request = urllib.request.Request(BASE + path, data=data, method=method, headers=headers)
        try:
            with self.opener.open(request) as answer:
                return answer.status, answer.read().decode(errors='replace')
        except urllib.error.HTTPError as error:
            return error.code, error.read().decode(errors='replace')

    def sign_in(self, who):
        guard, email, password = who
        self.send('GET', '/api/sanctum/csrf-cookie')
        status, body = self.send('POST', f'/api/{guard}/sign-in', {'email': email, 'password': password})
        assert status == 200, f'sign-in {email}: {status} {body}'
        return self


def check(label, expected, got, body=''):
    global failures
    ok = got == expected if not callable(expected) else expected(got)
    failures += not ok
    shown = expected if not callable(expected) else expected.__doc__
    lines.append(f'{label} | {shown} | {got} {body[:80]}'.rstrip() + ('' if ok else '   <-- MISMATCH'))


def allowed(status):
    """not 401 or 403"""
    return status not in (401, 403, 419)


def artisan(php):
    return subprocess.run(['docker', 'compose', '-p', PROJECT, 'exec', '-T', 'app', 'php', 'artisan', 'tinker', '--execute', php],
                          check=True, stdin=subprocess.DEVNULL, capture_output=True, text=True).stdout.strip()


# 1. Every API route, with no session, each guard and each role, from the route list itself.
clients = {'no session': Client(), 'User session': Client().sign_in(USER),
           'Staff role': Client().sign_in(STAFF), 'Administrator': Client().sign_in(ADMIN)}
for route in json.load(open(ROUTES)):
    method = route['method'].split('|')[0]
    # Route values that pass each route's pattern, so the request reaches the middleware.
    samples = {'backup': 'backup-2026-01-01-000000.tar', 'topic': 'hours'}
    path = '/' + re.sub(r'\{([^}]+)\}', lambda m: samples.get(m.group(1), '1'), route['uri'])
    middleware = ' '.join(route['middleware'])
    if 'Authenticate:staff' in middleware:
        admin_only = 'EnsureStaffRole:admin' in middleware and 'EnsureStaffRole:staff' not in middleware
        expect = {'no session': 401, 'User session': 401, 'Staff role': 403 if admin_only else allowed, 'Administrator': allowed}
    elif 'EnsureUserSessionIsCurrent' in middleware:
        expect = {'no session': 401, 'Staff role': 401, 'Administrator': 401, 'User session': allowed}
    else:
        continue
    for who, expected in expect.items():
        if expected is allowed and method != 'GET':
            continue  # would change data
        check(f'{who} {method} {path}', expected, *clients[who].send(method, path, {} if method != 'GET' else None))

# 2. Requests a browser on another site could make with the victim's cookies.
admin = clients['Administrator']
check('Admin POST without the CSRF token /api/staff/sign-out', 419, *admin.send('POST', '/api/staff/sign-out', {}, csrf=False))
other_site = Client(same_site=False)
other_site.jar = admin.jar
other_site.opener = admin.opener
check('Admin cookie sent from another site GET /api/staff/me', 401, *other_site.send('GET', '/api/staff/me'))

# 3. Session fixation: the id changes at sign-in and the old one stops working.
fixed = Client()
fixed.send('GET', '/api/sanctum/csrf-cookie')
before = fixed.cookie('natatorio-gym-session')
fixed.sign_in(ADMIN)
check('Session id at sign-in', 'changed', 'changed' if fixed.cookie('natatorio-gym-session') != before else 'same')
stale = Client()
stale.send('GET', '/api/sanctum/csrf-cookie')
for c in list(stale.jar):
    if c.name == 'natatorio-gym-session':
        c.value = before
check('Pre-sign-in session cookie after sign-in GET /api/staff/me', 401, *stale.send('GET', '/api/staff/me'))

# 4. Reuse of an ended or expired session.
ended = Client().sign_in(STAFF)
check('Staff sign-out', 204, *ended.send('POST', '/api/staff/sign-out', {}))
check('Signed-out staff cookie reused GET /api/staff/me', 401, *ended.send('GET', '/api/staff/me'))
idle = Client().sign_in(ADMIN)
check('Admin session before 20 idle minutes GET /api/staff/me', 200, idle.send('GET', '/api/staff/me')[0])
# Moves the session's last activity 21 minutes back, as if nobody touched the screen (E-130).
artisan("foreach (DB::table(config('session.table'))->get() as $s) { $p = json_decode(base64_decode($s->payload), true);"
        " if (isset($p['staff_last_activity_at'])) { $p['staff_last_activity_at'] -= 21 * 60;"
        " DB::table(config('session.table'))->where('id', $s->id)->update(['payload' => base64_encode(json_encode($p))]); } }")
check('Admin cookie reused after 21 idle minutes GET /api/staff/me', 401, *idle.send('GET', '/api/staff/me'))
check('Same cookie again GET /api/staff/me', 401, *idle.send('GET', '/api/staff/me'))
first = Client().sign_in(USER)
Client().sign_in(USER)
check('User cookie after the same account signs in on a second device GET /api/user/me', 401, *first.send('GET', '/api/user/me'))
user = Client().sign_in(USER)
check('User sign-out', 204, *user.send('POST', '/api/user/sign-out', {}))
check('Signed-out user cookie reused GET /api/user/me', 401, *user.send('GET', '/api/user/me'))

# 5. Another person's record by putting their id in the request.
mine, theirs = Client().sign_in(USER), Client().sign_in(OTHER_USER)
status, their_contact = theirs.send('GET', '/api/user/emergency-contact')
check('Other User reads their own emergency contact', 200, status)
their_id = int(artisan("echo App\\Models\\User::where('email', '%s')->value('id');" % OTHER_USER[1]))
my_status, my_contact = mine.send('GET', '/api/user/emergency-contact')
for field in ('user_id', 'id'):
    mine.send('PUT', '/api/user/emergency-contact',
              {field: their_id, 'emergency_contact_name': 'Changed by another user', 'emergency_contact_phone': '787-555-0000'})
    check(f'User PUT /api/user/emergency-contact with {field}={their_id} (another person), then that person\'s contact',
          their_contact, theirs.send('GET', '/api/user/emergency-contact')[1])
if my_status == 200:
    mine.send('PUT', '/api/user/emergency-contact', json.loads(my_contact))
for path in (f'/api/user/me?user_id={their_id}', f'/api/user/photo?user_id={their_id}', f'/api/user/visits?user_id={their_id}'):
    status, body = mine.send('GET', path)
    check(f'User GET {path} answers for the signed-in person only', 'own data',
          'own data' if status in (200, 404) and 'sin-autorizacion' not in body else f'{status} {body}')

print('\n'.join(lines))
print(f'{len(lines)} checks, {failures} mismatches')
sys.exit(1 if failures else 0)
