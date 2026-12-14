<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\AcademicTerm;
use App\Models\Authorization;
use App\Models\ImportedMembership;
use App\Models\User;
use App\Models\WaiverAcceptance;
use App\Services\AthleteLinks;
use App\Services\PrivacyNotice;
use App\Services\RegistrationLookup;
use App\Services\RegistrationPhoto;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use Throwable;

class PaidRegistrationController extends Controller
{
    private const PNG_PREFIX = 'data:image/png;base64,';

    /** A drawn signature is a few KB; the cap keeps the waiver row and the backups small (E-230). */
    private const MAX_SIGNATURE_BYTES = 100 * 1024;

    public function privacy(Request $request, PrivacyNotice $notice): JsonResponse
    {
        $payload = $notice->payload();
        $request->session()->put('registration_privacy_shown', $payload['version']);

        return response()->json($payload)->header('Cache-Control', 'no-store');
    }

    public function acknowledge(Request $request): Response
    {
        $input = $request->validate(['version' => ['required', 'string', Rule::in([config('registration.privacy_version')])]]);
        if ($request->session()->get('registration_privacy_shown') !== $input['version']) {
            throw new ApiException('registration_privacy_required', 403);
        }
        $request->session()->put('registration_privacy_accepted', $input['version']);

        return response()->noContent();
    }

    protected function requirePrivacy(Request $request): void
    {
        if ($request->session()->get('registration_privacy_accepted') !== config('registration.privacy_version')) {
            throw new ApiException('registration_privacy_required', 403);
        }
    }

    public function lookup(Request $request, RegistrationLookup $lookup, AthleteLinks $links): JsonResponse
    {
        $this->requirePrivacy($request);
        $input = $request->validate([
            'authorization_number' => ['required', 'string', 'max:20'],
            'locale' => ['sometimes', 'string', Rule::in(['es', 'en'])],
        ]);
        if (preg_match('/^\d{9}$/D', $input['authorization_number'])) {
            $record = $lookup->findStudent($input['authorization_number'], $request);
            // The roster email already has an account: sign in instead; nothing is sent or claimed (E-70).
            $result = $lookup->emailHasAccount($record->institutional_email)
                ? ['state' => 'renewal', 'masked_email' => $lookup->mask($record->institutional_email)]
                : ['state' => 'athlete', ...$links->send($record, $input['locale'] ?? 'es')];

            return response()->json($result)->header('Cache-Control', 'no-store');
        }

        return response()->json($lookup->result($lookup->find($input['authorization_number'], $request)))->header('Cache-Control', 'no-store');
    }

    public function waiver(Request $request): JsonResponse
    {
        $this->requirePrivacy($request);
        $input = $request->validate(['locale' => ['required', Rule::in(['es', 'en'])]]);
        $text = config('registration.waiver.'.$input['locale']);
        if (! config('registration.waiver.version') || ! is_string($text) || trim($text) === '') {
            throw new ApiException('registration_waiver_unavailable', 503);
        }

        return response()->json(['version' => config('registration.waiver.version'), 'text' => $text]);
    }

    public function complete(Request $request, RegistrationLookup $lookup, RegistrationPhoto $photos): JsonResponse
    {
        $this->requirePrivacy($request);
        $input = $this->validateCompletion($request, ['authorization_number' => ['required', 'string', 'max:20', 'not_regex:/^\d{9}$/']]);
        $membership = $lookup->find($input['authorization_number'], $request);
        if ($lookup->hasAccount($membership)) {
            return response()->json($lookup->result($membership));
        }
        // The original upload never enters storage. No claim or account exists before the JPEG is saved.
        $photo = $photos->save($request->file('photo'));
        try {
            $user = DB::transaction(function () use ($membership, $input, $photo, $lookup) {
                $membership = ImportedMembership::query()->lockForUpdate()->findOrFail($membership->id);
                $term = AcademicTerm::query()->lockForUpdate()->findOrFail($membership->academic_term_id);
                $membership->setRelation('academicTerm', $term);
                if (! $lookup->available($membership)) {
                    return null;
                }
                if ($lookup->hasAccount($membership)) {
                    return false;
                }
                $user = User::query()->create(['email' => $membership->email, 'password' => $input['password'], 'locale' => $input['locale']]);
                WaiverAcceptance::query()->create([
                    'user_id' => $user->id, 'full_name' => $membership->name, 'email' => $membership->email, ...$this->waiverFields($input),
                ]);
                Authorization::query()->create([
                    'user_id' => $user->id, 'academic_term_id' => $membership->academic_term_id, 'type' => 'paid', 'status' => 'active',
                    'imported_membership_id' => $membership->id, 'photo_path' => $photo, 'created_account' => true,
                ]);

                return $user;
            });
        } catch (Throwable $error) {
            $this->discardPhoto($photo);
            if ($error instanceof QueryException && $error->getCode() === '23505') {
                throw $lookup->failed($request);
            }
            throw $error;
        }
        if (! $user instanceof User) {
            $this->discardPhoto($photo);
            if ($user === false) {
                return response()->json($lookup->result($membership));
            }
            throw $lookup->failed($request);
        }

        return $this->signIn($request, $user);
    }

    /** The fields every registration path asks for in the final step (diagram 3), plus the number rules of that path. */
    protected function validateCompletion(Request $request, array $numberRules): array
    {
        if (! config('registration.waiver.version')) {
            throw new ApiException('registration_waiver_unavailable', 503);
        }
        $input = $request->validate([
            ...$numberRules,
            'password' => ['required', 'string', 'max:255', 'confirmed', Password::min(10)->uncompromised()],
            'password_confirmation' => ['required', 'string', 'max:255'],
            'photo' => [
                'bail', 'required', 'file', 'max:10240', 'mimetypes:image/jpeg,image/png,image/heic,image/heif',
            ],
            'waiver_accepted' => ['required', 'accepted'],
            'waiver_version' => ['required', 'string', Rule::in([config('registration.waiver.version')])],
            ...WaiverAcceptance::CONTACT_RULES,
            // The drawn signature as the canvas gives it, or the full name typed by a person who cannot draw (E-230).
            'signature' => ['nullable', 'required_without:signature_name', 'prohibits:signature_name', 'string', 'max:140000', 'starts_with:'.self::PNG_PREFIX],
            'signature_name' => ['nullable', 'required_without:signature', 'string', 'max:255'],
            'observations' => ['nullable', 'string', 'max:1000'],
            'locale' => ['required', Rule::in(['es', 'en'])],
        ]);
        if (isset($input['signature'])) {
            $png = base64_decode(substr($input['signature'], strlen(self::PNG_PREFIX)), true);
            if ($png !== false && strlen($png) > self::MAX_SIGNATURE_BYTES) {
                throw new ApiException('validation_failed', 422, ['signature' => ['max']]);
            }
            // The bytes must be a real PNG, whatever the prefix says.
            if ($png === false || $png === '' || (@getimagesizefromstring($png)[2] ?? null) !== IMAGETYPE_PNG) {
                throw new ApiException('validation_failed', 422, ['signature' => ['png']]);
            }
            $input['signature_png'] = base64_encode($png);
        }
        if (! config('registration.waiver.'.$input['locale'])) {
            throw new ApiException('registration_waiver_unavailable', 503);
        }

        return $input;
    }

    /** The waiver row both registration paths save: contact, text version, signature and observations (REQ-F-60). */
    protected function waiverFields(array $input): array
    {
        return [
            'emergency_contact_name' => $input['emergency_contact_name'], 'emergency_contact_phone' => $input['emergency_contact_phone'],
            'waiver_version' => $input['waiver_version'], 'accepted_at' => now(),
            'signature_png' => $input['signature_png'] ?? null, 'signature_name' => $input['signature_name'] ?? null,
            'observations' => $input['observations'] ?? null,
        ];
    }

    /** Start the same single-device User session as sign-in, after the account transaction committed. */
    protected function signIn(Request $request, User $user): JsonResponse
    {
        $user->forceFill(['remember_token' => Str::random(60)])->save();
        Auth::guard('web')->login($user, remember: true);
        $request->session()->regenerate();
        $user->forceFill(['current_session_id' => $request->session()->getId(), 'last_signed_in_at' => now()])->save();
        $request->session()->put('user_session_id', $user->current_session_id);
        $request->session()->forget(['registration_privacy_shown', 'registration_privacy_accepted']);

        return response()->json($user->profile(), 201);
    }

    protected function discardPhoto(string $path): void
    {
        RegistrationPhoto::discard($path);
    }
}
