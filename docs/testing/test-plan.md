# Test plan for objectives 1 to 3 and 5

Each case of the proposal's testing plan for objectives 1 to 3, the requirement it proves, the seeded data it uses and the tests that pass it (REQ-NF-44). Issue #81.

For each case the proposal promised, this page names the test that proves it.

## How to run it

Load the seeded data into a fresh local database, then run the backend and browser tests:

```powershell
docker compose exec app php artisan migrate:fresh --seed
docker compose exec app php artisan test
cd frontend
npx vitest run
npx playwright test --workers=1
```

The seeder never runs in production. Every seeded password is `password`. The seeded hours are the semester schedule, Puerto Rico time: Monday to Friday 6:00 to 21:00, with athletes-only periods on Monday, Wednesday and Friday 6:00 to 8:00, on Tuesday and Thursday 10:00 to 12:00, and every weekday 19:00 to 21:00. Saturday and Sunday are closed.
The browser path tests change term dates, hours and rate limits, so they run on their own stack and never on the one you work with. Give it a separate project name and port, migrate it as above, then run the full set and the main flows from `frontend/`:

```powershell
$env:APP_PORT = '8096'
docker compose -p natatorio-paths --profile development up -d --build
cd frontend
$env:TEST_PROJECT = 'natatorio-paths'
npx playwright install chromium firefox webkit   # once; Edge must be installed on the computer
npm run test:e2e:paths -- --project=desktop --project=android
npm run test:e2e:paths -- --project=desktop-edge --project=desktop-firefox --project=desktop-webkit --project=iphone
```

The second run picks up only the rows tagged `@main`. [Where each browser path case runs](#where-each-browser-path-case-runs) lists the place of every path.

GitHub Actions also runs the path tests, in the "Browser paths" workflow. Each job is its own runner with its own stack and a fresh database:

- Every pull request runs the rows tagged `@main` on desktop, Android and iPhone.
- Every merge to main, every night at 3:00 and a manual run ("Run workflow" on the Actions tab) run every path on desktop and Android, split across 4 parallel jobs each (a manual run can pick another number), plus the `@main` rows on Edge, Firefox and desktop WebKit.
- A failed row gets one retry. A row that passes only on its retry is listed as flaky in the run summary, with the counts and the time of each job.
- The report, the traces and the videos are saved only for jobs with a failed row.

## Seeded people for each access case

| Case | Seeded account | What it has |
|---|---|---|
| Valid paid membership | the first paid members of the current term, such as the ones on S-01 | an active paid authorization in the current term |
| Expired paid membership | `pago-vencido@example.com` | a paid authorization of a term that ended |
| Valid athlete | the athletes of the current term | an active athlete authorization, a 9-digit student number on the roster |
| Invalid athlete | `atleta-removido@example.com` | removed from the roster, authorization revoked with "removed from roster" |
| Missing authorization | `sin-autorizacion@example.com` | an account with a waiver and no authorization |
| Cancelled order | `orden-cancelada@example.com` | the store order was cancelled and its authorization revoked |
| Unmatched record | any Authorization Number or student number not in the store or the roster | nothing to match, so registration refuses it |

## Results

Result words: pass, fail. The results come from the run in `evidence/summary.md`, which has the date, the commit and the saved reports. Run it again with `npm run evidence` from `frontend/`.

### Objective 1: one correct access decision

Acceptance criterion: every defined authorization case returns the expected decision; valid authorizations are approved and the rest are denied (Proposal, Project Objectives).

| Case | Expected decision | Requirement | Tests | Result |
|---|---|---|---|---|
| Valid paid membership | approved: the account has a current authorization and Check In creates a visit | REQ-NF-40 | `DatabaseSeederTest::the_denied_access_cases_have_no_current_authorization_and_the_valid_ones_do`, `CheckInTest::a_valid_check_in_creates_one_session_with_the_authorization_copied` | pass |
| Expired paid membership | denied: no current authorization | REQ-NF-40 | `DatabaseSeederTest::the_denied_access_cases_have_no_current_authorization_and_the_valid_ones_do`, `CheckInTest::a_revoked_or_ended_authorization_is_no_authorization`, `PaidRegistrationTest::invalid_claimed_and_ended_numbers_have_identical_responses` | pass |
| Valid athlete | approved: on the roster, Check In creates a visit with the sport | REQ-NF-40 | `DatabaseSeederTest::the_denied_access_cases_have_no_current_authorization_and_the_valid_ones_do`, `CheckInTest::an_athlete_session_copies_the_sport`, `PaidRegistrationTest::a_student_number_on_the_roster_and_unclaimed_is_an_athlete` | pass |
| Invalid athlete | denied: removed from the roster, no current authorization | REQ-NF-40 | `DatabaseSeederTest::the_denied_access_cases_have_no_current_authorization_and_the_valid_ones_do`, `PaidRegistrationTest::a_student_number_not_on_the_roster_or_removed_gets_the_contact_number`, `AthleteRegistrationTest::a_removed_roster_record_is_refused_even_when_its_email_has_an_account` | pass |
| Missing authorization | denied: Check In answers "no authorization" | REQ-NF-40 | `DatabaseSeederTest::the_denied_access_cases_have_no_current_authorization_and_the_valid_ones_do`, `CheckInTest::no_authorization` | pass |
| Unmatched record | denied: the number matches no store order or roster record | REQ-NF-40 | `PaidRegistrationTest::invalid_claimed_and_ended_numbers_have_identical_responses`, `PaidRegistrationTest::a_student_number_not_on_the_roster_or_removed_gets_the_contact_number` | pass |
| Cancelled order | denied: its authorization is revoked | REQ-NF-40 | `DatabaseSeederTest::the_denied_access_cases_have_no_current_authorization_and_the_valid_ones_do` | pass |
| A number claimed twice at the same moment | one claim, one account | REQ-NF-42 | `ConcurrentInsertsTest::two_claims_of_the_same_membership_at_the_same_time`, `ConcurrentInsertsTest::two_claims_of_the_same_roster_record_in_the_same_term_at_the_same_time`, `PaidRegistrationConcurrencyTest::two_simultaneous_claims_create_exactly_one_account_and_keep_only_its_photo`, `PaidRegistrationConcurrencyTest::two_simultaneous_athlete_link_claims_create_exactly_one_account_and_keep_only_its_photo`, and through the server: `tests/load/race.js` (10 claims at once, `results/race.txt`) | pass |

### Objective 2: Check In and sessions

The proposal names a 60-minute visit. The team replaced it with check-out at the desk or an automatic close 2 hours after Check In (E-115), so the cases below test the 2-hour rule.

| Case | Expected result | Requirement | Tests | Result |
|---|---|---|---|---|
| Inside the gym boundary | accepted, one visit created | REQ-NF-40 | `CheckInTest::a_valid_check_in_creates_one_session_with_the_authorization_copied` | pass |
| Outside the boundary | refused with its own code | REQ-NF-40 | `CheckInTest::outside_the_boundary`, `CheckInTest::the_boundary_comes_from_the_configuration` | pass |
| Location permission denied | the screen explains it and offers to try again | REQ-NF-43 | `CheckIn.test.tsx`: "shows a denied location permission with retry and help (4433:4364)" and "asks for location again and continues the Check In from the denied screen" | pass |
| Poor location accuracy | refused with its own code | REQ-NF-40 | `CheckInTest::low_accuracy` | pass |
| No location sent | refused, asked for the location | REQ-NF-40 | `CheckInTest::location_required` | pass |
| Accepted Check In | one visit with the authorization copied | REQ-NF-40, REQ-NF-41 | `CheckInTest::a_valid_check_in_creates_one_session_with_the_authorization_copied` | pass |
| Rejected Check In | refused in the decided order: authorization, photo, photo pending, gym closed, athletes only, location | REQ-NF-40 | `CheckInTest::checks_run_in_the_decided_order`, `CheckInTest::photo_required`, `CheckInTest::photo_pending`, `CheckInTest::gym_closed_with_no_hours_now`, `CheckInTest::athletes_only_rejects_paid_and_manual_members_with_the_period` | pass |
| Repeated Check In | the open visit is returned, no second one | REQ-NF-40 | `CheckInTest::an_active_session_is_returned_without_location_or_any_other_check` | pass |
| Check-out at the desk | the visit ends at that moment | REQ-NF-40 | `CheckOutTest::staff_and_administrators_check_out_without_an_audit_entry`, `CheckOutTest::only_active_sessions_can_be_checked_out` | pass |
| Automatic close after 2 hours | the visit ends at 2 hours, also before the scheduled task runs | REQ-NF-40 | `SessionCloseTest::the_scheduled_task_closes_exactly_due_sessions_and_is_idempotent`, `CheckInTest::a_session_past_its_two_hours_is_not_active_even_before_the_cleanup_task`, `CheckOutTest::exactly_two_hours_is_already_ended` | pass |
| Two Check Ins at the same moment | one visit only | REQ-NF-42 | `CheckInConcurrencyTest::a_simultaneous_check_in_returns_the_session_that_won`, `ConcurrentInsertsTest::two_check_ins_of_the_same_user_at_the_same_time`, and through the server: `tests/load/race.js` (20 users, 10 Check Ins each at once, `results/race.txt`) | pass |
| Sign in to visit created | a User signs in and Checks In through the real API | REQ-NF-41 | `SignInToCheckInTest::a_user_signs_in_and_checks_in_with_only_the_session_cookie`, `e2e/user-sign-in.spec.ts`, and the Check In flow in `e2e/flows/check-in.spec.ts` | pass |

### Objective 3: occupancy

| Case | Expected result | Requirement | Tests | Result |
|---|---|---|---|---|
| The count goes up after a Check In | the visit counts while it is open | REQ-NF-40 | `OccupancyTest::counts_only_non_void_ranges_containing_now_with_an_exclusive_end`, `StaffAssistedCheckInTest::staff_enter_a_person_without_a_phone_and_the_log_marks_it` | pass |
| The count goes down after check-out or the 2-hour close | ended visits do not count | REQ-NF-40 | `OccupancyTest::counts_only_non_void_ranges_containing_now_with_an_exclusive_end` | pass |
| The count goes down after a Staff correction | ending early or voiding removes the visit from the count | REQ-NF-40 | `StaffSessionDetailTest::staff_correct_an_active_visit_and_the_log_names_them` | pass |
| The count drops on the next read after a desk action | after a check-out, an early end and a void, the next answer has the new count, even though the last answer is kept for 5 seconds | REQ-NF-40 | `OccupancyTest::the_count_drops_at_once_after_a_check_out_and_after_each_staff_correction` | pass |
| Closures and the term end | the visit stops counting before the scheduled task runs | REQ-NF-40 | `OccupancyTest::a_closure_that_started_drops_out_before_the_scheduler_runs`, `OccupancyTest::a_term_that_ended_drops_out_before_the_scheduler_runs` | pass |
| An empty gym | 0 is a real count | REQ-NF-40 | `OccupancyTest::empty_gym_has_zero_occupancy` | pass |
| User, Staff and Administrator see the same number | the staff route answers exactly what the User route answers, and the S-01 list matches the count | REQ-F-42 | `StaffOccupancyTest::staff_and_administrators_see_the_same_answer_as_users`, `StaffSessionsListTest::the_list_and_occupancy_agree` | pass |
| Concurrent events | two Check Ins at the same moment count once | REQ-NF-42 | `CheckInConcurrencyTest::a_simultaneous_check_in_returns_the_session_that_won` | pass |
| Every screen updates the number | Gimnasio and S-01 poll every 25 seconds while visible, and S-01 updates at once after a check-out | REQ-F-43 | `GymId.test.tsx`: "shows the count, polls after 25 seconds and links the selected tab"; `SessionsList.test.tsx`: "updates the occupancy card at once after a check-out, without waiting for the next poll" | pass |

### Objective 5: statistics

Acceptance criterion: every finalized metric matches its expected value, by time period, higher and lower use, occupancy and summary values, and by authorization type (Proposal, Project Objectives).

Each test seeds its own visits and paper-log entries with the clock frozen, and the expected value is worked out by hand from that data, never with the code that computes it. The statistics come from the Staff screen (`/api/staff/statistics`), the Administrator download (PDF and Excel), the User statistics (`/api/user/statistics`) and the daily totals saved before visits are deleted at 5 years. The two rows marked new were added in this round and passed in a run of their test classes on 2026-12-13; the next `npm run evidence` run includes them.

| Statistic | Controlled dataset | Expected value | Test | Result |
|---|---|---|---|---|
| Visits in the period | Monday 7 December 2026 at noon: 3 visits that day, 1 void, 1 after noon, 1 the Sunday before | 3 | `StatisticsTest::checks_in_the_puerto_rico_week_use_distinct_people_and_session_intervals` | pass |
| Unique people | the same week: one person with 2 visits, another with 1 | 2 | `StatisticsTest::checks_in_the_puerto_rico_week_use_distinct_people_and_session_intervals` | pass |
| Average occupancy | the same week: 3 hours inside over the 12 hours so far | 0.25 | `StatisticsTest::checks_in_the_puerto_rico_week_use_distinct_people_and_session_intervals` | pass |
| Maximum occupancy | the same week: two visits overlap at 10:30 | 2 | `StatisticsTest::checks_in_the_puerto_rico_week_use_distinct_people_and_session_intervals` | pass |
| Visits by day | the same week | Monday 3 visits with a peak of 2, Tuesday 0 | `StatisticsTest::checks_in_the_puerto_rico_week_use_distinct_people_and_session_intervals` | pass |
| Visits by hour | the same week, no weekly hours set | 10:00 has 2, 11:00 has 1 | `StatisticsTest::checks_in_the_puerto_rico_week_use_distinct_people_and_session_intervals` | pass |
| Visits by hour, inside the opening hours | hours 6:00 to 22:00, visits at 6:59, 7:00, 7:59 and 23:10, one void | 6:00 has 1, 7:00 has 2, 21:00 has 0, 23:00 has 1; 18 hours shown | `StatisticsTest::visits_count_in_the_hour_of_their_check_in_within_the_opening_hours` | pass |
| Visits by authorization type | the same week: 2 student visits and 1 athlete visit | student 2, employee 0, athlete 1, unclassified 0 | `StatisticsTest::checks_in_the_puerto_rico_week_use_distinct_people_and_session_intervals` | pass |
| Visits by sport, most first (new) | one day: Atletismo 1, Natación 3 and Voleibol 2 athlete visits, saved in that order | Natación 3, Voleibol 2, Atletismo 1; athletes 6 | `StatisticsTest::sports_are_listed_from_the_most_visits_to_the_fewest` | pass |
| Paper log counts, included and left out | one day: 1 Check In, 1 paper entry for a person with an account, 1 voided paper entry, a count of 5 people without an account from 8:00 | with the paper log: 7 visits, 6 from paper, 8:00 has 5, unclassified 5; without it: 1 visit | `StatisticsTest::paper_log_entries_count_and_can_be_left_out` | pass |
| Two paper counts in the same hour (new) | one day: 1 Check In at 8:15, a count of 5 from 8:00 and a count of 3 from 8:30 | 9 visits, 8 from paper, 8:00 has 9, unclassified 8 | `StatisticsTest::two_paper_counts_in_the_same_hour_add_up` | pass |
| Busiest hour and busiest day | the week of 7 December 2026, gym open Monday to Friday: 3 visits Monday (2 at 7:00), 1 on Wednesday | busiest hour 7 a. m., busiest day Monday 7 December | `StatisticsDownloadTest::the_pdf_file_has_the_totals_and_highlights_of_the_period` | pass |
| Quietest hour and quietest day | the week of 7 December 2026, Tuesday closed: 4 visits Monday, 2 Wednesday, 1 today (Thursday) | quietest day Wednesday 9 December with 2; quietest hour 0 visits, 13 hours tied | `StatisticsTest::the_quietest_hour_and_day_count_only_days_that_ended_with_the_gym_open` | pass |
| No quietest hour or day yet | today only, with 1 visit | none | `StatisticsTest::a_period_with_no_ended_open_day_has_no_quietest_hour_or_day` | pass |
| An empty week | no visits | 0 visits, 0 people, 0 occupancy, 7 days and 24 hours at 0 | `StatisticsTest::an_administrator_gets_zeroes_for_an_empty_week` | pass |
| Day, term, year and custom periods | visits on 2 November and 1 December 2026, term 10 August to 18 December | 1, 2, 2 and 1 visits, each with its own start and end date | `StatisticsTest::extended_periods_use_real_boundaries_and_count_visits` | pass |
| A month, people counted once across weeks | November 2026: one person on 2 and 23 November, visits just before and after the month | 2 visits, 1 person, 30 days | `StatisticsTest::a_past_month_counts_only_its_visits_and_deduplicates_across_weeks` | pass |
| The download has the screen's numbers | the week of 7 December 2026 above | 4 visits; Monday 3 visits with a peak of 2; 7:00 has 2; students 2, employees 1, athletes 1 | `StatisticsDownloadTest::the_excel_file_has_the_numbers_of_the_screen_as_numbers` | pass |
| Totals saved before visits are deleted | 7 December 2026, cleaned up 5 years later: 4 Check Ins (1 void), 2 paper entries for people with an account, a count of 3 and a voided count of 7 | 8 visits, 5 people, peak 2, 9,000 person-seconds, busiest hour 14:00, 5 from paper; without the paper log 3 visits | `DailyVisitTotalsTest::the_cleanup_saves_each_day_before_its_visits_go_with_counts_only` | pass |
| A report older than 5 years | saved totals for one day: 5 visits at 7:00, 3 students, 2 athletes in Natación | 5 visits, no unique people count, peak 3, average 0.1, Natación 2 | `DailyVisitTotalsTest::a_report_older_than_five_years_reads_the_daily_totals` | pass |
| A period across the 5-year line | saved totals of 5 visits for one day, 1 kept visit the next day | 6 visits, 7:00 has 6, no unique people count | `DailyVisitTotalsTest::a_period_across_the_five_year_line_adds_the_totals_to_the_kept_visits` | pass |
| People inside per hour today (User side) | Thursday 10 December 2026 at 9:30, open 6:00 to 22:00, visits from 6:10 on, one paper entry, a count of 4 without names | 6:00 0.5, 7:00 1.2, 8:00 0.3, 9:00 1 | `UserStatisticsTest::today_counts_people_inside_per_hour_from_opening_until_now` | pass |
| Usual week (User side) | four Mondays with visits at 10:00, one void, a count of 5 without names | 4 weeks; Monday 10:00 0.8, 11:00 0.1 | `UserStatisticsTest::the_pattern_averages_people_inside_per_hour_over_the_last_four_weeks` | pass |

## Where each browser path case runs

Issue #152 wrote one browser test for each path of each flow, in `frontend/e2e-paths/`. Issue #186 kept the paths that need a real browser and moved the server and form rules to faster tests (E-191). Each path now runs in one of these places:

- `browser main`: tagged `@main`. Runs on every project of the path suite: desktop Chrome, Edge, Firefox and Safari, and the Android and iPhone profiles, each on the devices the row is for. The rows that open a second phone from the desktop skip Firefox, because Firefox cannot act as a phone.
- `browser full`: runs only on the `desktop` (Chrome) and `android` projects.
- `backend` or `unit`: the browser test became this backend test (PHPUnit) or page test (Vitest).
- `removed, covered by`: a lower test already checked the same rule, so the browser test was removed.

A path with a range, such as GI-32..35, was one browser test per value.

### app-base.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| AB-01 | install help on Android opens the Android tab with the Chrome steps and no install button | browser main |
| AB-02 | install help on iPhone opens the iPhone tab with the Safari steps and no install button | browser main |
| AB-03 | the tabs swap the panel and keep the chosen tab | removed, covered by unit `InstallHelp.test.tsx`: "tabs switch by click and by arrow keys" |
| AB-04 | the arrow keys, Home and End move the selection and the focus | removed, covered by unit `InstallHelp.test.tsx`: "tabs switch by click and by arrow keys" |
| AB-05 | an iPad that sends a Mac user agent opens the Android tab and can still read the Safari steps | browser main |
| AB-06 | from Mi cuenta the install help keeps the bottom navigation, has no exit link and returns to Mi cuenta | removed, covered by unit `InstallHelp.test.tsx`: "from Mi cuenta the iPhone steps have the top bar, the navigation and no link at the bottom (4453:2499)" |
| AB-07 | right after registration the install help has the large title, the green header and an exit to Check In per tab | removed, covered by unit `InstallHelp.test.tsx`: "right after registration the green header and the Continuar link stay (4078:792)" |
| AB-08 | leaving the install help with no session sends the person to sign in | browser full |
| AB-09 | a prompt from the browser shows the install button on the Android tab only and the app takes the event | browser full |
| AB-10 | an accepted prompt shows the installed state | removed, covered by unit `InstallHelp.test.tsx`: "an accepted prompt or appinstalled shows the installed state (4078:919)" |
| AB-11 | a dismissed prompt removes the button and keeps the Chrome steps | browser full |
| AB-12 | a prompt the browser refuses leaves no error, no button and the Chrome steps | browser full |
| AB-13 | the appinstalled event switches the page to the installed state without a reload | removed, covered by unit `InstallHelp.test.tsx`: "an accepted prompt or appinstalled shows the installed state (4078:919)" |
| AB-14 | opened as the installed app from Mi cuenta, the install help says all set with the way back | removed, covered by unit `InstallHelp.test.tsx`: "opened as the installed app from Mi cuenta it shows only the top bar, no green header (4453:2666)" |
| AB-15 | installed on iPhone right after registration, Continuar leads to Check In | browser main |
| AB-16 | the account language English shows the install help and the installed state in English | removed, covered by unit `InstallHelp.test.tsx`: "English texts come from the account language" |
| AB-17 | the device language English before sign in translates the install help after registration | browser full |
| AB-18 | the manifest, the icons and the worker are linked and served | browser main |
| AB-19 | launched as the installed app and signed in, Mi cuenta shows the profile and the install row that leads to all set | browser full |
| AB-20 | launched as the installed app with the session ended, Mi cuenta sends to sign in with no error | browser full |
| AB-21 | a path outside the User routes opens Página no encontrada | browser full |
| AB-22 | the worker takes control, caches the app once and never the API | browser full |
| AB-23 | Welcome opens offline in its collapsed state | browser main |
| AB-24 | Welcome offline disables both actions and enables them back online | browser full |
| AB-25 | the install help opens offline and its tabs work | browser full |
| AB-26 | sign in offline keeps what was typed and works again online | browser full |
| AB-27 | Mi cuenta opened cold offline says nothing is saved and loads by itself on reconnect | browser full |
| AB-28 | Mi cuenta going offline after loading keeps the data, blocks the settings actions and recovers | browser full |
| AB-29 | the privacy notice saved before opens offline with its offline caption | browser full |
| AB-30 | the privacy notice offline with nothing saved shows the draft frame | browser full |
| AB-31 | Gimnasio and Check In offline say there is no connection | browser full |
| AB-32 | the same shell opens the dashboard sign in offline and blocks the button | browser main |
| AB-33 | a real iPhone install keeps the Safari session | browser full |
| AB-34 | a real Android install opens offline from the home screen | browser full |
| AB-35 | a new build replaces the shell and removes the old cache | browser full |

### athlete-registration.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| AR-01 | an athlete on the roster registers from Welcome through the emailed link and reaches Check In | browser main |
| AR-02 | a student number on the roster shows Revisa tu correo with the masked email and the resend countdown | removed, covered by unit `AthleteRegistration.test.tsx`: "shows N03-09 with the masked email and a 5 minute resend countdown, and Corregir número goes back to the field" |
| AR-03 | the email goes to the roster address with the subject, button, expiry text and a 64 character token | removed, covered by backend `AthleteRegistrationTest::the_email_is_in_the_language_of_the_registration_screen_and_opens_the_link_page` |
| AR-04 | a number not on the roster asks the person to check it and sends no email | browser main |
| AR-05 | a number removed from the roster gets the same answer as one not on it | removed, covered by backend `PaidRegistrationTest::a_student_number_not_on_the_roster_or_removed_gets_the_contact_number` |
| AR-06 | a number already claimed points to sign in and sends no email | removed, covered by backend `AthleteRegistrationTest::a_returning_athlete_with_a_claimed_record_gets_the_sign_in_prompt_without_a_new_link_or_claim` |
| AR-07 | 8 and 10 digits are looked up as authorization numbers and 9 digits as a student number | backend `PaidRegistrationTest::eight_digits_are_looked_up_as_an_authorization_number` |
| AR-08 | a letter or dashes make an authorization number, spaces are trimmed, all zeros is not on the roster | backend `PaidRegistrationTest::a_letter_or_dashes_make_an_authorization_number_and_all_zeros_is_not_on_the_roster` |
| AR-09 | hostile input after a valid number is data: no script, no error, no email | removed, covered by backend `PaidRegistrationTest::a_nine_digit_prefix_with_sql_or_script_after_it_is_data_not_an_athlete_match` |
| AR-10 | a roster email that already has an account asks to sign in and sends no email | removed, covered by backend `AthleteRegistrationTest::a_roster_email_that_already_has_an_account_signs_in_instead_and_gets_no_link` |
| AR-11 | Corregir número goes back to the field with the number kept and a paid number then works | removed, covered by unit `AthleteRegistration.test.tsx`: "shows N03-09 with the masked email and a 5 minute resend countdown, and Corregir número goes back to the field" |
| AR-12 | a second lookup is blocked before 300 s with the time to try again and sends another email after | removed, covered by backend `AthleteRegistrationTest::one_link_every_5_minutes_and_5_a_day_per_student_number` |
| AR-13 | the resend button waits for the countdown, sends a second email and the first link is replaced | removed, covered by unit `AthleteRegistration.test.tsx`: "enables the resend after the countdown and sends the same number again"; backend `AthleteRegistrationTest::each_link_state_has_its_own_code` |
| AR-14 | five links a day are sent, the sixth waits until 24 h after the first, and another record is not affected | removed, covered by backend `AthleteRegistrationTest::one_link_every_5_minutes_and_5_a_day_per_student_number`; backend `AthleteRegistrationTest::the_limit_is_per_student_number` |
| AR-15 | tapping Continuar twice sends one lookup and one email | browser full |
| AR-16 | offline the number step shows the banner and keeps the number, and it works again online | browser full |
| AR-17 | when the email cannot be sent the person sees the server error and a retry sends at once | removed, covered by backend `AthleteRegistrationTest::a_link_that_could_not_be_sent_is_removed_and_does_not_use_up_the_limits` |
| AR-18 | with English chosen on Welcome the screen and the email are in English | removed, covered by backend `AthleteRegistrationTest::the_email_is_in_the_language_of_the_registration_screen_and_opens_the_link_page` |
| AR-19 | the emailed link shows Verificando tu enlace, then the privacy notice and the password step with the roster name | browser full |
| AR-20 | a link requested on the desktop opens on a phone that never saw the number step | browser full |
| AR-21 | a link page with no token or an empty token says the link is not valid | removed, covered by backend `AthleteRegistrationTest::link_inputs_handle_sql_and_script_as_data_and_reject_bad_shapes` |
| AR-22 | a token of 255 characters and one of 256 both show the link is not valid | backend `AthleteRegistrationTest::a_token_of_255_characters_is_a_link_that_is_not_valid` |
| AR-23 | garbled and hostile tokens all show the link is not valid without errors or scripts | removed, covered by backend `AthleteRegistrationTest::link_inputs_handle_sql_and_script_as_data_and_reject_bad_shapes` |
| AR-25 | a link one minute from expiring still works and one expired a second ago says Tu enlace venció | backend `AthleteRegistrationTest::a_link_works_one_minute_before_it_expires_and_not_one_second_after` |
| AR-26 | a link that was already used says Este enlace ya se usó with sign in and back | removed, covered by backend `AthleteRegistrationTest::each_link_state_has_its_own_code` |
| AR-27 | an older link says to use the newest one and the newer link still works | removed, covered by backend `AthleteRegistrationTest::each_link_state_has_its_own_code` |
| AR-28 | a record claimed after the link was sent says it could not be linked and shows the gym number | removed, covered by backend `AthleteRegistrationTest::a_record_claimed_since_the_link_was_sent_is_refused_with_the_contact_number` |
| AR-29 | a record removed after the link was sent makes the link not valid | removed, covered by backend `AthleteRegistrationTest::each_link_state_has_its_own_code` |
| AR-30 | the API answers the link states in order: invalid, used, claimed, replaced, expired | removed, covered by backend `AthleteRegistrationTest::each_link_state_has_its_own_code` |
| AR-31 | offline the link page asks to connect, keeps Reintentar off, and checks again online | browser full |
| AR-32 | a server error on the link check shows No pudimos verificar tu enlace and Reintentar checks again | browser full |
| AR-33 | a signed-in member or staff cannot use the link page and the link stays unused | removed, covered by backend `AthleteRegistrationTest::staff_and_signed_in_users_cannot_use_the_link_page` |
| AR-34 | reloading the password step asks for the link again and Back from it leaves the link page without Verificando | browser full |
| AR-35 | passwords of 9 and 10 characters, a mismatch and 255 characters follow the rules | backend `AthleteRegistrationTest::the_final_step_checks_the_password_length_at_its_edges` |
| AR-36 | photo rows: a taken or uploaded photo shows a preview and a photo error does not use up the link | browser full |
| AR-37 | with the camera denied or missing only Subir foto is offered | browser full |
| AR-38 | Crear cuenta names each missing field, the full waiver opens and phone formats follow the rules | removed, covered by backend `AthleteRegistrationTest::the_final_step_checks_the_waiver_and_the_emergency_contact`; unit `RegistrationSteps.test.tsx`: "shows the three Figma errors and focuses the checkbox when Crear cuenta is pressed with nothing filled" and "collects photo, waiver and contact, creates the account once, then opens install help that leads to Check In" |
| AR-39 | a save error returns to the photo with the data kept and the second try creates the account | browser full |
| AR-40 | a connection that drops during the save shows the save error and the link is not used until the retry works | browser full |
| AR-41 | a link that expires while the form is open returns to Tu enlace venció and creates nothing | removed, covered by backend `AthleteRegistrationTest::the_final_step_checks_the_link_again_and_an_expired_link_creates_nothing` |
| AR-42 | a link replaced or a record claimed while the form is open shows its screen and creates nothing | removed, covered by backend `AthleteRegistrationTest::a_record_claimed_since_the_link_was_sent_is_refused_with_the_contact_number` |
| AR-43 | an account created for the roster email meanwhile sends the person to the existing account screen | removed, covered by backend `AthleteRegistrationTest::an_account_made_for_the_roster_email_meanwhile_gets_the_sign_in_answer` |
| AR-44 | with no current term the save fails with No pudimos crear tu cuenta and creates no user | removed, covered by backend `AthleteRegistrationTest::the_final_step_needs_the_privacy_notice_and_a_current_term` |
| AR-45 | a lost privacy acceptance returns to the privacy notice and creates nothing | removed, covered by backend `AthleteRegistrationTest::the_final_step_needs_the_privacy_notice_and_a_current_term` |
| AR-46 | two tabs sending the same link together create one account and the other shows the link was used | removed, covered by backend `PaidRegistrationConcurrencyTest::two_simultaneous_athlete_link_claims_create_exactly_one_account_and_keep_only_its_photo` |
| AR-47 | the final step allows 10 calls a minute and the 11th gets a wait time; validate allows 30 | removed, covered by backend `AthleteRegistrationTest::the_final_step_allows_10_calls_a_minute_from_one_ip_and_the_11th_gets_429` |
| AR-48 | sending the final step again after success is refused and no second account is made | removed, covered by backend `AthleteRegistrationTest::each_link_state_has_its_own_code` |
| AR-49 | the install help lists the steps for the phone and Continuar or Ahora no reaches Check In | removed, covered by unit `RegistrationSteps.test.tsx`: "collects photo, waiver and contact, creates the account once, then opens install help that leads to Check In" |
| AR-50 | signing in on a second device sends the first one to the sign in screen | removed, covered by backend `UserSignInTest::a_second_device_ends_the_first_and_leaves_only_one_current_session` |
| AR-24 | the 11th failed lookup is rate limited with the time to try again | removed, covered by backend `PaidRegistrationTest::student_number_failures_count_against_the_ip_limit_and_a_hit_returns_its_attempt` |

### check-in.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| CI-01 | paid student inside the gym gets the Gym ID | browser main |
| CI-02 | athlete gets the Gym ID with the sport and no student line | browser main |
| CI-03 | paid employee gets the Gym ID tagged Miembro with no group line | removed, covered by unit `CheckIn.test.tsx`: "shows no group line for employees, which no frame draws"; backend `CheckInTest::member_group_comes_from_the_order_or_the_manual_grant` |
| CI-04 | manual employee with a photo gets the Gym ID tagged Miembro | removed, covered by backend `CheckInTest::member_group_comes_from_the_order_or_the_manual_grant` |
| CI-05 | accuracy exactly 50 m is accepted | backend `CheckInTest::the_accuracy_limit_and_the_radius_are_checked_at_their_edges` |
| CI-06 | accuracy 50.01 m is refused as too coarse | backend `CheckInTest::the_accuracy_limit_and_the_radius_are_checked_at_their_edges` |
| CI-07 | accuracy exactly 0 m is accepted | backend `CheckInTest::the_accuracy_limit_and_the_radius_are_checked_at_their_edges` |
| CI-08 | accuracy 500 m is refused as too coarse | removed, covered by backend `CheckInTest::low_accuracy` |
| CI-09 | 49.93 m north of the center is inside the radius | backend `CheckInTest::the_accuracy_limit_and_the_radius_are_checked_at_their_edges` |
| CI-10 | 50.04 m north of the center is outside the radius | backend `CheckInTest::the_accuracy_limit_and_the_radius_are_checked_at_their_edges` |
| CI-11 | 49.96 m east of the center is inside the radius | backend `CheckInTest::the_accuracy_limit_and_the_radius_are_checked_at_their_edges` |
| CI-12 | 50.07 m east of the center is outside the radius | backend `CheckInTest::the_accuracy_limit_and_the_radius_are_checked_at_their_edges` |
| CI-13 | one kilometer away is refused as outside | removed, covered by backend `CheckInTest::outside_the_boundary` |
| CI-14 | outside, then inside: Intentar de nuevo opens the Gym ID with one visit | removed, covered by unit `CheckIn.test.tsx`: "retries the location causes with a new location" |
| CI-15 | poor accuracy is reported before the distance | removed, covered by backend `CheckInTest::checks_run_in_the_decided_order` |
| CI-16 | denied location shows the permission screen and sends nothing | browser main |
| CI-17 | the real browser permission denial shows the same screen | browser full |
| CI-18 | the location help dialog opens, closes and returns focus | removed, covered by unit `CheckIn.test.tsx`: "opens the location help as a modal dialog, traps Tab, closes with Escape and returns focus (4459:4335)" |
| CI-19 | denied, then granted: Reintentar asks the API and registers | removed, covered by unit `CheckIn.test.tsx`: "asks for location again and continues the Check In from the denied screen" |
| CI-20 | an unanswered permission prompt keeps the locating state | browser full |
| CI-21 | position unavailable (code 2) shows the unavailable screen | browser full |
| CI-22 | position timeout (code 3) shows the unavailable screen | browser full |
| CI-23 | a browser with no geolocation shows the unavailable screen | browser full |
| CI-24 | unavailable, then inside: Intentar de nuevo opens the Gym ID | browser full |
| CI-25 | releasing at 900 ms cancels: no request, no refusal | browser full |
| CI-26 | holding 1100 ms sends one request and opens the Gym ID | browser main |
| CI-27 | moving focus away before one second cancels the hold | browser full |
| CI-28 | holding Enter with auto-repeat sends one request | browser full |
| CI-29 | a click with no pointer press (screen reader) registers at once | removed, covered by unit `CheckIn.test.tsx`: "registers on a click from assistive technology but not on a quick tap" |
| CI-30 | a touch long press registers and opens no context menu | browser full |
| CI-31 | pressing again while registering sends exactly one request | browser full |
| CI-32 | a paid member whose term ended is refused | browser main |
| CI-33 | an account with no authorization row is refused | removed, covered by backend `CheckInTest::no_authorization` |
| CI-34 | a revoked paid authorization is refused | removed, covered by backend `CheckInTest::a_revoked_or_ended_authorization_is_no_authorization` |
| CI-35 | a removed athlete gets the athlete refusal with a text-only action | browser full |
| CI-36 | Revisar mi acceso opens the renewal screen without an active authorization (#24) | removed, covered by unit `CheckIn.test.tsx`: "hides the authorization mark and links to the renewal screen when access is not current (4106:1284, #24)" |
| CI-37 | the last day of the term still allows Check In | backend `CheckInTest::the_last_day_of_the_term_still_allows_check_in` |
| CI-38 | the day after the term ended refuses Check In | backend `CheckInTest::the_day_after_the_term_ended_has_no_authorization` |
| CI-39 | an authorization only in a future term is refused | backend `CheckInTest::an_authorization_only_in_a_future_term_is_no_authorization` |
| CI-40 | a missing term photo asks for a new photo | removed, covered by backend `CheckInTest::photo_required` |
| CI-41 | a pending photo asks for a new photo | removed, covered by backend `CheckInTest::photo_pending` |
| CI-42 | after the pending photo is cleared, a reload and a new hold open the Gym ID | browser full |
| CI-43 | the authorization is checked before the location | removed, covered by backend `CheckInTest::checks_run_in_the_decided_order` |
| CI-44 | the photo is checked before the location | removed, covered by backend `CheckInTest::checks_run_in_the_decided_order` |
| CI-45 | a closure is checked before the location | removed, covered by backend `CheckInTest::checks_run_in_the_decided_order` |
| CI-46 | a closure shows the neutral closed screen | removed, covered by backend `CheckInTest::a_closure_wins_over_regular_hours` |
| CI-47 | two minutes before closing time the gym is open | backend `CheckInTest::the_gym_is_open_until_the_closing_time_and_closed_after_it` |
| CI-48 | two minutes after closing time the gym is closed | backend `CheckInTest::the_gym_is_open_until_the_closing_time_and_closed_after_it` |
| CI-49 | a member during an athletes-only period sees the exclusive view | removed, covered by backend `CheckInTest::athletes_only_rejects_paid_and_manual_members_with_the_period`; unit `CheckIn.test.tsx`: "shows the exclusive period when the server refuses a member with athletes_only" |
| CI-50 | an athlete during an athletes-only period gets the Gym ID | removed, covered by backend `CheckInTest::an_athletes_only_period_outside_regular_hours_opens_the_gym_for_athletes` |
| CI-51 | a manual member during an athletes-only period sees the exclusive view | removed, covered by backend `CheckInTest::athletes_only_rejects_paid_and_manual_members_with_the_period` |
| CI-52 | the exclusive view returns to the hold button when the period ends | browser full |
| CI-53 | an athletes-only period starting in 59 minutes shows the notice | backend `CheckInTest::the_athletes_only_notice_starts_exactly_at_the_notice_minutes` |
| CI-54 | an athletes-only period starting in 61 minutes shows no notice | backend `CheckInTest::the_athletes_only_notice_starts_exactly_at_the_notice_minutes` |
| CI-55 | a closure wins over an athletes-only period | backend `CheckInTest::a_closure_wins_over_an_athletes_only_period` |
| CI-56 | an athletes-only period outside regular hours opens the gym for athletes only | removed, covered by backend `CheckInTest::an_athletes_only_period_outside_regular_hours_opens_the_gym_for_athletes` |
| CI-57 | a repeated Check In through the API returns the same visit | removed, covered by backend `CheckInTest::an_active_session_is_returned_without_location_or_any_other_check` |
| CI-58 | reloading at the Gym ID keeps the entry time | browser full |
| CI-59 | with an open visit the API ignores bad location numbers | removed, covered by backend `CheckInTest::an_active_session_is_returned_even_with_bad_location_numbers` |
| CI-60 | a second phone on the same account shows the same Gym ID | browser full |
| CI-61 | the first phone returns to sign-in after a second sign-in | removed, covered by backend `UserSignInTest::a_second_device_ends_the_first_and_leaves_only_one_current_session` |
| CI-62 | Back after Check In shows Mi cuenta and Forward shows the same Gym ID | browser full |
| CI-63 | two simultaneous requests create one visit | removed, covered by backend `CheckInConcurrencyTest::a_simultaneous_check_in_returns_the_session_that_won` |
| CI-64 | re-entry after a desk check-out is a new visit | removed, covered by backend `CheckInTest::a_checked_out_session_allows_a_new_check_in` |
| CI-65 | offline when pressing shows the connection screen and sends nothing | browser full |
| CI-66 | offline at page load shows the connection screen | removed, covered by unit `CheckIn.test.tsx`: "mounts offline, shows Necesitas conexión and loads when reconnected" |
| CI-67 | back online, the app recovers and a new hold opens the Gym ID after asking the API first | browser full |
| CI-68 | an aborted request shows the connection screen | browser full |
| CI-69 | a lost response is recovered by the retry without a second visit | browser full |
| CI-70 | a server error shows the send error screen | browser full |
| CI-71 | an HTML proxy page (502) is treated as offline | browser full |
| CI-72 | ten requests in a minute are all answered, none throttled | removed, covered by backend `CheckInTest::check_in_is_throttled_per_user` |
| CI-73 | the eleventh request in a minute shows the wait screen | removed, covered by backend `CheckInTest::check_in_is_throttled_per_user`; unit `CheckIn.test.tsx`: "reuses the sign-in wait texts after too many tries" |
| CI-74 | a Check In from a replaced session goes to sign-in | removed, covered by unit `CheckIn.test.tsx`: "returns to sign-in when the session is rejected" |
| CI-75 | signed out, Check In redirects to sign-in and sign-in lands on Mi cuenta | browser full |
| CI-76 | a staff session is refused on the user Check In endpoint | removed, covered by backend `CheckInTest::a_staff_session_is_refused_on_get_and_post` |
| CI-77 | out-of-range numbers are a validation error and create no visit | removed, covered by backend `CheckInTest::out_of_range_numbers_are_a_validation_error` |
| CI-78 | missing location numbers answer location_required | removed, covered by backend `CheckInTest::location_required` |
| CI-79 | an English account sees the English Check In texts | browser full |
| CI-80 | the tab bar opens each screen, marks the current tab and focuses the h1 | browser full |
| CI-81 | coordinates are never stored or logged | removed, covered by backend `CheckInTest::the_location_is_never_stored` |
| CI-82 | a desk check-out ends the visit on the phone | removed, covered by browser path EV-01; backend `CheckOutTest::staff_and_administrators_check_out_without_an_audit_entry` |
| CI-83 | an Administrator check-out also ends the visit | removed, covered by backend `CheckOutTest::staff_and_administrators_check_out_without_an_audit_entry` |

### cross-device-roster.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| TR-X01 | (${kind}) withdrawing a signed-in athlete on A-05 ends the access on the phone at its next refresh, and Check In is refused | browser main |
| TR-X02 | (${kind}) reinstating a withdrawn athlete on A-05 gives the phone its access back and Check In works | browser full |
| TR-X03 | (android) an athlete withdrawn during a visit keeps the open visit and the occupancy until it ends, leaves S-05, and then Check In is refused | browser full |
| TR-X04 | (iphone) a record withdrawn on A-05 is not on the roster for the phone lookup, and it is found again once reinstated | browser full |
| TR-X05 | (android) an athlete added on A-05 is found by the phone lookup, which refused the number before | browser full |
| TR-X06 | (android) a registration link sent before the record is withdrawn stops working on the phone | removed, covered by backend `AthleteRegistrationTest::a_link_sent_before_the_record_is_withdrawn_stops_working` |
| TR-X07 | (android) changing the institutional email of a record on A-05 cancels the unused registration link sent to the old email | removed, covered by backend `AthleteRegistrationTest::a_new_institutional_email_stops_the_unused_link_sent_to_the_old_one` and `RosterRecordsTest::a_new_email_cancels_the_open_links_sent_to_the_old_one` |
| TR-X08 | (${kind}) ending the current term on A-04 stops a member's access on the phone, and moving the end back gives it again | browser full |
| TR-X09 | (android) a term added on A-04 to cover today after a gap becomes the active term on A-08, and only a member with an authorization in it can Check In | browser full |
| TR-X10 | Staff on S-05 see an athlete the Administrator withdraws leave the list, and see the entry of an athlete who checks in on the phone | browser full |
| TR-X11 | (android) the term and roster changes of an Administrator are the ones the phone reads: a withdrawal done by the database stand-in and by A-05 leave the same state | browser full |

### cross-device-sessions.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| SS-X-01 | a Check In on the phone appears in S-01 at the next poll, and the count goes up on the desk and on the phone | browser main |
| SS-X-02 | the same number on the phone (Gimnasio) and on the desk (S-01) with the same level and bar | browser full |
| SS-X-03 | a check-out from the S-01 list ends the visit on the phone and drops both counts | browser full |
| SS-X-04 | a check-out from S-02 ends the visit on the phone | browser full |
| SS-X-05 | "Terminar antes" on S-02 reaches the phone as the same ended view (Staff ending early means a check-out for the person) | browser full |
| SS-X-06 | "Anular" on S-02 takes the visit off the phone: no ended view for a voided visit, the ready screen returns, the count drops | browser full |
| SS-X-07 | an assisted Check In on S-03 shows the open visit on the phone of that member, with the entry time of S-01 | browser full |
| SS-X-08 | an assisted Check In of an athlete shows the athlete Gym ID on the phone | browser full |
| SS-X-09 | a photo marked pending at the desk (S-03) blocks the person own Check In on the phone, with the pending-photo message | browser full |
| SS-X-10 | after the phone Check In, S-03 finds the person already inside and offers the visit instead of a second entry | browser full |
| SS-X-11 | after an assisted Check In the phone own Check In opens the same visit and makes no second one | browser full |
| SS-X-12 | two desks do the assisted Check In of the same person at once: one visit, the other desk is told the person is already inside | removed, covered by backend `StaffAssistedCheckInTest::a_second_visit_is_refused_and_names_the_open_one`; backend `ConcurrentInsertsTest::two_check_ins_of_the_same_user_at_the_same_time` |
| SS-X-13 | state transition: after the desk check-out the phone can check in again and the new visit is a new S-01 row | browser full |

### end-of-visit.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| EV-01 | a desk check-out ends the visit on the phone after a reload | browser main |
| EV-02 | the open card turns into the ended view on its own, with no tap | browser full |
| EV-03 | a tab that becomes visible shows the ended view at once | browser full |
| EV-04 | a check-out during an offline phone shows the ended view after reconnecting, never an active card | browser full |
| EV-05 | on Gimnasio the count falls after a check-out and the Check-in tab shows the ended view | browser full |
| EV-06 | a visit that ends while the person is on Mi cuenta shows as ended from the Check-in tab | browser full |
| EV-07 | a phone that was closed and reopened shows the ended view | browser full |
| EV-08 | an athlete sees the ended view with the Atleta tag and the sport | removed, covered by unit `CheckIn.test.tsx`: "shows the athlete initial state (4104:173)" |
| EV-09 | an employee sees the ended view tagged Miembro with no group line | removed, covered by unit `CheckIn.test.tsx`: "shows no group line for employees, which no frame draws" |
| EV-10 | Continuar returns to the ready screen with the hold button | browser main |
| EV-11 | after Continuar a reload still shows the ready screen | browser full |
| EV-12 | another browser of the same person still shows the ended view | browser full |
| EV-13 | with storage blocked Continuar works but the ended view returns after a reload | browser full |
| EV-14 | offline, Continuar is disabled and the offline banner shows | browser full |
| EV-15 | Continuar after a Check In on another phone sends the first phone to sign in | browser full |
| EV-16 | after Continuar a new hold starts a second visit and the count rises again | browser full |
| EV-17 | a visit checked out in the same second shows a duration of at most two seconds | browser full |
| EV-18 | a desk check-out just inside the two hours succeeds and the phone shows the desk reason | backend `CheckOutTest::a_check_out_just_inside_the_two_hours_succeeds` |
| EV-19 | a desk check-out at exactly two hours is refused and the phone shows the automatic close | removed, covered by backend `CheckOutTest::exactly_two_hours_is_already_ended` |
| EV-20 | a second check-out is refused and keeps the first end time and the first desk account | removed, covered by backend `CheckOutTest::a_second_check_out_cannot_change_the_first_staff_or_end_time` |
| EV-21 | Staff and Administrator can both check out and neither writes an audit entry | removed, covered by backend `CheckOutTest::staff_and_administrators_check_out_without_an_audit_entry` |
| EV-22 | a guest and a member cookie are refused as unauthenticated | removed, covered by backend `CheckOutTest::guests_and_user_accounts_cannot_check_out` |
| EV-23 | a deactivated Staff account can no longer check out | removed, covered by backend `StaffSessionTimeoutTest::an_account_deactivated_while_signed_in_is_cut_off_at_once` |
| EV-24 | invalid ids are refused before any visit changes | removed, covered by backend `CheckOutTest::session_ids_are_rejected_before_a_database_lookup` |
| EV-25 | two simultaneous check-outs give one success and one refusal with one end time | removed, covered by backend `CheckOutConcurrencyTest::two_real_check_out_requests_have_one_winner` |
| EV-26 | a visit past two hours is shown as automatically closed before the scheduler runs | removed, covered by backend `CheckInTest::a_session_past_its_two_hours_is_not_active_even_before_the_cleanup_task` |
| EV-27 | the scheduler after the close changes nothing on the phone and leaves ended_at empty | removed, covered by backend `SessionCloseTest::the_scheduled_task_closes_exactly_due_sessions_and_is_idempotent` |
| EV-28 | a card open at 1:59:40 becomes the ended view within one poll after the two hours | browser full |
| EV-29 | five seconds before the two hours the card is still active | backend `CheckInTest::a_visit_five_seconds_before_the_two_hours_is_still_active` |
| EV-30 | a Check In right after the two-hour close starts a new visit with no conflict | removed, covered by backend `CheckInTest::a_session_past_its_two_hours_is_not_active_even_before_the_cleanup_task` |
| EV-32 | a closure scheduled for later leaves the visit active | removed, covered by backend `SessionCloseTest::a_closure_scheduled_for_later_leaves_a_current_visit_active` |
| EV-33 | a closure that was over before the visit began leaves it active | removed, covered by backend `SessionCloseTest::a_closure_that_was_already_over_when_published_does_not_end_a_visit` |
| EV-35 | a visit that began on the last evening of a past term is shown as closed at midnight | removed, covered by backend `SessionCloseTest::term_end_is_effective_for_reads_before_the_task_runs` |
| EV-36 | an athlete whose visit ended with the term sees the athlete view and can still Check In | browser full |
| EV-37 | a visit staff ended early shows the desk reason | removed, covered by backend `SessionCloseTest::the_user_gets_the_latest_end_reason_and_times` |
| EV-38 | a voided visit is not shown as ended | removed, covered by backend `CheckInTest::a_history_with_only_void_visits_has_no_last_session` |
| EV-39 | an athletes-only period that starts during the visit does not cut it | removed, covered by backend `CheckInTest::an_athletes_only_period_never_ends_an_active_session` |
| EV-40 | signing out and in again keeps the visit open and the desk can still end it | browser full |
| EV-41 | with a second phone, the desk check-out ends the visit on the new phone and signs the old one out | browser full |
| EV-42 | a desk check-out of one person does not touch another person inside | removed, covered by backend `CheckOutTest::body_fields_cannot_set_the_staff_time_reason_or_session` |
| EV-43 | the count on Gimnasio falls by one after a desk check-out | removed, covered by backend `OccupancyTest::counts_only_non_void_ranges_containing_now_with_an_exclusive_end` |
| EV-44 | a failed refresh on Continuar keeps the ended view and shows the offline state | browser full |
| EV-46 | the tab bar leads away and back and the ended view returns until Continuar | browser full |
| EV-47 | every visit that already ended refuses a second check-out and stays as it was | removed, covered by backend `CheckOutTest::only_active_sessions_can_be_checked_out` |
| EV-31 | a closure that starts during the visit ends it at the closure time | removed, covered by backend `SessionCloseTest::a_closure_that_starts_during_a_visit_closes_it_at_the_closure_start` |
| EV-34 | during the closure Check In says the gym is closed, and after it the Gym ID opens | removed, covered by backend `CheckInTest::a_check_in_after_a_closure_ended_the_visit_before_the_task_ran_is_created`; backend `CheckInTest::a_closure_wins_over_regular_hours` |
| EV-45 | an English account sees the three end reasons in English | browser full |

### gym-id-occupancy.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| GI-01 | a student member sees the full Gym ID after Check In | browser main |
| GI-02 | an athlete sees the Atleta tag and the sport, not Estudiante | removed, covered by browser path CI-02 |
| GI-03 | an employee sees Miembro and no group line | removed, covered by unit `CheckIn.test.tsx`: "shows no group line for employees, which no frame draws"; backend `CheckInTest::member_group_comes_from_the_order_or_the_manual_grant` |
| GI-04 | an account with no waiver name shows the email as the name and no authorization mark | browser full |
| GI-05 | the member photo is shown from /api/user/photo | browser full |
| GI-06 | a photo that fails to load is replaced by the person icon | browser full |
| GI-07 | the duration starts near zero and advances once per second | browser full |
| GI-08 | a wrong device clock does not change the duration | removed, covered by unit `GymId.test.tsx`: "uses the server clock despite a wrong device clock, ticks once a second and freezes offline" |
| GI-09 | a reload keeps the entry time and the duration keeps counting | browser full |
| GI-10 | the card polls /api/user/check-in every 25 seconds and stays the same | browser full |
| GI-11 | a hidden tab sends no poll and refreshes once when it is shown again | removed, covered by unit `GymId.test.tsx`: "skips hidden polls and focus, refreshes once when visible, and removes listeners on unmount" |
| GI-12 | offline, the Gym ID is marked not valid now | removed, covered by unit `GymId.test.tsx`: "uses the server clock despite a wrong device clock, ticks once a second and freezes offline" |
| GI-13 | back online, the Gym ID is valid again and the duration resumes | removed, covered by unit `GymId.test.tsx`: "recovers from offline only after revalidating the session" |
| GI-14 | opened offline, the app shows the connection screen and never a stored Gym ID | browser full |
| GI-15 | a failed poll with the browser online marks the Gym ID stale | browser full |
| GI-16 | a 500 on the poll marks the card stale and a good answer makes it current | browser full |
| GI-17 | a replaced session goes to sign-in on the next poll of the Gym ID | browser full |
| GI-18 | an athletes-only period inside the visit shows the upcoming notice | removed, covered by backend `CheckInTest::an_athletes_only_period_starting_inside_the_session_is_upcoming` |
| GI-19 | a period already active does not cut the visit and the notice says exclusive | removed, covered by backend `CheckInTest::an_athletes_only_period_never_ends_an_active_session` |
| GI-20 | a period starting before the visit ends is shown, one starting after is not | removed, covered by backend `CheckInTest::an_athletes_only_period_after_the_session_ends_is_not_shown` |
| GI-21 | Gimnasio and back keeps the entry time and the counting duration | browser full |
| GI-22 | Back from the Gym ID opens Gimnasio and Forward returns the card | browser full |
| GI-23 | an English account sees the English Gym ID and Gimnasio | browser full |
| GI-24 | a staff correction that ended the visit early shows the ended summary | removed, covered by backend `SessionCloseTest::the_user_gets_the_latest_end_reason_and_times` |
| GI-25 | a voided visit disappears from the phone | browser full |
| GI-26 | the card switches to the ended summary after the 2-hour mark | removed, covered by unit `GymId.test.tsx`: "refreshes an active visit and switches to the ended summary when the backend closes it" |
| GI-27 | Gimnasio before the visit shows the count and the level | browser main |
| GI-28 | the count rises by one after a Check In | browser main |
| GI-29 | the count drops by one after a desk check-out | removed, covered by backend `OccupancyTest::counts_only_non_void_ranges_containing_now_with_an_exclusive_end` |
| GI-30 | an athlete counts like a member | backend `OccupancyTest::an_athlete_visit_counts_like_a_member_visit` |
| GI-31 | an empty gym shows 0 personas, Baja and an empty bar | removed, covered by backend `OccupancyTest::empty_gym_has_zero_occupancy` |
| GI-32..35 | the level badge for each count band | unit `GymId.test.tsx`: "shows %i of 40 as %s with the bar at the right width" |
| GI-36 | the bar fills at 40 and stays full at 41 while the number grows | unit `GymId.test.tsx`: "shows %i of 40 as %s with the bar at the right width" |
| GI-37 | a visit that reached the 2-hour mark is not counted before or after the scheduler | removed, covered by backend `OccupancyTest::counts_only_non_void_ranges_containing_now_with_an_exclusive_end` |
| GI-38 | a visit one moment before the 2-hour mark is still counted | backend `OccupancyTest::a_visit_one_second_before_the_two_hours_is_still_counted` |
| GI-39 | a closure drops the visits that began before it at once | removed, covered by backend `OccupancyTest::a_closure_that_started_drops_out_before_the_scheduler_runs` |
| GI-40 | a visit past the end of its term is not counted | removed, covered by backend `OccupancyTest::a_term_that_ended_drops_out_before_the_scheduler_runs` |
| GI-41 | a staff void drops the count by one | removed, covered by backend `OccupancyTest::counts_only_non_void_ranges_containing_now_with_an_exclusive_end` |
| GI-42 | the count follows another phone Check In at the next poll | browser full |
| GI-43 | a hidden tab on Gimnasio sends no poll and refreshes once when shown | removed, covered by unit `GymId.test.tsx`: "skips hidden polls, refreshes once when visible and removes listeners on unmount" |
| GI-44 | offline, Gimnasio hides the number and says Sin conexión | removed, covered by unit `GymId.test.tsx`: "hides stale numbers offline, stops requests, and refreshes on reconnect" |
| GI-45 | back online, Gimnasio shows the count and level again | removed, covered by unit `GymId.test.tsx`: "hides stale numbers offline, stops requests, and refreshes on reconnect" |
| GI-46 | opened offline, Gimnasio says Sin conexión with no number and no request | removed, covered by unit `GymId.test.tsx`: "does not show a number or request occupancy when opened offline" |
| GI-47 | a server error on occupancy shows the error state and no stale number | removed, covered by unit `GymId.test.tsx`: "shows the drawn error state and hides the count after a server error" |
| GI-48 | the count returns after a good answer following a failed poll | removed, covered by unit `GymId.test.tsx`: "hides the previous number after an unsuccessful refresh" |
| GI-49 | Gimnasio shows the loading frame until occupancy answers | removed, covered by unit `GymId.test.tsx`: "shows the loading frame until the first answer arrives" |
| GI-50 | a replaced session goes to sign-in on the next poll of Gimnasio | browser full |
| GI-51 | signed out, Gimnasio redirects to sign-in | browser full |
| GI-52 | a staff session is refused on the occupancy endpoint | removed, covered by backend `OccupancyTest::staff_sign_in_does_not_grant_user_access` |
| GI-53 | the occupancy endpoint answers count, max and updated_at | removed, covered by backend `OccupancyTest::counts_only_non_void_ranges_containing_now_with_an_exclusive_end` |
| GI-54 | the tab bar marks the current tab and focuses the h1 from Gimnasio | browser full |
| GI-55 | an English account sees the English Gimnasio at a count of 14 | removed, covered by browser GI-23 and unit `GymId.test.tsx`: "shows the level and capped bar for %i of %i" |
| GI-56 | two Check Ins at the same moment both count | backend `OccupancyTest::two_people_who_start_at_the_same_moment_both_count` |
| GI-57 | a Check In on one phone raises the count on another phone without a reload | browser full |
| GI-58 | a desk check-out ends the visit on one phone and lowers the count on the other | browser full |

### paid-registration.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| PR-01 | a paid member registers from Welcome and reaches Check In | browser main |
| PR-02 | the Welcome sheet opens with a tap or a swipe of 30 px, not with a short drag | browser full |
| PR-03 | the sign in and Welcome entry points lead to registration and sign in | browser full |
| PR-04 | the privacy gate shows the approved notice and leads to the number step | browser full |
| PR-05 | the privacy notice that fails to load can be retried | browser full |
| PR-06 | the privacy notice is available offline and reloads when the connection returns | browser full |
| PR-07 | a direct URL to a later step shows the privacy notice | browser full |
| PR-08 | reloading any step loses the data and starts again at the privacy notice | browser full |
| PR-09 | browser Back and the header arrow walk the steps backwards and keep the data | browser full |
| PR-10 | the number ignores letter case and surrounding spaces | backend `PaidRegistrationTest::spaces_around_an_authorization_number_are_trimmed` |
| PR-11 | an order from an expired term gets the generic unavailable answer | removed, covered by backend `PaidRegistrationTest::invalid_claimed_and_ended_numbers_have_identical_responses` |
| PR-12 | an order already used gets the same answer as an expired one | removed, covered by backend `PaidRegistrationTest::invalid_claimed_and_ended_numbers_have_identical_responses` |
| PR-13 | an unknown number gets the same answer | browser main |
| PR-14 | a cancelled order gets the same answer | backend `PaidRegistrationTest::a_cancelled_order_gets_the_same_answer_as_an_unknown_number` |
| PR-15 | an order paid at the start of the term is valid, one second earlier is not | backend `PaidRegistrationTest::an_order_paid_at_the_term_start_is_valid_and_one_second_earlier_is_not` |
| PR-16 | an order is valid until the last day of the term and not the day after | backend `PaidRegistrationTest::an_order_is_valid_on_the_last_day_of_the_term_and_not_the_day_after` |
| PR-17 | an order of a term that has not started gets the generic answer | backend `PaidRegistrationTest::an_order_of_a_term_that_has_not_started_gets_the_generic_answer` |
| PR-18 | a number of 20 characters is looked up, one of 21 is a validation error | removed, covered by backend `PaidRegistrationTest::a_number_of_20_characters_is_looked_up_and_one_of_21_is_a_validation_error` |
| PR-19 | eight and ten digit numbers are looked up as authorization numbers | backend `PaidRegistrationTest::eight_digits_are_looked_up_as_an_authorization_number` |
| PR-20 | an empty field sends nothing and hostile input is shown as text | browser full |
| PR-21 | a number whose email already has an account asks to sign in and stays unclaimed | removed, covered by backend `PaidRegistrationTest::existing_payment_email_returns_renewal_without_claiming` |
| PR-22 | the store buttons show only when the store link is set | removed, covered by backend `PaidRegistrationTest::the_store_url_needs_a_setting_and_a_running_term` |
| PR-23 | offline the number step disables Continuar and keeps the number | browser full |
| PR-24 | a server error on the lookup shows the generic message and keeps the number | browser full |
| PR-25 | the 11th failed lookup is rate limited with a wait time, and works again after the limiter resets | removed, covered by backend `PaidRegistrationTest::per_ip_pause_expires_and_blank_input_does_not_count` |
| PR-26 | tapping Continuar twice sends one lookup | browser full |
| PR-27 | a signed-in visitor cannot open the registration | removed, covered by backend `PaidRegistrationTest::staff_and_signed_in_users_cannot_register_or_lookup` |
| PR-28 | a valid password moves on and the show buttons reveal both fields | browser full |
| PR-29 | a password of 9 characters is refused, 10 is accepted | backend `PaidRegistrationTest::the_final_step_refuses_values_just_outside_the_rules`; backend `PaidRegistrationTest::the_final_step_accepts_values_just_inside_the_rules` |
| PR-30 | a confirmation that differs is refused | removed, covered by backend `PaidRegistrationTest::server_rejects_invalid_inputs_before_creating_an_account` |
| PR-31 | a password of 255 characters is accepted and the 256th is not typed | browser full |
| PR-32 | a password of 5 emoji (10 UTF-16 units) goes back to the password step with the server message | backend `PaidRegistrationTest::the_final_step_refuses_values_just_outside_the_rules` |
| PR-33 | a compromised password goes back to the password step and the error clears on edit | removed, covered by backend `PaidRegistrationTest::compromised_password_is_rejected_before_storage` |
| PR-34 | a photo is taken or chosen on the camera input and shows a preview | browser full |
| PR-35 | an uploaded photo replaces the taken one and a cancelled picker keeps it | browser full |
| PR-36 | with the camera permission denied only Subir foto is offered | browser full |
| PR-37 | without a camera only Subir foto is offered | browser full |
| PR-39 | JPEG and PNG photos are accepted | removed, covered by backend `RegistrationPhotoTest::png_becomes_a_private_jpeg_at_most_1200_pixels_and_512_kib_without_metadata` |
| PR-40 | a photo of exactly 10 MB is accepted, one byte more is refused before sending | browser full |
| PR-42 | a GIF, a PDF and a text file renamed .jpg are refused as a wrong format | removed, covered by backend `PaidRegistrationTest::a_gif_a_pdf_and_a_text_file_named_jpg_are_refused_as_a_wrong_format` |
| PR-43 | an empty photo file is refused by the server | backend `PaidRegistrationTest::the_final_step_refuses_values_just_outside_the_rules` |
| PR-44 | a corrupt image is refused and the number is still free for a good photo | removed, covered by backend `PaidRegistrationTest::corrupt_jpeg_content_fails_photo_processing_without_creating_registration_data`; backend `PaidRegistrationTest::photo_failure_leaves_number_free_and_retry_can_succeed` |
| PR-45 | a large JPEG with EXIF is stored resized, light, upright and without EXIF | backend `RegistrationPhotoTest::a_jpeg_rotated_by_its_exif_orientation_is_stored_upright` |
| PR-46 | Crear cuenta names each missing field and each error clears when its field is edited | browser full |
| PR-47 | the full waiver opens, shows its text without a version, and Volver keeps the form | browser full |
| PR-48 | the contact name rejects spaces, stops at 255 characters and accepts accents | backend `PaidRegistrationTest::the_final_step_refuses_values_just_outside_the_rules`; backend `PaidRegistrationTest::the_final_step_accepts_values_just_inside_the_rules` |
| PR-49 | a phone with 6 digits or no digits is refused by the server, 7 digits is accepted | backend `PaidRegistrationTest::the_final_step_refuses_values_just_outside_the_rules`; backend `PaidRegistrationTest::the_final_step_accepts_values_just_inside_the_rules` |
| PR-50 | four phone formats are accepted and letters are refused | backend `PaidRegistrationTest::the_final_step_refuses_values_just_outside_the_rules`; backend `PaidRegistrationTest::the_final_step_accepts_values_just_inside_the_rules` |
| PR-51 | a phone of 30 digits is accepted and the 31st is not typed | browser full |
| PR-52 | a waiver that fails to load blocks the account and can be retried | removed, covered by unit `RegistrationSteps.test.tsx`: "blocks account creation when the waiver cannot load and retries it" |
| PR-53 | a stale waiver version reloads the waiver and the form can be sent again | removed, covered by unit `RegistrationSteps.test.tsx`: "reloads a rejected waiver version and requires a new acceptance before creating the account" |
| PR-54 | a save error returns to the photo with the data kept and the second try succeeds | browser full |
| PR-55 | a connection that drops during the save shows the save error and the number stays free | browser full |
| PR-56 | tapping Crear cuenta twice creates one account | browser full |
| PR-57 | when someone else claims the number first the second person goes back to the number step | removed, covered by backend `PaidRegistrationConcurrencyTest::two_simultaneous_claims_create_exactly_one_account_and_keep_only_its_photo` |
| PR-58 | an account created for the email meanwhile sends the person to the existing account screen | removed, covered by backend `PaidRegistrationTest::existing_payment_email_returns_renewal_without_claiming` |
| PR-59 | a lost privacy acceptance returns to the privacy notice and creates nothing | removed, covered by backend `PaidRegistrationTest::the_final_step_without_the_privacy_acceptance_is_refused_and_creates_nothing`; unit `RegistrationSteps.test.tsx`: "returns to the privacy step when the server says the privacy notice was not accepted" |
| PR-60 | a rate limited save stays on the contact step with a wait time | browser full |
| PR-61 | a retry after a lost save response ends at the install help with one account | removed, covered by unit `RegistrationSteps.test.tsx`: "treats a retry refused because the account already exists as success" |
| PR-62 | the install help on iPhone lists the Safari steps and Continuar goes to Check In | browser main |
| PR-63 | the install help on Android lists the Chrome steps, offers the browser prompt and Ahora no goes to Check In | browser full |
| PR-64 | an already installed app says so and continues to Check In | browser full |
| PR-65 | Mi cuenta shows the name, email, Miembro badge and the current term | browser full |
| PR-66 | signing in on a second device replaces the first one | removed, covered by backend `UserSignInTest::a_second_device_ends_the_first_and_leaves_only_one_current_session` |
| PR-68 | the whole registration runs in English when English is chosen on Welcome | browser full |
| PR-69 | the registration fits the phone screen at every step | browser full |
| PR-70 | on a slow 3G network the save keeps showing Guardando until the answer arrives | browser full |

### regressions-1110.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| RG-01 | assisted Check In announces its confirmation after navigating to S-01 | browser full |
| RG-02 | S-03 explains that the identification photo is still loading | browser full |
| RG-03 | focused controls stay above the bottom navigation on a short phone | browser full |
| RG-04 | a User without a current authorization sees the no-access state before any press, with no Check In button | removed, covered by unit `CheckIn.test.tsx`: "shows the no-access panel, never the hold button, when it recovers offline with no authorization" |

### staff-accounts.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| SA-01 | the Administrator signs in, the button shows the busy text and keeps focus | browser main |
| SA-02 | Staff sign in without the Administration items | browser full |
| SA-03 | a wrong password shows the notice and keeps what was typed | browser main |
| SA-04 | an unknown email gets the same answer as a wrong password | removed, covered by backend `StaffSignInTest::an_unknown_email_gets_the_same_answer_as_a_wrong_password` |
| SA-05 | an invited account with no password yet gets the wrong-password notice | removed, covered by backend `StaffSignInTest::an_invited_account_without_a_password_cannot_sign_in` |
| SA-06 | the email is trimmed and matched whatever its case | backend `StaffSignInTest::spaces_around_the_email_are_trimmed` |
| SA-07 | empty fields are named, nothing is sent, focus goes to the first one with an error | browser full |
| SA-08 | 255 characters reach the server, 256 are refused under the field | backend `StaffSignInTest::an_email_of_255_characters_reaches_the_password_check_and_256_is_a_validation_error` |
| SA-09 | an email with no @ gets the wrong-password notice, not a validation error | backend `StaffSignInTest::an_email_without_an_at_sign_gets_the_wrong_password_answer` |
| SA-10 | a User account cannot sign in on the staff page | removed, covered by backend `StaffSignInTest::a_user_account_cannot_sign_in_on_the_staff_page` |
| SA-11 | a deactivated account with the right password gets its own notice and a blocked button | removed, covered by backend `StaffSignInTest::a_deactivated_account_is_refused_with_its_own_code_after_the_right_password` |
| SA-12 | a deactivated account with a wrong password looks like any wrong password | removed, covered by backend `StaffSignInTest::a_deactivated_account_with_a_wrong_password_looks_like_any_wrong_password` |
| SA-17 | without a connection the notice shows, the typed values stay and sign in works once online | browser full |
| SA-18 | a server error and a proxy page leave the person able to try again | browser full |
| SA-19 | a lost CSRF cookie does not stop the sign-in | browser full |
| SA-20 | the sign-in works with the keyboard alone and the busy button keeps focus | browser full |
| SA-21 | a reload keeps the sign-in, sign out ends it for Back and reload too | browser full |
| SA-22 | signing out without a connection says so and keeps the sign-in | browser full |
| SA-23 | signing out in one tab sends the other tab to Iniciar sesión with no notice | browser full |
| SA-24 | the same account stays signed in on two computers | browser full |
| SA-25 | a staff sign-in and a User sign-in in one browser do not end each other | removed, covered by backend `UserSignInTest::sign_out_ends_the_user_but_keeps_a_staff_sign_in` |
| SA-26 | a deep link to the team screen asks for sign in first, then opens it at the same address | browser full |
| SA-27 | a Staff account at the team address sees the empty dashboard and never asks for the list | removed, covered by unit `StaffTeam.test.tsx`: "never asks for the list for a Staff account, even at its address" |
| SA-28 | a Staff sign-in ends after 2 hours idle, not before | removed, covered by backend `StaffSessionTimeoutTest::a_staff_sign_in_lasts_just_under_two_hours_without_activity`; backend `StaffSessionTimeoutTest::a_staff_sign_in_ends_after_two_hours_without_activity` |
| SA-29 | an Administrator sign-in ends after 20 minutes idle, not before | removed, covered by backend `StaffSessionTimeoutTest::an_administrator_sign_in_ends_after_twenty_minutes_without_activity` |
| SA-30 | the automatic check does not keep a sign-in alive, a real click does | removed, covered by backend `StaffSessionTimeoutTest::automatic_refreshes_do_not_start_the_time_again` |
| SA-31 | the forgot link opens the recovery page and the secondary link goes back | browser full |
| SA-32 | an existing account gets the reset mail with a working link | removed, covered by backend `StaffPasswordResetTest::the_token_in_the_email_resets_the_password` |
| SA-33 | unknown, deactivated and invited addresses get the same screen and no mail | removed, covered by backend `StaffPasswordResetTest::the_answer_never_says_whether_the_email_has_an_account` |
| SA-34 | an empty and a malformed email are named under the field | removed, covered by backend `StaffPasswordResetTest::the_inputs_are_checked_on_the_server` |
| SA-35 | a second request within 60 seconds sends no second mail, after 60 seconds it does | backend `StaffPasswordResetTest::a_second_request_within_a_minute_sends_no_mail_and_after_the_minute_it_does` |
| SA-36 | the eleventh request in a minute says to wait | removed, covered by backend `StaffPasswordResetTest::each_route_has_its_own_limit_per_ip` |
| SA-37 | a reset link used twice says it is expired or used | removed, covered by backend `StaffPasswordResetTest::resetting_sets_the_password_uses_up_the_link_and_writes_the_log` |
| SA-38 | a tampered, missing or mismatched link parameter is expired or used | removed, covered by backend `StaffPasswordResetTest::a_valid_link_is_accepted_and_a_wrong_one_refused` |
| SA-39 | a reset link works at 59 minutes and is expired at 61 | backend `StaffPasswordResetTest::the_link_still_works_at_59_minutes` |
| SA-40 | a new request replaces the old link | backend `StaffPasswordResetTest::a_new_request_makes_the_older_link_invalid` |
| SA-41 | an account deactivated after the mail cannot use the link | removed, covered by backend `StaffPasswordResetTest::a_deactivated_account_cannot_reset` |
| SA-42 | a 14 character password is refused under the field, 15 unique characters are saved | backend `StaffPasswordResetTest::the_new_password_is_checked_at_its_length_edges` |
| SA-43 | a leaked password is refused when the leak service answers | removed, covered by backend `StaffPasswordResetTest::a_leaked_password_is_refused` |
| SA-44 | a confirmation that differs, and two empty fields, are named under the right field | removed, covered by backend `StaffPasswordResetTest::the_inputs_are_checked_on_the_server` |
| SA-45 | the password field keeps 255 characters and a 255 character password works | backend `StaffPasswordResetTest::the_new_password_is_checked_at_its_length_edges` |
| SA-46 | a reset signs the account out everywhere | removed, covered by backend `StaffPasswordResetTest::resetting_signs_the_account_out_everywhere` |
| SA-47 | after saving, the address has no token and Back does not reopen the link | browser full |
| SA-48 | a link check that fails shows the error with a retry, for the reset and the invitation links | browser full |
| SA-49 | without a connection the new password is not saved, the values stay and a retry works | browser full |
| SA-50 | the eleventh save in a minute says to wait, for invitation and reset links | removed, covered by backend `StaffPasswordResetTest::each_route_has_its_own_limit_per_ip`; backend `StaffInviteAcceptTest::the_routes_are_limited_per_ip` |
| SA-51 | a User reset link does not open the staff reset page | removed, covered by backend `StaffPasswordResetTest::a_user_reset_token_does_not_work_for_staff` |
| SA-52 | the invitation and reset links work in a phone browser, then the desktop signs in | browser full |
| SA-53 | the list shows the title, summary, columns, chips and note, active first | browser full |
| SA-54 | inviting a Staff person shows the banner, the Invitado row and the mail | browser main |
| SA-55 | an invited Administrator becomes Activo and sees the Administration items | removed, covered by backend `StaffInviteAcceptTest::setting_the_password_activates_the_account_and_uses_up_the_link`; backend `StaffInviteAcceptTest::the_person_can_then_sign_in` |
| SA-56 | empty and malformed invite fields are named, the first one gets focus, the dialog stays open | browser full |
| SA-57 | a 255 character name is invited, a 256 character name is refused by the API | backend `StaffInviteTest::a_name_of_255_characters_is_invited` |
| SA-58 | an email already in use, in any case or deactivated, is refused with the in-use view and no mail | removed, covered by backend `StaffInviteTest::an_email_already_used_by_a_staff_account_is_refused_in_any_case` |
| SA-59 | HTML in a name is shown as text and runs nothing | removed, covered by backend `StaffInviteTest::injection_attempts_are_kept_as_plain_text` |
| SA-60 | the invite dialog keeps focus inside, closes with Esc and gives focus back | browser full |
| SA-61 | the eleventh invitation in a minute says to wait inside the dialog | backend `StaffInviteTest::the_eleventh_invitation_in_a_minute_must_wait` |
| SA-62 | the invitation page shows who is invited and creates the password | browser main |
| SA-63 | an invitation link used twice says it is expired or used | removed, covered by backend `StaffInviteAcceptTest::a_used_link_cannot_be_used_again` |
| SA-64 | an invitation link works with a minute left and is expired a second after | backend `StaffInviteAcceptTest::a_link_with_a_minute_left_works_and_a_second_after_expiry_does_not` |
| SA-65 | a missing or tampered invitation token is expired or used | removed, covered by backend `StaffInviteAcceptTest::an_unknown_token_gets_the_same_answer`; backend `StaffInviteAcceptTest::injection_in_the_token_is_only_a_wrong_link` |
| SA-66 | the invitation page checks the password rules like the reset page | removed, covered by backend `StaffInviteAcceptTest::the_password_rules_are_checked_on_the_server`; backend `StaffInviteAcceptTest::a_password_of_14_characters_is_refused_and_15_is_saved` |
| SA-67 | resending replaces the old link | removed, covered by backend `StaffInviteTest::resending_replaces_the_old_link` |
| SA-68 | resending for an account that already accepted says it is no longer pending and reloads the list | removed, covered by backend `StaffInviteTest::only_invited_accounts_get_a_new_invitation` |
| SA-69 | each kind of row offers its own actions, named with the person | browser full |
| SA-70 | changing Staff to Administrador shows the dialog, the banner, the row and the audit entry | browser main |
| SA-71 | changing Administrador to Staff takes the Administration items away on the next load | removed, covered by backend `StaffAccountChangesTest::a_demotion_takes_effect_on_the_next_request` |
| SA-72 | choosing the role the person already has closes the dialog and changes nothing | removed, covered by backend `StaffAccountChangesTest::the_same_role_changes_nothing_and_logs_nothing` |
| SA-73 | nobody changes their own role, in the dialog or through the API | removed, covered by backend `StaffAccountChangesTest::nobody_changes_their_own_role` |
| SA-74 | a promotion shows on the other computer after a reload | browser full |
| SA-75 | a demotion while on the team screen leaves the Administrator pages on the next action | browser full |
| SA-76 | after a demotion the idle limit is the Staff limit | backend `StaffSessionTimeoutTest::after_a_demotion_the_idle_limit_is_the_staff_limit` |
| SA-77 | two Administrators demoting each other at once: exactly one call wins | removed, covered by backend `StaffAccountChangesTest::two_administrators_cannot_demote_or_deactivate_each_other_at_once` |
| SA-78 | saving a role change for an account deactivated meanwhile says it changed and refreshes the list | removed, covered by backend `StaffAccountChangesTest::only_active_accounts_change_role` |
| SA-79 | deactivating asks first, then marks the row, tells the reader and writes the audit entry | browser full |
| SA-80 | cancelling the deactivation, with the button and with Esc, changes nothing and returns focus | browser full |
| SA-81 | a deactivation ends the open sign-in on the other computer with its own notice | removed, covered by backend `StaffAccountChangesTest::deactivating_keeps_the_account_and_ends_its_sign_in_at_once`; unit `StaffApp.test.tsx`: "goes to N-11 with "Cuenta desactivada" when the account was deactivated" |
| SA-82 | after Reactivar the old sign-in stays dead and a new sign-in works | removed, covered by backend `StaffAccountChangesTest::a_sign_in_made_before_a_deactivation_stays_ended_after_the_reactivation` |
| SA-83 | deactivating an invited account withdraws the invitation, Reactivar brings it back | removed, covered by backend `StaffAccountChangesTest::an_invitation_can_be_withdrawn_by_deactivating`; backend `StaffAccountChangesTest::a_withdrawn_invitation_comes_back_as_invited` |
| SA-84 | nobody deactivates their own account | removed, covered by backend `StaffAccountChangesTest::nobody_deactivates_their_own_account` |
| SA-85 | confirming a deactivation that another Administrator already made says it changed and writes one audit entry | removed, covered by backend `StaffAccountChangesTest::an_account_already_deactivated_is_not_deactivated_again` |
| SA-86 | a Staff account is refused every Administrator route | removed, covered by backend `StaffRolesTest::staff_are_forbidden_administrator_actions` |
| SA-87 | with nobody signed in every Administrator route answers 401 | removed, covered by backend `StaffRolesTest::nobody_signed_in_cannot_do_any_gym_action` |
| SA-88 | a User session is not accepted on the staff routes | removed, covered by backend `UserSignInTest::a_user_session_cannot_use_staff_routes` |
| SA-89 | the list shows loading, an error with a retry, and the offline state | browser full |
| SA-90 | a server error on deactivate stays inside the dialog and a retry works | browser full |
| SA-91 | the menu marks the team screen only there, Back and Forward move between screens, reload stays | browser full |
| SA-92 | an account with English as its language sees the dashboard in English, N-11 stays Spanish | browser full |
| SA-93 | the first Administrator command refuses when an active Administrator exists | removed, covered by backend `CreateAdministratorCommandTest::it_refuses_when_an_active_administrator_exists` |
| SA-94 | a deactivated desk account cannot check a member out and the Gym ID stays active | removed, covered by backend `StaffSessionTimeoutTest::an_account_deactivated_while_signed_in_is_cut_off_at_once` |
| SA-13 | nine failures do not lock the account, the tenth does | removed, covered by backend `StaffSignInThrottleTest::nine_failures_do_not_lock_the_account` |
| SA-14 | the eleventh attempt shows the wait, the button opens again after 60 seconds and the right password signs in | removed, covered by backend `StaffSignInThrottleTest::ten_failures_lock_the_account_even_for_the_right_password`; backend `StaffSignInThrottleTest::the_account_opens_again_when_the_wait_ends` |
| SA-15 | the wait grows 1 minute, 5 minutes, 15 minutes, 1 hour and starts again after a day | removed, covered by backend `StaffSignInThrottleTest::the_wait_grows_with_each_lockout_up_to_an_hour`; backend `StaffSignInThrottleTest::the_wait_goes_back_to_one_minute_a_day_after_the_last_lockout` |
| SA-16 | ten failures on one account also lock another valid account from the same address | removed, covered by backend `StaffSignInThrottleTest::failures_are_counted_per_ip_across_accounts` |

### staff-sessions.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| SS-01 | Staff lands on S-01 with the chip, the occupancy card, the search and the table | browser main |
| SS-02 | an Administrator lands on the same S-01 with the Administrator items in the menu | browser full |
| SS-03 | signed out: every sessions and people route answers 401 and the screens show the sign-in | removed, covered by backend `StaffSessionsListTest::sign_in_is_required`; backend `StaffSessionDetailTest::sign_in_is_required`; backend `StaffAssistedCheckInTest::sign_in_is_required` |
| SS-04 | a User (phone) account is refused on every staff sessions and people route | removed, covered by backend `StaffSessionsListTest::a_user_sign_in_does_not_grant_staff_access` |
| SS-05 | the row of a paid student shows name, Check In time, time inside, chip and the Marcar salida button | browser full |
| SS-06..08 | the row of an athlete, an employee member or a manual access carries its chip | removed, covered by backend `StaffSessionsListTest::the_list_shows_who_is_inside_in_check_in_order_with_their_type` |
| SS-09..12 | the time inside shown at each boundary | unit `SessionsList.test.tsx`: "shows a visit that began %i minutes ago as %s inside" |
| SS-13 | one visit: the list says "1 sesión activa" and the card counts 1 | unit `SessionsList.test.tsx`: "counts %#: the title says how many visits are listed" |
| SS-14 | two visits: the list says "2 sesiones activas" and the card counts 2 | unit `SessionsList.test.tsx`: "counts %#: the title says how many visits are listed" |
| SS-15 | empty gym: "Sin sesiones activas", 0 sesiones, count 0 "Baja" and an empty bar | unit `SessionsList.test.tsx`: "shows an empty gym with no visits, a count of 0, the low level and an empty bar" |
| SS-16..21 | the level shown for each count band | unit `ActiveSessions.test.tsx`: "shows %i people inside as %s with the bar at the right width" |
| SS-22 | search by part of a name, any letter case, shows only the matches | removed, covered by backend `StaffSessionsListTest::search_matches_part_of_the_name_in_any_case` |
| SS-23 | search with no match: "Sin coincidencias" with the text, and "Limpiar búsqueda" brings the list back | browser full |
| SS-24 | boundary: a search of only spaces does not filter | backend `StaffSessionsListTest::a_search_of_only_spaces_does_not_filter` |
| SS-25 | search characters % and _ are literal, not wildcards | removed, covered by backend `StaffSessionsListTest::search_wildcards_and_quotes_match_only_themselves` |
| SS-26 | S-01 searches by name only: an athlete student number finds nothing | backend `StaffSessionsListTest::a_student_number_finds_nothing_because_the_search_is_by_name` |
| SS-27 | boundary: a search of 255 characters is accepted and 256 is refused (422) | backend `StaffSessionsListTest::a_search_of_255_characters_is_accepted` |
| SS-28 | ended visits never show: checked out, ended early, void and past the 2 hours | removed, covered by backend `StaffSessionsListTest::the_list_shows_who_is_inside_in_check_in_order_with_their_type` |
| SS-29 | a Check In made after the list opened appears at the next poll, and the count goes up, with no reload | browser full |
| SS-30 | a visit ended at another desk leaves the list at the next poll | browser full |
| SS-31 | no connection: the number is hidden with "Datos no actuales", and Marcar salida is disabled | browser full |
| SS-32 | the list fails to load: "No actualizado" with Reintentar, which loads it | browser full |
| SS-33 | while the list loads it says "Cargando sesiones" | browser full |
| SS-34 | Marcar salida asks first; Cancelar closes the question and the visit stays open | browser full |
| SS-35 | confirming Marcar salida says so, removes the row, and records the visit as checked out by this Staff account | browser main |
| SS-36 | an Administrator can check a person out from S-01 | removed, covered by backend `CheckOutTest::staff_and_administrators_check_out_without_an_audit_entry` |
| SS-37 | state transition: the visit already ended elsewhere when the question is confirmed; the list refreshes and no exit is claimed | browser full |
| SS-38 | after a check-out the occupancy card asks again at once, without waiting for the poll | removed, covered by unit `SessionsList.test.tsx`: "updates the occupancy card at once after a check-out, without waiting for the next poll" |
| SS-39 | a check-out leaves the other people inside untouched | removed, covered by backend `CheckOutTest::body_fields_cannot_set_the_staff_time_reason_or_session` |
| SS-40 | S-02 of a paid student: identity, authorization, term, waiver, emergency contact, the visit and its actions | browser full |
| SS-41 | S-02 of an athlete shows the student number in full, the sport and the athlete chip | browser full |
| SS-42 | Staff see only what REQ-NF-19 allows: the API sends no email, no phone of the person and no PIN | removed, covered by backend `StaffSessionDetailTest::the_detail_shows_the_person_and_the_visit_and_nothing_else_sensitive` |
| SS-43 | Marcar salida on S-02: the question names the person and the number, and the page shows the visit as registered | browser full |
| SS-44 | Terminar antes: the visit ends now, is kept, and the audit log gets an entry | removed, covered by backend `StaffSessionDetailTest::staff_correct_an_active_visit_and_the_log_names_them` |
| SS-45 | Anular: the visit stops counting, is kept as void, and the audit log gets an entry | removed, covered by backend `StaffSessionDetailTest::staff_correct_an_active_visit_and_the_log_names_them` |
| SS-46 | Cancelar on each of the three S-02 questions leaves the visit active | browser full |
| SS-47 | an ended visit opened by its address shows "Sesión registrada", its exit and no session actions | removed, covered by backend `StaffSessionDetailTest::a_finished_visit_still_opens_with_how_it_ended`; unit `SessionDetail.test.tsx`: "shows a finished session with how it ended and no actions" |
| SS-48 | a visit that does not exist: "No se pudo cargar la información" with Reintentar and Volver a sesiones | removed, covered by backend `StaffSessionDetailTest::an_unknown_visit_is_not_found` |
| SS-49 | state transition: the visit ends at another desk while S-02 is open; the action is not applied and "La sesión cambió" shows | browser full |
| SS-50 | Marcar foto pendiente on S-02: confirmation, the mark shows, the open visit stays open, the audit log gets an entry | removed, covered by backend `StaffSessionDetailTest::staff_mark_the_photo_pending_once_and_the_visit_stays_open` |
| SS-51 | a person whose authorization was revoked while inside: "Sin autorización vigente" and no photo question | browser full |
| SS-52 | the ID photo comes from the backend for an open visit (never cached) and is gone once the visit ended | removed, covered by backend `StaffSessionsListTest::staff_and_administrators_see_the_photo_of_an_active_visit`; backend `StaffSessionsListTest::a_finished_visit_or_one_without_a_photo_shows_no_photo` |
| SS-53 | a person without a term photo shows initials, not a broken image | browser full |
| SS-54 | Back from S-02 returns to S-01 with the list | browser full |
| SS-55 | an Administrator can check out, end early and void from S-02 | removed, covered by backend `StaffSessionDetailTest::administrators_can_do_it_too` |
| SS-56 | S-02 without a connection: the actions are disabled and the page says when the data was updated | browser full |
| SS-60 | the menu opens S-03 with the start state | browser full |
| SS-61 | search by full name finds one paid member: the person panel, no session, and the two verification buttons | browser full |
| SS-62 | search by the 9-digit student number finds the athlete and shows the number in full | removed, covered by backend `StaffAssistedCheckInTest::an_athlete_is_found_by_student_number` |
| SS-63 | boundary: 8 and 10 digits are not a student number and find nothing | backend `StaffAssistedCheckInTest::eight_or_ten_digits_are_not_a_student_number_and_find_nobody` |
| SS-64 | a 9-digit number of a roster record nobody claimed finds nothing (no account to enter with) | removed, covered by backend `StaffAssistedCheckInTest::a_search_finds_nobody_for_an_unknown_number_or_wildcards` |
| SS-65 | no match: "No encontramos coincidencias", the search stays in the box with no other button, and "Ver roster" in the page header opens S-05 | removed, covered by unit `FindPerson.test.tsx`: "says when nobody matches"; "keeps the search in the box when nobody matches, with no other button (team, 2026-12-12)"; "has "Ver roster" once, in the page header, also when nothing matches"; "opens the roster from "Ver roster"" |
| SS-66 | an empty or all-space search does nothing | unit `FindPerson.test.tsx`: "sends nothing for an empty or all-space search" |
| SS-67 | several people with the name: "Selecciona a la persona" lists each one with name and email, and the choice opens that person | removed, covered by unit `FindPerson.test.tsx`: "lets Staff pick the right account when names repeat, by the masked email" |
| SS-68 | boundary: 11 people match, the list shows the first 10 | removed, covered by backend `StaffAssistedCheckInTest::a_student_number_answers_with_ten_people_at_most` |
| SS-69 | an athlete can also be found by name, in any letter case | removed, covered by backend `StaffAssistedCheckInTest::an_athlete_is_also_found_by_name_in_any_letter_case` |
| SS-70 | assisted Check In of a paid member: confirm, back on S-01 with the welcome and the highlighted row, logged as an exception | browser main |
| SS-71 | assisted Check In of an athlete found by student number | removed, covered by unit `FindPerson.test.tsx`: "finds an athlete, checks the photo and records the entry after asking" |
| SS-72 | Cancelar on the Check In question registers nothing | removed, covered by unit `FindPerson.test.tsx`: "closes the confirmation with Cancelar and records nothing" |
| SS-73 | "La foto no coincide": the question, then the mark; no entry, the refusal shows and the confirm button is off | browser full |
| SS-74..77 | a past term only, a term not started, a revoked authorization or no authorization: "Sin autorización vigente" with the photo, no photo question, no confirm button and no entry | removed, covered by backend `StaffAssistedCheckInTest::the_same_rules_as_check_in_apply` (no authorization); backend `CheckInTest::a_revoked_or_ended_authorization_is_no_authorization`; backend `CheckInTest::the_day_after_the_term_ended_has_no_authorization`; backend `CheckInTest::an_authorization_only_in_a_future_term_is_no_authorization`; unit `FindPerson.test.tsx`: "shows only the notice and the photo when the account has no authorization (4288:1183)" |
| SS-78 | no term photo: "Falta la foto del término" with the confirm button off | removed, covered by backend `StaffAssistedCheckInTest::the_same_rules_as_check_in_apply`; unit `FindPerson.test.tsx`: "draws only a disabled Confirmar Check in for no photo (4288:1207)" |
| SS-79 | photo already pending and no new photo uploaded yet: "Foto pendiente de actualizar", no photo question, a disabled "Confirmar Check in" and no approval button | removed, covered by backend `StaffAssistedCheckInTest::the_same_rules_as_check_in_apply`; unit `FindPerson.test.tsx`: "explains a pending photo before any entry, with no way to confirm"; "draws only a disabled Confirmar Check in for a pending photo (4288:1232)"; "offers no approval while the person has not uploaded a new photo" |
| SS-80 | a person already inside: "Ya tiene una sesión activa" with the time, a link to S-02, and no second visit | removed, covered by backend `StaffAssistedCheckInTest::a_second_visit_is_refused_and_names_the_open_one` |
| SS-81 | the connection fails when the entry is confirmed: "No pudimos confirmar la entrada", and Actualizar datos checks again | removed, covered by unit `FindPerson.test.tsx`: "checks again for the entry from Actualizar datos when it could not be confirmed (4288:1329)" |
| SS-82 | a double click on the confirm button makes one visit | browser full |
| SS-83 | no connection on S-03: searching says "Sin conexión" and a disabled "Confirmar Check in" shows | removed, covered by unit `FindPerson.test.tsx`: "says when there is no connection"; "shows a disabled Confirmar Check in when there is no connection (4288:1160)" |
| SS-84 | coming from S-05: the box is filled and the search runs once, with the number in no address | removed, covered by unit `FindPerson.test.tsx`: "fills the box from the student number in the address and searches once" |
| SS-85 | the search itself fails: "No pudimos buscar a la persona", and Reintentar asks the same search again | removed, covered by unit `FindPerson.test.tsx`: "says when the search fails or there is no connection"; "asks the same search again from Reintentar (4288:1135)" |
| SS-86 | an Administrator can run the assisted Check In | removed, covered by backend `StaffRolesTest::administrators_can_do_both` |
| SS-87 | the assisted Check In API refuses a missing or unknown person (422, 404) and a photo mark on a person with no authorization (409) | removed, covered by backend `StaffAssistedCheckInTest::the_person_is_checked` |
| SS-88 | after a check-out the same person can be checked in again: a second visit, the first kept | backend `StaffAssistedCheckInTest::after_a_check_out_the_desk_starts_a_second_visit_and_keeps_the_first` |
| SS-89 | a visit that ran past its 2 hours is not "inside": the person can be checked in at the desk | removed, covered by backend `CheckInTest::a_session_past_its_two_hours_is_not_active_even_before_the_cleanup_task` |
| SS-90 | the welcome address is read once: a foreign ?registrado= shows no welcome and the address is cleaned | browser full |
| SS-91 | gym closed by a closure: the chip says it, the desk Check In is refused with "Gimnasio cerrado" and nothing is recorded | removed, covered by backend `StaffAssistedCheckInTest::the_same_rules_as_check_in_apply` |
| SS-92 | athletes-only period: a paid member is refused at the desk, an athlete is accepted, and the chip says it | removed, covered by backend `StaffAssistedCheckInTest::the_same_rules_as_check_in_apply` |
| SS-93 | a person who uploaded a new photo after the pending mark: Buscar persona shows the saved and the new photo, "Aprobar foto nueva" and its question approve the one Staff saw, the old photo is deleted and the normal Check In comes back; Cancelar approves nothing; a newer upload meanwhile answers 409 and shows the newer photo; with no new photo there is no approval button | backend `NewPhotoApprovalTest::staff_see_the_new_photo`; backend `NewPhotoApprovalTest::approving_replaces_the_photo_clears_the_mark_and_deletes_the_old_file`; backend `NewPhotoApprovalTest::check_in_works_again_right_after_the_approval`; backend `NewPhotoApprovalTest::a_photo_uploaded_after_staff_looked_is_not_approved`; backend `NewPhotoApprovalTest::there_is_nothing_to_approve_without_a_new_photo`; unit `FindPerson.test.tsx`: "shows the saved and the new photo and approves the one Staff saw after asking, then offers the normal Check In"; "cancels without approving"; "keeps the mark and shows the newer photo when the person uploaded again meanwhile (409)"; "closes the question when the reload shows no new photo waiting any more"; "offers no approval while the person has not uploaded a new photo" |
| SS-94 | a person who uploaded a new photo after the pending mark: Persona y sesión shows the saved and the new photo side by side under "Foto nueva por aprobar", "Aprobar foto nueva" and its question approve the one Staff saw, and the page goes back to the usual actions; Cancelar approves nothing; a newer upload meanwhile answers 409 and shows the newer photo; with no new photo there is no approval button; an Administrator can approve and a member cannot | backend `NewPhotoApprovalTest::staff_see_the_new_photo`; backend `NewPhotoApprovalTest::approving_replaces_the_photo_clears_the_mark_and_deletes_the_old_file`; backend `NewPhotoApprovalTest::a_photo_uploaded_after_staff_looked_is_not_approved`; backend `NewPhotoApprovalTest::there_is_nothing_to_approve_without_a_new_photo`; backend `NewPhotoApprovalTest::an_administrator_may_approve`; backend `NewPhotoApprovalTest::a_user_is_refused`; unit `SessionDetail.test.tsx`: "shows the saved and the new photo side by side and approves the one Staff saw after asking"; "cancels without approving"; "keeps the mark and shows the newer photo when the person uploaded again meanwhile"; "offers no approval while the person has not uploaded a new photo" |

### terms-roster.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| TR-01 | the term chip on Cuentas names the months and year of Término actual next to Término activo | browser full |
| TR-02 | a term that crosses a year names both years in the chip | browser full |
| TR-03 | with no term today the chip on Cuentas is replaced by the Sin término activo notice and the account search still works | browser full |
| TR-04 | when the term has ended, the dashboard shows the notice and the phone refuses the member | browser full |
| TR-05 | on the last day of a term the chip and the phone still pass; one day later both flip | removed, covered by backend `AcademicTermsTest::a_term_is_active_on_its_first_and_last_day` |
| TR-06 | when a new term starts today the chip shows it and the phone member has no authorization in it | browser full |
| TR-07 | a 50 character term name fits the Acceso vigente caption; 51 characters are refused by the database | removed, covered by backend `AcademicTermsTest::the_fields_are_checked` |
| TR-08 | the database refuses overlapping terms and a start after the end, and accepts adjacent, gap and one-day terms | removed, covered by backend `TermsAndImportsTablesTest::terms_cannot_overlap`; backend `TermsAndImportsTablesTest::a_term_cannot_end_before_it_starts`; backend `TermsAndImportsTablesTest::terms_may_touch_with_no_gap_or_overlap` |
| TR-09 | the database refuses a repeated student number, even a removed one, and a number over 20 characters | removed, covered by backend `RosterRecordsTest::a_repeated_student_number_is_refused_and_names_the_athlete`; backend `RosterRecordsTest::the_student_number_has_exactly_nine_digits` |
| TR-10 | Staff see Roster de atletas only; an Administrator also sees Términos and Gestionar atletas | browser full |
| TR-11 | the Términos, Gestionar atletas and Roster de atletas items are links to A-04, A-05 and S-05, and their API routes answer the Administrator | browser full |
| TR-12 | the lookup answers on the roster, not on the roster, claimed and wrong length | removed, covered by backend `PaidRegistrationTest::a_student_number_on_the_roster_and_unclaimed_is_an_athlete`; backend `PaidRegistrationTest::a_student_number_not_on_the_roster_or_removed_gets_the_contact_number` |
| TR-13 | a removed roster record answers like a number that is not on the roster | removed, covered by backend `PaidRegistrationTest::a_student_number_not_on_the_roster_or_removed_gets_the_contact_number` |
| TR-14 | a withdrawn athlete sees no active access and the athlete refusal on Check In | removed, covered by backend `RosterWithdrawTest::withdrawing_revokes_the_current_authorization_and_logs_it` |
| TR-15 | an athlete withdrawn while signed in loses the access caption within one refetch and is refused on Check In | browser full |
| TR-16 | a withdrawn athlete keeps the open visit until it ends, then is refused on the next Check In | removed, covered by backend `RosterWithdrawTest::withdrawing_leaves_the_open_visit_open` |
| TR-17 | a reinstated athlete gets the access caption back and passes the authorization on Check In | removed, covered by backend `RosterWithdrawTest::reinstating_makes_the_revoked_authorization_active_again_and_logs_the_reason` |
| TR-18 | the database refuses to reactivate an authorization when the athlete has another active one in the term | removed, covered by backend `RosterWithdrawTest::reinstating_is_refused_when_the_person_already_has_an_active_authorization` |
| TR-19 | an authorization of an ended term gives Sin autorización activa and the member refusal | removed, covered by backend `CheckInTest::a_revoked_or_ended_authorization_is_no_authorization` |
| TR-20 | an account that never had an authorization has no badge, the Soy atleta pill and the member refusal | removed, covered by unit `UserApp.test.tsx`: "omits the account type when the account never had an authorization" |
| TR-21 | a visit that began on the last evening of a term closes at the term end and leaves the occupancy | removed, covered by backend `SessionCloseTest::term_end_closes_all_active_sessions_including_deleted_authorizations` |
| TR-N01 | an Administrator adds a term on A-04: it appears as Próximo, a confirmation shows and one audit entry holds the dates | browser main |
| TR-N02 | term name boundaries: 50 characters save, a 51st cannot be typed, 51 sent to the API and an empty name are refused | removed, covered by backend `AcademicTermsTest::the_fields_are_checked` |
| TR-N03 | term date boundaries: a one-day term saves, a start after the end, empty dates and 31 February are refused | backend `AcademicTermsTest::a_day_that_does_not_exist_is_refused` |
| TR-N04 | term overlap boundaries: a one-day overlap, a term inside another and an identical one are refused with the other term named; adjacent and gap save | removed, covered by backend `AcademicTermsTest::an_overlap_is_refused_and_names_the_other_term` |
| TR-N05 | shortening a term end is never blocked: the row and the audit entry change, and its authorizations stay active in the term | backend `AcademicTermsTest::shortening_a_term_with_authorizations_is_allowed_and_they_stay_active` |
| TR-N06 | editing a term into the dates of another is refused naming the other term; the row keeps its dates | removed, covered by backend `AcademicTermsTest::a_term_does_not_overlap_itself_but_does_overlap_its_neighbour` |
| TR-N07 | terms are for Administrators: Staff get 403 forbidden on the API and no screen, a signed-out call gets 401 | removed, covered by backend `AcademicTermsTest::staff_cannot_see_or_change_terms`; backend `AcademicTermsTest::a_signed_out_request_is_refused` |
| TR-N08 | terms are never deleted: A-04 has no delete action and DELETE on a term is refused | removed, covered by backend `AcademicTermsTest::terms_are_never_deleted` |
| TR-N09 | with no term today A-04, A-05 and A-08 each show the Sin término activo notice with its reason | browser full |
| TR-N30 | the terms list marks each term Activo, Próximo or Finalizado by today, hides finished ones behind a toggle and names the active one | removed, covered by backend `AcademicTermsTest::the_list_gives_each_term_its_state_newest_first` |
| TR-N10 | the quick form keeps the sport and empties the rest after each save, shows the sport large, and writes one audit entry per athlete | browser main |
| TR-N37 | an Administrator adds a sport, gives it to an athlete and removes it: the athlete shows under Sin deporte until someone picks another | browser main |
| TR-N38 | the sports list: Staff read it and cannot change it, a repeated name in another case or without accents is refused, and the RUM's sports cannot be removed | backend `SportsTest::staff_cannot_add_or_remove_a_sport`; backend `SportsTest::a_sport_already_on_the_list_in_another_case_or_without_accents_is_refused`; backend `SportsTest::a_preset_is_never_removed` |
| TR-N39 | the roster form and the paste refuse a sport that is not on the list, and an athlete with no sport must get one when edited | backend `SportsTest::the_roster_form_and_the_paste_refuse_a_sport_not_on_the_list`; backend `SportsTest::empty_repeated_and_unknown_sports_are_refused` |
| TR-N40 | the download with the table filters has only the athletes the table shows and says so in the file, a search never goes in the address or the file name, and Staff cannot use it | backend `RosterDownloadTest::with_the_table_filters_the_file_has_only_those_athletes_and_says_so`; backend `RosterDownloadTest::a_search_never_goes_in_the_file_name`; backend `RosterDownloadTest::staff_cannot_download_it_with_filters_either`; unit `RosterDownload.test.tsx`: "downloads only what the table shows, with the search in the body and not in the address" |
| TR-N41 | an athlete with two sports keeps the other one when an Administrator removes one from the list | backend `SportsTest::removing_a_sport_leaves_its_athletes_with_their_other_sports_and_the_log_keeps_it` |
| TR-N42 | a visit of an athlete with two sports counts in both sports and once in the total | backend `StatisticsDownloadTest::a_visit_with_two_sports_is_in_both_rows_and_once_in_the_total` |
| TR-N43 | pasting a list with an athlete of another sport adds the sport to the ones they have, when marked Actualizar | backend `RosterPasteTest::an_athlete_on_another_sports_list_keeps_theirs_and_gets_the_new_one_when_marked`; unit `RosterPaste.test.tsx`: "says the sport is added to the ones the athlete has" |
| TR-N11 | roster field boundaries: 9 digits save, 8 or 10 digits, letters, a bad email, empty fields and over-long text are refused | backend `RosterRecordsTest::a_student_number_of_eight_digits_is_refused` |
| TR-N12 | a repeated student number, even one of a withdrawn athlete, is refused naming the athlete who has it | removed, covered by backend `RosterRecordsTest::a_repeated_student_number_is_refused_and_names_the_athlete` |
| TR-N13 | two Administrators adding the same student number at once: one is saved, the other is refused | backend `ConcurrentInsertsTest::the_same_student_number_at_the_same_time` |
| TR-N32 | two Administrators saving overlapping terms at once: one is saved, the other is refused as an overlap | removed, covered by backend `AcademicTermsTest::a_race_for_the_same_days_still_names_the_other_term` |
| TR-N14 | Staff see the roster read only on S-05: search by name and number, no email, no add, edit, remove or download, and 403 on every write | browser full |
| TR-N34 | the roster is for signed-in staff: a signed-out call gets 401 on the list and the download | removed, covered by backend `RosterRecordsTest::a_signed_out_request_is_refused`; backend `RosterDownloadTest::a_guest_cannot_download_the_roster` |
| TR-N15 | an Administrator edits an athlete: the row and the audit entry hold the changes, and a repeated student number is refused | removed, covered by backend `RosterRecordsTest::an_administrator_edits_an_athlete_and_the_log_keeps_what_changed` |
| TR-N16 | withdrawing a record with no account: confirm text, confirmation card, hidden from the default list and from Staff, shown with Retirado, one audit entry | browser main |
| TR-N19 | reinstate needs a reason of 10 characters: empty and 9 are refused with a counter, 10 is accepted and the audit entry holds it | removed, covered by backend `RosterWithdrawTest::the_reason_needs_ten_characters` |
| TR-N20 | reinstate is refused when the athlete already has an active authorization in the term, and the record stays withdrawn | removed, covered by backend `RosterWithdrawTest::reinstating_is_refused_when_the_person_already_has_an_active_authorization` |
| TR-N31 | A-05 search finds by part of the name in any case or by part of the number, treats % as text, and the Activo and Retirado filters keep one on | removed, covered by backend `RosterRecordsTest::search_matches_part_of_the_name_in_any_case_or_the_student_number`; backend `RosterRecordsTest::search_wildcards_match_only_themselves` |
| TR-N33 | A-05 and S-05 with no athletes say so, and a filter that hides every athlete says Sin resultados | browser full |
| TR-N22 | the Word download holds the title, the date line, the counter and every athlete with name, sport, number, email and status, accents and symbols intact | removed, covered by backend `RosterDownloadTest::the_word_file_lists_every_athlete_active_and_withdrawn` |
| TR-N23 | the PDF download holds the title, the date line and every athlete, and the API sends it as a private PDF attachment | removed, covered by backend `RosterDownloadTest::the_pdf_file_is_a_pdf_with_its_own_name` |
| TR-N24 | a roster of about 100 athletes downloads complete in Word and in PDF, the PDF over several pages | browser full |
| TR-N25 | the download lists withdrawn athletes as Retirado next to active ones as Activo (SRS REQ-F-100, widened by E-190) | removed, covered by backend `RosterDownloadTest::the_word_file_lists_every_athlete_active_and_withdrawn` |
| TR-N27 | A-04 without connection or on a server error offers Reintentar, and a form open when the connection drops keeps what was typed and cannot save until it is back | browser full |
| TR-N28 | A-05 without connection or on a server error offers Reintentar, and a list on screen turns read only until the connection is back | browser full |
| TR-N29 | S-05 keeps the old rows marked as not current while offline, with the search and Check in disabled, and shows an error with Reintentar on a server error | browser full |
| TR-N35 | withdrawing revokes every authorization of the athlete in the current and later terms with the reason removed from roster, and reinstating brings them all back | removed, covered by backend `RosterWithdrawTest::withdrawing_revokes_the_current_authorization_and_logs_it`; backend `RosterWithdrawTest::withdrawing_leaves_past_terms_alone` |
| TR-N36 | an athlete withdrawn by someone else while the list is open: Retirar answers that the athlete changed, and the list refreshes | removed, covered by backend `RosterWithdrawTest::withdrawing_twice_is_refused` |

### user-sign-in.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| SI-01 | a User signs in with the right password and reaches Check In with one tap | browser main |
| SI-02 | Mi cuenta shows the badge and access line of each account type | browser full |
| SI-03 | a wrong password shows the notice, keeps the email and stays on Sign in | browser main |
| SI-04 | an unknown email gets the same notice | removed, covered by backend `UserSignInTest::unknown_email_and_wrong_password_have_identical_answers` |
| SI-05 | staff credentials do not sign in as a User | removed, covered by backend `UserSignInTest::staff_credentials_cannot_sign_in_as_a_user` |
| SI-06 | the email is case insensitive and trimmed | backend `UserSignInTest::spaces_around_the_email_are_trimmed` |
| SI-07 | the password is case sensitive and never trimmed | backend `UserSignInTest::the_password_is_case_sensitive_and_never_trimmed` |
| SI-08 | empty fields are answered by the server under each missing field and focus the first | browser full |
| SI-09 | email format: nombre@ and nombre are invalid, a@b passes the format | backend `UserSignInTest::an_email_needs_a_name_an_at_sign_and_a_domain_to_reach_the_password_check` |
| SI-10 | email length: the field stops at 255 and the server refuses a 255 and a 256 character address | backend `UserSignInTest::emails_of_255_and_256_characters_are_refused` |
| SI-11 | password length: 255 characters sign in, the 256th is refused | backend `UserSignInTest::a_password_of_255_characters_or_with_accents_signs_in_and_256_is_refused` |
| SI-12 | a non-ASCII password signs in | backend `UserSignInTest::a_password_of_255_characters_or_with_accents_signs_in_and_256_is_refused` |
| SI-13 | hostile input is shown as text, runs no script and never makes a 500 | browser full |
| SI-19 | a second phone replaces the first one | removed, covered by backend `UserSignInTest::a_second_device_ends_the_first_and_leaves_only_one_current_session` |
| SI-20 | the replaced phone finds out by itself when it regains focus | browser full |
| SI-21 | ping-pong: the first phone signs in again and the second becomes the replaced one | browser full |
| SI-22 | the open visit belongs to the account, so the second phone shows it | browser full |
| SI-23 | an expired short session resumes from the remember cookie unless another device signed in | removed, covered by backend `UserSignInTest::remembered_user_can_resume_after_the_short_session_expires` |
| SI-24 | after Cerrar sesión every protected URL goes to Sign in and Back shows no account data | browser full |
| SI-25 | a signed out person opening Check In or Gym lands on a plain Sign in | browser full |
| SI-26 | Sign in stays reachable while signed in and Back from Mi cuenta returns to the form without signing out | browser full |
| SI-27 | a deleted account cannot sign in and an open session ends | removed, covered by backend `UserSignInTest::a_deleted_user_cannot_sign_in` |
| SI-28 | an account without a password cannot sign in | removed, covered by backend `UserSignInTest::a_user_without_a_password_cannot_sign_in_with_password_at_cost_ten` |
| SI-29 | an English account opens in English and the language switch is saved on the account | browser full |
| SI-30 | offline the form keeps its values and waits for the connection | browser full |
| SI-31 | a server error on sign in tells the person something went wrong and re-enables the button | browser full |
| SI-32 | an expired CSRF token is refreshed and the sign in goes through | browser full |
| SI-33 | a double tap sends one request and shows Iniciando sesión | browser full |
| SI-34 | the entry points: Welcome, the back arrow, Comenzar and the registration link | browser full |
| SI-35 | the password toggle shows and hides the text | browser full |
| SI-36 | a forgotten password is reset from the email link and the new password signs in | browser main |
| SI-37 | an unknown email gets the same received screen and no email | removed, covered by backend `UserPasswordResetTest::reset_requests_hide_whether_the_email_exists_even_when_repeated` |
| SI-38 | the recovery email field: empty, invalid and valid | browser full |
| SI-39 | a server error on the recovery request shows the notice and keeps the email | browser full |
| SI-41 | the broker sends one reset email per minute and a second one after the minute | backend `UserPasswordResetTest::one_reset_email_a_minute_and_a_second_one_after_the_minute` |
| SI-42 | a reset link works at 59 minutes and has expired at 61 | backend `UserPasswordResetTest::the_link_still_works_at_59_minutes` |
| SI-43 | a used link shows the expired screen | removed, covered by backend `UserPasswordResetTest::password_reset_is_single_use_and_invalidates_existing_sign_ins` |
| SI-44 | a missing or wrong link shows the expired screen and the email case does not matter | backend `UserPasswordResetTest::the_link_works_whatever_the_letter_case_of_the_email_and_not_for_another_account` |
| SI-45 | the link is checked first and the button waits for it | browser full |
| SI-46 | the new password needs 10 characters and a matching confirmation | removed, covered by backend `UserPasswordResetTest::short_mismatched_and_compromised_passwords_are_rejected`; backend `UserPasswordResetTest::a_new_password_of_9_characters_is_refused_and_10_is_saved` |
| SI-47 | a compromised new password shows the same field error | removed, covered by backend `UserPasswordResetTest::short_mismatched_and_compromised_passwords_are_rejected` |
| SI-48 | a 255 character new password is saved and signs in | backend `UserPasswordResetTest::a_new_password_of_255_characters_is_saved_and_signs_in` |
| SI-49 | a reset ends the other session and only the new password works | removed, covered by backend `UserPasswordResetTest::password_reset_is_single_use_and_invalidates_existing_sign_ins` |
| SI-50 | the reset link opened offline keeps the values and is checked again on reconnect | browser full |
| SI-51 | saving the new password does not sign in | backend `UserPasswordResetTest::saving_the_new_password_does_not_sign_in` |
| SI-52 | a staff sign in survives the User signing in and out in the same browser | removed, covered by backend `UserSignInTest::sign_out_ends_the_user_but_keeps_a_staff_sign_in` |
| SI-53 | an account that fails to load offers Reintentar | removed, covered by unit `UserApp.test.tsx`: "shows loading and account load failures with retry" |
| SI-14 | nine failures still allow the right password, ten start a wait that ends | removed, covered by backend `UserSignInThrottleTest::tenth_failure_starts_a_wait_and_each_subsequent_lockout_grows` |
| SI-15 | the wait follows the email to another browser, whatever its case | removed, covered by backend `UserSignInThrottleTest::account_limit_follows_the_email_across_ip_addresses_and_case` |
| SI-16 | ten failures across ten emails lock the IP even for a right password | removed, covered by backend `UserSignInThrottleTest::ip_limit_follows_failures_across_accounts` |
| SI-17 | a right password clears only the account count: 4 + 4 failures never lock | removed, covered by backend `UserSignInThrottleTest::a_success_clears_only_the_account_count` |
| SI-18 | each new lockout waits longer: 60, 300, 900 and 3600 seconds | removed, covered by backend `UserSignInThrottleTest::tenth_failure_starts_a_wait_and_each_subsequent_lockout_grows` |
| SI-40 | the eleventh recovery request in a minute is refused with the wait notice | removed, covered by backend `UserPasswordResetTest::password_route_limits_are_independent_for_the_same_ip` |

### visual.spec.ts

| Path | What it checks | Runs in |
|---|---|---|
| V-01 | the Miembro pill keeps equal space left of the icon and right of the text (active card) | browser full |
| V-01 | the Miembro pill keeps equal space left of the icon and right of the text (ended card) | browser full |
| V-02 | the verified badge sits next to a wrapped name | browser full |
| V-02 | control: the verified badge sits next to a short name | browser full |
| V-03 | ended view at scroll 0: the navigation does not cut content with a hard edge above the pill | browser full |
| V-03 | Gym ID active view at scroll 0: the navigation does not cut content with a hard edge above the pill | browser full |
| V-03 | ended view: the Duración total card is fully visible above the navigation after scrolling | browser full |
| V-03 | Gym ID active view: the Duración card is fully visible above the navigation after scrolling | browser full |
| V-04 | N-07 while the link is being checked only the loading block shows, no form | browser full |
| V-05 | N-02 wrong credentials outline both fields and show the inline text under the password, with no boxed notice | browser full |
| V-06 | the Welcome illustration loads on a cold open | browser full |
| V-06 | the Welcome illustration loads offline after a warm load | browser full |

## Not covered here

- Check In on real phones through the tunnel (REQ-NF-43): #174.
- The load test (REQ-NF-50): #83 and #30. Thresholds are in the header of `tests/load/check-in.js` and the latest results are in `tests/load/results/`. The simultaneous requests through the server are `tests/load/race.js`. Both run with one documented command each, not in CI.
- Check In usable in under 3 seconds on mobile data on a mid-range phone, and the load test repeated on the CTI server: #30, pending (they need the phone and the server).
- Objective 4 (roles): later issues. Objective 5 (statistics) is in [Objective 5: statistics](#objective-5-statistics).
