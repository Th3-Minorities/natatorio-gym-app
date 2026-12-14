<?php

namespace Database\Factories;

use Illuminate\Support\Str;

/**
 * A made-up Puerto Rican full name (a first name and two surnames) with an email built from the same name, so seeded
 * people never show a name and email of two different people. The names are invented, never real people.
 */
class FakePerson
{
    public const FIRST_NAMES = [
        'María', 'José', 'Carlos', 'Ana', 'Luis', 'Carmen', 'Juan', 'Rosa', 'Pedro', 'Laura',
        'Miguel', 'Sofía', 'Jorge', 'Gabriela', 'Ángel', 'Daniela', 'Rafael', 'Valeria', 'Héctor', 'Natalia',
        'Raúl', 'Isabel', 'Andrés', 'Camila', 'Víctor', 'Lucía', 'Ricardo', 'Mariana', 'Eduardo', 'Paola',
        'Javier', 'Adriana', 'Fernando', 'Alejandra', 'Omar', 'Yarimar', 'Xavier', 'Keila', 'Edwin', 'Zoraida',
    ];

    public const SURNAMES = [
        'Rivera', 'Rodríguez', 'Colón', 'Torres', 'Vázquez', 'Ortiz', 'Santiago', 'Maldonado', 'Rosado', 'Pagán',
        'Meléndez', 'Ramos', 'Cruz', 'Figueroa', 'Medina', 'Acevedo', 'Burgos', 'Quiñones', 'Soto', 'Cintrón',
        'Nieves', 'Villanueva', 'Dávila', 'Marrero', 'Santana', 'Ayala', 'Ríos', 'Feliciano', 'Báez', 'Cordero',
        'Lugo', 'Matos', 'Negrón', 'Vélez', 'Padilla', 'Rentas', 'Sierra', 'Toro', 'Vega', 'Zayas',
    ];

    /** @var array<string, true> */
    private static array $used = [];

    /** Forgets the emails given so far, for a seeder that starts on an empty database. */
    public static function reset(): void
    {
        self::$used = [];
    }

    /** The same name for the same index; the two surnames of a name are never the same. */
    public static function nameAt(int $index): string
    {
        $block = intdiv($index, 40);

        return self::FIRST_NAMES[$index % 40].' '.self::SURNAMES[(7 * $index + 3 + $block) % 40].' '.self::SURNAMES[(11 * $index + 5 + 13 * $block) % 40];
    }

    /**
     * The person at an index, or at the next free one when another person already has that email.
     *
     * @return array{name: string, email: string}
     */
    public static function at(int $index, string $domain = 'upr.edu'): array
    {
        do {
            $name = self::nameAt($index++);
            $local = Str::slug($name, '.');
        } while (isset(self::$used["$local@$domain"]));
        self::$used["$local@$domain"] = true;

        return ['name' => $name, 'email' => "$local@$domain"];
    }

    /** @return array{name: string, email: string} */
    public static function make(string $domain = 'upr.edu'): array
    {
        do {
            [$first, $second] = [fake()->randomElement(self::SURNAMES), fake()->randomElement(self::SURNAMES)];
            $name = fake()->randomElement(self::FIRST_NAMES)." $first $second";
            $local = Str::slug($name, '.');
        } while ($first === $second || isset(self::$used["$local@$domain"]));
        self::$used["$local@$domain"] = true;

        return ['name' => $name, 'email' => "$local@$domain"];
    }
}
