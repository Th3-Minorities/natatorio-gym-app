<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * An athlete can have more than one sport (#346): the roster's sport column becomes the rows of athlete_sports, and no
 * rows is "Sin deporte". A visit keeps a copy of every sport the athlete had at Check In (E-147).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('athlete_sports', function (Blueprint $table) {
            $table->foreignId('roster_record_id')->constrained()->cascadeOnDelete();
            $table->foreignId('sport_id')->constrained()->cascadeOnDelete();
            $table->primary(['roster_record_id', 'sport_id']);
            $table->index('sport_id');
        });
        DB::statement('INSERT INTO athlete_sports (roster_record_id, sport_id)
            SELECT roster_records.id, sports.id FROM roster_records JOIN sports ON sports.name = roster_records.sport');
        Schema::table('roster_records', fn (Blueprint $table) => $table->dropColumn('sport'));

        $this->changeSessions('sport', 'sports', 'jsonb', 'CASE WHEN sport IS NOT NULL THEN jsonb_build_array(sport) END',
            'copy at Check In for athletes: the names of their sports on the roster (E-147)');
    }

    /** Only one sport fits again, so an athlete or a visit with several keeps the first. */
    public function down(): void
    {
        $this->changeSessions('sports', 'sport', 'varchar(50)', 'sports->>0', 'copy at Check In for athletes, from the roster record (E-147)');

        Schema::table('roster_records', function (Blueprint $table) {
            $table->string('sport', 50)->nullable()->comment('a name from sports; NULL is "Sin deporte"');
        });
        DB::statement('UPDATE roster_records SET sport = (SELECT sports.name FROM athlete_sports
            JOIN sports ON sports.id = athlete_sports.sport_id
            WHERE athlete_sports.roster_record_id = roster_records.id ORDER BY sports.key LIMIT 1)');
        Schema::dropIfExists('athlete_sports');
    }

    /** Changes the column and its check, so an athlete's visit always has it and no other visit does. */
    private function changeSessions(string $from, string $to, string $type, string $value, string $comment): void
    {
        DB::statement('ALTER TABLE facility_sessions DROP CONSTRAINT facility_sessions_athlete_sport_check');
        DB::statement("ALTER TABLE facility_sessions ALTER COLUMN {$from} TYPE {$type} USING {$value}");
        DB::statement("ALTER TABLE facility_sessions RENAME COLUMN {$from} TO {$to}");
        DB::statement("COMMENT ON COLUMN facility_sessions.{$to} IS '{$comment}'");
        DB::statement("ALTER TABLE facility_sessions ADD CONSTRAINT facility_sessions_athlete_sport_check
            CHECK ((authorization_type = 'athlete') = ({$to} IS NOT NULL))");
    }
};
