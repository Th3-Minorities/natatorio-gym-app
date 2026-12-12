<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Request counters of the api limiter and the public route limiters written before IpKey (REQ-NF-21). Laravel stores
 * them under md5(limiter name + the raw IP), which can be reversed by trying every IPv4 address, and the database cache
 * only deletes an expired row when it is read again, so those rows stay. The new code never reads them, so they go now.
 * The cost is small: the per-minute request counters start again from zero once.
 */
return new class extends Migration
{
    public function up(): void
    {
        // Prefix, then 32 hex characters, then optionally ":timer", and nothing else: the 64-hex IpKey keys stay.
        $pattern = '/^'.preg_quote((string) config('cache.prefix'), '/').'[0-9a-f]{32}(:timer)?$/';

        foreach (['cache', 'cache_locks'] as $table) {
            if (! Schema::hasTable($table)) {
                continue;
            }
            DB::table($table)->pluck('key')
                ->filter(fn ($key) => preg_match($pattern, (string) $key) === 1)
                ->chunk(500)
                ->each(fn ($keys) => DB::table($table)->whereIn('key', $keys->all())->delete());
        }
    }

    public function down(): void {}
};
