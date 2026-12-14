<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\RosterRecord;
use App\Services\AuditLog;
use App\Services\RosterPaste;
use App\Support\RosterFields;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * A-05 "Pegar lista por deporte" (E-196, #207): the Administrator pastes one sport's rows, reviews the summary, then
 * saves. The save reads the rows again and sends back the counts the review showed: if they differ from what the
 * rows give now, nothing is saved. It adds only the new athletes.
 */
class RosterPasteController extends Controller
{
    public function __construct(private RosterPaste $paste) {}

    public function review(Request $request): JsonResponse
    {
        [, $rows] = $this->read($request);

        return response()->json(['rows' => $rows, 'counts' => RosterPaste::counts($rows)]);
    }

    public function store(Request $request, AuditLog $log): JsonResponse
    {
        [$sport] = $this->read($request);
        $reviewed = $request->validate([
            'counts' => ['required', 'array:new,on_roster,repeated,error'],
            'counts.new' => ['required', 'integer', 'min:0'],
            'counts.on_roster' => ['required', 'integer', 'min:0'],
            'counts.repeated' => ['required', 'integer', 'min:0'],
            'counts.error' => ['required', 'integer', 'min:0'],
        ])['counts'];
        // The same keys in the same order as RosterPaste::counts().
        $reviewed = ['new' => (int) $reviewed['new'], 'on_roster' => (int) $reviewed['on_roster'], 'repeated' => (int) $reviewed['repeated'], 'error' => (int) $reviewed['error']];

        try {
            [$rows, $saved] = DB::transaction(function () use ($request, $sport, $log, $reviewed) {
                // The sport before the roster, in the same order as a sport removal, so the two never wait on each other.
                RosterFields::holdSport($sport);
                // Another save of the same rows waits here, then finds them on the roster.
                DB::statement('LOCK TABLE roster_records IN SHARE ROW EXCLUSIVE MODE');
                [, $rows] = $this->read($request);
                if (RosterPaste::counts($rows) !== $reviewed) {
                    throw new ApiException('roster_paste_changed', 409);
                }
                $new = array_values(array_filter($rows, fn (array $row) => $row['result'] === 'new'));
                if ($new === []) {
                    throw new ApiException('roster_paste_nothing_new', 422);
                }
                $saved = array_map(function (array $row) use ($sport, $log) {
                    $athlete = RosterRecord::query()->create([
                        'name' => $row['name'], 'sport' => $sport,
                        'student_number' => $row['student_number'], 'institutional_email' => $row['institutional_email'],
                    ]);
                    $log->record('roster.add', $athlete, null, $athlete->only(['name', 'sport', 'student_number', 'institutional_email']));

                    return $athlete;
                }, $new);

                return [$rows, $saved];
            });
        } catch (UniqueConstraintViolationException) {
            throw new ApiException('roster_paste_changed', 409);
        }

        return response()->json([
            'saved' => array_map(fn (RosterRecord $athlete) => [
                'id' => $athlete->id, ...$athlete->only(['name', 'sport', 'student_number', 'institutional_email']), 'status' => 'active',
            ], $saved),
            'rows' => $rows,
            'counts' => RosterPaste::counts($rows),
        ], 201);
    }

    /** @return array{0: string, 1: list<array<string, mixed>>} */
    private function read(Request $request): array
    {
        $input = $request->validate([
            'sport' => RosterFields::rules()['sport'],
            'rows' => ['required', 'string', 'max:100000'],
        ]);
        $rows = $this->paste->review($input['rows']);
        if (count($rows) > RosterPaste::MAX_ROWS) {
            throw new ApiException('roster_paste_too_many_rows', 422, ['max' => RosterPaste::MAX_ROWS]);
        }

        return [trim($input['sport']), $rows];
    }
}
