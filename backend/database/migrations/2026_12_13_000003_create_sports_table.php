<?php

use App\Models\Sport;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The list of sports the roster chooses from (#346). The presets are the department's sports and are never removed;
 * the Administrator adds others. Every sport already on the roster stays: a spelling of a preset becomes the preset's
 * name, any other becomes a sport of its own. A roster record can now have no sport ("Sin deporte").
 */
return new class extends Migration
{
    private const PRESETS = [
        'Atletismo (pista y campo)',
        'Baile (Dance Team)',
        'Baloncesto 5×5',
        'Baloncesto 3×3',
        'Béisbol',
        'Campo traviesa',
        'Fútbol (balompié)',
        'Halterofilia (levantamiento de pesas)',
        'Judo',
        'Lucha olímpica',
        'Natación',
        'Porrismo (Cheerleading)',
        'Sóftbol',
        'Taekwondo',
        'Tenis de campo',
        'Tenis de mesa',
        'Voleibol de cancha',
        'Voleibol de playa',
    ];

    /** What down() writes where a record has no sport, since the column is required again. */
    private const NO_SPORT = 'Sin deporte';

    public function up(): void
    {
        Schema::create('sports', function (Blueprint $table) {
            $table->id();
            $table->string('name', 50)->unique()->comment('as the roster and the screens show it');
            $table->string('key', 150)->unique()->comment('the name without case, accents or extra spaces, so a sport is never added twice');
            $table->boolean('preset')->default(false)->comment('true for the sports that come with the app, never removed');
            $table->timestampsTz();
        });

        $now = now();
        // The name each key stands for: the presets first, then every other sport the roster has.
        $names = [];
        foreach (self::PRESETS as $name) {
            $names[Sport::keyFor($name)] = $name;
            DB::table('sports')->insert(['name' => $name, 'key' => Sport::keyFor($name), 'preset' => true, 'created_at' => $now, 'updated_at' => $now]);
        }

        Schema::table('roster_records', function (Blueprint $table) {
            $table->string('sport', 50)->nullable()->comment('a name from sports; NULL is "Sin deporte"')->change();
        });

        // The spelling used first wins when two spellings are the same sport.
        $used = DB::table('roster_records')->selectRaw('sport, min(id) AS first')->groupBy('sport')->orderBy('first')->pluck('sport');
        foreach ($used as $sport) {
            $key = Sport::keyFor($sport);
            // "Sin deporte" is what down() wrote for no sport, so it goes back to NULL.
            if ($key === '' || $key === Sport::keyFor(self::NO_SPORT)) {
                $name = null;
            } elseif (isset($names[$key])) {
                $name = $names[$key];
            } else {
                $name = $names[$key] = Sport::clean($sport);
                DB::table('sports')->insert(['name' => $name, 'key' => $key, 'preset' => false, 'created_at' => $now, 'updated_at' => $now]);
            }
            if ($name !== $sport) {
                DB::table('roster_records')->where('sport', $sport)->update(['sport' => $name]);
            }
        }
    }

    public function down(): void
    {
        DB::table('roster_records')->whereNull('sport')->update(['sport' => self::NO_SPORT]);
        Schema::table('roster_records', function (Blueprint $table) {
            $table->string('sport', 50)->nullable(false)->comment('from the coach\'s team list')->change();
        });
        Schema::dropIfExists('sports');
    }
};
