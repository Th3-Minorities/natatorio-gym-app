"""Access, session and record-ownership checks against a local copy of the app (#88).

Run on the machine with the stack, after `php artisan db:seed --force`:
  docker compose -p <project> exec -T app php artisan route:list --path=api --json -v > routes.json
  python3 tests/security/access-check.py http://localhost:<APP_PORT> routes.json <project>
It refuses any address other than localhost or 127.0.0.1 unless --allow-remote is added.

Prints one line per check: what was sent | expected | got. The last line counts the mismatches.
Requests to a route the role may use are sent only for GET. What the run changes on the copy:
- it signs in and out as admin@example.com, staff@example.com, user@example.com and sin-autorizacion@example.com,
  which ends the earlier User sessions of those two User accounts (one device per User);
- it moves the last activity of every stored staff session 21 minutes back, which signs out every Administrator
  on the copy at their next request;
- it overwrites user@example.com's emergency contact and puts it back as it was (or removes it again if the
  attempt created one).
Never run it against production.
"""

import json
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from http.cookiejar import CookieJar

ARGS = [a for a in sys.argv[1:] if a != '--allow-remote']
BASE, ROUTES, PROJECT = ARGS[0], ARGS[1], ARGS[2]
if urllib.parse.urlsplit(BASE).hostname not in ('localhost', '127.0.0.1') and '--allow-remote' not in sys.argv:
    sys.exit(f'{BASE} is not localhost or 127.0.0.1. This script changes data: add --allow-remote only for a local copy on another address.')
# The audit log export starts with a BOM, which a Windows console (cp1252) cannot print.
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
ADMIN = ('staff', 'admin@example.com', 'password')
STAFF = ('staff', 'staff@example.com', 'password')
USER = ('user', 'user@example.com', 'test-user-password-129')
OTHER_USER = ('user', 'sin-autorizacion@example.com', 'password')
lines, failures, skipped = [], 0, []


class Client:
    def __init__(self, origin=None):
        self.jar = CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        # The site the request comes from, as a browser sends it: this app by default, '' for none.
        self.origin = BASE if origin is None else origin

    def cookie(self, name):
        return next((c.value for c in self.jar if c.name == name), None)

    def send(self, method, path, body=None, csrf=True):
        headers = {'Accept': 'application/json', 'Content-Type': 'application/json'}
        if self.origin == BASE:
            headers['Referer'] = BASE + '/'
        if self.origin:
            headers['Origin'] = self.origin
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
for route in json.load(open(ROUTES, encoding='utf-8-sig')):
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
        skipped.append(f'{method} {path}')
        continue
    for who, expected in expect.items():
        if expected is allowed and method != 'GET':
            continue  # would change data
        check(f'{who} {method} {path}', expected, *clients[who].send(method, path, {} if method != 'GET' else None))

# 2. Requests a browser on another site could make with the victim's cookies.
admin = clients['Administrator']
check('Admin POST without the CSRF token /api/staff/sign-out', 419, *admin.send('POST', '/api/staff/sign-out', {}, csrf=False))
for origin, label in (('', 'with no Referer or Origin'), ('https://example.org', 'with Origin https://example.org')):
    other_site = Client(origin=origin)
    other_site.jar = admin.jar
    other_site.opener = admin.opener
    check(f'Admin cookie sent from another site {label} GET /api/staff/me', 401, *other_site.send('GET', '/api/staff/me'))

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
elif mine.send('GET', '/api/user/emergency-contact')[0] == 200:
    artisan("App\\Models\\WaiverAcceptance::where('user_id', App\\Models\\User::where('email', '%s')->value('id'))->delete();" % USER[1])
check('User\'s own emergency contact after the run, as before it', f'{my_status} {my_contact}',
      ' '.join(map(str, mine.send('GET', '/api/user/emergency-contact'))))
# The same request with and without another person's id must get the same answer. updated_at is left out of the
# comparison: the account row is written on every request, so it differs between any two calls.
def answer(path):
    status, body = mine.send('GET', path)
    try:
        data = json.loads(body)
        data.pop('updated_at', None) if isinstance(data, dict) else None
        return status, data
    except ValueError:
        return status, body
for path in ('/api/user/me', '/api/user/photo', '/api/user/visits'):
    for field in ('user_id', 'id'):
        check(f'User GET {path}?{field}={their_id} answers as {path}', 'same answer',
              'same answer' if answer(f'{path}?{field}={their_id}') == answer(path) else 'different answer')

print('\n'.join(lines))
print(f'Skipped {len(skipped)} routes with neither the Staff nor the User session middleware (public):')
print('\n'.join('  ' + s for s in skipped))
print(f'{len(lines)} checks, {failures} mismatches')
sys.exit(1 if failures else 0)
