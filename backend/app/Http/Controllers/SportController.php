<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\RosterRecord;
use App\Models\Sport;
use App\Services\AuditLog;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

/**
 * The sports the roster chooses from (#346). Staff and Administrators read the list; Administrators add sports and
 * remove the ones they added. The presets are never removed.
 */
class SportController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            // By the key, so accents and case do not change the order.
            'sports' => Sport::query()->withCount([
                'athletes as active_count' => fn (Builder $query) => $query->whereNull('removed_at'),
                'athletes as only_count' => fn (Builder $query) => $query->whereNull('removed_at')->has('sports', '=', 1),
            ])->orderBy('key')->get()->map($this->show(...))->all(),
            'no_sport_count' => RosterRecord::query()->whereNull('removed_at')->whereDoesntHave('sports')->count(),
        ]);
    }

    public function store(Request $request, AuditLog $log): JsonResponse
    {
        $name = Sport::clean($request->validate(['name' => ['required', 'string', 'max:50']])['name']);
        $key = Sport::keyFor($name);
        // A few letters spell out longer without accents; a name made of them alone could outgrow the key column.
        if (strlen($key) > 150) {
            $this->refuse('max');
        }
        // "Sin deporte" is how the screens and visits name the athletes with no sport, so it is never a sport itself.
        if ($key === Sport::keyFor(RosterRecord::NO_SPORT)) {
            $this->refuse('not_in');
        }

        if ($taken = $this->withKey($key)) {
            throw $this->taken($taken);
        }

        try {
            $sport = DB::transaction(function () use ($name, $key, $log) {
                $sport = Sport::query()->create(['name' => $name, 'key' => $key, 'preset' => false]);
                $log->record('sport.add', $sport, null, ['name' => $sport->name]);

                return $sport;
            });
        } catch (UniqueConstraintViolationException) {
            // The same sport added at the same moment: the unique index stops the second.
            throw $this->taken($this->withKey($key));
        }

        return response()->json(['sport' => $this->show($sport)], 201);
    }

    /**
     * Removes a sport an Administrator added. Its athletes, withdrawn ones too, keep their other sports; the ones who
     * had no other are left with none until someone gives them one. Their visits keep the sports they had.
     */
    public function destroy(Sport $sport, AuditLog $log): JsonResponse
    {
        if ($sport->preset) {
            throw new ApiException('sport_preset', 422);
        }

        $cleared = DB::transaction(function () use ($sport, $log) {
            // A roster save holds the sport the same way, so it either finishes first and is cleared here, or waits and is refused.
            $sport = Sport::query()->whereKey($sport->id)->lockForUpdate()->first() ?? throw new ApiException('not_found', 404);
            $athletes = $sport->athletes()->count();
            $cleared = $sport->athletes()->has('sports', '=', 1)->count();
            $sport->delete();
            $log->record('sport.remove', $sport, ['name' => $sport->name, 'athletes' => $athletes], ['athletes_without_sport' => $cleared]);

            return $cleared;
        });

        return response()->json(['cleared' => $cleared]);
    }

    private function refuse(string $rule): never
    {
        $failed = Validator::make([], []);
        $failed->addFailure('name', $rule);
        throw new ValidationException($failed);
    }

    private function withKey(string $key): ?Sport
    {
        return Sport::query()->where('key', $key)->first();
    }

    private function taken(?Sport $sport): ApiException
    {
        return new ApiException('sport_taken', 422, $sport ? ['sport' => ['name' => $sport->name]] : []);
    }

    /**
     * With how many active athletes have the sport, and how many of them have no other.
     *
     * @return array{id: int, name: string, preset: bool, active_count: int, only_count: int}
     */
    private function show(Sport $sport): array
    {
        return [
            'id' => $sport->id, 'name' => $sport->name, 'preset' => $sport->preset,
            'active_count' => (int) $sport->active_count, 'only_count' => (int) $sport->only_count,
        ];
    }
}
