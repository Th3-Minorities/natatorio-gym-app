<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        // One email never belongs to two athletes, withdrawn ones included, whatever the case. The form and the paste
        // check it first; the index is what stops two saves at the same moment. Nothing is deleted to make room for it.
        $repeated = DB::selectOne('SELECT count(*) AS total FROM (
            SELECT 1 FROM roster_records GROUP BY lower(institutional_email) HAVING count(*) > 1) AS repeated')->total;
        if ($repeated > 0) {
            throw new RuntimeException("Cannot add the unique index on lower(institutional_email): {$repeated} email(s) are on more than one roster record. Fix or remove the repeated records, then migrate again.");
        }

        DB::statement('CREATE UNIQUE INDEX roster_records_institutional_email_unique ON roster_records (lower(institutional_email))');
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS roster_records_institutional_email_unique');
    }
};
