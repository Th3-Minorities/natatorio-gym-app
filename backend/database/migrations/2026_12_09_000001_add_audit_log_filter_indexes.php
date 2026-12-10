<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // The audit log screen lists newest first and counts by date range and by action; the log only grows (5 years).
        Schema::table('audit_log_entries', function (Blueprint $table) {
            $table->index(['occurred_at', 'id'], 'audit_log_entries_occurred_at_id_index');
            $table->index('action', 'audit_log_entries_action_index');
        });
    }

    public function down(): void
    {
        Schema::table('audit_log_entries', function (Blueprint $table) {
            $table->dropIndex('audit_log_entries_occurred_at_id_index');
            $table->dropIndex('audit_log_entries_action_index');
        });
    }
};
