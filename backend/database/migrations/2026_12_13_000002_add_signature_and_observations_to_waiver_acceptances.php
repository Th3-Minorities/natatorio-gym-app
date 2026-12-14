<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The signature and the optional "Observaciones" of the official waiver (E-195, E-230, #102). They live in the waiver row, so
 * the database backup carries them and deleting the waiver deletes them.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('waiver_acceptances', function (Blueprint $table) {
            $table->text('signature_png')->nullable()->comment('the drawn signature, a PNG of at most 100 KB in base64 (E-230)');
            $table->string('signature_name')->nullable()->comment('the full name typed as the signature, for a person who cannot draw (E-230)');
            $table->string('observations', 1000)->nullable()->comment('optional free text Staff and Administrators see (E-195)');
        });
    }

    public function down(): void
    {
        Schema::table('waiver_acceptances', function (Blueprint $table) {
            $table->dropColumn(['signature_png', 'signature_name', 'observations']);
        });
    }
};
