<?php

namespace Database\Factories;

use App\Models\RosterRecord;
use App\Models\Sport;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Arr;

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
        ];
    }

    /** One preset sport from the list (#346), until another call gives the sports. */
    public function configure(): static
    {
        return $this->withSports(fake()->randomElement(['Natación', 'Voleibol de cancha', 'Baloncesto 5×5', 'Atletismo (pista y campo)']));
    }

    /** Lets 'sports' => [names] be given with the columns, like any of them. */
    public function state($state): static
    {
        return is_array($state) && isset($state['sports'])
            ? parent::state(Arr::except($state, 'sports'))->withSports(...$state['sports'])
            : parent::state($state);
    }

    /** The athlete's sports, or none. One that is not on the list is added to it, like an Administrator would. */
    public function withSports(string ...$names): static
    {
        return $this->afterCreating(fn (RosterRecord $athlete) => $athlete->sports()->sync(array_map(
            fn (string $name) => Sport::query()->firstOrCreate(['key' => Sport::keyFor($name)], ['name' => $name])->id, $names,
        )));
    }

    public function removed(): static
    {
        return $this->state(fn () => ['removed_at' => now()]);
    }
}
