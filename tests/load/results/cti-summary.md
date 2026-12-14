# Load test on the CTI server, 2026-12-13

Server: the CTI VM (4 vCPU Xeon Gold 6242R, 7.7 GB RAM), app at f14457b, 8 static PHP-FPM workers, HTTPS through Caddy.
Client: k6 on a separate machine, over the internet to https://gimnasiopesas.uprm.edu, so the times include the internet round trip.
Before each run: `migrate:fresh --seed` plus `LoadTestSeeder` (100 load users) and a cache clear. The server's database was restored from a backup after the runs.

| Profile | Load | Check In p95 | Target (E-227) | Errors | Checks | Sessions in the database |
|---|---|---|---|---|---|---|
| peak | 50 Check Ins in 5 min | 190.83 ms | < 2 s | 0 of 254 | 202/202 | 50 users, 50 sessions |
| stress | 100 in 5 min | 192.07 ms | < 2 s | 0 of 504 | 402/402 | 100 users, 100 sessions |
| burst | 50 at one instant, 2 requests each | 1.11 s | < 2 s | 0 of 254 | 152/152 | 50 users, 50 sessions |
| race | 20 users x 10 Check Ins at once, plus 10 claims of one number | 1.98 s (all requests) | one session per user, one claim | 9 of 294, the 9 expected 422 answers on the claim | 43/43 | 20 users, 20 sessions; one claim, one account |

Files: `cti-<profile>.txt` is the full k6 output, `cti-<profile>.html` the k6 web dashboard export.
Not measured here: real phones on mobile data (REQ-NF-16).
