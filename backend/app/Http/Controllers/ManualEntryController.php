<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\AuditLogEntry;
use App\Models\Authorization;
use App\Models\FacilitySession;
use App\Models\ManualVisitCount;
use App\Models\RosterRecord;
use App\Models\User;
use App\Models\WaiverAcceptance;
use App\Services\AuditLog;
use App\Services\CheckIns;
use App\Services\VisitStatistics;
use App\Support\Answers;
use Carbon\CarbonImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

/**
 * A-17 "Entradas manuales" (#87, REQ-F-95): after an outage Staff or an Administrator enter the paper log (E-218). A person with an
 * account becomes a finished visit with the paper times (E-119, D18); people without an account become a count for a
 * time block, with no names (E-132). A wrong entry is voided with a reason, never deleted (E-146). Every add and
 * void writes an audit log entry naming who did it (REQ-NF-39).
 */
class ManualEntryController extends Controller
{
    /** Newest entries the screen lists, of each kind. */
    private const LIMIT = 200;

    private const ZONE = 'America/Puerto_Rico';

    public function index(): JsonResponse
    {
        $sessions = FacilitySession::query()->whereNotNull('entered_by_staff_account_id')->with('enteredBy')
            ->orderByDesc('started_at')->limit(self::LIMIT)->get();
        $counts = ManualVisitCount::query()->with('enteredBy')->orderByDesc('starts_at')->limit(self::LIMIT)->get();
        $names = WaiverAcceptance::query()->whereIn('user_id', $sessions->pluck('user_id')->unique())->pluck('full_name', 'user_id');
        $emails = User::query()->whereIn('id', $sessions->pluck('user_id')->unique())->pluck('email', 'id');
        $reasons = $this->voidReasons($sessions->where('status', 'void')->pluck('id'), $counts->whereNotNull('voided_at')->pluck('id'));

        $entries = $sessions->map(fn (FacilitySession $session) => [
            'id' => $session->id,
            'kind' => 'person',
            'starts_at' => $session->started_at->toIso8601String(),
            'ends_at' => $session->ended_at->toIso8601String(),
            // A deleted account has no name or email left; the visit still counts (REQ-F-61).
            'person' => ['name' => $names[$session->user_id] ?? null, 'email' => $emails[$session->user_id] ?? null],
            'visits' => null,
            'status' => $session->status === 'void' ? 'void' : 'recorded',
            'entered_by' => $session->enteredBy?->name,
            'void_reason' => $reasons['facility_sessions'][$session->id] ?? null,
        ])->concat($counts->map(fn (ManualVisitCount $count) => [
            'id' => $count->id,
            'kind' => 'count',
            'starts_at' => $count->starts_at->toIso8601String(),
            'ends_at' => $count->ends_at->toIso8601String(),
            'person' => null,
            'visits' => $count->visits,
            'status' => $count->voided_at === null ? 'recorded' : 'void',
            'entered_by' => $count->enteredBy?->name,
            'void_reason' => $reasons['manual_visit_counts'][$count->id] ?? null,
        ]))->sortByDesc('starts_at')->take(self::LIMIT)->values();

        return response()->json(['entries' => $entries->all()]);
    }

    public function store(Request $request, AuditLog $log): JsonResponse
    {
        $input = $request->validate([
            'kind' => ['required', 'string', 'in:person,count'],
            'user_id' => ['required_if:kind,person', 'prohibited_unless:kind,person', 'integer', 'min:1'],
            'visits' => ['required_if:kind,count', 'prohibited_unless:kind,count', 'integer', 'min:1', 'max:500'],
            'date' => ['required', 'string', 'date_format:Y-m-d', 'after_or_equal:2000-01-01'],
            'start' => ['required', 'string', 'date_format:H:i'],
            'end' => ['required', 'string', 'date_format:H:i', 'after:start'],
        ]);
        $start = CarbonImmutable::createFromFormat('Y-m-d H:i', "{$input['date']} {$input['start']}", self::ZONE);
        $end = CarbonImmutable::createFromFormat('Y-m-d H:i', "{$input['date']} {$input['end']}", self::ZONE);
        // The paper log tells what already happened.
        if ($end->isFuture()) {
            throw new ApiException('validation_failed', 422, ['end' => ['before_or_equal']]);
        }
        $this->refuseSavedDay($start);

        $entry = $input['kind'] === 'person'
            ? $this->addVisit((int) $input['user_id'], $start, $end, $log)
            : $this->addCount((int) $input['visits'], $start, $end, $log);

        return response()->json(['entry' => $entry], 201);
    }

    public function voidVisit(Request $request, int $session, AuditLog $log): JsonResponse
    {
        $reason = $this->reason($request);
        DB::transaction(function () use ($session, $reason, $log) {
            $row = FacilitySession::query()->whereNotNull('entered_by_staff_account_id')->whereKey($session)
                ->lockForUpdate()->first() ?? throw new ApiException('not_found', 404);
            if ($row->status === 'void') {
                throw new ApiException('manual_entry_already_void', 409);
            }
            $this->refuseSavedDay($row->started_at->toImmutable());
            $row->forceFill(['status' => 'void'])->save();
            $log->record('manual_entry.void', $row, ['status' => 'checked_out'], ['status' => 'void'], $reason);
            Answers::changed(Answers::MANUAL_ENTRIES);
        });

        return response()->json(['voided' => true]);
    }

    public function voidCount(Request $request, int $count, AuditLog $log): JsonResponse
    {
        $reason = $this->reason($request);
        DB::transaction(function () use ($count, $reason, $log) {
            $row = ManualVisitCount::query()->whereKey($count)->lockForUpdate()->first() ?? throw new ApiException('not_found', 404);
            if ($row->voided_at !== null) {
                throw new ApiException('manual_entry_already_void', 409);
            }
            $this->refuseSavedDay($row->starts_at->toImmutable());
            $row->forceFill(['voided_at' => now()])->save();
            $log->record('manual_entry.void', $row, ['voided' => false], ['voided' => true], $reason);
            Answers::changed(Answers::MANUAL_ENTRIES);
        });

        return response()->json(['voided' => true]);
    }

    /** A finished visit with the paper times, under the authorization the person had that day (E-119). */
    private function addVisit(int $userId, CarbonImmutable $start, CarbonImmutable $end, AuditLog $log): array
    {
        $user = User::query()->whereNull('deleted_at')->whereKey($userId)->first() ?? throw new ApiException('not_found', 404);
        $day = $start->toDateString();
        // Staff checked the payment by hand during the outage (REQ-NF-31); the visit still needs an authorization of that day's term,
        // one that already existed by the end of that day.
        $authorization = Authorization::query()->select('authorizations.*')
            ->join('academic_terms', 'academic_terms.id', '=', 'authorizations.academic_term_id')
            ->where('authorizations.user_id', $user->id)->where('authorizations.status', 'active')
            ->where('authorizations.created_at', '<=', $start->endOfDay())
            ->where('academic_terms.starts_on', '<=', $day)->where('academic_terms.ends_on', '>=', $day)
            ->orderByDesc('academic_terms.starts_on')->first()
            ?? throw new ApiException('manual_entry_no_authorization', 409);

        // The one-visit-at-a-time constraint only blocks up to ends_at (2 hours), so a longer paper visit is stored capped.
        $end = $end->min($start->addHours(2));

        try {
            $session = DB::transaction(function () use ($user, $authorization, $start, $end, $log) {
                $session = FacilitySession::query()->create([
                    'user_id' => $user->id,
                    'authorization_id' => $authorization->id,
                    'authorization_type' => $authorization->type,
                    'member_group' => CheckIns::memberGroup($authorization),
                    'sport' => $authorization->type === 'athlete' ? ($authorization->rosterRecord?->sport ?? RosterRecord::NO_SPORT) : null,
                    'started_at' => $start,
                    'ends_at' => $start->addHours(2),
                    'ended_at' => $end,
                    'status' => 'checked_out',
                    'entered_by_staff_account_id' => Auth::guard('staff')->id(),
                ]);
                $log->record('manual_entry.add', $session, null, [
                    'started_at' => $start->toIso8601String(), 'ended_at' => $end->toIso8601String(),
                ]);
                Answers::changed(Answers::MANUAL_ENTRIES);

                return $session;
            });
        } catch (QueryException $error) {
            // The one-visit-at-a-time constraint: the person already has a visit in that time.
            throw ($error->errorInfo[0] ?? null) === '23P01' ? new ApiException('manual_entry_overlap', 409) : $error;
        }

        return ['id' => $session->id, 'kind' => 'person'];
    }

    /** People without an account: a count for the time block, with no names (E-132). */
    private function addCount(int $visits, CarbonImmutable $start, CarbonImmutable $end, AuditLog $log): array
    {
        $count = DB::transaction(function () use ($visits, $start, $end, $log) {
            $count = ManualVisitCount::query()->create([
                'starts_at' => $start, 'ends_at' => $end, 'visits' => $visits,
                'entered_by_staff_account_id' => Auth::guard('staff')->id(),
            ]);
            $log->record('manual_entry.add', $count, null, [
                'starts_at' => $start->toIso8601String(), 'ends_at' => $end->toIso8601String(), 'visits' => $visits,
            ]);
            Answers::changed(Answers::MANUAL_ENTRIES);

            return $count;
        });

        return ['id' => $count->id, 'kind' => 'count'];
    }

    /**
     * The cleanup saved this day's totals before deleting its visits, and never counts the day again (E-133), so an
     * entry or a void there would never reach the statistics.
     */
    private function refuseSavedDay(CarbonImmutable $start): void
    {
        if ($start < VisitStatistics::liveFrom()) {
            throw new ApiException('manual_entry_day_saved', 409);
        }
    }

    private function reason(Request $request): string
    {
        return trim($request->validate(['reason' => ['required', 'string', 'min:10', 'max:1000']])['reason']);
    }

    /**
     * Why each voided entry was voided, from its audit log entry (E-146).
     *
     * @return array<string, array<int, string>>
     */
    private function voidReasons($sessionIds, $countIds): array
    {
        $reasons = ['facility_sessions' => [], 'manual_visit_counts' => []];
        foreach (['facility_sessions' => $sessionIds, 'manual_visit_counts' => $countIds] as $table => $ids) {
            if ($ids->isNotEmpty()) {
                $reasons[$table] = AuditLogEntry::query()->where('action', 'manual_entry.void')
                    ->where('subject_table', $table)->whereIn('subject_id', $ids)->pluck('reason', 'subject_id')->all();
            }
        }

        return $reasons;
    }
}
