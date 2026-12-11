<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Every occupancy poll, the S-01 list and each Check In look for the visits still active; this index holds only
        // those, so it stays small while the table grows (about 150 visits a day for 5 years).
        DB::statement("CREATE INDEX facility_sessions_active_ends_at_index ON facility_sessions (ends_at) WHERE status = 'active'");
        // Statistics and the data retention job filter visits by when they started; S-01 joins each visit's authorization.
        Schema::table('facility_sessions', function (Blueprint $table) {
            $table->index('started_at', 'facility_sessions_started_at_index');
            $table->index('authorization_id', 'facility_sessions_authorization_id_index');
        });
        // Check In, /me and the staff screens find a User's authorizations, of any status.
        Schema::table('authorizations', function (Blueprint $table) {
            $table->index('user_id', 'authorizations_user_id_index');
        });
    }

    public function down(): void
    {
        Schema::table('authorizations', function (Blueprint $table) {
            $table->dropIndex('authorizations_user_id_index');
        });
        Schema::table('facility_sessions', function (Blueprint $table) {
            $table->dropIndex('facility_sessions_authorization_id_index');
            $table->dropIndex('facility_sessions_started_at_index');
        });
        DB::statement('DROP INDEX facility_sessions_active_ends_at_index');
    }
};
