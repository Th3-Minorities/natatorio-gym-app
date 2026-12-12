<?php

namespace App\Services;

use App\Models\GymMachine;

/**
 * The exercise set behind the machine guide (#201): exercises.json and one GIF per exercise in gifs/, from the folder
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

    /** @var array<string, string>|null exercise id => name, read once per request */
    private ?array $all = null;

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

    /** The GIF of an exercise in the set, or null. The id is checked as a UUID first, so it never leaves gifs/. */
    public function gif(string $id): ?string
    {
        if (! preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $id)) {
            return null;
        }
        $path = $this->folder().'/gifs/'.$id.'.gif';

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
            // Only exercises with a GIF: the guide shows nothing else. The set repeats some exercises, some without one.
            if (! is_string($id) || ! is_string($name) || $this->gif($id) === null) {
                continue;
            }
            $equipment = array_map('strval', (array) ($exercise['equipments'] ?? []));
            $this->all[$id] = [
                'id' => $id,
                'name' => self::cleanName($name),
                'machine' => array_intersect($equipment, self::MACHINES) !== [],
            ];
        }
        // One of each name: the first copy with a GIF.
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
