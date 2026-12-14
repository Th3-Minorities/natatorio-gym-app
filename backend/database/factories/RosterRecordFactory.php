<?php

namespace Database\Factories;

use App\Models\RosterRecord;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * Fake athletes only, never real student data.
 *
 * @extends Factory<RosterRecord>
 */
class RosterRecordFactory extends Factory
{
    public function definition(): array
    {
        $person = FakePerson::make((string) config('registration.institutional_email_domain'));

        return [
            // E-160: exactly 9 digits.
            'student_number' => fake()->unique()->numerify('802######'),
            'name' => $person['name'],
            'institutional_email' => $person['email'],
            // Preset sports from the list (#346).
            'sport' => fake()->randomElement(['Natación', 'Voleibol de cancha', 'Baloncesto 5×5', 'Atletismo (pista y campo)']),
        ];
    }

    public function removed(): static
    {
        return $this->state(fn () => ['removed_at' => now()]);
    }
}
