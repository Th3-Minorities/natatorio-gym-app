<?php

namespace App\Http\Controllers;

use App\Models\AcademicTerm;
use App\Models\AuditLogEntry;
use App\Models\RosterRecord;
use App\Models\Sport;
use App\Models\StaffAccount;
use App\Support\SafeCsv;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * A-13 "Registro de auditoría" (#69, REQ-NF-39, REQ-F-93), Administrators only. It reads and exports; no route edits
 * or deletes an entry (E-108). Filters: a date range in Puerto Rico days, one action (or all the roster ones) and one staff
 * account or the system. Newest first.
 */
class AuditLogController extends Controller
{
    /** The rows the screen gets; the count and the export cover every entry the filters match. */
    public const SHOWN = 200;

    /** The action filter value for every roster.* action. */
    public const ROSTER_CHANGES = 'roster';

    private const CSV_COLUMNS = [
        'id', 'occurred_at', 'staff_account_id', 'staff_account_name', 'staff_account_email', 'ip_address', 'user_agent',
        'action', 'subject_table', 'subject_id', 'before_values', 'after_values', 'reason',
    ];

    public function index(Request $request): JsonResponse
    {
        $query = $this->filtered($request);
        $total = (clone $query)->count();
        $entries = $query->with('staffAccount:id,name,email')->limit(self::SHOWN)->get();
        $subjects = $this->subjects($entries);

        return response()->json([
            'total' => $total,
            'entries' => $entries->map(fn (AuditLogEntry $entry) => [
                'id' => $entry->id,
                'occurred_at' => $entry->occurred_at->toISOString(),
                'account' => $entry->staffAccount?->only('name', 'email'),
                'action' => $entry->action,
                'subject' => $subjects["{$entry->subject_table}:{$entry->subject_id}"] ?? null,
                'ip_address' => $entry->ip_address,
                'user_agent' => $entry->user_agent,
                'before_values' => $entry->before_values,
                'after_values' => $entry->after_values,
                'reason' => $entry->reason,
            ])->all(),
            // The filter lists: every staff account, deactivated ones too, and every action the log holds.
            'accounts' => StaffAccount::query()->orderBy('name')->orderBy('id')->get(['id', 'name'])->map->only('id', 'name')->all(),
            'actions' => AuditLogEntry::query()->distinct()->orderBy('action')->pluck('action')->all(),
        ]);
    }

    /**
     * Every entry the filters match, as a CSV file with the same columns as the restore's audit file plus the account.
     * It covers the entries that exist when the download starts: a page is read by offset on a newest-first order, so an
     * entry written meanwhile would shift the next page and repeat rows.
     */
    public function export(Request $request): StreamedResponse
    {
        $maxId = (int) AuditLogEntry::query()->max('id');
        $query = $this->filtered($request)->where('id', '<=', $maxId)->with('staffAccount:id,name,email');

        return response()->streamDownload(function () use ($query) {
            $out = fopen('php://output', 'wb');
            // The byte order mark lets Excel read the accents.
            fwrite($out, "\u{FEFF}");
            SafeCsv::put($out, self::CSV_COLUMNS);
            foreach ($query->lazy(500) as $entry) {
                SafeCsv::put($out, [
                    $entry->id, $entry->occurred_at->toIso8601String(), $entry->staff_account_id,
                    $entry->staffAccount?->name, $entry->staffAccount?->email, $entry->ip_address, $entry->user_agent,
                    $entry->action, $entry->subject_table, $entry->subject_id,
                    $entry->before_values === null ? null : json_encode($entry->before_values, JSON_UNESCAPED_UNICODE),
                    $entry->after_values === null ? null : json_encode($entry->after_values, JSON_UNESCAPED_UNICODE),
                    $entry->reason,
                ]);
            }
            fclose($out);
        }, 'audit-log-'.Carbon::now()->format('Y-m-d').'.csv', [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    /** @return Builder<AuditLogEntry> */
    private function filtered(Request $request): Builder
    {
        $input = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', ...($request->filled('from') ? ['after_or_equal:from'] : [])],
            'action' => ['nullable', 'string', 'max:50', 'regex:/^[a-z_.]+$/'],
            'account' => ['nullable', 'string', 'regex:/^(system|[0-9]{1,18})$/'],
        ]);
        // With its offset, so the database compares the Puerto Rico day and not a UTC one.
        $day = fn (string $date, int $add = 0) => Carbon::createFromFormat('Y-m-d', $date, config('app.timezone'))
            ->startOfDay()->addDays($add)->toIso8601String();

        return AuditLogEntry::query()
            ->when($input['from'] ?? null, fn ($query, $from) => $query->where('occurred_at', '>=', $day($from)))
            ->when($input['to'] ?? null, fn ($query, $to) => $query->where('occurred_at', '<', $day($to, 1)))
            ->when($input['action'] ?? null, fn ($query, $action) => $action === self::ROSTER_CHANGES
                ? $query->where('action', 'like', 'roster.%')
                : $query->where('action', $action))
            ->when($input['account'] ?? null, fn ($query, $account) => $account === 'system'
                ? $query->whereNull('staff_account_id')
                : $query->where('staff_account_id', (int) $account))
            ->orderByDesc('occurred_at')
            ->orderByDesc('id');
    }

    /**
     * "Persona o registro": the name of the record each entry is about, for the tables that have one. A record deleted
     * since (retention) has no name.
     *
     * @param  Collection<int, AuditLogEntry>  $entries
     * @return array<string, array{name: string, student_number?: string, email?: string}>
     */
    private function subjects(Collection $entries): array
    {
        $models = [
            'roster_records' => [RosterRecord::class, ['name', 'student_number']],
            'staff_accounts' => [StaffAccount::class, ['name', 'email']],
            'academic_terms' => [AcademicTerm::class, ['name']],
            'sports' => [Sport::class, ['name']],
        ];
        $found = [];
        foreach ($entries->whereNotNull('subject_id')->groupBy('subject_table') as $table => $group) {
            if (! isset($models[$table])) {
                continue;
            }
            [$model, $columns] = $models[$table];
            foreach ($model::query()->whereKey($group->pluck('subject_id')->unique()->all())->get(['id', ...$columns]) as $record) {
                $found["{$table}:{$record->id}"] = $record->only($columns);
            }
        }

        return $found;
    }
}
