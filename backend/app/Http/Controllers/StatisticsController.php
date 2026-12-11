<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\AcademicTerm;
use App\Services\VisitStatistics;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Date;

/** #29: the statistics of a Puerto Rico reporting period. VisitStatistics does the counting. */
class StatisticsController extends Controller
{
    public function __construct(private VisitStatistics $visits) {}

    public function __invoke(Request $request): JsonResponse
    {
        return response()->json($this->statistics($request));
    }

    /**
     * The statistics of the period the request asks for. The Administrator's download (REQ-F-101) uses this too,
     * so the file and the screen always show the same numbers for the same period (E-142).
     *
     * @return array<string, mixed>
     */
    public function statistics(Request $request): array
    {
        $now = Date::now('America/Puerto_Rico')->toImmutable();
        $filters = $request->validate([
            'period' => ['sometimes', 'required', 'string', 'in:day,week,month,term,year,custom'],
            'date' => ['bail', 'sometimes', 'required', 'string', 'date_format:Y-m-d', 'after_or_equal:2000-01-01', 'before_or_equal:'.$now->toDateString()],
            'start_date' => ['required_if:period,custom', 'date_format:Y-m-d', 'after_or_equal:2000-01-01', 'before_or_equal:'.$now->toDateString()],
            'end_date' => ['required_if:period,custom', 'date_format:Y-m-d', 'after_or_equal:start_date', 'before_or_equal:'.$now->toDateString()],
            // 0 leaves out the paper-log entries (REQ-F-61, REQ-F-95); they count unless the request says so.
            'paper' => ['sometimes', 'required', 'string', 'in:0,1'],
        ]);
        $period = $filters['period'] ?? 'week';
        $reference = isset($filters['date'])
            ? CarbonImmutable::parse($filters['date'], 'America/Puerto_Rico')
            : $now;
        // Academic terms use the actual dates configured by the gym.
        switch ($period) {
            case 'day':
                $start = $reference->startOfDay();
                $end = $start->addDay();
                break;
            case 'month':
                $start = $reference->startOfMonth();
                $end = $start->addMonth();
                break;
            case 'year':
                $start = $reference->startOfYear();
                $end = $start->addYear();
                break;
            case 'term':
                $term = AcademicTerm::query()
                    ->where('starts_on', '<=', $reference->toDateString())
                    ->where('ends_on', '>=', $reference->toDateString())->first();
                // Between terms (summer, winter break) there is no term to show; the PWA explains it.
                if ($term === null) {
                    throw new ApiException('statistics_no_term', 422);
                }
                $start = CarbonImmutable::parse($term->starts_on->toDateString(), 'America/Puerto_Rico');
                $end = CarbonImmutable::parse($term->ends_on->toDateString(), 'America/Puerto_Rico')->addDay();
                break;
            case 'custom':
                $start = CarbonImmutable::parse($filters['start_date'], 'America/Puerto_Rico');
                $end = CarbonImmutable::parse($filters['end_date'], 'America/Puerto_Rico')->addDay();
                break;
            default:
                $start = $reference->startOfWeek(CarbonInterface::MONDAY);
                $end = $start->addWeek();
        }

        return ['period' => $period, ...$this->visits->between($start, $end, ($filters['paper'] ?? '1') === '1')];
    }
}
