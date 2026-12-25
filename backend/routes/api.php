<?php

use App\Http\Controllers\AcademicTermController;
use App\Http\Controllers\AccessRenewalController;
use App\Http\Controllers\ActiveSessionsController;
use App\Http\Controllers\AthleteLinkController;
use App\Http\Controllers\AthleteRegistrationController;
use App\Http\Controllers\AuditLogController;
use App\Http\Controllers\BackupController;
use App\Http\Controllers\CheckInController;
use App\Http\Controllers\CheckOutController;
use App\Http\Controllers\EmergencyContactController;
use App\Http\Controllers\FacilityInformationController;
use App\Http\Controllers\GymSettingsController;
use App\Http\Controllers\HealthController;
use App\Http\Controllers\MachineController;
use App\Http\Controllers\ManualEntryController;
use App\Http\Controllers\NoticeController;
use App\Http\Controllers\OccupancyController;
use App\Http\Controllers\PaidRegistrationController;
use App\Http\Controllers\PhotoUpdateController;
use App\Http\Controllers\PrivacyNoticeController;
use App\Http\Controllers\RosterController;
use App\Http\Controllers\RosterDownloadController;
use App\Http\Controllers\RosterPasteController;
use App\Http\Controllers\ScheduleController;
use App\Http\Controllers\SportController;
use App\Http\Controllers\StaffAccountController;
use App\Http\Controllers\StaffInvitationController;
use App\Http\Controllers\StaffPasswordController;
use App\Http\Controllers\StaffPeopleController;
use App\Http\Controllers\StaffSessionController;
use App\Http\Controllers\StatisticsController;
use App\Http\Controllers\StatisticsDownloadController;
use App\Http\Controllers\StoreSyncController;
use App\Http\Controllers\UserAccessController;
use App\Http\Controllers\UserAccountController;
use App\Http\Controllers\UserPasswordController;
use App\Http\Controllers\UserSessionController;
use App\Http\Controllers\UserStatisticsController;
use App\Http\Middleware\EnsureRegistrationGuest;
use App\Http\Middleware\EnsureUserSessionIsCurrent;
use App\Services\Backups;
use Illuminate\Support\Facades\Route;

// Every route here is served under /api (docs/design/api-conventions.md).

// Not rate limited: the limiter keeps its counters in the database, so a throttled health check could not answer 503
// when the database is down.
Route::get('/health', HealthController::class)->withoutMiddleware('throttle:api');

// The privacy notice data (N-08) for any visitor or signed-in User; the registration step has its own route.
Route::get('/privacy', [PrivacyNoticeController::class, 'show']);

Route::prefix('user/registration')->middleware(EnsureRegistrationGuest::class)->group(function () {
    Route::get('/privacy', [PaidRegistrationController::class, 'privacy']);
    Route::post('/privacy', [PaidRegistrationController::class, 'acknowledge']);
    Route::post('/lookup', [PaidRegistrationController::class, 'lookup']);
    Route::get('/waiver', [PaidRegistrationController::class, 'waiver']);
    Route::post('/complete', [PaidRegistrationController::class, 'complete']);
    // The page the athlete's email link opens (REQ-F-15).
    Route::post('/athlete/validate', [AthleteRegistrationController::class, 'validateLink'])
        ->name('user.registration.athlete.validate')->middleware('throttle:user.registration.athlete.validate');
    Route::post('/athlete/complete', [AthleteRegistrationController::class, 'completeAthlete'])
        ->name('user.registration.athlete.complete')->middleware('throttle:user.registration.athlete.complete');
});

// Staff and Administrator sign-in on the gym dashboard (N-11, REQ-F-52).
// Every staff route needs auth:staff, staff.active and a role: check; RouteProtectionTest enforces it.
Route::prefix('staff')->group(function () {
    Route::post('/sign-in', [StaffSessionController::class, 'signIn']);
    Route::post('/password/email', [StaffPasswordController::class, 'email'])
        ->name('staff.password.email')->middleware('throttle:staff.password.email');
    Route::post('/password/validate', [StaffPasswordController::class, 'validateLink'])
        ->name('staff.password.validate')->middleware('throttle:staff.password.validate');
    Route::post('/password/reset', [StaffPasswordController::class, 'reset'])
        ->name('staff.password.reset')->middleware('throttle:staff.password.reset');
    Route::post('/invitation/validate', [StaffInvitationController::class, 'validateLink'])
        ->name('staff.invitation.validate')->middleware('throttle:staff.invitation.validate');
    Route::post('/invitation/accept', [StaffInvitationController::class, 'accept'])
        ->name('staff.invitation.accept')->middleware('throttle:staff.invitation.accept');

    Route::middleware(['auth:staff', 'staff.active', 'role:staff,admin'])->group(function () {
        Route::post('/sign-out', [StaffSessionController::class, 'signOut']);
        Route::get('/me', [StaffSessionController::class, 'me']);
        // S-01 shows the same occupancy as C-01 on the User side (REQ-F-41, #26).
        Route::get('/occupancy', OccupancyController::class);
        Route::get('/statistics', StatisticsController::class)->middleware('throttle:staff.statistics');
        Route::post('/sessions/{session}/check-out', CheckOutController::class)->whereNumber('session');
        // S-01's list of who is inside and each one's photo (#26, REQ-F-44, REQ-F-45).
        Route::get('/sessions', [ActiveSessionsController::class, 'index']);
        // The search is a POST with the name in the body, so names stay out of the access logs.
        Route::post('/sessions/search', [ActiveSessionsController::class, 'index']);
        Route::get('/sessions/{session}/photo', [ActiveSessionsController::class, 'photo'])->where('session', '[0-9]{1,18}');
        // S-02: the visit and the person, and the corrections on an active visit (REQ-F-48, REQ-NF-19).
        Route::get('/sessions/{session}', [ActiveSessionsController::class, 'show'])->where('session', '[0-9]{1,18}');
        Route::post('/sessions/{session}/end-early', [ActiveSessionsController::class, 'endEarly'])->where('session', '[0-9]{1,18}');
        Route::post('/sessions/{session}/void', [ActiveSessionsController::class, 'void'])->where('session', '[0-9]{1,18}');
        // S-03: find a person, compare the photo, mark it pending, and the assisted Check In (REQ-F-46, REQ-F-94).
        // A POST with the search in the body: it can be a student number, which stays out of the access logs.
        Route::post('/people/search', [StaffPeopleController::class, 'search']);
        Route::get('/people/{user}/photo', [StaffPeopleController::class, 'photo'])->where('user', '[0-9]{1,18}');
        Route::post('/people/{user}/photo-pending', [StaffPeopleController::class, 'photoPending'])->where('user', '[0-9]{1,18}');
        // The new photo after a pending mark, and its approval (#178, REQ-F-94).
        Route::get('/people/{user}/new-photo', [StaffPeopleController::class, 'newPhoto'])->where('user', '[0-9]{1,18}');
        Route::post('/people/{user}/new-photo/approve', [StaffPeopleController::class, 'approveNewPhoto'])->where('user', '[0-9]{1,18}');
        Route::post('/check-in', [StaffPeopleController::class, 'checkIn']);
        // C-02 in the dashboard menu (REQ-F-55, #199).
        Route::get('/schedule', [ScheduleController::class, 'show']);
        // C-03 and C-04 from the dashboard menu (REQ-F-55, #200).
        Route::get('/notices', [NoticeController::class, 'current']);
        Route::get('/facility-information', [FacilityInformationController::class, 'show']);
        // The machine guide in the dashboard menu, and each machine's animation (#201).
        Route::get('/machines', [MachineController::class, 'index']);
        Route::get('/machines/{id}/gif', [MachineController::class, 'gif'])->whereUuid('id');
        Route::get('/machines/{id}/still', [MachineController::class, 'still'])->whereUuid('id');
    });

    // C-05: only Administrators download the statistics, as PDF or Excel (REQ-F-101, E-141).
    Route::middleware(['auth:staff', 'staff.active', 'role:admin'])->group(function () {
        Route::get('/statistics/download', StatisticsDownloadController::class)->middleware('throttle:staff.export');
    });

    // A-10 Schedules editor (REQ-F-55, #199): only Administrators change the schedule.
    // A-11 notices editor and A-12 facility information, contact number, email and store link (REQ-F-55, E-66, #200, #349).
    Route::middleware(['auth:staff', 'staff.active', 'role:admin'])->group(function () {
        Route::post('/schedule', [ScheduleController::class, 'store']);
        Route::patch('/schedule/{slot}', [ScheduleController::class, 'update'])->whereNumber('slot');
        Route::delete('/schedule/{slot}', [ScheduleController::class, 'destroy'])->whereNumber('slot');
        Route::get('/notices/manage', [NoticeController::class, 'index']);
        Route::post('/notices', [NoticeController::class, 'store']);
        Route::patch('/notices/{notice}', [NoticeController::class, 'update'])->whereNumber('notice');
        Route::delete('/notices/{notice}', [NoticeController::class, 'destroy'])->whereNumber('notice');
        Route::post('/facility-information', [FacilityInformationController::class, 'store']);
        Route::patch('/facility-information/{topic}', [FacilityInformationController::class, 'update'])->whereNumber('topic');
        Route::delete('/facility-information/{topic}', [FacilityInformationController::class, 'destroy'])->whereNumber('topic');
        Route::get('/gym-settings', [GymSettingsController::class, 'show']);
        Route::put('/gym-settings', [GymSettingsController::class, 'update']);
        // The Administrator adds machines to the guide from the exercise set and removes them (#201).
        Route::get('/machines/catalog', [MachineController::class, 'catalog']);
        Route::put('/machines', [MachineController::class, 'update']);
    });

    // Staff accounts screen (A-15, REQ-F-88).
    Route::middleware(['auth:staff', 'staff.active', 'role:admin'])->group(function () {
        Route::get('/accounts', [StaffAccountController::class, 'index']);
        Route::post('/accounts', [StaffAccountController::class, 'invite'])->middleware('throttle:staff.invite');
        Route::post('/accounts/{account}/invitation', [StaffAccountController::class, 'resendInvitation'])
            ->whereNumber('account')->middleware('throttle:staff.invite');
        Route::patch('/accounts/{account}/role', [StaffAccountController::class, 'changeRole'])->whereNumber('account');
        Route::post('/accounts/{account}/deactivate', [StaffAccountController::class, 'deactivate'])->whereNumber('account');
        Route::post('/accounts/{account}/reactivate', [StaffAccountController::class, 'reactivate'])->whereNumber('account');
    });

    // A-08 User accounts (#27): find an account, grant or revoke an authorization by hand, delete the account when
    // asked; A-09: release a claimed Authorization Number.
    Route::middleware(['auth:staff', 'staff.active', 'role:admin'])->group(function () {
        // A POST with the email or name in the body, so it stays out of the access logs.
        Route::post('/users/search', [UserAccessController::class, 'index']);
        Route::post('/users/{user}/authorizations', [UserAccessController::class, 'grant'])->where('user', '[0-9]{1,18}');
        Route::post('/claims/lookup', [UserAccessController::class, 'claim']);
        Route::delete('/authorizations/{authorization}', [UserAccessController::class, 'release'])->where('authorization', '[0-9]{1,18}');
        Route::post('/authorizations/{authorization}/revoke', [UserAccessController::class, 'revoke'])->where('authorization', '[0-9]{1,18}');
        Route::delete('/users/{user}', [UserAccessController::class, 'destroy'])->where('user', '[0-9]{1,18}');
    });

    // Academic terms screen (A-04, REQ-F-21). No delete route: terms are never deleted (E-107).
    Route::middleware(['auth:staff', 'staff.active', 'role:admin'])->group(function () {
        Route::get('/terms', [AcademicTermController::class, 'index']);
        Route::post('/terms', [AcademicTermController::class, 'store']);
        Route::patch('/terms/{term}', [AcademicTermController::class, 'update'])->whereNumber('term');
    });

    // A-16 backups (#86): make, download encrypted and restore copies of the database and photos.
    Route::middleware(['auth:staff', 'staff.active', 'role:admin'])->group(function () {
        Route::get('/backups', [BackupController::class, 'index']);
        Route::post('/backups', [BackupController::class, 'store']);
        Route::post('/backups/{backup}/download', [BackupController::class, 'download'])->where('backup', Backups::NAME_PATTERN)
            ->middleware('throttle:staff.export');
        Route::post('/backups/{backup}/restore', [BackupController::class, 'restore'])->where('backup', Backups::NAME_PATTERN);
    });

    // A-17 manual entries from the paper log (#87, REQ-F-95): Staff and Administrators enter and void them (E-218); a
    // wrong entry is voided, never deleted (E-146).
    Route::middleware(['auth:staff', 'staff.active', 'role:staff,admin'])->group(function () {
        Route::get('/manual-entries', [ManualEntryController::class, 'index']);
        Route::post('/manual-entries', [ManualEntryController::class, 'store']);
        Route::post('/manual-entries/visits/{session}/void', [ManualEntryController::class, 'voidVisit'])->where('session', '[0-9]{1,18}');
        Route::post('/manual-entries/counts/{count}/void', [ManualEntryController::class, 'voidCount'])->where('count', '[0-9]{1,18}');
    });

    // A-07 Store sync (#25, REQ-F-99): last sync, Sync now and the store's read-only key.
    Route::middleware(['auth:staff', 'staff.active', 'role:admin'])->group(function () {
        Route::get('/store-sync', [StoreSyncController::class, 'show']);
        Route::post('/store-sync', [StoreSyncController::class, 'sync'])->middleware('throttle:staff.store-sync');
        Route::put('/store-sync/key', [StoreSyncController::class, 'replaceKey'])->middleware('throttle:staff.store-sync');
    });

    // A-13 audit log (#69, REQ-NF-39): read and export only; no route edits or deletes an entry (E-108).
    Route::middleware(['auth:staff', 'staff.active', 'role:admin'])->group(function () {
        Route::get('/audit-log', [AuditLogController::class, 'index']);
        Route::get('/audit-log/export', [AuditLogController::class, 'export'])->middleware('throttle:staff.export');
    });

    // Athlete roster: Staff read the active athletes (E-59); Administrators add and edit them on A-05 (REQ-F-49).
    Route::middleware(['auth:staff', 'staff.active', 'role:staff,admin'])->group(function () {
        // A POST with the search in the body, like S-03's: the search can be a student number.
        Route::post('/roster/search', [RosterController::class, 'index']);
        // The sports the roster chooses from, with how many active athletes each has (#346).
        Route::get('/sports', [SportController::class, 'index']);
    });
    Route::middleware(['auth:staff', 'staff.active', 'role:admin'])->group(function () {
        // The whole roster as Word or PDF (REQ-F-100); Staff cannot download it (E-140).
        // With the table's filters it is a POST: the search can be a student number, which stays out of the address (#346).
        Route::match(['get', 'post'], '/roster/download', RosterDownloadController::class)->middleware('throttle:staff.export');
        Route::post('/roster', [RosterController::class, 'store']);
        // One sport's rows pasted from the department's list: the review saves nothing (E-196, #207).
        Route::post('/roster/paste/review', [RosterPasteController::class, 'review']);
        Route::post('/roster/paste', [RosterPasteController::class, 'store']);
        Route::patch('/roster/{athlete}', [RosterController::class, 'update'])->whereNumber('athlete');
        Route::post('/roster/{athlete}/withdraw', [RosterController::class, 'withdraw'])->whereNumber('athlete');
        Route::post('/roster/{athlete}/reinstate', [RosterController::class, 'reinstate'])->whereNumber('athlete');
        // Administrators add sports and remove the ones they added; the presets stay (#346).
        Route::post('/sports', [SportController::class, 'store']);
        Route::delete('/sports/{sport}', [SportController::class, 'destroy'])->where('sport', '[0-9]{1,18}');
    });
});

Route::prefix('user')->group(function () {
    Route::post('/sign-in', [UserSessionController::class, 'signIn']);
    Route::post('/password/email', [UserPasswordController::class, 'email'])
        ->name('user.password.email')->middleware('throttle:user.password.email');
    Route::post('/password/validate', [UserPasswordController::class, 'validateLink'])
        ->name('user.password.validate')->middleware('throttle:user.password.validate');
    Route::post('/password/reset', [UserPasswordController::class, 'reset'])
        ->name('user.password.reset')->middleware('throttle:user.password.reset');
    // The page the "Soy atleta" email opens: the link names the account, so no sign-in is needed (diagram 7, #24).
    Route::post('/athlete-link/validate', [AthleteLinkController::class, 'validateLink'])
        ->name('user.athlete-link.validate')->middleware('throttle:user.athlete-link.validate');
    Route::post('/athlete-link/complete', [AthleteLinkController::class, 'complete'])
        ->name('user.athlete-link.complete')->middleware('throttle:user.athlete-link.complete');

    Route::middleware(EnsureUserSessionIsCurrent::class)->group(function () {
        // U-07, U-08 and U-06 without an active authorization (diagrams 6 and 7, #24).
        Route::get('/access', [AccessRenewalController::class, 'show']);
        Route::post('/renewal/lookup', [AccessRenewalController::class, 'renewalLookup']);
        Route::post('/renewal/complete', [AccessRenewalController::class, 'renewalComplete']);
        Route::post('/athlete/lookup', [AccessRenewalController::class, 'athleteLookup']);
        Route::get('/me', [UserAccountController::class, 'me']);
        Route::get('/photo', [UserAccountController::class, 'photo']);
        // "Actualizar foto": the new-term athlete photo, a missing photo, or a new one after a pending mark (#24).
        Route::post('/photo-update', [PhotoUpdateController::class, 'store'])->middleware('throttle:user.photo-update');
        Route::get('/occupancy', OccupancyController::class);
        // C-05 for Users: today and the weekly pattern only (E-208, #29).
        Route::get('/statistics', UserStatisticsController::class);
        // C-02 from Gimnasio; no gym authorization needed (REQ-F-55, #199).
        Route::get('/schedule', [ScheduleController::class, 'show']);
        // C-03 and C-04 from Gimnasio; no gym authorization needed (REQ-F-55, #200).
        Route::get('/notices', [NoticeController::class, 'current']);
        Route::get('/facility-information', [FacilityInformationController::class, 'show']);
        // The machine guide from Gimnasio, and each machine's animation; no gym authorization needed (#201).
        Route::get('/machines', [MachineController::class, 'forUsers']);
        Route::get('/machines/{id}/gif', [MachineController::class, 'gif'])->whereUuid('id');
        Route::get('/machines/{id}/still', [MachineController::class, 'still'])->whereUuid('id');
        Route::post('/sign-out', [UserSessionController::class, 'signOut']);
        Route::patch('/locale', [UserAccountController::class, 'locale']);
        Route::delete('/account', [UserAccountController::class, 'delete']);
        Route::get('/emergency-contact', [EmergencyContactController::class, 'show']);
        Route::put('/emergency-contact', [EmergencyContactController::class, 'update']);
        Route::get('/visits', [CheckInController::class, 'visits']);
        Route::get('/check-in', [CheckInController::class, 'show']);
        Route::post('/check-in', [CheckInController::class, 'store'])
            ->name('user.check-in')->middleware('throttle:user.check-in');
    });
});
