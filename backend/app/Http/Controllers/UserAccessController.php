<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\AcademicTerm;
use App\Models\Authorization;
use App\Models\User;
use App\Models\WaiverAcceptance;
use App\Services\AuditLog;
use App\Services\CheckIns;
use App\Services\StaffPeople;
use App\Services\UserAccountDeletion;
use App\Services\UserPhotoCleanup;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * A-08 "Cuentas" (Figma 107:1560, #27): an Administrator finds a User account, sees its authorizations by term,
 * grants or revokes one by hand with a reason (REQ-F-87, E-86, E-120), releases a claimed Authorization Number (A-09,
 * REQ-F-74) and deletes the account when the person asks (G-23).
 */
class UserAccessController extends Controller
{
    /** Most accounts a search answers with, as on S-03. */
    private const MAX_MATCHES = 10;

    /** Accounts by part of the name or the email. Deleted accounts have neither and never match. */
    public function index(Request $request): JsonResponse
    {
        $input = $request->validate(['search' => ['required', 'string', 'max:255']]);
        $like = '%'.addcslashes(trim($input['search']), '%_\\').'%';

        $users = User::query()->whereNull('deleted_at')
            ->where(fn ($query) => $query->where('email', 'ilike', $like)
                ->orWhereIn('id', WaiverAcceptance::query()->where('full_name', 'ilike', $like)->select('user_id')))
            ->orderBy('id')->limit(self::MAX_MATCHES)->get();

        return response()->json(['accounts' => $users->map(fn (User $user) => $this->account($user))->values()->all()]);
    }

    /**
     * "Revocar" (107:1791): the Gym ID stops at once and an open visit stays open until it ends (team decision 2026-12-09,
     * recorded as E-206). The row and its number stay; only an active, non-athlete authorization of a term that has
     * not ended can be revoked: athletes leave through the roster (A-05), which can be undone.
     */
    public function revoke(Request $request, int $authorization, AuditLog $log): JsonResponse
    {
        $input = $request->validate(['reason' => ['required', 'string', 'min:10', 'max:1000']]);

        $user = DB::transaction(function () use ($authorization, $input, $log) {
            $row = Authorization::query()->whereKey($authorization)->lockForUpdate()->first()
                ?? throw new ApiException('not_found', 404);
            if ($row->type === 'athlete' || $row->status !== 'active' || $row->academicTerm->ends_on->lt(today())) {
                throw new ApiException('conflict', 409);
            }
            $before = ['status' => 'active', 'reason' => $row->reason];
            $row->forceFill(['status' => 'revoked', 'reason' => $input['reason']])->save();
            $log->record('authorization.revoke', $row, $before, ['status' => 'revoked', 'reason' => $input['reason']], $input['reason']);

            return $row->user;
        });

        return response()->json(['account' => $this->account($user)]);
    }

    /**
     * "Dar acceso manual" (107:1761): until the end of a term that has not ended (REQ-F-87), with a reason (E-86) and
     * student or employee for statistics (E-148). One active authorization per account and term (E-68, E-94).
     */
    public function grant(Request $request, int $user, AuditLog $log): JsonResponse
    {
        $input = $request->validate([
            'academic_term_id' => ['required', 'integer', 'min:1'],
            'member_group' => ['required', 'string', 'in:student,employee'],
            'reason' => ['required', 'string', 'min:10', 'max:1000'],
        ]);

        try {
            $person = $this->grantLocked($user, $input, $log);
        } catch (QueryException $error) {
            // A claim or reinstate for the same term won the race: the one-active-per-term index refused this row (E-68).
            throw $error->getCode() === '23505' ? new ApiException('grant_authorization_active', 409) : $error;
        }

        return response()->json(['account' => $this->account($person)], 201);
    }

    /** @param  array{academic_term_id: int, member_group: string, reason: string}  $input */
    private function grantLocked(int $user, array $input, AuditLog $log): User
    {
        return DB::transaction(function () use ($user, $input, $log) {
            // The account lock serializes two grants for the same person.
            $person = User::query()->whereNull('deleted_at')->whereKey($user)->lockForUpdate()->first()
                ?? throw new ApiException('not_found', 404);
            $term = AcademicTerm::query()->find($input['academic_term_id']) ?? throw new ApiException('not_found', 404);
            if ($term->ends_on->lt(today())) {
                throw new ApiException('term_ended', 409);
            }
            if (Authorization::query()->where('user_id', $person->id)->where('academic_term_id', $term->id)->where('status', 'active')->exists()) {
                throw new ApiException('grant_authorization_active', 409);
            }
            $row = Authorization::query()->create([
                'user_id' => $person->id, 'academic_term_id' => $term->id, 'type' => 'manual', 'status' => 'active',
                'member_group' => $input['member_group'], 'reason' => $input['reason'],
            ]);
            $log->record('authorization.grant', $row, null, [
                'user_id' => $person->id, 'term' => $term->name, 'member_group' => $input['member_group'], 'status' => 'active',
            ], $input['reason']);

            return $person;
        });
    }

    /**
     * A-09 (108:1782): who claimed an Authorization Number. Any length, letters allowed (E-128). A POST with the number
     * in the body, so it never reaches the access logs or the browser history.
     */
    public function claim(Request $request): JsonResponse
    {
        $input = $request->validate(['number' => ['required', 'string', 'max:20', 'alpha_num:ascii']]);

        $row = $this->claimed($input['number']) ?? throw new ApiException('number_not_claimed', 404);
        $email = $row->user->email;

        return response()->json(['claim' => [
            'id' => $row->id,
            'number' => $row->importedMembership->authorization_number,
            'term' => $row->academicTerm->name,
            'name' => WaiverAcceptance::query()->where('user_id', $row->user_id)->value('full_name'),
            'masked_email' => StaffPeople::mask($email),
            'claimed_at' => $row->created_at->toIso8601String(),
            // Only an active authorization of a term that has not ended is released (team decision 2026-12-09).
            'releasable' => $this->releasable($row),
        ]]);
    }

    /**
     * "Liberar autorización" (108:1776): deletes only that authorization and its photos (the term photo and one waiting
     * for approval); the account and its history stay, also when it was the only one (REQ-F-74, E-87, E-106). An open visit keeps counting with no authorization.
     * Only an active authorization is released; a revoked or expired one keeps its number.
     */
    public function release(int $authorization, AuditLog $log, UserPhotoCleanup $cleanup): Response
    {
        $photos = DB::transaction(function () use ($authorization, $log) {
            $row = Authorization::query()->whereKey($authorization)->where('type', 'paid')->lockForUpdate()->first()
                ?? throw new ApiException('number_not_claimed', 404);
            // A revoked number stays claimed, so a refunded order cannot be claimed again (team decision 2026-12-09).
            if (! $this->releasable($row)) {
                throw new ApiException('authorization_not_active', 409);
            }
            $before = [
                'number' => $row->importedMembership->authorization_number, 'user_id' => $row->user_id,
                'term' => $row->academicTerm->name, 'status' => $row->status,
            ];
            $row->delete();
            $log->record('authorization.release', $row, $before);
            $photos = Authorization::photoPaths([$row]);
            if ($photos !== []) {
                DB::table('pending_photo_deletions')->insert(array_map(fn ($path) => ['path' => $path], $photos));
            }

            return $photos;
        });

        // The files go once the row is gone; the scheduler retries a failure.
        if ($photos !== []) {
            $cleanup->deletePending($photos);
        }

        return response()->noContent();
    }

    private function releasable(Authorization $row): bool
    {
        return $row->status === 'active' && ! $row->academicTerm->ends_on->lt(today());
    }

    private function claimed(string $number): ?Authorization
    {
        return Authorization::query()->where('type', 'paid')
            ->whereHas('importedMembership', fn ($query) => $query->whereRaw('upper(authorization_number) = ?', [Str::upper($number)]))
            ->with(['user', 'academicTerm', 'importedMembership'])->first();
    }

    /** "Eliminar cuenta" (107:1863): the same deletion as the person's own (U-05), refused while access is active. */
    public function destroy(int $user, UserAccountDeletion $deletion, AuditLog $log): Response
    {
        $person = User::query()->whereNull('deleted_at')->find($user) ?? throw new ApiException('not_found', 404);

        $deletion->delete($person, whileLocked: fn () => $log->record('user.delete', $person));

        return response()->noContent();
    }

    /** @return array<string, mixed> */
    private function account(User $user): array
    {
        $today = today();
        $authorizations = Authorization::query()->select('authorizations.*')
            ->join('academic_terms', 'academic_terms.id', '=', 'authorizations.academic_term_id')
            ->where('authorizations.user_id', $user->id)->with(['academicTerm', 'importedMembership'])
            ->orderByDesc('academic_terms.starts_on')->orderByDesc('authorizations.id')->get();

        $rows = $authorizations->map(function (Authorization $authorization) use ($today) {
            $term = $authorization->academicTerm;
            $ended = $term->ends_on->lt($today);

            return [
                'id' => $authorization->id,
                'term' => $term->name,
                'ends_on' => $term->ends_on->toDateString(),
                'origin' => StaffPeople::type($authorization->type, CheckIns::memberGroup($authorization)),
                // Vencida: active in a term that has ended (107:1560).
                'status' => $authorization->status === 'revoked' ? 'revoked' : ($ended ? 'expired' : 'active'),
                'revocable' => $authorization->status === 'active' && ! $ended && $authorization->type !== 'athlete',
                // "Liberar número" (107:1560) opens A-09 with this number.
                'number' => $authorization->importedMembership?->authorization_number,
            ];
        });

        return [
            'id' => $user->id,
            'name' => WaiverAcceptance::query()->where('user_id', $user->id)->value('full_name'),
            'email' => $user->email,
            'photo_pending' => $user->currentAuthorization()?->photo_pending_at !== null,
            'authorizations' => $rows->values()->all(),
        ];
    }
}
