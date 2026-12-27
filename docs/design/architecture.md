# Architecture and Deployment

This document shows how the system is built and where it runs. It replaces the Supabase and Vercel picture of the proposal (`docs/capstone_proposal/diagrams/01_architecture.png`) with the current stack: a React PWA, a Laravel backend and PostgreSQL, all in `docker-compose` (`docs/context.md` section 2). It covers the outside systems, the containers, development versus production, the demo environment, and the path of one Check In from the phone to the database. Inside the diagrams, items that still wait for CTI say "pending CTI answer" in words. The table "Pending CTI items" after diagram 4 maps them to their question IDs (`docs/decisions/cti.md`). Dashed lines and dashed boxes mean pending or proposed. CTI described a path for mail: a mail service on the VM (CTI suggests Postfix) relays to the CTI mail gateway after CTI authorizes the VM. The mail box stays dashed until CTI authorizes the VM. The app assumes mail exists (E-61).

<nav aria-label="On this page" markdown="1">

**On this page**

[Diagrams](#diagrams) · [Design decisions](#design-decisions-to-confirm) · [Open questions](#gaps-and-questions) · [Traceability](#traceability)

</nav>

## Diagrams

<nav aria-label="Diagram topics" markdown="1">

[System context](#1-system-context) · [Containers](#2-containers-on-one-host) · [Local development](#3-development-on-each-members-pc) · [Production and demo](#4-production-and-demo) · [Check In request](#5-request-path-one-check-in)

</nav>

### 1. System context

**Type:** Context diagram. **Use it to:** agree on which outside systems the team must connect to, and which of them wait on CTI.

The app reads paid memberships from the store's REST API (wc/v3 orders) with a read-only key (E-127) that an Administrator enters on A-07. It is stored encrypted and shown only as its last 7 characters with who saved it and when; replacing it asks for the password and tests it against the store first. The store address stays in the environment file (E-221). The app asks in two ways: at registration, when a person types an Authorization Number the app does not have yet, and in a full sync at least 3 times a day. The Administrator can also press "Sync now". There is no file upload. The VM needs outbound HTTPS to the store, which the team checked from the VM on 2026-12-11 (M-12).

```mermaid
flowchart LR
  U["User<br/>paid member or athlete<br/>mostly on a phone"]
  G["Staff accounts<br/>Staff and Administrators<br/>each with a personal account"]
  SYS["UPRM Weight Gym platform<br/>PWA and Laravel API"]
  GEO["Browser Geolocation API<br/>on the User's phone"]
  WOO["Athletic department store<br/>WooCommerce on the department's WordPress"]
  LISTS["Department athlete lists<br/>Word files, one per sport"]
  MAIL["Outgoing mail<br/>mail service on the VM, relay to the CTI mail gateway<br/>VM authorized by CTI on 2026-12-09; SPF published, DKIM not discussed"]
  NAME["Own UPRM subdomain: gimnasiopesas.uprm.edu<br/>domain ticket by the owner<br/>Let's Encrypt certificate through Caddy (E-209)"]
  PWN["Compromised-password check<br/>external call from the VM<br/>only a 5-character hash prefix leaves, no student data"]

  U -->|"register, Check In, Gym ID"| SYS
  U -->|"gives location permission"| GEO
  GEO -->|"position and accuracy, only at Check In"| SYS
  G -->|"dashboard path under the same name, own sign in: verify, correct, manage"| SYS
  SYS -.->|"outbound HTTPS, read only: at registration and at least 3 times a day<br/>checked from the VM 2026-12-11"| WOO
  LISTS -->|"entered by hand by an Administrator<br/>one roster, no file import (E-116)"| SYS
  SYS -->|"athlete links, password reset"| MAIL
  MAIL -->|"email"| U
  SYS -->|"password check when a password is set"| PWN
  NAME -.-|"how users reach it"| SYS

```

**About this diagram:** CTI created the name on 2026-11-24 (M-03) and authorized the VM on its mail gateway on 2026-12-09 (M-07). The dashed WooCommerce link is the store sync (REQ-F-28, REQ-F-97, E-127): the app is the only side that calls, and it needs outbound HTTPS from the VM, which the team checked on 2026-12-11 (M-12). The password check is E-63. It sends no student data, so it is not submitted to M-11 (E-98).

Notes:

- Location goes from the Geolocation API to the PWA, which sends it to the backend with the Check In. Coordinates are not stored, only the result of the check (REQ-NF-03, REQ-NF-11).
- Mail is assumed available (E-61). CTI described a relay through its mail gateway once it authorizes the VM, so an external provider is probably not needed. If CTI does not authorize the VM, the team uses an external SMTP or transactional mail provider, because this is a prototype (the team's own fallback, E-61). An external provider sends student email addresses out of the CTI VM, so it needs approval (M-11).
- Mail also carries the invitation to a new Staff member (REQ-F-88). It carries two kinds of athlete links: the athlete registration link and, since E-58, the "I am an athlete" link that a signed-in User gets at the institutional email of the roster record. Both use the same single-use link mechanism: an `email_links` table with a hash, an expiry and single use (data-model D9). Password reset links use Laravel's `password_reset_tokens` table, not `email_links`. Staff reset links use `staff_password_reset_tokens`.
- Passwords use Laravel's built-in handling. There is no external identity service (E-63). The minimum is 10 characters for User accounts and 15 for Staff and Administrator accounts, as NIST SP 800-63B-4 asks when the password is the only factor (team decision of 2026-12-13). There are no mixing rules, and a check against known compromised passwords with `Password::min(10)->uncompromised()` or `Password::min(15)->uncompromised()` (E-63). That check is an external call, but only a 5-character hash prefix leaves the VM: no names, emails, photos or full password. It is not submitted to M-11 (E-98). The tests need a case where the service does not answer (#30).
- Staff and Administrators sign in with their own staff accounts on the dashboard, a path under the app's name with no link from the User sign-in (E-114, E-124). The path is `/staff`, a route of the same PWA, not a separate app (E-157).
- Payments stay in WooCommerce. The system only reads orders, with a read-only key, and never talks to the payment side (REQ-F-28, REQ-F-29). An Administrator enters the key in the app. It is stored encrypted in the database and never in the repository or the logs; the store address stays in the server's environment file (E-221). Refunds are made in the UPR Payment Gateway portal, which the app does not reach, so an Administrator revokes a refunded membership by hand (E-120, REQ-F-87).

### 2. Containers on one host

**Type:** Container diagram. **Use it to:** write the `docker-compose` file, the proxy rules and the volume setup.

The same `docker-compose` file runs on a member's PC and on the CTI VM. Only the proxy publishes a port. Every other container is on the internal compose network.

```mermaid
flowchart TD
  PH["User phone<br/>browser or installed PWA"]
  FD["Front desk computer<br/>browser with a staff account<br/>dashboard path<br/>device still to confirm with the gym"]

  subgraph HOST["docker-compose on one host: member PC or CTI VM. CTI delivers plain Linux; the team installs the container engine"]
    subgraph PXC["proxy container: nginx (E-173); in production behind Caddy (E-209)"]
      PX["HTTPS end and routing<br/>two rules: /api to Laravel, the rest to the PWA<br/>one name for app and API, proposed<br/>production: Caddy ends HTTPS in front, Let's Encrypt (E-209)"]
      ST["PWA static files<br/>React, TypeScript, Vite build<br/>served at /, user routes and the dashboard path"]
    end
    APP["app container<br/>Laravel on PHP-FPM<br/>API at /api"]
    SCH["scheduler container<br/>same image as app<br/>scheduled tasks"]
    RELAY["Proposed: mail relay on the VM<br/>Postfix suggested by CTI; container or VM service: team's choice"]
    DB[("db container<br/>PostgreSQL<br/>team's choice (M-09)")]
    DV[("database volume<br/>disk encryption pending CTI answer")]
    PV[("private photos volume<br/>disk encryption pending CTI answer")]
  end

  STORE["WooCommerce store<br/>REST API, wc/v3 orders<br/>outbound HTTPS from the VM checked 2026-12-11"]
  MAIL["Mail<br/>development: fake mail server container<br/>production: CTI mail gateway, VM authorized on 2026-12-09"]
  BK["Backups in a folder on the main disk (E-198)<br/>every two weeks, the last 2 kept<br/>the Friday download is the only copy outside the VM"]

  PH -->|"HTTPS"| PX
  FD -->|"HTTPS"| PX
  PX -->|"/ and PWA routes"| ST
  PX -->|"/api"| APP
  APP -->|"SQL"| DB
  DB --- DV
  APP -->|"save and stream photos, role checked"| PV
  SCH -->|"SQL"| DB
  SCH -->|"make the backups"| BK
  APP -->|"SMTP, sent during the request"| MAIL
  APP -.->|"HTTPS, read only: registration lookup"| STORE
  SCH -.->|"HTTPS, read only: sync at least 3 times a day"| STORE
  APP -.->|"production, proposed"| RELAY
  RELAY -.-> MAIL
  DV -->|"backup every two weeks"| BK
  PV -->|"backup every two weeks"| BK

  classDef pending stroke-dasharray: 5 5
  class RELAY,STORE pending
```

**About this diagram:** the pending item is M-13 (disk encryption). The team checked outbound HTTPS from the VM to the store on 2026-12-11: a GET to {store}/wp-json/wc/v3/orders without a key answered 401 (M-12 has no CTI answer). Backups are decided (E-198, E-199, REQ-NF-06). The proxy is nginx, with Caddy in front in production (D1, E-173, E-209). The `/api` rule is D2, the scheduler is D3 and mail during the request is D4. The front desk device is gym question G-06. Every kind of data is kept 5 years (REQ-NF-05, E-125, E-131), but only the current photo of each person is kept (REQ-NF-04, E-135).

Notes:

- The proxy has no route to the photos volume. A photo is read only through a Laravel route that checks the role (REQ-NF-20). Uploads are JPEG, PNG or HEIC up to 10 MB, saved as JPEG without location metadata and shrunk to about 0.5 MB, about 1,200 pixels on the long side (REQ-NF-24, E-138).
- Every kind of data is kept 5 years, and only the current photo is kept (E-125, E-131, E-135). The storage estimate was redone on 2026-11-05 with that rule (E-111). The backups sit in a folder on the main disk of the same VM, and the Administrator downloads a copy every Friday (E-198).
- The service worker in the PWA does not cache `/api` responses, so stale data is never shown as current (the one exception is the machine guide animations, which never change for an id and use their own versioned cache) (`design-notes.md`, REQ-NF-26). Screens poll `/api` every 20 to 30 seconds (REQ-F-43).
- The scheduler makes the backups, runs the store sync at least 3 times a day (REQ-F-28), closes sessions at a closure or the end of a term, and marks old sessions as expired. The backend still computes session expiry at query time, from backend time (REQ-NF-01, REQ-F-38, check-in D3).
- Email goes out during the request. There is no queue and no worker container for now (D4). The lookup at registration also asks the store during the request (REQ-F-97), through the same lookup limits.
- Both the User app and the gym dashboard are routes of the same PWA code; the dashboard is `/staff` (E-65, E-157). The two proxy rules cover both (D2).

### 3. Development on each member's PC

**Type:** Deployment diagram. **Use it to:** set up the stack on each member's PC and test location on a real phone.

Each member runs the full stack with Docker Engine, inside Ubuntu on WSL 2 on Windows or directly on Linux. Docker Desktop also works for whoever can use it for free. The desktop browser uses `localhost`. Phones reach the PC through an HTTPS tunnel, because the Geolocation API needs HTTPS (REQ-NF-12).

```mermaid
flowchart LR
  subgraph PC["Member PC with Docker Engine<br/>WSL 2 or Linux"]
    BR["Desktop browser<br/>localhost"]
    subgraph DEV["docker-compose, development settings"]
      PX1["proxy"]
      APP1["app<br/>boundary: any test place<br/>flag set to allow it"]
      SCH1["scheduler"]
      DB1[("PostgreSQL<br/>fake data only")]
      FM["fake mail server<br/>web inbox"]
    end
    TC["tunnel client<br/>cloudflared or ngrok agent<br/>each member chooses"]
  end
  EDGE["Tunnel provider<br/>public HTTPS URL<br/>Cloudflare Quick Tunnel or ngrok"]
  PHONE["Test phone<br/>iPhone or Android"]

  BR -->|"HTTP on localhost"| PX1
  PHONE -->|"HTTPS"| EDGE
  TC -->|"opens outbound tunnel"| EDGE
  EDGE -->|"requests through the tunnel"| TC
  TC -->|"HTTP"| PX1
  PX1 --> APP1
  APP1 --> DB1
  SCH1 --> DB1
  APP1 -->|"SMTP"| FM
  BR -.->|"read test emails"| FM
```

**About this diagram:** the free test boundary comes from REQ-NF-29 and D6. The tunnel choice is D7.

Notes:

- Tested on Windows 11 with a Samsung phone: Quick Tunnel gives HTTPS, location works, WebSocket works, SSE does not (`context.md` section 5). ngrok was not tested with the app.
- Each member picks a tunnel. The tunnel host lives in one `.env` variable, so switching tunnels changes one value (D7).
- The tunnel provider ends HTTPS and can see the traffic. Only fake data goes through it (REQ-NF-07, REQ-NF-09).
- Do not publish ports 5000 or 7000 (`context.md` section 3).

### 4. Production and demo

**Type:** Deployment diagram. **Use it to:** plan the CTI VM setup, the image build and the separate demo environment.

Production runs on a Rocky Linux 10 CTI VM (E-123) with its own UPRM subdomain (E-124) and HTTPS. Who asks: the project owner. The VM and the domain are separate tickets on the CTI request page; the team's VPN is a VPN ticket or an email from him with the team's emails. CTI assigns the IP and acts only on the owner's request. The team gives the owner the size and the name. The December demo runs in a separate environment with the classroom boundary, so the classroom boundary never reaches production (REQ-NF-29, team decision E-42). It runs with fake data on a team member's computer or the team's remote test machine (D5, E-215).

```mermaid
flowchart LR
  PHN["User phones<br/>campus Wi-Fi or mobile data"]
  DESK["Front desk computer<br/>device still to confirm with the gym"]
  BUILD["Image build in one place<br/>pinned versions, linux/amd64<br/>place not decided"]
  LAP["Team laptops off campus<br/>through the CTI VPN"]
  INST["Install command (E-123)<br/>one sudo command on Rocky Linux 10: Docker CE, firewall,<br/>SELinux, app, first Administrator, backup schedule"]

  subgraph VM["CTI VM: Rocky Linux 10 (E-123). Typically ready the same day to about a day after the owner's ticket; first account with sudo to the owner. No approval step described; early access not asked"]
    subgraph PROD["docker-compose, production, with Docker CE (E-123)"]
      PX2["proxy<br/>HTTPS for the app's own UPRM subdomain, dashboard as a path<br/>name: the owner files a domain ticket, CTI gives the IP<br/>Caddy in front ends HTTPS, Let's Encrypt certificate (E-209)"]
      APP2["app<br/>gym boundary, no flag set<br/>refuses to start if the boundary is over 50 m from the gym"]
      SCH2["scheduler"]
      DB2[("PostgreSQL")]
      PV2[("photos volume<br/>disk encryption pending CTI answer")]
    end
  end

  subgraph DEMO["Demo environment, December. A team member's computer or the team's remote test machine (D5)"]
    DEMOAPP["Same images, own database and volumes<br/>classroom boundary<br/>never production settings"]
  end

  SMTP["Outgoing mail: relay to the CTI mail gateway, VM authorized on 2026-12-09<br/>sender: no-reply at the server's name, owner may want another<br/>SPF published, DKIM not discussed"]
  BK2["Backups in a folder on the main disk (E-198)<br/>every two weeks, the last 2 kept<br/>the Friday download is the only copy outside the VM"]

  PHN -->|"HTTPS, open from the internet since 2026-12-09 (M-01)"| PX2
  DESK -->|"HTTPS"| PX2
  PX2 --> APP2
  APP2 --> DB2
  APP2 --> PV2
  SCH2 --> DB2
  APP2 -->|"SMTP"| SMTP
  DB2 -->|"backup every two weeks"| BK2
  PV2 -->|"backup every two weeks"| BK2
  BUILD -.-> PROD
  BUILD -.-> DEMOAPP
  LAP -.-> VM
  INST -.-> PROD

  classDef pending stroke-dasharray: 5 5
  class BUILD,LAP pending
```

**About this diagram:** pending CTI items are M-04, M-05, M-06 and M-13; see the table below. M-01, M-03, M-07 and M-18 are answered. The demo host is D5 and the build place is D8. The 50 m rule is D6.

Notes:

- The 50 m startup check is how REQ-NF-29 is enforced (`design-notes.md`, team decision E-16). The 50 m check always runs at startup. Only a flag allows another boundary, and development and the demo set it. Production does not set it. Without the flag, a boundary farther than 50 m stops the app from starting (D6).
- Server credentials live in protected configuration outside the repository. Development and production settings are separate (`context.md` section 3). The read-only store key is not in a file: an Administrator enters it on A-07, it is stored encrypted and shown only as its last 7 characters with who saved it and when, and replacing it asks for the password and tests it against the store first. Only the store address stays in the environment file (E-221).
- Whoever has administrator access to the VM can read the database and the photos volume. That conflicts with REQ-NF-23 if team members run the server (M-16, gym G-01). CTI usually creates an account with sudo for the owner, who passes it to the team or makes another; off campus the team needs a VPN the owner requests, and the owner answers for those accounts. CTI has no staff to take over the system, and part of the install and orientation after December is the owner's. The team keeps its server access after delivery, to maintain it, and has no Administrator account in the app (E-213).
- Staff accounts have no recovery code (E-114). A forgotten staff password is reset with a single-use email link at `/staff/recuperar` (E-166).
- If an external mail provider is used, the SMTP arrow leaves the VM, and student email addresses go with it (M-11).
- VM request: CTI's usual size for a web app is 2 processors, 4 GB of memory and 40 to 60 GB of disk. The team asked for 2 processors, 8 GB of memory, a 60 GB main disk and a 40 GB second disk for backups, with a large margin on purpose (E-111). CTI approved 2 processors, 4 GB of memory and one disk on 2026-11-27, and the backups go to a folder on that disk (E-198). The VM has one 50 GB disk (E-205).
- Restore (E-199): the Administrator panel restores a backup already on the server, with no upload, after typing RESTAURAR. The audit log entries newer than the copy are first exported to a CSV file in the backup folder; then everything is restored, the audit log included, every session is closed and the cache is emptied. The present database is first saved, encrypted, in the backup folder: a restore that fails loads it back, and if that also fails the app stays in maintenance until someone runs `php artisan backups:recover` on the server (E-235). The same install command restores a backup on a new server (E-123).

### Pending CTI items on these diagrams

| ID | Question | Where it shows | If the answer is bad |
|---|---|---|---|
| M-01 | Can phones on mobile data reach the VM? Answered: CTI opened 80 and 443 from the internet on 2026-12-09 | Diagram 4, phone to proxy | Closed |
| M-02 | Containers on the VM: Docker, Podman or none (answered: team's choice) | Diagrams 2 and 4, host box | No containers: deployment redesigned on CTI services |
| M-03 | Who makes the subdomain and certificate; app and API on one name. Answered: CTI made gimnasiopesas.uprm.edu, the certificate comes from Let's Encrypt (issued 2026-12-09, E-209), and the app and the API share the name | Diagrams 1, 2 and 4, proxy | Closed |
| M-04 | What CTI needs to approve the VM, and how long | Diagram 4, VM box | Late VM: no production in December. CTI stated no conditions and described no approval step (to confirm). CTI did not say whether its usual requests (audit log, installer, disaster plan) are conditions; any condition becomes a new requirement |
| M-05 | Early access to the VM | Diagram 4, VM box | First real deployment happens close to the demo. Demo option D5 A is at risk |
| M-06 | Where backups go and for how long | Diagrams 2 and 4, backup box | Decided by the team (E-198): a folder on the main disk of the same VM, every two weeks, the last 2 kept, plus the Administrator's encrypted download every Friday as the only copy outside the VM. CTI snapshots were not discussed |
| M-07 | Outgoing mail: answered A (CTI relay). CTI authorized the VM on mail.uprm.edu and SPF was published for gimnasiopesas.uprm.edu on 2026-12-09. Open: DKIM | Diagrams 1, 2 and 4, mail box | CTI cannot provide it: the team uses an external SMTP or transactional provider (E-61), which needs approval (M-11) because email addresses leave the VM. "No mail" is no longer a plan |
| M-09 | PostgreSQL accepted (answered: team's choice) | Diagrams 2 and 4, database | MySQL required: REQ-F-17 and REQ-F-36 need a new design |
| M-13 | Data on the VM disk, disk encryption (data on the VM disk: answered; encryption still pending) | Diagrams 2 and 4, volumes | Disk not encrypted: team decides whether to encrypt files itself |
| M-12 | Can the VM make outbound HTTPS requests to the WooCommerce store? The team checked it from the VM on 2026-12-11: a GET to {store}/wp-json/wc/v3/orders without a key answered 401 (E-127); there is no CTI answer. The read-only key comes from the store account (WordPress) of a department employee (G-35, answered by E-221) | Diagrams 1 and 2, app and scheduler to the store | The app cannot read the store, so new paid members cannot register and no sync runs |
| M-18 | Which ports are open to the VM (80 and 443), and whether a firewall request is needed. Answered: both open from the internet since 2026-12-09 | Diagram 4, proxy | Closed |

Also relevant, not in the list asked for this issue: M-11 (external services approval, affects the tunnel and an external mail provider; the compromised-password check is not submitted, E-98) and M-16 (who administers the server).

### 5. Request path: one Check In

**Type:** Sequence diagram. **Use it to:** write the Check In endpoint, its tests, and the PWA calls.

From the phone to the database. Endpoint paths are examples only; the API contract is separate work (OpenAPI, `context.md` section 2). Responses go back through the proxy; the diagram skips that hop.

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant PWA as PWA on phone
  participant GEO as Geolocation API
  participant PX as Proxy
  participant API as Laravel app
  participant DB as PostgreSQL

  U->>PWA: Tap Check In
  PWA->>PX: Eligibility query over HTTPS with session cookie
  PX->>API: Forward
  API->>API: Middleware: is this the User's current session
  API->>DB: Read facility_sessions, authorizations, academic_terms, schedule_slots
  alt Active session exists
    API-->>PWA: Current session and Gym ID, no location asked
  else A check fails
    API-->>PWA: No session, with a cause code
  else Eligible
    API-->>PWA: Eligible, ask for location
    PWA->>GEO: Ask for position
    GEO->>U: Permission prompt, first time only
    GEO-->>PWA: Position and accuracy, or an error
    PWA->>PX: POST /api/check-in with position and accuracy
    PX->>API: Forward with the client IP header
    API->>API: Repeat every check, then accuracy and boundary
    alt A check fails
      API-->>PWA: No session, with a cause code
    else All checks pass
      API->>DB: Insert into facility_sessions in one transaction
      alt Exclusion constraint finds another active session
        DB-->>API: Conflict
        API->>DB: Read the existing active session
        API-->>PWA: Existing session and Gym ID
      else Insert works
        DB-->>API: New session, closes by itself at start plus 2 hours
        API-->>PWA: New session and Gym ID
      end
    end
  end
  PWA->>U: Show the Gym ID
  Note over API,DB: Coordinates are not saved, only the result
```

**About this diagram:** the first branch is REQ-F-37, the session check REQ-F-03 (data-model D3), the boundary check REQ-NF-29, the cause code on failure REQ-F-33 (E-74), and not saving coordinates REQ-NF-03. The two-step order is check-in D1.

Notes:

- The check order is: connection, active session, authorization, photo, open, athletes-only, permission, accuracy, boundary. The eligibility query runs the checks that need no location. The final POST repeats every check (check-in D1). Location permission is checked only on the phone; the backend requires a position and checks accuracy and boundary.
- The server rejects with a fixed code per cause, for example `check_in_location_denied`. The app writes the text in the account's language (E-74). REQ-F-33 gains two causes: location unavailable and new term photo needed.
- One sign-in session per User: the valid session is stored in `users.current_session_id`, and a middleware compares it on every request. Old rows are deleted (data-model D3).
- The `sign_in_sessions` table keeps no IP and no browser: both columns are NULL (E-91). Gym actions stay traceable through the audit log, which records IP, device and browser (REQ-NF-39).
- Attempt counters live in the `cache` table, keyed by IP and email for sign in (E-91, E-93). They are temporary and are discarded when the wait ends. The "discarded" part is a default the team did not object to.
- The database, not the PWA, guarantees one active session per User, also under simultaneous requests (REQ-F-36, REQ-NF-42). This needs PostgreSQL (M-09). The exclusion constraint ignores void rows (`WHERE status <> 'void'`), so an early end shortens the period (check-in D4).
- Schedule and athletes-only checks use `schedule_slots` (REQ-F-33, REQ-F-82). If an athletes-only period starts shortly or while the session is open, the response carries its start time (REQ-F-83, E-161).

## Design decisions to confirm

D2, D3, D4, D6 and D7 are **Decided** (team, 2026-10-19) and can be revisited. D1 is **Decided** (team, 2026-11-08, changed 2026-12-10) and D5 is **Decided** (team, 2026-12-10). D8 is still **Proposed**. The team decides it in the PR review.

### D1: Proxy, nginx behind Caddy

**Status:** Decided (team, 2026-11-08), A, E-173. Changed (team, 2026-12-10), E-209: Caddy in front of nginx in production.

`context.md` lists "nginx or Caddy". Both can serve the static PWA files and pass `/api` to PHP-FPM.

- **A. nginx.** Widely used with Laravel, and `context.md` already names it for the static files. It does not get certificates by itself: the certificate comes from CTI, or the team adds certbot and a renewal job.
- **B. Caddy.** Gets and renews certificates by itself, with a short config. That only works if the VM is reachable from the internet (or DNS can be changed by the team) and UPRM allows that kind of certificate (M-01, M-03). If CTI hands over a certificate, this advantage is gone.

Decision: A, nginx. It already runs in the docker-compose setup. The certificate source stays open until CTI answers M-03: CTI gives it, or the team adds certbot with a renewal job.

Change (E-209): CTI opened ports 80 and 443 from the internet on 2026-12-09, so in production Caddy is the HTTPS front. It runs in its own container on the server, gets the Let's Encrypt certificate and renews it while port 443 stays open. It passes every request to the nginx proxy of the app's compose stack, which keeps the two routing rules of D2. Development has no Caddy.

### D2: All backend routes under `/api`

**Status:** Decided (team, 2026-10-19), A.

Laravel packages add their own paths by default: Sanctum's CSRF cookie route is not under `/api`.

- **A. Move them under `/api`** with the route prefix setting of each package. The proxy needs two rules: `/api` to Laravel, everything else to the PWA (with `index.html` as fallback for app routes).
- **B. Keep the defaults** and list each path in the proxy. More rules, and paths like `/login` can clash with PWA routes.

Decision: A. One simple rule, and it matches the glossary ("API under `/api`"). Sanctum, Policies and the OpenAPI contract stay as written in `context.md`. Confirm the prefix settings when the project is set up.

### D3: How scheduled tasks run

**Status:** Decided (team, 2026-10-19), A.

- **A. A scheduler container** from the same image as `app`, running Laravel's scheduler loop. Same in development and production.
- **B. Cron on the host** calling the app container every minute. Needs access to the host cron, and differs between a PC and the VM.
- **C. Cron inside the app container.** Two processes in one container, harder to restart one alone.

Decision: A. It is what `context.md` already lists as a container, and it behaves the same everywhere.

### D4: Sending email during the request or through a queue

**Status:** Decided (team, 2026-10-19), A.

- **A. During the request.** No extra container. If SMTP fails, the user sees an error at once and can try again. The request takes a bit longer.
- **B. Queue in the database plus a worker container.** Fast response and retries. One more container, and failed jobs must be watched by someone.

Decision: A. Email is only for athlete registration links, "I am an athlete" links (E-58) and password resets, a small volume. Move to B if the CTI relay turns out slow (M-07). Proposed: with a local relay, a gateway failure queues mail instead of showing an error at once, so someone must watch the relay queue.

### D5: Where the demo environment runs

**Status:** Decided (team, 2026-12-10), B, E-215.

- **A. A second compose project on the CTI VM** with its own name, database and volumes. Shows the real deployment. Needs a second subdomain (M-03), room on the VM (M-04), access in time (M-05), and reach from the classroom (M-01).
- **B. A member's laptop with a tunnel** in the classroom. No CTI dependency. Depends on the classroom network and the tunnel; it is not the production setup.

Decision: B. Production holds real data only, so the classroom demo runs with fake data on a team member's computer or on the team's remote test machine, never on the CTI VM (E-215).

### D6: How the app knows it must enforce the gym boundary

**Status:** Decided (team, 2026-10-19), C.

The 50 m startup check must run in production and must not block development or the demo (REQ-NF-29).

- **A. Run the check when the environment name is `production`.** Demo uses another name. Simple. A wrong name in production turns the check off without notice.
- **B. Run the check only when a flag is on.** Forgetting the flag in production turns the check off without notice.
- **C. Always run the check, unless a flag that allows a non-gym boundary is on.** Development and demo set the flag. Forgetting it makes the app refuse to start, which is noticed at once.

Decision: C. A mistake fails safe: the classroom boundary cannot reach production by a missing setting.

### D7: Tunnel for phone tests

**Status:** Decided (team, 2026-10-19), each member picks.

- **A. Cloudflare Quick Tunnel.** No account, already tested (location and WebSocket work, SSE does not). The URL changes every run, so the app URL settings (and Sanctum's list of first-party domains, to confirm during setup) must change every run.
- **B. ngrok free plan.** Fixed URL, so settings are set once. Limits of 20,000 requests and 1 GB per month (`context.md` section 5). Not tested with the app yet. One phone polling every 25 seconds uses about 144 requests per hour.

Decision: each member chooses, and the tunnel host lives in one `.env` value so both work. B is easier for daily work because of the fixed URL; A is the fallback when the ngrok quota runs out.

### D8: Where production images are built

**Status:** Proposed.

`context.md` says images are built in one place, never on each laptop.

- **A. Build on the VM** from a tagged commit. No registry. The VM needs the build tools and internet access to download base images (M-04).
- **B. Build in GitHub Actions** and push to a private registry; the VM pulls by tag. Repeatable and always `linux/amd64`. Needs a registry token on the VM and outbound access to the registry (M-04).

Recommendation: A for December, because it has fewer parts. Move to B if the team wants automatic builds later. The install command (E-123) installs Docker CE and gets the images: option A needs build tools in the command, option B a registry token.

## Gaps and questions

1. **REQ-NF-12 says "all traffic" goes over HTTPS.** In development the desktop browser uses plain HTTP on `localhost` (browsers treat `localhost` as secure, so location still works), and the tunnel client talks plain HTTP to the proxy on the same PC. Inside the compose network, proxy to app is not encrypted either. Suggest the SRS say "all traffic between the client and the server". Confidence 8: based on the tested tunnel setup in `context.md` section 5; the `localhost` rule is from browser behavior, not checked in this project.
2. **REQ-NF-09 and the tunnel.** The tunnel provider ends HTTPS and can read the traffic. That is fine with fake data only, but a test of the store sync with the real key and real orders (REQ-NF-07, M-17) must not go through a tunnel. The SRS does not say this. Confidence 8.
3. **REQ-NF-29 does not say where the demo runs or what data it uses.** Decided (E-126): the classroom demo uses fake data only. Where it runs: see D5 and D6.
4. **REQ-NF-01 depends on a correct clock.** Backend time decides expiry, so the VM clock must be synced. No CTI question asks about time sync. Suggest adding it to M-04.
5. **Real client IP for the audit log (REQ-NF-39).** If CTI puts its own proxy in front of the VM (M-01 answer C), the real IP passes two proxies, and Laravel must trust both. The trusted proxy list depends on M-01. The attempt counters keyed by IP (E-91) depend on the same list.
6. **REQ-NF-06 frequency and recovery target.** Resolved by E-198: a backup every two weeks in a folder on the main disk of the same VM, the last 2 kept, plus the Friday download; losing the whole VM loses the copies on it. The database and the photos volume are copied together so they match. The written disaster recovery plan CTI asks for is still open (E-110).
7. **An external mail provider sends data out of the VM.** If CTI does not authorize the VM on its mail gateway, the fallback provider (E-61) receives student email addresses, which needs approval (M-11). M-11 asks who approves such services. The compromised-password check (E-63) is also an external call, but it sends no student data, only a 5-character hash prefix, so it is not submitted to M-11 (E-98).
8. **The path of the gym dashboard.** Decided (E-124, E-157): the dashboard is `/staff` under the app's own name, a route of the same PWA build as the User app. Closed.
9. **The name of the flag in D6 is not set.** D6 does not name it.

## Traceability

<details markdown="1">
<summary>Show traceability tables</summary>

| Requirement | Where it appears |
|---|---|
| REQ-NF-10 | 2. Containers on one host (one PWA build served at `/` to phone and desktop, including the dashboard routes) |
| REQ-NF-12 | 2. Containers on one host, 3. Development on each member's PC (tunnel), 4. Production and demo (proxy HTTPS), Gaps 1 |
| REQ-NF-20 | 2. Containers on one host (private photos volume, reached only through the app) |
| REQ-NF-21 | 5. Request path: one Check In notes (attempt counters in `cache`, E-91) |
| REQ-NF-29 | 3. Development on each member's PC, 4. Production and demo, 5. Request path: one Check In, D5, D6 |
| REQ-NF-01 | 2. Containers on one host notes, Gaps 4 |
| REQ-NF-03 | 1. System context notes, 5. Request path: one Check In |
| REQ-NF-04 | 2. Containers on one host (photos kept 5 years, no per-term deletion) |
| REQ-NF-06 | 2. Containers on one host and 4. Production and demo (backup box, M-06), Gaps 6 |
| REQ-NF-07 | 3. Development on each member's PC (fake data), Gaps 2 and 3 |
| REQ-NF-09 | 3. Development on each member's PC notes, Gaps 2 |
| REQ-NF-11 | 1. System context, 5. Request path: one Check In |
| REQ-NF-23 | 4. Production and demo notes |
| REQ-NF-24 | 2. Containers on one host notes |
| REQ-NF-26 | 2. Containers on one host notes |
| REQ-NF-39 | 5. Request path: one Check In (client IP header, audit log), Gaps 5 |
| REQ-NF-42 | 5. Request path: one Check In notes |
| REQ-F-03 | 5. Request path: one Check In (middleware and `users.current_session_id`, data-model D3) |
| REQ-F-06, REQ-F-15, REQ-F-75 | 1. System context (mail, M-07) |
| REQ-F-28, REQ-F-29, REQ-F-97 | 1. System context (store sync); 2. Containers on one host (app and scheduler call the store); M-12 row |
| REQ-F-32 (merged into REQ-F-28) | 1. System context (the dashed link is now the store sync, E-127) |
| E-127 (paid memberships from the store's API) | 1. System context; 2. Containers on one host notes; 4. Production and demo notes; M-12 row |
| E-120 (refunds revoked by hand) | 1. System context notes |
| REQ-F-33, REQ-F-82, REQ-F-83 | 5. Request path: one Check In (cause codes, E-74) |
| REQ-F-36, REQ-F-37 | 5. Request path: one Check In |
| REQ-F-38 | 2. Containers on one host notes |
| REQ-F-43 | 2. Containers on one host notes |
| REQ-F-89 (removed, E-114) | 4. Production and demo notes (no recovery code) |
| E-58 ("I am an athlete" link by mail) | 1. System context (mail), M-07 row, D4 |
| E-61 (mail assumed available) | 1. System context, 2. Containers on one host, 4. Production and demo, M-07 row, D4, Gaps 7 |
| E-63, E-98, REQ-NF-51 (passwords in Laravel, compromised-password check) | 1. System context (diagram and notes), Gaps 7 |
| E-65 (gym dashboard on its own routes) | 1. System context, 2. Containers on one host, Gaps 8 |
| E-62 (removed by E-117), data-model D9 (`email_links`) | 1. System context notes |
| Check-in D1, E-74 (two-step Check In, cause codes) | 5. Request path: one Check In |
| Data-model D3, E-91, E-93 (one session per User, no IP in sessions, counters in `cache`) | 5. Request path: one Check In notes, Gaps 5 |
| Check-in D4, check-in D3 (exclusion constraint, expiry task) | 5. Request path: one Check In notes, 2. Containers on one host notes |
| Architecture D2, D3, D4, D6, D7 | D2, D3, D4, D6, D7 |
| E-114 (personal staff accounts) | 1. System context, 2. Containers on one host, 4. Production and demo notes |
| E-198 and E-199 (backups and restore), E-123 (Rocky Linux 10 and install command) | 2. Containers on one host, 4. Production and demo, M-06 row |
| E-124 (own subdomain, dashboard as a path) | 1. System context, 4. Production and demo, Gaps 8 |
| E-125 (every kind of data kept 5 years) | 2. Containers on one host notes, 4. Production and demo notes |

E-56 (PIN state in the browser session) was replaced by E-114. E-57 (photos on release) and E-59 (Staff see the roster) change no diagram in this file.

</details>
