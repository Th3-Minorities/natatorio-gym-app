<?php

namespace App\Http\Controllers;

use App\Models\AcademicTerm;
use App\Models\AuditLogEntry;
use App\Models\RosterRecord;
use App\Models\Sport;
use App\Models\StaffAccount;
use App\Models\WaiverAcceptance;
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
            'people' => (object) $this->people($entries),
        ]);
    }

    /**
     * Every entry the filters match, as a CSV file with the same columns as the restore's audit file plus the account,
     * then the action, table and values in words, in the Administrator's language.
     * It covers the entries that exist when the download starts: a page is read by offset on a newest-first order, so an
     * entry written meanwhile would shift the next page and repeat rows.
     */
    public function export(Request $request): StreamedResponse
    {
        $maxId = (int) AuditLogEntry::query()->max('id');
        $query = $this->filtered($request)->where('id', '<=', $maxId)->with('staffAccount:id,name,email');
        $texts = trans('audit_log', [], $request->user('staff')->locale === 'en' ? 'en' : 'es');

        return response()->streamDownload(function () use ($query, $texts) {
            $out = fopen('php://output', 'wb');
            // The byte order mark lets Excel read the accents.
            fwrite($out, "\u{FEFF}");
            SafeCsv::put($out, [...self::CSV_COLUMNS, ...array_values($texts['columns'])]);
            foreach ($query->lazy(500)->chunk(500) as $chunk) {
                $people = $this->people($chunk);
                foreach ($chunk as $entry) {
                    SafeCsv::put($out, [
                        $entry->id, $entry->occurred_at->toIso8601String(), $entry->staff_account_id,
                        $entry->staffAccount?->name, $entry->staffAccount?->email, $entry->ip_address, $entry->user_agent,
                        $entry->action, $entry->subject_table, $entry->subject_id,
                        $entry->before_values === null ? null : json_encode($entry->before_values, JSON_UNESCAPED_UNICODE),
                        $entry->after_values === null ? null : json_encode($entry->after_values, JSON_UNESCAPED_UNICODE),
                        $entry->reason,
                        $texts['actions'][$entry->action] ?? $entry->action,
                        $texts['tables'][$entry->subject_table] ?? $entry->subject_table,
                        $this->words($texts, $entry->action, $entry->before_values, $people),
                        $this->words($texts, $entry->action, $entry->after_values, $people),
                    ]);
                }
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
     * Before or after values as "Campo: valor; Campo: valor", with the labels and words the A-13 detail uses
     * (lang/{es,en}/audit_log.php). Empty values and the staff account id (the "Hecho por" column) are left out.
     *
     * @param  array<string, mixed>|null  $values
     * @param  array<int|string, string>  $people
     */
    private function words(array $texts, string $action, ?array $values, array $people): string
    {
        $family = explode('.', $action)[0];
        $parts = [];
        foreach ($values ?? [] as $field => $value) {
            if ($value === null || $value === '' || $value === [] || $field === 'staff_account_id') {
                continue;
            }
            $label = $texts['family_fields'][$family][$field] ?? $texts['fields'][$field] ?? $field;
            $words = $field === 'user_id' ? $people : ($texts['family_values'][$family][$field] ?? $texts['values'][$field] ?? []);
            if ($field === 'authorizations' && is_array($value)) {
                $text = implode(', ', array_map(fn ($status) => $texts['values']['status'][$status] ?? $status, array_unique(array_values($value))));
            } elseif (is_array($value) && array_is_list($value) && $value === array_filter($value, is_string(...))) {
                $text = implode(', ', $value);
            } else {
                $text = is_string($value) ? $value : json_encode($value, JSON_UNESCAPED_UNICODE);
                $text = $words[$text] ?? $text;
            }
            $parts[] = "{$label}: {$text}";
        }

        return implode('; ', $parts);
    }

    /**
     * The name of each person a user_id in the before or after values points to (a released or granted authorization),
     * by id. A person deleted since (retention) has no name.
     *
     * @param  iterable<AuditLogEntry>  $entries
     * @return array<int, string>
     */
    private function people(iterable $entries): array
    {
        $ids = [];
        foreach ($entries as $entry) {
            foreach ([$entry->before_values, $entry->after_values] as $values) {
                if (is_int($values['user_id'] ?? null)) {
                    $ids[] = $values['user_id'];
                }
            }
        }

        return $ids === [] ? [] : WaiverAcceptance::query()->whereIn('user_id', array_unique($ids))->orderBy('id')
            ->pluck('full_name', 'user_id')->all();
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
