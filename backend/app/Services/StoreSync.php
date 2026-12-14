<?php

namespace App\Services;

use App\Console\Commands\DeleteExpiredData;
use App\Exceptions\StoreSyncFailed;
use App\Models\AcademicTerm;
use App\Models\Authorization;
use App\Models\Import;
use App\Models\ImportedMembership;
use App\Models\StaffAccount;
use App\Models\StoreConnection;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/**
 * Reads the store's orders (wc/v3, Basic auth over HTTPS only, never the key in the URL) and upserts
 * imported_memberships on the order reference (REQ-F-28 to F-30, F-97 to F-99). Every order is read before anything is
 * written, so a failed run changes no record. One run at a time.
 */
class StoreSync
{
    private const PER_PAGE = 100;

    /** 50 000 orders; a store that never ends its pages must not keep the run, and the lock, forever. */
    private const MAX_PAGES = 500;

    /** Only these order fields are asked for; address, phone and IP still arrive inside billing but are never kept. */
    private const FIELDS = 'id,status,date_paid_gmt,billing,meta_data,line_items';

    /** WooCommerce keys are ck_ or cs_ and 40 hexadecimal characters. */
    public const KEY_RULES = [
        'consumer_key' => ['required', 'string', 'regex:/^ck_[a-f0-9]{40}$/D'],
        'consumer_secret' => ['required', 'string', 'regex:/^cs_[a-f0-9]{40}$/D'],
    ];

    public function __construct(private AuditLog $audit) {}

    /**
     * A lookup is one ask inside a time budget: it never waits for a running sync, reads one page within $seconds, and
     * leaves no trace (no import, no audit entry, no stored error) unless it created, updated or revoked something.
     *
     * @param  'scheduled'|'sync_now'|'lookup'  $kind
     * @return Import|null null only for a lookup that changed nothing
     */
    public function run(string $kind, ?StaffAccount $by = null, ?Carbon $modifiedAfter = null, float $seconds = 30): ?Import
    {
        $lookup = $kind === 'lookup';
        $lock = Cache::lock('store-sync', 300);
        try {
            if ($lookup ? ! $lock->get() : ! $lock->block((int) config('services.woocommerce.lock_wait_seconds', 15))) {
                throw new LockTimeoutException;
            }
        } catch (LockTimeoutException) {
            throw new StoreSyncFailed('store_sync_running');
        }

        try {
            $connection = StoreConnection::query()->first();
            try {
                [$key, $secret] = $this->credentials($connection);
                // No order older than the retention period: data:prune deleted those records and a read would create them again.
                $query = ['after' => now()->subYears(DeleteExpiredData::RETENTION_YEARS)->utc()->format('Y-m-d\TH:i:s'), 'dates_are_gmt' => 'true'];
                if ($modifiedAfter !== null) {
                    $query['modified_after'] = $modifiedAfter->utc()->format('Y-m-d\TH:i:s');
                }
                $orders = $this->orders($key, $secret, $query, $seconds, $lookup);
            } catch (StoreSyncFailed $failure) {
                if (! $lookup) {
                    $connection?->forceFill(['last_error' => $failure->errorCode, 'last_error_at' => now()])->save();
                    $this->record('store_sync.failed', $by, null, null, ['kind' => $kind, 'error' => $failure->errorCode]);
                }
                throw $failure;
            }

            $import = DB::transaction(fn () => $this->apply($orders, $kind, $by));
            if (! $lookup) {
                $connection->forceFill(['last_error' => null, 'last_error_at' => null])->save();
            }

            return $import;
        } finally {
            $lock->release();
        }
    }

    /** One small read with a new key and secret, before they are saved (OWASP: never promote an untested credential). */
    public function test(#[\SensitiveParameter] string $key, #[\SensitiveParameter] string $secret): void
    {
        $this->get($key, $secret, ['per_page' => 1, '_fields' => 'id'], 15);
    }

    /**
     * Tests the pair against the store, then saves it encrypted with an audit entry that has only the last 7 characters
     * (E-221). $by is null when it comes from `store:key` on the server.
     */
    public function saveKey(#[\SensitiveParameter] string $key, #[\SensitiveParameter] string $secret, ?StaffAccount $by): StoreConnection
    {
        $this->test($key, $secret);

        return DB::transaction(function () use ($key, $secret, $by) {
            $connection = StoreConnection::query()->lockForUpdate()->first() ?? new StoreConnection;
            $before = $connection->exists ? ['key_last7' => $connection->key_last7] : null;
            $connection->forceFill([
                'consumer_key' => $key, 'consumer_secret' => $secret, 'key_last7' => substr($key, -7),
                'saved_by' => $by?->id, 'saved_at' => now(), 'last_error' => null, 'last_error_at' => null,
            ])->save();
            $this->record('store_key.replace', $by, $connection, $before, ['key_last7' => $connection->key_last7]);

            return $connection;
        });
    }

    /** @return array{string, string} */
    private function credentials(?StoreConnection $connection): array
    {
        if ($connection === null) {
            throw new StoreSyncFailed('store_key_missing');
        }
        try {
            return [$connection->consumer_key, $connection->consumer_secret];
        } catch (DecryptException) {
            // Restored on a server with another APP_KEY: an Administrator pastes the key again.
            throw new StoreSyncFailed('store_key_unreadable');
        }
    }

    /** @return list<mixed> */
    private function orders(#[\SensitiveParameter] string $key, #[\SensitiveParameter] string $secret, array $query, float $timeout, bool $onePage): array
    {
        $orders = [];
        for ($page = 1; ; $page++) {
            $response = $this->get($key, $secret, [
                ...$query, 'page' => $page, 'per_page' => self::PER_PAGE, 'orderby' => 'id', 'order' => $onePage ? 'desc' : 'asc', '_fields' => self::FIELDS,
            ], $timeout);
            $batch = $response->json();
            if (! is_array($batch) || ! array_is_list($batch)) {
                throw new StoreSyncFailed('store_unreachable');
            }
            array_push($orders, ...$batch);
            $lastPage = $response->header('X-WP-TotalPages');
            if ($onePage) {
                // Asked newest first, applied oldest first: the first order keeps a repeated number, as in a full sync (E-128, E-167).
                return array_reverse($orders);
            }
            if (count($batch) < self::PER_PAGE || ($lastPage !== '' && $page >= (int) $lastPage)) {
                return $orders;
            }
            if ($page >= self::MAX_PAGES) {
                throw new StoreSyncFailed('store_unreachable');
            }
        }
    }

    private function get(#[\SensitiveParameter] string $key, #[\SensitiveParameter] string $secret, array $query, float $timeout): Response
    {
        $url = rtrim((string) config('services.woocommerce.url'), '/');
        if (! Str::startsWith($url, 'https://')) {
            throw new StoreSyncFailed('store_not_configured');
        }
        try {
            // No redirects: a redirect could send the Basic credentials to another address.
            $response = Http::withBasicAuth($key, $secret)->acceptJson()->timeout($timeout)->withoutRedirecting()
                ->get($url.'/wp-json/wc/v3/orders', $query);
        } catch (ConnectionException) {
            throw new StoreSyncFailed('store_unreachable');
        }
        if ($response->successful()) {
            return $response;
        }

        // WooCommerce answers 401 for a wrong key or secret, a revoked key or a key without Read, and 403 when the
        // WordPress user that owns the key lost the right to see orders.
        throw new StoreSyncFailed(match (true) {
            $response->status() === 401 && str_contains((string) $response->json('message'), 'read permission') => 'store_key_no_read',
            $response->status() === 401 => 'store_key_rejected',
            $response->status() === 403 => 'store_owner_lost_rights',
            default => 'store_unreachable',
        });
    }

    /** @param  list<mixed>  $orders */
    private function apply(array $orders, string $kind, ?StaffAccount $by): ?Import
    {
        $import = Import::query()->create(['file_name' => $kind, 'result' => []]);
        $terms = AcademicTerm::query()->get();
        $counts = ['created_count' => 0, 'updated_count' => 0, 'revoked_count' => 0, 'skipped_count' => 0];
        $skipped = [];

        foreach ($orders as $order) {
            if (! is_array($order) || ! is_int($order['id'] ?? null)) {
                continue;
            }
            $reference = (string) $order['id'];
            $outcome = $this->upsert($order, $reference, $import, $terms, $by);
            if (is_string($outcome)) {
                $counts['skipped_count']++;
                // Reference and reason only, never a name or an email (E-149).
                $skipped[] = ['order_reference' => $reference, 'reason' => $outcome];
            } elseif ($outcome !== null) {
                foreach ($outcome as $count => $add) {
                    $counts[$count] += $add;
                }
            }
        }

        if ($kind === 'lookup' && $counts['created_count'] + $counts['updated_count'] + $counts['revoked_count'] === 0) {
            $import->delete();

            return null;
        }
        $import->forceFill([...$counts, 'result' => ['skipped' => $skipped]])->save();
        $this->record('store_sync.run', $by, $import, null, ['kind' => $kind, ...$counts]);

        return $import;
    }

    /**
     * @param  array<string, mixed>  $order
     * @param  Collection<int, AcademicTerm>  $terms
     * @return array<string, int>|string|null the counts to add, the reason it was skipped, or null when ignored
     */
    private function upsert(array $order, string $reference, Import $import, Collection $terms, ?StaffAccount $by): array|string|null
    {
        $status = is_string($order['status'] ?? null) ? Str::limit($order['status'], 30, '') : '';
        $name = Str::limit(trim(implode(' ', array_filter([data_get($order, 'billing.first_name'), data_get($order, 'billing.last_name')], 'is_string'))), 255, '');
        $email = data_get($order, 'billing.email');
        $email = is_string($email) && strlen($email) <= 255 && filter_var($email, FILTER_VALIDATE_EMAIL) ? $email : null;
        $group = $this->memberGroup($order);

        $membership = ImportedMembership::query()->where('order_reference', $reference)->lockForUpdate()->first();
        if ($membership !== null) {
            $wasStatus = $membership->order_status;
            $membership->fill(array_filter(['order_status' => $status, 'name' => $name, 'email' => $email, 'member_group' => $group]));
            $updated = $membership->isDirty() ? 1 : 0;
            $membership->forceFill(['synced_at' => now()])->save();
            $revoked = in_array($status, ['cancelled', 'refunded'], true) && $wasStatus !== $status
                ? $this->revoke($membership, $status, $by) : 0;

            return ['updated_count' => $updated, 'revoked_count' => $revoked];
        }

        // Only a completed order gives access; any other new order is read again at the next sync.
        if ($status !== 'completed') {
            return null;
        }
        $number = collect(is_array($order['meta_data'] ?? null) ? $order['meta_data'] : [])
            ->first(fn ($meta) => is_array($meta) && ($meta['key'] ?? null) === 'PGPAY_AUTHNUM')['value'] ?? null;
        $number = is_string($number) ? Str::upper(trim($number)) : '';
        $paidAt = is_string($order['date_paid_gmt'] ?? null) ? rescue(fn () => Carbon::parse($order['date_paid_gmt'], 'UTC'), null, false) : null;
        $paidOn = $paidAt?->copy()->setTimezone(config('app.timezone'))->toDateString();
        $term = $paidOn === null ? null : $terms->first(fn (AcademicTerm $term) => $term->starts_on->toDateString() <= $paidOn && $term->ends_on->toDateString() >= $paidOn);

        $reason = match (true) {
            $number === '' => 'missing_authorization_number',
            ! preg_match('/^[A-Z0-9]{1,20}$/D', $number) => 'invalid_authorization_number',
            $name === '' || $email === null => 'missing_buyer',
            $group === null => 'unknown_membership_type',
            $paidAt === null => 'missing_payment_date',
            $term === null => 'outside_terms',
            // Unique across all orders, letter case ignored (E-128, E-167): the first order keeps the number.
            ImportedMembership::query()->whereRaw('upper(authorization_number) = ?', [$number])->exists() => 'repeated_authorization_number',
            default => null,
        };
        if ($reason !== null) {
            return $reason;
        }

        ImportedMembership::query()->create([
            'import_id' => $import->id, 'academic_term_id' => $term->id, 'order_reference' => $reference,
            'authorization_number' => $number, 'name' => $name, 'email' => $email, 'member_group' => $group,
            'order_status' => $status, 'paid_at' => $paidAt, 'synced_at' => now(),
        ]);

        return ['created_count' => 1];
    }

    /**
     * Student or employee, from the product variation (E-120): the line item's "membresia" attribute, compared whole
     * with accents and letter case ignored. Only an item with no such attribute is read from its name. A product that
     * names both groups, or two items of different groups, is unknown.
     */
    private function memberGroup(array $order): ?string
    {
        $groups = [];
        foreach (is_array($order['line_items'] ?? null) ? $order['line_items'] : [] as $item) {
            if (! is_array($item)) {
                continue;
            }
            $values = collect(is_array($item['meta_data'] ?? null) ? $item['meta_data'] : [])
                ->filter(fn ($meta) => is_array($meta) && ($meta['key'] ?? null) === 'membresia')
                ->map(fn (array $meta) => $this->plain($meta['value'] ?? null));
            if ($values->isNotEmpty()) {
                foreach ($values as $value) {
                    $groups[] = match ($value) {
                        'estudiante', 'student' => 'student',
                        'empleado', 'employee' => 'employee',
                        default => null,
                    };
                }

                continue;
            }
            $name = $this->plain($item['name'] ?? null);
            if (Str::contains($name, ['estudiant', 'student'])) {
                $groups[] = 'student';
            }
            if (Str::contains($name, ['emplead', 'employee'])) {
                $groups[] = 'employee';
            }
        }
        $groups = array_values(array_unique(array_filter($groups)));

        return count($groups) === 1 ? $groups[0] : null;
    }

    private function plain(mixed $value): string
    {
        return is_string($value) ? Str::lower(Str::ascii(trim($value))) : '';
    }

    /** A cancelled or refunded order loses its access (REQ-F-98); the account and its history stay. A term that has ended keeps its record, as for a manual revoke. */
    private function revoke(ImportedMembership $membership, string $status, ?StaffAccount $by): int
    {
        $authorization = Authorization::query()->where('imported_membership_id', $membership->id)
            ->where('status', 'active')->lockForUpdate()->first();
        if ($authorization === null || $authorization->academicTerm->ends_on->lt(today())) {
            return 0;
        }
        $reason = $status === 'cancelled' ? 'order cancelled' : 'order refunded';
        $before = ['status' => 'active', 'reason' => $authorization->reason];
        $authorization->forceFill(['status' => 'revoked', 'reason' => $reason])->save();
        $this->record('store_sync.revoke', $by, $authorization, $before, ['status' => 'revoked', 'reason' => $reason], $reason);

        return 1;
    }

    private function record(string $action, ?StaffAccount $by, ?Model $subject, ?array $before, array $after, ?string $reason = null): void
    {
        $by === null
            ? $this->audit->recordSystem($action, $subject, $before, $after, $reason)
            : $this->audit->record($action, $subject, $before, $after, $reason, $by);
    }
}
