<?php

namespace App\Services;

use App\Exceptions\StoreSyncFailed;
use App\Models\Import;
use App\Models\ImportedMembership;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * REQ-F-97: a number the app does not have makes it read the orders changed since the last run, then look again.
 * Known limit: the ask reads the newest page of orders, and before any sync has run it reads none and answers that
 * the store is unavailable; a number that is not there waits for the next scheduled sync or "Sync now".
 */
class WooCommerceMembershipStore implements MembershipStore
{
    public function __construct(private StoreSync $sync) {}

    public function find(string $authorizationNumber, float $seconds): ?ImportedMembership
    {
        $last = Import::query()->max('created_at');
        if ($last === null) {
            // Not a "no": the app has nothing to compare with yet, so the person is told to try later or call the gym.
            throw new StoreSyncFailed('store_sync_running');
        }
        // Ten minutes back covers a clock that differs between the store and this server; reading an order twice is harmless.
        $this->sync->run('lookup', modifiedAfter: Carbon::parse($last)->subMinutes(10), seconds: $seconds);

        return ImportedMembership::query()->whereRaw('upper(authorization_number) = ?', [Str::upper($authorizationNumber)])->first();
    }
}
