<?php

namespace App\Support;

use Closure;
use Illuminate\Contracts\Cache\Repository;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * Answers that are the same for everyone, kept a short time in the "answers" cache store (config/cache.php), because
 * every phone and the dashboard ask for them every 25 seconds. A kept answer is used only while none of the data it
 * comes from has changed since it was worked out.
 */
class Answers
{
    /** Visits started or ended by hand (Check In, check-out, a Staff correction). */
    public const SESSIONS = 'sessions_changed_at';

    /** The schedule slots (A-10). */
    public const SCHEDULE = 'schedule_changed_at';

    /** Paper-log entries added or voided (A-17). */
    public const MANUAL_ENTRIES = 'manual_entries_changed_at';

    public static function store(): Repository
    {
        return Cache::store('answers');
    }

    /**
     * The kept answer for $key, or $work's, kept for $seconds. The time is taken before $work reads anything, so an
     * answer worked out while a change was being saved is older than the change and is not used again.
     *
     * @template T
     *
     * @param  list<string>  $sources
     * @param  Closure(): T  $work
     * @return T
     */
    public static function remember(string $key, int $seconds, array $sources, Closure $work): mixed
    {
        $store = self::store();
        $kept = $store->get($key);
        $changed = max(array_map(fn (string $source) => (float) $store->get($source, 0), $sources));
        if (is_array($kept) && ($kept['at'] ?? 0) > $changed) {
            return $kept['value'];
        }

        $at = microtime(true);
        $value = $work();
        $store->put($key, ['at' => $at, 'value' => $value], $seconds);

        return $value;
    }

    /** After the transaction commits. Kept longer than any answer (1 hour at most), so no older answer outlives it. */
    public static function changed(string $source): void
    {
        DB::afterCommit(fn () => self::store()->put($source, microtime(true), 7200));
    }
}
