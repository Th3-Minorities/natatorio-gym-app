<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\Authorization;
use App\Models\User;
use App\Services\RegistrationPhoto;
use App\Services\UserPhotoCleanup;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * "Actualizar foto" (#24). One upload, three cases from User::photoUpdate(): an athlete's new term (diagram 8) claims
 * the roster record with the photo; an authorization with no photo gets it; after a pending mark (REQ-F-94) the photo
 * waits in new_photo_path until Staff approve it (#178), so the mark and the Check In refusal stay. Each photo is a new
 * file: an authorization never points at another one's photo, because retention deletes photos by authorization.
 * A new term photo deletes the earlier terms' photos (E-135): only the current photo is kept.
 */
class PhotoUpdateController extends Controller
{
    public function store(Request $request, RegistrationPhoto $photos): JsonResponse
    {
        $request->validate([
            'photo' => ['bail', 'required', 'file', 'max:10240', 'mimetypes:image/jpeg,image/png,image/heic,image/heif'],
        ]);
        /** @var User $user */
        $user = $request->user('web');
        // Refuse before converting a photo nobody needs.
        if ($user->photoUpdate() === null) {
            throw new ApiException('photo_update_not_needed', 409);
        }

        $path = $photos->save($request->file('photo'));
        try {
            $replaced = DB::transaction(fn () => $this->apply($user, $path));
        } catch (Throwable $error) {
            $this->discard($path);
            // Two claims of the same record in the same term: the unique index lets one through.
            if ($error instanceof QueryException && $error->getCode() === '23505') {
                throw new ApiException('photo_update_not_needed', 409);
            }
            throw $error;
        }
        // Queued inside the transaction, deleted after the commit; a failed delete is retried by the scheduler.
        if ($replaced !== []) {
            app(UserPhotoCleanup::class)->deletePending($replaced);
        }

        return response()->json($user->profile());
    }

    /**
     * Saves the photo where the case needs it, under the same locks as the claims, and queues the files it replaces.
     *
     * @return list<string> the replaced files, to delete after the commit
     */
    private function apply(User $user, string $path): array
    {
        User::query()->whereKey($user->id)->lockForUpdate()->first();
        $current = $user->currentAuthorization();
        if ($current !== null) {
            $current = Authorization::query()->whereKey($current->id)->lockForUpdate()->first();
            if ($current->photo_path === null) {
                $current->forceFill(['photo_path' => $path])->save();

                return [];
            }
            if ($current->photo_pending_at !== null) {
                $replaced = $current->new_photo_path;
                $current->forceFill(['new_photo_path' => $path])->save();

                return $this->queue($replaced === null ? [] : [$replaced]);
            }
            throw new ApiException('photo_update_not_needed', 409);
        }

        // The roster record first, as every claim locks it (AthleteLinks).
        $claim = $user->newTermClaim(lock: true) ?? throw new ApiException('photo_update_not_needed', 409);
        [$record, $term] = $claim;
        $new = Authorization::query()->create([
            'user_id' => $user->id, 'academic_term_id' => $term->id, 'type' => 'athlete', 'status' => 'active',
            'roster_record_id' => $record->id, 'photo_path' => $path, 'created_account' => false,
        ]);

        // E-135: the earlier terms' photos go now; their authorizations stay with no photo.
        $earlier = Authorization::query()->where('user_id', $user->id)->whereKeyNot($new->id)
            ->where(fn ($query) => $query->whereNotNull('photo_path')->orWhereNotNull('new_photo_path'))
            ->lockForUpdate()->get(['id', 'photo_path', 'new_photo_path']);
        if ($earlier->isEmpty()) {
            return [];
        }
        Authorization::query()->whereKey($earlier->modelKeys())->update(['photo_path' => null, 'new_photo_path' => null]);

        return $this->queue($earlier->pluck('photo_path')->merge($earlier->pluck('new_photo_path'))->filter()->unique()->values()->all());
    }

    /**
     * @param  list<string>  $paths
     * @return list<string>
     */
    private function queue(array $paths): array
    {
        if ($paths !== []) {
            DB::table('pending_photo_deletions')->insert(array_map(fn ($path) => ['path' => $path], $paths));
        }

        return $paths;
    }

    /** Files leave only through the queue, so a failed delete is retried by the scheduler. */
    private function discard(string $path): void
    {
        DB::table('pending_photo_deletions')->insert(['path' => $path]);
        app(UserPhotoCleanup::class)->deletePending([$path]);
    }
}
