<?php

namespace App\Console\Commands;

use App\Models\AuditLogEntry;
use App\Models\Authorization;
use App\Models\DailyVisitTotal;
use App\Models\FacilitySession;
use App\Models\Import;
use App\Models\ImportedMembership;
use App\Models\ManualVisitCount;
use App\Models\RosterRecord;
use App\Models\StaffAccount;
use App\Models\User;
use App\Services\UserAccountDeletion;
use App\Services\UserPhotoCleanup;
use App\Services\VisitStatistics;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

class DeleteExpiredData extends Command
{
    /** Years a record is kept; the store sync reads no order older than this, so a deleted order never comes back. */
    public const RETENTION_YEARS = 5;

    protected $signature = 'data:prune';

    protected $description = 'Delete records whose five-year retention period has ended';

    public function handle(UserAccountDeletion $deletion, VisitStatistics $statistics): int
    {
        $cutoff = now()->subYears(self::RETENTION_YEARS);

        // Check account activity before pruning visits, so the last Check In is still available.
        User::query()->whereNull('deleted_at')
            ->whereRaw('COALESCE(last_signed_in_at, created_at) <= ?', [$cutoff])
            ->whereNotExists(fn (Builder $query) => $query->selectRaw('1')->from('facility_sessions')
                ->whereColumn('facility_sessions.user_id', 'users.id')->where('started_at', '>', $cutoff))
            ->eachById(fn (User $user) => $deletion->delete($user, $cutoff));

        $photos = DB::transaction(function () use ($cutoff, $statistics) {
            // The five years count from the last deactivation (E-145, E-150); an active account is never deleted.
            $staff = StaffAccount::query()->whereNotNull('deactivated_at')
                ->where('deactivated_at', '<=', $cutoff)
                ->lockForUpdate()->get();

            // In the same transaction: if a day cannot be counted, no visit is deleted.
            $this->saveDailyTotals($statistics, $cutoff);
            FacilitySession::query()->where('created_at', '<=', $cutoff)->delete();
            ManualVisitCount::query()->where('created_at', '<=', $cutoff)->delete();

            // Visits point to authorizations with SET NULL, so they go first.
            $expiredAuthorizations = Authorization::query()->where('created_at', '<=', $cutoff)->lockForUpdate()->get(['id', 'photo_path', 'new_photo_path']);
            $photos = Authorization::photoPaths($expiredAuthorizations);
            if ($photos !== []) {
                DB::table('pending_photo_deletions')->insert(array_map(fn ($path) => ['path' => $path], $photos));
            }
            Authorization::query()->whereIn('id', $expiredAuthorizations->pluck('id'))->delete();

            // Detach only in this job; ordinary deletes still obey the restrictive foreign keys.
            $imports = Import::query()->where('created_at', '<=', $cutoff)->lockForUpdate()->pluck('id');
            DB::table('imported_memberships')->whereIn('import_id', $imports)->update(['import_id' => null]);
            Import::query()->whereIn('id', $imports)->delete();
            // Orders stay while an authorization still points to them; unclaimed ones go with the period.
            ImportedMembership::query()->where('created_at', '<=', $cutoff)
                ->whereNotExists(fn (Builder $query) => $query->selectRaw('1')->from('authorizations')
                    ->whereColumn('authorizations.imported_membership_id', 'imported_memberships.id'))
                ->delete();
            $roster = RosterRecord::query()->where('removed_at', '<=', $cutoff)->lockForUpdate()->pluck('id');
            DB::table('authorizations')->whereIn('roster_record_id', $roster)->update(['roster_record_id' => null]);
            RosterRecord::query()->whereIn('id', $roster)->delete();
            // Query deletes intentionally bypass the audit model's normal immutability events.
            AuditLogEntry::query()->where('created_at', '<=', $cutoff)->delete();

            foreach ($staff as $account) {
                DB::table('staff_password_reset_tokens')->whereRaw('lower(email) = lower(?)', [$account->email])->delete();
                $account->delete();
            }
            // daily_visit_totals are permanent. Active users keep their waiver, contact and photo.

            return $photos;
        });

        // Files are removed only once their database references have been committed.
        if ($photos !== []) {
            try {
                app(UserPhotoCleanup::class)->deletePending($photos);
            } catch (Throwable $error) {
                // The paths stay queued for the next run.
                report($error);
            }
        }

        return self::SUCCESS;
    }

    /**
     * Saves the totals of each day about to lose visits, with no personal data, kept forever (E-133). A day is
     * counted once, just before its first visits go, so every late paper-log entry and every void is already in.
     * A saved day is never counted again, because part of its visits may be gone by then.
     */
    private function saveDailyTotals(VisitStatistics $statistics, Carbon $cutoff): void
    {
        $last = array_filter([
            FacilitySession::query()->where('created_at', '<=', $cutoff)->max('started_at'),
            ManualVisitCount::query()->where('created_at', '<=', $cutoff)->max('starts_at'),
        ]);
        if ($last === []) {
            return;
        }
        // From the first day with visits, so the saved days have no gaps and old reports know where the totals end.
        $first = array_filter([FacilitySession::query()->min('started_at'), ManualVisitCount::query()->min('starts_at')]);
        $day = fn (string $time): CarbonImmutable => CarbonImmutable::parse($time)->setTimezone('America/Puerto_Rico')->startOfDay();
        $from = min(array_map($day, $first));
        // A visit starts before it is saved, so its day is at most the cutoff's day; the cap guards against bad data.
        $through = min(max(array_map($day, $last)), $day($cutoff->toIso8601String()));
        $saved = DailyVisitTotal::query()->whereBetween('day', [$from->toDateString(), $through->toDateString()])
            ->pluck('day')->map(fn ($saved): string => (string) $saved)->flip();

        for ($date = $from; $date <= $through; $date = $date->addDay()) {
            if (! $saved->has($date->toDateString())) {
                DailyVisitTotal::query()->create(['day' => $date->toDateString(), 'totals' => $statistics->dayTotals($date)]);
            }
        }
    }
}
