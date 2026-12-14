<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The machines the machine guide shows (#201): each one an animation and a name from the exercise set. The Administrator adds
 * and removes them; the guide starts with the 20 the gym has (team list, 2026-12-11).
 */
return new class extends Migration
{
    /** The gym's machines, in the order the guide shows them. */
    private const GYM = [
        ['ce67fcb0-60cf-4847-bf31-6f08b48c7f1b', 'Barbell deadlift'],
        ['9ef93549-d343-4375-806a-f2d1772bc7d3', 'Cable Crossover'],
        ['4449dc93-e125-40c8-9a3d-5518e18d8d2f', 'Machine Front Pulldown'],
        ['eeac428d-b5d8-46f4-83ed-c6cda077ff46', 'Machine Military Press'],
        ['a18b33e4-9079-4b51-a374-be33a6c2d9db', 'Machine Leg Extension'],
        ['a4bb4772-7e15-4da4-affd-a6912a432084', 'Machine Lying Leg Curl'],
        ['a9c26b48-9caa-413c-8179-517aaaf4fa1e', 'Machine Horizontal Single-Leg Press'],
        ['b9ccb93c-946f-45eb-a8a9-cc1f2b4e2711', 'Machine Seated Hip Abduction'],
        ['ae2a9f00-6a80-496f-8a6a-068db22b9f01', 'Machine Seated Hip Adduction'],
        ['339b1a15-e0d1-4693-8e57-c531e01fd37e', 'Machine Seated Calf Raise'],
        ['3cc2a68f-4826-4d6b-b153-6091550a2e77', 'Machine Standing Calf Raise'],
        ['d6bd6e6e-fad6-4ddd-9258-ddd15e652fe7', 'Barbell bench press'],
        ['50f10f45-3917-4b35-b87f-68c8286781ae', 'Barbell incline bench press'],
        ['742aeee0-fdb7-44b5-946c-3b4ede5ea682', 'Machine Preacher Curl'],
        ['1f5bd653-860b-4e61-acec-7e13e989d80a', 'Machine Triceps Extension'],
        ['810db769-3110-4d1a-82ff-86efad2e4d4e', 'Machine Seated Fly'],
        ['3d726620-864e-498c-9482-aff9948f6133', 'Machine Chest Press'],
        ['29ccc111-2df8-42a8-8422-cc861db26607', 'Hyperextension'],
        ['77e0ab4f-e936-406e-86f2-932d56fb6b7e', 'Captains Chair Straight-Leg Raise'],
        ['4a7cd305-f146-4ea6-9b56-311af07704ec', 'Walk elliptical cross trainer'],
    ];

    public function up(): void
    {
        Schema::create('gym_machines', function (Blueprint $table) {
            $table->id();
            $table->uuid('exercise_id')->unique()->comment('the exercise in the set, and the name of its animation file');
            $table->string('name', 150)->comment('kept here so the guide still lists the machine when the set is missing');
            $table->unsignedSmallInteger('position')->comment('the order on the guide, from 1');
            $table->timestampsTz();
        });

        $now = now();
        DB::table('gym_machines')->insert(array_map(fn (array $machine, int $index) => [
            'exercise_id' => $machine[0],
            'name' => $machine[1],
            'position' => $index + 1,
            'created_at' => $now,
            'updated_at' => $now,
        ], self::GYM, array_keys(self::GYM)));
    }

    public function down(): void
    {
        Schema::dropIfExists('gym_machines');
    }
};
