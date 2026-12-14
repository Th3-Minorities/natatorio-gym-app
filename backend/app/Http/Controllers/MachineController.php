<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\GymMachine;
use App\Services\AuditLog;
use App\Services\MachineCatalog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * The machine guide (#201): each machine is an animation and its name. Staff see the list; the Administrator adds machines
 * from the exercise set and removes them, and saves the list at once ("Guardar cambios").
 */
class MachineController extends Controller
{
    /** The most machines the guide holds: well above what the gym has, and enough to keep a request small. */
    private const MOST = 200;

    public function index(): JsonResponse
    {
        return response()->json(['machines' => $this->shown()]);
    }

    /** The User's guide: each machine with its body zones, muscles and steps, so a machine page opens offline too. */
    public function forUsers(MachineCatalog $catalog): JsonResponse
    {
        return response()->json(['machines' => array_map(
            fn (array $machine) => $machine + $catalog->details($machine['id']),
            $this->shown(),
        )]);
    }

    /** The machines the Administrator can add, sorted by name. */
    public function catalog(MachineCatalog $catalog): JsonResponse
    {
        return response()->json(['machines' => $catalog->machines()]);
    }

    public function update(Request $request, MachineCatalog $catalog, AuditLog $log): JsonResponse
    {
        $input = $request->validate([
            'ids' => ['present', 'array', 'max:'.self::MOST],
            'ids.*' => ['required', 'string', 'uuid', 'distinct'],
        ]);

        DB::transaction(function () use ($input, $catalog, $log) {
            $current = GymMachine::query()->lockForUpdate()->get()->keyBy('exercise_id');
            $names = [];
            foreach ($input['ids'] as $index => $id) {
                // A machine already on the guide stays even if the set is missing on this server.
                $name = $current->get($id)?->name ?? $catalog->name($id);
                if ($name === null) {
                    throw new ApiException('validation_failed', 422, ["ids.$index" => ['exists']]);
                }
                $names[$id] = $name;
            }

            $before = $current->sortBy('position')->pluck('name')->all();
            GymMachine::query()->whereNotIn('exercise_id', array_keys($names))->delete();
            $position = 0;
            foreach ($names as $id => $name) {
                GymMachine::query()->updateOrCreate(['exercise_id' => $id], ['name' => $name, 'position' => ++$position]);
            }

            $after = array_values($names);
            if ($before !== $after) {
                $log->record('machines.update', null, ['machines' => implode(', ', $before)], ['machines' => implode(', ', $after)]);
            }
        });

        return response()->json(['machines' => $this->shown()]);
    }

    /** One machine's animation, an animated WebP. The set never changes a file, so the browser keeps it for a week. */
    public function gif(string $id, MachineCatalog $catalog): BinaryFileResponse
    {
        return $this->webp($catalog->gif($id));
    }

    /** The animation's first frame, for a phone that asks for reduced motion. */
    public function still(string $id, MachineCatalog $catalog): BinaryFileResponse
    {
        return $this->webp($catalog->still($id));
    }

    private function webp(?string $path): BinaryFileResponse
    {
        abort_if($path === null, 404);

        return response()->file($path, ['Content-Type' => 'image/webp', 'Cache-Control' => 'private, max-age=604800']);
    }

    /** @return list<array{id: string, name: string}> */
    private function shown(): array
    {
        return GymMachine::query()->orderBy('position')->get(['exercise_id', 'name'])
            ->map(fn (GymMachine $machine) => ['id' => $machine->exercise_id, 'name' => $machine->name])->all();
    }
}
