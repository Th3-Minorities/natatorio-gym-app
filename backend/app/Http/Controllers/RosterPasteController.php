<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\RosterRecord;
use App\Services\AuditLog;
use App\Services\RosterEdit;
use App\Services\RosterPaste;
use App\Services\RosterWithdrawal;
use App\Support\RosterFields;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * A-05 "Pegar lista por deporte" (E-196, #207): the Administrator pastes one sport's rows, reviews the summary, then
 * saves. The save reads the rows again and sends back the counts the review showed: if they differ from what the
 * rows give now, nothing is saved. It adds the new athletes and updates the athletes with different data the
 * Administrator marked, reinstating the withdrawn ones among them, in one transaction. The pasted sport is added to
 * the ones an athlete has (#346).
 */
class RosterPasteController extends Controller
{
    public function __construct(private RosterPaste $paste) {}

    public function review(Request $request): JsonResponse
    {
        [, $rows] = $this->read($request);

        return response()->json(['rows' => $rows, 'counts' => RosterPaste::counts($rows)]);
    }

    public function store(Request $request, RosterEdit $edit, AuditLog $log, RosterWithdrawal $withdrawal): JsonResponse
    {
        [$sport] = $this->read($request);
        $input = $request->validate([
            'counts' => ['required', 'array:new,different,repeated,error'],
            'counts.new' => ['required', 'integer', 'min:0'],
            'counts.different' => ['required', 'integer', 'min:0'],
            'counts.repeated' => ['required', 'integer', 'min:0'],
            'counts.error' => ['required', 'integer', 'min:0'],
            // The lines of the rows with different data marked "Actualizar".
            'update' => ['sometimes', 'array'],
            'update.*' => ['integer', 'distinct'],
        ]);
        $reviewed = $input['counts'];
        // The same keys in the same order as RosterPaste::counts().
        $reviewed = ['new' => (int) $reviewed['new'], 'different' => (int) $reviewed['different'], 'repeated' => (int) $reviewed['repeated'], 'error' => (int) $reviewed['error']];
        $marked = array_map('intval', $input['update'] ?? []);

        try {
            [$rows, $saved, $updated] = DB::transaction(function () use ($request, $sport, $edit, $log, $withdrawal, $reviewed, $marked) {
                // The sport before the roster, in the same order as a sport removal, so the two never wait on each other.
                $sports = RosterFields::holdSports([$sport], 'sport');
                // Another save of the same rows waits here, then finds them on the roster. The lock also waits for a save
                // that holds an athlete's row, since adding a sport needs that row too.
                DB::statement('LOCK TABLE roster_records IN EXCLUSIVE MODE');
                [, $rows] = $this->read($request);
                if (RosterPaste::counts($rows) !== $reviewed) {
                    throw new ApiException('roster_paste_changed', 409);
                }
                $new = array_values(array_filter($rows, fn (array $row) => $row['result'] === 'new'));
                $update = array_values(array_filter($rows, fn (array $row) => $row['result'] === 'different' && in_array($row['line'], $marked, true)));
                if (count($update) !== count($marked)) {
                    throw new ApiException('roster_paste_changed', 409);
                }
                if ($new === [] && $update === []) {
                    throw new ApiException('roster_paste_nothing_new', 422);
                }
                $updated = array_map(function (array $row) use ($edit, $log, $withdrawal) {
                    $athlete = RosterRecord::query()->findOrFail($row['athlete_id']);
                    if ($row['status'] === 'withdrawn') {
                        // The same reinstatement as "Restituir", logged the same way, without its typed reason.
                        $withdrawal->reinstate($athlete, fn (array $before, array $after) => $log->record('roster.reinstate', $athlete, $before, $after), nameAthlete: true);
                    }
                    $values = array_map(fn (array $difference) => $difference['list'], $row['differences']) + RosterFields::values($athlete);
                    if (isset($values['sport'])) {
                        $values['sports'][] = $values['sport'];
                        unset($values['sport']);
                    }
                    $edit->check($athlete, $values);

                    return $edit->update($athlete, $values);
                }, $update);
                $saved = array_map(function (array $row) use ($sports, $log) {
                    $athlete = RosterRecord::query()->create([
                        'name' => $row['name'],
                        'student_number' => $row['student_number'], 'institutional_email' => $row['institutional_email'],
                    ]);
                    $athlete->sports()->attach($sports);
                    $log->record('roster.add', $athlete, null, RosterFields::values($athlete));

                    return $athlete;
                }, $new);

                return [$rows, $saved, $updated];
            });
        } catch (UniqueConstraintViolationException) {
            throw new ApiException('roster_paste_changed', 409);
        }

        $show = fn (RosterRecord $athlete) => [
            'id' => $athlete->id, ...RosterFields::values($athlete), 'status' => $athlete->removed_at === null ? 'active' : 'withdrawn',
        ];

        return response()->json([
            'saved' => array_map($show, $saved),
            'updated' => array_map($show, $updated),
            'rows' => $rows,
            'counts' => RosterPaste::counts($rows),
        ], 201);
    }

    /** @return array{0: string, 1: list<array<string, mixed>>} */
    private function read(Request $request): array
    {
        $input = $request->validate([
            'sport' => RosterFields::sport(),
            'rows' => ['required', 'string', 'max:100000'],
        ]);
        $rows = $this->paste->review($input['rows'], trim($input['sport']));
        if (count($rows) > RosterPaste::MAX_ROWS) {
            throw new ApiException('roster_paste_too_many_rows', 422, ['max' => RosterPaste::MAX_ROWS]);
        }

        return [trim($input['sport']), $rows];
    }
}
