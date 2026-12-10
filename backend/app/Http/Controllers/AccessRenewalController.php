<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\AcademicTerm;
use App\Models\Authorization;
use App\Models\ImportedMembership;
use App\Models\User;
use App\Services\AthleteLinks;
use App\Services\RegistrationLookup;
use App\Services\RegistrationPhoto;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Throwable;

/**
 * U-07, U-08 and U-06 for a signed-in User with no active authorization (diagrams 6 and 7, REQ-F-20, REQ-F-23,
 * #24): the status, renewal with a new Authorization Number, and "Soy atleta". The account and its email stay;
 * each new authorization gets its own photo file.
 */
class AccessRenewalController extends Controller
{
    /** expired when the latest authorization is still active but its term ended; none for any other cause (E-67). */
    public function show(Request $request, RegistrationLookup $lookup): JsonResponse
    {
        $user = $request->user('web');

        return response()->json(['status' => $this->status($user), 'contact_number' => $lookup->contactNumber()]);
    }

    public function renewalLookup(Request $request, RegistrationLookup $lookup): JsonResponse
    {
        $user = $request->user('web');
        $input = $request->validate(['authorization_number' => ['required', 'string', 'max:20']]);
        $this->refuseActive($user);
        $membership = $lookup->find($input['authorization_number'], $request);

        // Any payment email is accepted: having the number is the proof (E-70).
        return response()->json([
            'masked_email' => $lookup->mask($membership->email),
            'same_email' => Str::lower($membership->email) === Str::lower((string) $user->email),
            // "Término" on the "Autorización encontrada" card (U-08, 4643:4618).
            'term' => $membership->academicTerm->name,
        ])->header('Cache-Control', 'no-store');
    }

    public function renewalComplete(Request $request, RegistrationLookup $lookup, RegistrationPhoto $photos): JsonResponse
    {
        $user = $request->user('web');
        $input = $request->validate([
            'authorization_number' => ['required', 'string', 'max:20'],
            'photo' => ['bail', 'required', 'file', 'max:10240', 'mimetypes:image/jpeg,image/png,image/heic,image/heif'],
        ]);
        $this->refuseActive($user);
        $membership = $lookup->find($input['authorization_number'], $request);
        // The original upload never enters storage. No claim exists before the JPEG is saved.
        $photo = $photos->save($request->file('photo'));
        try {
            $saved = DB::transaction(function () use ($user, $membership, $photo, $lookup) {
                // The user first, so two renewals of the same account wait for each other.
                $account = User::query()->lockForUpdate()->findOrFail($user->id);
                if ($account->currentAuthorization() !== null) {
                    return 'active';
                }
                $membership = ImportedMembership::query()->lockForUpdate()->findOrFail($membership->id);
                $membership->setRelation('academicTerm', AcademicTerm::query()->lockForUpdate()->findOrFail($membership->academic_term_id));
                if (! $lookup->available($membership)) {
                    return 'unavailable';
                }
                $created = Authorization::query()->create([
                    'user_id' => $account->id, 'academic_term_id' => $membership->academic_term_id, 'type' => 'paid', 'status' => 'active',
                    'imported_membership_id' => $membership->id, 'photo_path' => $photo, 'created_account' => false,
                ]);

                return RegistrationPhoto::releaseOlder($account->id, $created->id);
            });
        } catch (Throwable $error) {
            RegistrationPhoto::discard($photo);
            throw $this->claimRace($error, $lookup, $request) ?? $error;
        }
        if (! is_array($saved)) {
            RegistrationPhoto::discard($photo);
            throw $saved === 'active' ? $this->active() : $lookup->failed($request);
        }
        RegistrationPhoto::deleteReleased($saved);

        return response()->json($user->fresh()->profile(), 201);
    }

    /** U-06: sends the link to the roster email; nothing is linked until it is opened (E-58, REQ-F-80). */
    public function athleteLookup(Request $request, RegistrationLookup $lookup, AthleteLinks $links): JsonResponse
    {
        $user = $request->user('web');
        $input = $request->validate([
            'student_number' => ['required', 'string', 'digits:9'],
            'locale' => ['sometimes', 'string', Rule::in(['es', 'en'])],
        ]);
        $this->refuseActive($user);
        $record = $lookup->findUnclaimedStudent($input['student_number'], $request);

        return response()->json($links->send($record, $input['locale'] ?? $user->locale ?? 'es', $user))->header('Cache-Control', 'no-store');
    }

    private function status(User $user): string
    {
        if ($user->currentAuthorization() !== null) {
            return 'active';
        }
        $latest = Authorization::query()->join('academic_terms', 'academic_terms.id', '=', 'authorizations.academic_term_id')
            ->where('authorizations.user_id', $user->id)->orderByDesc('academic_terms.starts_on')->orderByDesc('authorizations.id')
            ->first(['authorizations.status', 'academic_terms.ends_on']);

        return $latest !== null && $latest->status === 'active' && $latest->ends_on < today()->toDateString() ? 'expired' : 'none';
    }

    private function refuseActive(User $user): void
    {
        if ($user->currentAuthorization() !== null) {
            throw $this->active();
        }
    }

    private function active(): ApiException
    {
        return new ApiException('authorization_active', 409);
    }

    /** A unique index refused the claim: the number was claimed meanwhile, or the account got access meanwhile. */
    private function claimRace(Throwable $error, RegistrationLookup $lookup, Request $request): ?ApiException
    {
        if (! $error instanceof QueryException || $error->getCode() !== '23505') {
            return null;
        }

        return str_contains($error->getMessage(), 'authorizations_one_active_per_user_and_term') ? $this->active() : $lookup->failed($request);
    }
}
