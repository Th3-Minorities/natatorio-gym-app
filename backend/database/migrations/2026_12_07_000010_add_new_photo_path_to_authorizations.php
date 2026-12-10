<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The photo a person uploads after Staff marked the current one pending (REQ-F-94, #24). It waits here until Staff
 * approve it (#178), then it replaces photo_path. Only one waits at a time.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('authorizations', function (Blueprint $table) {
            $table->string('new_photo_path')->nullable()->after('photo_pending_at')
                ->comment('private volume, the new photo waiting for Staff approval after a pending mark');
        });
    }

    public function down(): void
    {
        Schema::table('authorizations', function (Blueprint $table) {
            $table->dropColumn('new_photo_path');
        });
    }
};
