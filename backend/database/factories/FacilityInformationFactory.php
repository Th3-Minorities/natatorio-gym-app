<?php

namespace Database\Factories;

use App\Models\FacilityInformation;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<FacilityInformation>
 */
class FacilityInformationFactory extends Factory
{
    public function definition(): array
    {
        return [
            'title_es' => fake()->words(2, true),
            'title_en' => fake()->optional()->words(2, true),
            'text_es' => fake()->paragraph(),
            'text_en' => fake()->optional()->paragraph(),
        ];
    }
}
