<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\AcademicTerm;
use App\Models\Authorization;
use App\Models\User;
use App\Services\AthleteLinks;
use App\Services\RegistrationLookup;
use App\Services\RegistrationPhoto;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * The page the "Soy atleta" email opens (N-05 for an existing account, diagram 7, REQ-F-80). The link names the
 * account that asked, so opening it needs no sign-in and never signs anyone in. The page asks only for the photo,
 * then links the record and creates the athlete authorization for the current term (E-69).
 */
class AthleteLinkController extends Controller
{
    public function validateLink(Request $request, AthleteLinks $links, RegistrationLookup $lookup): JsonResponse
    {
        $input = $request->validate(['token' => ['required', 'string', 'max:255']]);
        $link = $links->usable($input['token'], purpose: 'athlete_link');
        $account = User::query()->whereNull('deleted_at')->find($link->user_id) ?? throw new ApiException('athlete_link_invalid', 422);

        // The page names the account that receives the access (N-05, 4816:15052).
        return response()->json(['name' => $link->rosterRecord->name, 'account_email' => $lookup->mask($account->email)])
            ->header('Cache-Control', 'no-store');
    }

    public function complete(Request $request, AthleteLinks $links, RegistrationLookup $lookup, RegistrationPhoto $photos): JsonResponse
    {
        $input = $request->validate([
            'token' => ['required', 'string', 'max:255'],
            'photo' => ['bail', 'required', 'file', 'max:10240', 'mimetypes:image/jpeg,image/png,image/heic,image/heif'],
        ]);
        // Every refusal before the photo is saved, so a dead link stores nothing.
        $links->usable($input['token'], purpose: 'athlete_link');
        $photo = $photos->save($request->file('photo'));
        try {
            $saved = DB::transaction(function () use ($input, $photo, $links) {
                // The roster record, then the link (usable() locks them in that order), then the account.
                $link = $links->usable($input['token'], lock: true, purpose: 'athlete_link');
                $account = User::query()->lockForUpdate()->find($link->user_id);
                if ($account === null || $account->deleted_at !== null) {
                    throw new ApiException('athlete_link_invalid', 422);
                }
                if ($account->currentAuthorization() !== null) {
                    return 'active';
                }
                $term = AcademicTerm::current();
                if ($term === null) {
                    return 'no_term';
                }
                $created = Authorization::query()->create([
                    'user_id' => $account->id, 'academic_term_id' => $term->id, 'type' => 'athlete', 'status' => 'active',
                    'roster_record_id' => $link->roster_record_id, 'photo_path' => $photo, 'created_account' => false,
                ]);
                $link->forceFill(['used_at' => now()])->save();

                return [$account, RegistrationPhoto::releaseOlder($account->id, $created->id)];
            });
        } catch (Throwable $error) {
            RegistrationPhoto::discard($photo);
            if ($error instanceof QueryException && $error->getCode() === '23505') {
                throw str_contains($error->getMessage(), 'authorizations_one_active_per_user_and_term')
                    ? new ApiException('authorization_active', 409)
                    : new ApiException('roster_record_claimed', 422, ['contact_number' => [$lookup->contactNumber()]]);
            }
            throw $error;
        }
        if (! is_array($saved)) {
            RegistrationPhoto::discard($photo);
            // No current term: there is no term to authorize the athlete for.
            throw $saved === 'active' ? new ApiException('authorization_active', 409) : new ApiException('conflict', 409);
        }
        [$saved, $released] = $saved;
        RegistrationPhoto::deleteReleased($released);

        // Continue when this device is signed in to that account, Sign in otherwise (screen map, N-05).
        $current = $request->user('web');
        $signedIn = $current !== null && $current->id === $saved->id
            && $request->session()->get('user_session_id') === $saved->current_session_id;

        return response()->json(['signed_in' => $signedIn], 201);
    }
}
