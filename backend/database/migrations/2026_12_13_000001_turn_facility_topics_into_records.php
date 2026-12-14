<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * #349: the Administrator adds and removes information topics, so each topic is a record with its own titles. Rules,
 * towel and footwear become the first three records with their current titles and texts, so nothing visible changes.
 */
return new class extends Migration
{
    /** The fixed topics before #349, in the order the screens showed them, with the titles the app showed. */
    private const LEGACY = [
        'rules' => ['Reglas', 'Rules'],
        'towel' => ['Toalla', 'Towel'],
        'footwear' => ['Calzado', 'Footwear'],
    ];

    public function up(): void
    {
        // Machines and equipment rows came only from the test data: no screen showed them and no route wrote them.
        DB::table('facility_information')->whereNotIn('topic', array_keys(self::LEGACY))->delete();
        DB::statement('ALTER TABLE facility_information DROP CONSTRAINT facility_information_topic_check');
        Schema::table('facility_information', function (Blueprint $table) {
            $table->string('title_es', 100)->nullable();
            $table->string('title_en', 100)->nullable()->comment('NULL shows the Spanish title');
            $table->integer('position')->default(0)->comment('creation order; the screens sort by it');
            // A topic never saved showed its title with "no information yet": its record keeps that.
            $table->text('text_es')->nullable()->change();
        });

        $position = 0;
        foreach (self::LEGACY as $topic => [$es, $en]) {
            $values = ['title_es' => $es, 'title_en' => $en, 'position' => ++$position];
            if (! DB::table('facility_information')->where('topic', $topic)->update($values)) {
                DB::table('facility_information')->insert(['topic' => $topic, ...$values, 'created_at' => now(), 'updated_at' => now()]);
            }
        }

        Schema::table('facility_information', function (Blueprint $table) {
            $table->dropUnique(['topic']);
            $table->dropColumn('topic');
            $table->string('title_es', 100)->nullable(false)->change();
        });
    }

    public function down(): void
    {
        Schema::table('facility_information', function (Blueprint $table) {
            $table->string('topic', 30)->nullable();
        });
        // By position, not title: the Administrator may have renamed the first three topics.
        foreach (array_keys(self::LEGACY) as $index => $topic) {
            DB::table('facility_information')->where('position', $index + 1)->orderBy('id')->limit(1)->update(['topic' => $topic]);
        }
        DB::table('facility_information')->whereNull('topic')->orWhereNull('text_es')->delete();
        Schema::table('facility_information', function (Blueprint $table) {
            $table->dropColumn(['title_es', 'title_en', 'position']);
            $table->string('topic', 30)->nullable(false)->change();
            $table->text('text_es')->nullable(false)->change();
            $table->unique('topic');
        });
        DB::statement("ALTER TABLE facility_information ADD CONSTRAINT facility_information_topic_check
            CHECK (topic IN ('rules', 'towel', 'footwear', 'machines', 'equipment'))");
    }
};
