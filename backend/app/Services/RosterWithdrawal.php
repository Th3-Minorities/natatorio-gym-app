<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Authorization;
use App\Models\RosterRecord;
use Closure;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;

/** The withdrawal of an athlete from the roster (A-05 "Retirar", E-93) and its undo, shared by the screen, a restore and a pasted list. */
class RosterWithdrawal
{
    /** The reason a withdrawal writes on the authorizations it revokes (E-93). */
    public const REMOVED = 'removed from roster';

    /**
     * Marks the athlete withdrawn and revokes the athlete's active authorizations of the current and later terms, so
     * the Gym ID and Check In stop at once. The caller holds the transaction and the row lock. $audit receives the
     * entry's before and after values, which list the authorizations revoked so reinstating can be traced back to them.
     *
     * @param  Closure(array, array): mixed  $audit
     */
    public function withdraw(RosterRecord $athlete, Closure $audit): void
    {
        $athlete->forceFill(['removed_at' => now()])->save();
        $ids = $this->authorizations($athlete)->where('authorizations.status', 'active')->pluck('authorizations.id')->all();
        Authorization::query()->whereKey($ids)
            ->update(['status' => 'revoked', 'reason' => self::REMOVED, 'updated_at' => now()]);
        $audit(
            ['status' => 'active', 'authorizations' => (object) array_fill_keys($ids, 'active')],
            ['status' => 'withdrawn', 'authorizations' => (object) array_fill_keys($ids, 'revoked')],
        );
    }

    /**
     * Reinstates a withdrawn athlete (A-05 "Restituir", E-95, and a pasted list, E-233): the authorizations the
     * withdrawal revoked become active again, unless the person already has an active one in that term (E-94). The
     * caller holds the transaction and the row lock; $audit receives the roster.reinstate entry's before and after.
     * A pasted list sets $nameAthlete, so a refusal says which of its athletes stopped the save.
     *
     * @param  Closure(array, array): mixed  $audit
     */
    public function reinstate(RosterRecord $athlete, Closure $audit, bool $nameAthlete = false): void
    {
        $revoked = $this->revoked($athlete);
        foreach ($revoked as $authorization) {
            $this->refuseSecondActive($authorization, $nameAthlete ? $athlete : null);
            $authorization->forceFill(['status' => 'active', 'reason' => null])->save();
        }
        $athlete->forceFill(['removed_at' => null])->save();
        $ids = $revoked->modelKeys();
        $audit(
            ['status' => 'withdrawn', 'authorizations' => (object) array_fill_keys($ids, 'revoked')],
            ['status' => 'active', 'authorizations' => (object) array_fill_keys($ids, 'active')],
        );
    }

    /** @return Collection<int, Authorization> the authorizations the withdrawal revoked, in terms that have not ended */
    public function revoked(RosterRecord $athlete): Collection
    {
        return $this->authorizations($athlete)->where('authorizations.status', 'revoked')
            ->where('authorizations.reason', self::REMOVED)->with('academicTerm')->get();
    }

    public function refuseSecondActive(Authorization $authorization, ?RosterRecord $named = null): void
    {
        $other = Authorization::query()->where('user_id', $authorization->user_id)
            ->where('academic_term_id', $authorization->academic_term_id)->where('status', 'active')->exists();
        if ($other) {
            $details = ['term' => ['name' => $authorization->academicTerm->name]];
            if ($named !== null) {
                $details['athlete'] = ['id' => $named->id, 'name' => $named->name];
            }
            throw new ApiException('roster_reinstate_active_authorization', 409, $details);
        }
    }

    /** The athlete's authorizations in terms that have not ended. */
    public function authorizations(RosterRecord $athlete): Builder
    {
        return Authorization::query()->select('authorizations.*')
            ->join('academic_terms', 'academic_terms.id', '=', 'authorizations.academic_term_id')
            ->where('authorizations.roster_record_id', $athlete->id)
            ->where('academic_terms.ends_on', '>=', today()->toDateString());
    }
}
