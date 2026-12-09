<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\RosterRecord;
use App\Services\AuditLog;
use App\Services\RosterPaste;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * A-05 "Pegar lista por deporte" (E-196, #207): the Administrator pastes one sport's rows, reviews the summary, then
 * saves. The save reads the rows again, so it never trusts an old summary, and adds only the new athletes.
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

        try {
            [$rows, $saved] = DB::transaction(function () use ($request, $sport, $log) {
                // Another save of the same rows waits here, then finds them on the roster.
                DB::statement('LOCK TABLE roster_records IN SHARE ROW EXCLUSIVE MODE');
                [, $rows] = $this->read($request);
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
            'sport' => ['required', 'string', 'max:50'],
            'rows' => ['required', 'string', 'max:100000'],
        ]);
        $rows = $this->paste->review($input['rows']);
        if (count($rows) > RosterPaste::MAX_ROWS) {
            throw new ApiException('roster_paste_too_many_rows', 422, ['max' => RosterPaste::MAX_ROWS]);
        }

        return [trim($input['sport']), $rows];
    }
}
