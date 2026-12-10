<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\User;
use App\Services\AuditLog;
use App\Services\CheckIns;
use App\Services\FacilitySessions;
use App\Services\StaffPeople;
use App\Services\UserPhotoCleanup;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * S-03 "Buscar persona y Check in asistido" (Figma 4283:1011, REQ-F-46) and the photo-pending mark Staff set from S-02
 * or S-03 (REQ-F-94), for Staff and Administrators (#26).
 */
class StaffPeopleController extends Controller
{
    public function __construct(private StaffPeople $people) {}

    /**
     * An athlete by student number, or anyone registered by part of the name (4288:1573). A POST with the search in the
     * body, so a student number never reaches the access logs or the browser history.
     */
    public function search(Request $request): JsonResponse
    {
        $input = $request->validate(['search' => ['required', 'string', 'max:255']]);

        $users = $this->people->search(trim($input['search']))->values();

        return response()->json([
            // Two people can share a name: the masked email tells them apart (E-72, Figma 4288:1573).
            'people' => collect($this->people->people($users))
                ->map(fn (array $person, int $index) => [...$person, 'masked_email' => StaffPeople::mask($users[$index]->email)])
                ->all(),
        ]);
    }

    /** The photo of the current authorization, for Staff to compare with the person; never cached (REQ-NF-20). */
    public function photo(int $user): StreamedResponse
    {
        $path = User::query()->find($user)?->currentAuthorization()?->photo_path;
        if (! $path || ! Storage::disk('local')->exists($path)) {
            throw new ApiException('not_found', 404);
        }

        return Storage::disk('local')->response($path, null, ['Cache-Control' => 'private, no-store']);
    }

    /**
     * "Marcar foto pendiente" (122:3094, 4288:2028): Check In and assisted Check In stop until the person uploads a
     * new photo from their phone (REQ-F-94). An open visit stays open. Logged, since it blocks the person's access.
     */
    public function photoPending(Request $request, int $user, AuditLog $log): JsonResponse
    {
        $person = User::query()->find($user) ?? throw new ApiException('not_found', 404);

        DB::transaction(function () use ($person, $request, $log) {
            $authorization = $person->currentAuthorization() ?? throw new ApiException('check_in_no_authorization', 409);
            $authorization = $authorization->newQuery()->whereKey($authorization->id)->lockForUpdate()->firstOrFail();
            if ($authorization->photo_pending_at === null) {
                $authorization->update(['photo_pending_at' => now()]);
                $log->record('photo.pending', $authorization, null, null, null, $request->user('staff'));
            }
        });

        return response()->json(['person' => $this->people->person($person->fresh())]);
    }

    /** The new photo a "photo pending" person uploaded, for Staff to compare with the person (#178). */
    public function newPhoto(int $user): StreamedResponse
    {
        $current = User::query()->find($user)?->currentAuthorization();
        $path = $current?->photo_pending_at !== null ? $current->new_photo_path : null;
        if (! $path || ! Storage::disk('local')->exists($path)) {
            throw new ApiException('not_found', 404);
        }

        return Storage::disk('local')->response($path, null, ['Cache-Control' => 'private, no-store']);
    }

    /**
     * Staff approve the new photo (#178, REQ-F-94): it becomes the photo, the mark goes and Check In works again. The
     * old file is deleted after the commit. The system never accepts a new photo by itself. The request names the photo
     * Staff saw (new_photo_id); a newer upload since then is refused, so Staff look again.
     */
    public function approveNewPhoto(Request $request, int $user, AuditLog $log): JsonResponse
    {
        $person = User::query()->find($user) ?? throw new ApiException('not_found', 404);
        $seen = $request->validate(['new_photo_id' => ['required', 'string', 'max:64']])['new_photo_id'];

        $old = DB::transaction(function () use ($person, $request, $log, $seen) {
            $current = $person->currentAuthorization() ?? throw new ApiException('check_in_no_authorization', 409);
            $current = $current->newQuery()->whereKey($current->id)->lockForUpdate()->firstOrFail();
            $waiting = StaffPeople::newPhotoId($current);
            if ($waiting === null || ! hash_equals($waiting, $seen)) {
                throw new ApiException('new_photo_not_waiting', 409);
            }
            $old = $current->photo_path;
            $current->forceFill(['photo_path' => $current->new_photo_path, 'new_photo_path' => null, 'photo_pending_at' => null])->save();
            $log->record('photo.approve', $current, null, null, null, $request->user('staff'));
            if ($old !== null) {
                DB::table('pending_photo_deletions')->insert(['path' => $old]);
            }

            return $old;
        });
        if ($old !== null) {
            app(UserPhotoCleanup::class)->deletePending([$old]);
        }

        return response()->json(['person' => $this->people->person($person->fresh())]);
    }

    /**
     * Staff-assisted Check In (4288:1920): the same rules as the person's own Check In, without the location, never a
     * second visit, and logged as an exception (REQ-F-46, REQ-NF-39).
     */
    public function checkIn(Request $request, CheckIns $checkIns, FacilitySessions $sessions, AuditLog $log): JsonResponse
    {
        $input = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);
        $person = User::query()->find($input['user_id']) ?? throw new ApiException('not_found', 404);
        $staff = $request->user('staff');

        // Staff see the open visit instead of a second one (4288:1695).
        if ($open = $sessions->activeFor($person)) {
            throw $this->alreadyInside($open->id, $open->started_at->toISOString());
        }
        // The visit and its log entry are saved together, or neither is.
        $session = DB::transaction(function () use ($checkIns, $person, $staff, $log) {
            [$session, $created] = $checkIns->start($person, $staff);
            if (! $created) {
                throw $this->alreadyInside($session->id, $session->started_at->toISOString());
            }
            $log->record('check_in.assisted', $session, null, null, null, $staff);

            return $session;
        });

        return response()->json(['session' => $sessions->data($session)], 201);
    }

    private function alreadyInside(int $id, string $startedAt): ApiException
    {
        return new ApiException('check_in_session_active', 409, ['session' => ['id' => $id, 'started_at' => $startedAt]]);
    }
}
