<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\Authorization;
use App\Models\User;
use App\Models\WaiverAcceptance;
use App\Services\AuditLog;
use App\Services\CheckIns;
use App\Services\StaffPeople;
use App\Services\UserAccountDeletion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;

/**
 * A-08 "Cuentas" (Figma 107:1560, #27): an Administrator finds a User account, sees its authorizations by term,
 * revokes one by hand with a reason (REQ-F-87, E-86, E-120) and deletes the account when the person asks (G-23).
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
