<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** A-12 edits one text per topic (#200): the database keeps it that way, also when two saves meet. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('facility_information', function (Blueprint $table) {
            $table->unique('topic');
        });
    }

    public function down(): void
    {
        Schema::table('facility_information', function (Blueprint $table) {
            $table->dropUnique(['topic']);
        });
    }
};
