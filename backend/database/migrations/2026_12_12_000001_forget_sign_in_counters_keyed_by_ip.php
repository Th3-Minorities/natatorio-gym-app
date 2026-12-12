<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Sign-in counters written before IpKey had the raw IP in the key or a plain hash of it in the value (REQ-NF-21).
 * The new code never reads them, but the per-account IP shares could stay for a year, so they go now.
 * The cost is small: the IP buckets, reset email caps and IP shares start again from zero once.
 */
return new class extends Migration
{
    public function up(): void
    {
        foreach (['cache', 'cache_locks'] as $table) {
            if (! Schema::hasTable($table)) {
                continue;
            }
            DB::table($table)
                ->where(fn ($query) => $query
                    ->where('key', 'like', '%sign-in:ip-bucket:ip:%')
                    ->orWhere('key', 'like', '%sign-in:reset-emails:ip:%')
                    ->orWhere('key', 'like', '%sign-in:consecutive-ips:%')
                    ->orWhere('key', 'like', '%registration:ip:%'))
                ->delete();
        }
    }

    public function down(): void {}
};
