<?php

namespace App\Services;

use App\Models\GymMachine;

/**
 * The exercise set behind the machine guide (#201): exercises.json and, in webp/, one animated WebP per exercise plus
 * its first frame (<id>-still.webp, for reduced motion), from the folder
 * in config('machines.path'). The Administrator only picks machines from it: the selectorized and plate machines and
 * the cardio machines (team choice, 2026-12-11), plus any machine the guide already shows, so a removed one can come
 * back. Without the folder the set is empty and the guide still lists its machines by name.
 */
class MachineCatalog
{
    /** The kinds of equipment that are a machine the gym could buy. */
    private const MACHINES = [
        'leverage machine', 'sled machine', 'elliptical machine', 'stationary bike', 'stepmill machine',
        'upper body ergometer', 'ski ergometer',
    ];

    /** @var array<string, array{id: string, name: string, machine: bool, body_parts: list<string>, target_muscles: list<string>, secondary_muscles: list<string>, steps: list<string>}>|null read once per request */
    private ?array $all = null;

    /** @var array<string, string>|null English step => Spanish step */
    private ?array $spanish = null;

    /**
     * The machines the Administrator can pick, sorted by name.
     *
     * @return list<array{id: string, name: string}>
     */
    public function machines(): array
    {
        $shown = GymMachine::query()->pluck('exercise_id')->all();
        $machines = array_filter($this->all(), fn (array $exercise) => $exercise['machine'] || in_array($exercise['id'], $shown, true));
        $list = array_map(fn (array $exercise) => ['id' => $exercise['id'], 'name' => $exercise['name']], array_values($machines));
        usort($list, fn (array $a, array $b) => strcasecmp($a['name'], $b['name']));

        return $list;
    }

    /** The name of a machine the Administrator can pick, or null. */
    public function name(string $id): ?string
    {
        $exercise = $this->all()[$id] ?? null;
        if ($exercise === null) {
            return null;
        }

        return $exercise['machine'] || GymMachine::query()->where('exercise_id', $id)->exists() ? $exercise['name'] : null;
    }

    /**
     * What the User's guide shows for one machine besides its animation and name: the body zones, the muscles and the
     * steps (codes and steps in English from the set; the steps also in Spanish where the team translated them).
     * Empty when the set is missing on this server.
     *
     * @return array{body_parts: list<string>, target_muscles: list<string>, secondary_muscles: list<string>, steps_en: list<string>, steps_es: list<string>}
     */
    public function details(string $id): array
    {
        $exercise = $this->all()[$id] ?? null;
        $steps = $exercise['steps'] ?? [];
        $spanish = $this->spanish();

        return [
            'body_parts' => $exercise['body_parts'] ?? [],
            'target_muscles' => $exercise['target_muscles'] ?? [],
            'secondary_muscles' => $exercise['secondary_muscles'] ?? [],
            'steps_en' => $steps,
            // A step with no translation yet stays in English, so the list never has a gap.
            'steps_es' => array_map(fn (string $step) => $spanish[$step] ?? $step, $steps),
        ];
    }

    /** The animated WebP of an exercise in the set, or null. The id is checked as a UUID first, so it never leaves webp/. */
    public function gif(string $id): ?string
    {
        return $this->webp($id, '');
    }

    /** The first frame of an exercise's animation, shown when the phone asks for reduced motion, or null. */
    public function still(string $id): ?string
    {
        return $this->webp($id, '-still');
    }

    private function webp(string $id, string $suffix): ?string
    {
        if (! preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $id)) {
            return null;
        }
        $path = $this->folder().'/webp/'.$id.$suffix.'.webp';

        return is_file($path) ? $path : null;
    }

    /** @return array<string, array{id: string, name: string, machine: bool}> */
    private function all(): array
    {
        if ($this->all !== null) {
            return $this->all;
        }
        $file = $this->folder().'/exercises.json';
        $exercises = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
        $this->all = [];
        foreach (is_array($exercises) ? $exercises : [] as $exercise) {
            $id = $exercise['exerciseId'] ?? null;
            $name = $exercise['name'] ?? null;
            // Only exercises with an animation: the guide shows nothing else. The set repeats some exercises, some without one.
            if (! is_string($id) || ! is_string($name) || $this->gif($id) === null) {
                continue;
            }
            $equipment = array_map('strval', (array) ($exercise['equipments'] ?? []));
            $this->all[$id] = [
                'id' => $id,
                'name' => self::cleanName($name),
                'machine' => array_intersect($equipment, self::MACHINES) !== [],
                'body_parts' => self::words($exercise['bodyParts'] ?? []),
                'target_muscles' => self::words($exercise['targetMuscles'] ?? []),
                'secondary_muscles' => self::words($exercise['secondaryMuscles'] ?? []),
                // "Step:1 Set the seat..." becomes "Set the seat...": the guide numbers the steps itself.
                'steps' => array_values(array_filter(array_map(
                    fn ($step) => trim((string) preg_replace('/^Step:\s*\d+\s*/', '', (string) $step)),
                    (array) ($exercise['instructions'] ?? []),
                ))),
            ];
        }
        // One of each name: the first copy with an animation.
        $seen = [];
        foreach ($this->all as $id => $exercise) {
            $key = mb_strtolower($exercise['name']);
            if (isset($seen[$key]) && $exercise['machine']) {
                $this->all[$id]['machine'] = false;
            }
            $seen[$key] = true;
        }

        return $this->all;
    }

    /** @return array<string, string> */
    private function spanish(): array
    {
        if ($this->spanish === null) {
            $file = (string) config('machines.steps_es');
            $map = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
            $this->spanish = is_array($map) ? array_filter($map, 'is_string') : [];
        }

        return $this->spanish;
    }

    /** @return list<string> */
    private static function words(mixed $list): array
    {
        return array_values(array_filter(array_map(fn ($word) => is_string($word) ? trim($word) : '', (array) $list)));
    }

    private function folder(): string
    {
        return rtrim((string) config('machines.path'), '/');
    }

    /** Fixes the degree sign the set stores broken ("45Ã‚Â°") and starts the name with a capital letter. */
    private static function cleanName(string $name): string
    {
        $name = trim(str_replace(['Ã‚Â°', 'Â°'], '°', $name));

        return mb_strtoupper(mb_substr($name, 0, 1)).mb_substr($name, 1);
    }
}
