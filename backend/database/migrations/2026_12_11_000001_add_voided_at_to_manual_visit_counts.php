<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A wrong paper log count is voided, not deleted, and stops counting in statistics (E-146, #87). Who voided it and
 * why are in the audit log, as for a voided visit.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('manual_visit_counts', function (Blueprint $table) {
            $table->timestampTz('voided_at')->nullable()
                ->comment('set when Staff or an Administrator void a wrong count (E-146, E-218); a voided count does not count');
        });
    }

    public function down(): void
    {
        Schema::table('manual_visit_counts', function (Blueprint $table) {
            $table->dropColumn('voided_at');
        });
    }
};
