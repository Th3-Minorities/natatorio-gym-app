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
        if ($replaced !== null) {
            $this->discard($replaced);
        }

        return response()->json($user->profile());
    }

    /** Saves the photo where the case needs it, under the same locks as the claims, and returns a replaced file. */
    private function apply(User $user, string $path): ?string
    {
        User::query()->whereKey($user->id)->lockForUpdate()->first();
        $current = $user->currentAuthorization();
        if ($current !== null) {
            $current = Authorization::query()->whereKey($current->id)->lockForUpdate()->first();
            if ($current->photo_path === null) {
                $current->forceFill(['photo_path' => $path])->save();

                return null;
            }
            if ($current->photo_pending_at !== null) {
                $replaced = $current->new_photo_path;
                $current->forceFill(['new_photo_path' => $path])->save();

                return $replaced;
            }
            throw new ApiException('photo_update_not_needed', 409);
        }

        // The roster record first, as every claim locks it (AthleteLinks).
        $claim = $user->newTermClaim(lock: true) ?? throw new ApiException('photo_update_not_needed', 409);
        [$record, $term] = $claim;
        Authorization::query()->create([
            'user_id' => $user->id, 'academic_term_id' => $term->id, 'type' => 'athlete', 'status' => 'active',
            'roster_record_id' => $record->id, 'photo_path' => $path, 'created_account' => false,
        ]);

        return null;
    }

    /** Files leave only through the queue, so a failed delete is retried by the scheduler. */
    private function discard(string $path): void
    {
        DB::table('pending_photo_deletions')->insert(['path' => $path]);
        app(UserPhotoCleanup::class)->deletePending([$path]);
    }
}
