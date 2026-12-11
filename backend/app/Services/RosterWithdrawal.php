<?php

namespace App\Services;

use App\Models\Authorization;
use App\Models\RosterRecord;
use Closure;
use Illuminate\Database\Eloquent\Builder;

/** The withdrawal of an athlete from the roster (A-05 "Retirar", E-93), shared by the screen and by a restore. */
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

    /** The athlete's authorizations in terms that have not ended. */
    public function authorizations(RosterRecord $athlete): Builder
    {
        return Authorization::query()->select('authorizations.*')
            ->join('academic_terms', 'academic_terms.id', '=', 'authorizations.academic_term_id')
            ->where('authorizations.roster_record_id', $athlete->id)
            ->where('academic_terms.ends_on', '>=', today()->toDateString());
    }
}
