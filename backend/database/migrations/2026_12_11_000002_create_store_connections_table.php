<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The WooCommerce read-only key, entered by an Administrator and encrypted with APP_KEY (#25). The store address stays
 * in the environment file, so a stolen session cannot point the sync at another store.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('store_connections', function (Blueprint $table) {
            $table->id();
            $table->text('consumer_key')->comment('encrypted, never sent back');
            $table->text('consumer_secret')->comment('encrypted, never sent back');
            $table->string('key_last7', 7)->comment('last 7 characters of the consumer key, as WooCommerce lists it');
            $table->foreignId('saved_by')->nullable()->constrained('staff_accounts')->nullOnDelete();
            $table->timestampTz('saved_at');
            $table->string('last_error', 40)->nullable()->comment('error code of the last failed sync, NULL after a good one');
            $table->timestampTz('last_error_at')->nullable();
            $table->timestampsTz();
        });

        // One store, one key.
        DB::statement('CREATE UNIQUE INDEX store_connections_one_row ON store_connections ((true))');
    }

    public function down(): void
    {
        Schema::dropIfExists('store_connections');
    }
};
