<?php

namespace App\Http\Controllers;

use App\Models\StaffAccount;
use Carbon\CarbonImmutable;
use Dompdf\Dompdf;
use Dompdf\Options;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Date;
use Illuminate\Validation\Rule;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\Shared\Date as ExcelDate;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\NumberFormat;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Symfony\Component\HttpFoundation\Response;

/**
 * The statistics of the chosen period as a PDF file (charts and totals) or an Excel file (the numbers), for
 * Administrators only (REQ-F-101, E-141). The period comes in the same query as the screen's and the numbers come
 * from the same code, so the file and the screen agree (E-142). The end-of-term summary is this file with the term
 * chosen (E-144).
 */
class StatisticsDownloadController extends Controller
{
    private const TYPES = [
        'pdf' => 'application/pdf',
        'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ];

    public function __invoke(Request $request, StatisticsController $statistics): Response
    {
        $format = $request->validate(['format' => ['required', 'string', Rule::in(array_keys(self::TYPES))]])['format'];
        $report = $this->report($statistics->statistics($request), $request->user('staff'));
        $content = $format === 'xlsx' ? $this->excel($report) : $this->pdf($report);
        $name = $report['texts']['file'].'-'.$report['data']['start_date'].'-'.$report['data']['end_date'].'.'.$format;

        return response($content, 200, [
            'Content-Type' => self::TYPES[$format],
            'Content-Disposition' => "attachment; filename={$name}",
            'Cache-Control' => 'no-store, private',
        ]);
    }

    /**
     * The texts, labels and rows of the file, in the Administrator's language.
     *
     * @param  array<string, mixed>  $data  the statistics, as StatisticsController gives them
     * @return array<string, mixed>
     */
    public function report(array $data, StaffAccount $admin): array
    {
        $locale = $admin->locale === 'en' ? 'en' : 'es';
        $texts = trans('statistics_download', [], $locale);
        $date = fn (string $iso, string $pattern = 'date'): string => $this->date(CarbonImmutable::parse($iso), $texts, $pattern);
        $hour = fn (int $hour): string => str_replace(':hour', (string) ($hour % 12 ?: 12), $texts[$hour < 12 ? 'am' : 'pm']);
        $week = count($data['days']) <= 7;

        // Long periods go by calendar month, like the screen, so the chart stays readable.
        $monthly = count($data['days']) > 31;
        $periods = [];
        foreach ($data['days'] as $day) {
            $key = $monthly ? substr($day['date'], 0, 7) : $day['date'];
            // Under each column: the month, the weekday and day of a week, or the day of the month.
            $periods[$key] ??= [
                'label' => $monthly ? $date($day['date'], 'month') : $date($day['date'], 'day'),
                'short' => $date($day['date'], $monthly ? 'month_short' : ($week ? 'day_short' : 'day_number')),
                'visits' => 0, 'peak' => 0,
            ];
            $periods[$key]['visits'] += $day['visits'];
            $periods[$key]['peak'] = max($periods[$key]['peak'], $day['peak_occupancy']);
        }

        $hourVisits = array_column($data['hours'], 'visits', 'hour');
        $mostByHour = max([0, ...$hourVisits]);
        $mostByDay = max([0, ...array_column($data['days'], 'visits')]);
        $groups = array_filter(
            $data['member_visits'],
            fn (int $visits, string $group): bool => $group !== 'unclassified' || $visits > 0,
            ARRAY_FILTER_USE_BOTH,
        );

        $hours = array_map(fn (array $row): array => [
            'label' => $hour($row['hour']), 'short' => $hour($row['hour']), 'visits' => $row['visits'],
        ], $data['hours']);
        $periodRows = array_values($periods);

        return [
            'locale' => $locale,
            'texts' => $texts,
            'data' => $data,
            'made' => $date(Date::now('America/Puerto_Rico')->toDateString(), 'date_long'),
            'period' => $texts['periods'][$data['period']],
            'source' => $data['paper'] ? $texts['source_text_paper'] : $texts['source_text'],
            'paper' => strtr($data['paper'] ? $texts['paper_included'] : $texts['paper_left_out'], [':count' => number_format($data['paper_visits'])]),
            'range' => strtr($texts['range'], [':start' => $date($data['start_date']), ':end' => $date($data['end_date'])]),
            'range_long' => $data['start_date'] === $data['end_date']
                ? $date($data['start_date'], 'date_long')
                : strtr($texts['range'], [':start' => $date($data['start_date'], 'date_long'), ':end' => $date($data['end_date'], 'date_long')]),
            'charts' => [
                'visits' => $this->columns(array_map(fn (array $row): array => [$row['short'], $row['visits']], $periodRows)),
                'peak' => $this->columns(array_map(fn (array $row): array => [$row['short'], $row['peak']], $periodRows)),
                'hours' => $this->columns(array_map(fn (array $row): array => [$row['short'], $row['visits']], $hours)),
            ],
            'metrics' => [
                $texts['visits'] => $data['visits'],
                $texts['unique_people'] => $data['unique_people'],
                $texts['average_occupancy'] => $data['average_occupancy'],
                $texts['maximum_occupancy'] => $data['maximum_occupancy'],
            ],
            'highlights' => [
                $this->highlight($texts, $texts['peak_hour'], $mostByHour === 0 ? [] : array_map(
                    $hour, array_keys(array_filter($hourVisits, fn (int $visits): bool => $visits === $mostByHour)),
                ), $mostByHour, 'tied_hours', 'no_peak'),
                $this->highlight($texts, $texts['busiest_day'], $mostByDay === 0 ? [] : array_map(
                    fn (array $day): string => $date($day['date'], 'day'),
                    array_values(array_filter($data['days'], fn (array $day): bool => $day['visits'] === $mostByDay)),
                ), $mostByDay, 'tied_days', 'no_peak'),
                $this->highlight($texts, $texts['quietest_hour'], array_map($hour, $data['quietest_hour']['hours'] ?? []),
                    $data['quietest_hour']['visits'] ?? 0, 'tied_hours', 'no_quiet'),
                $this->highlight($texts, $texts['quietest_day'], array_map(
                    fn (string $day): string => $date($day, 'day'), $data['quietest_day']['dates'] ?? [],
                ), $data['quietest_day']['visits'] ?? 0, 'tied_days', 'no_quiet'),
            ],
            'monthly' => $monthly,
            'periods' => $periodRows,
            'days' => array_map(fn (array $day): array => [
                'date' => CarbonImmutable::parse($day['date']),
                'visits' => $day['visits'],
                'peak' => $day['peak_occupancy'],
            ], $data['days']),
            'hours' => $hours,
            'groups' => array_map(
                fn (string $group, int $visits): array => ['label' => $texts['groups'][$group], 'visits' => $visits],
                array_keys($groups), array_values($groups),
            ),
            'sports' => array_map(fn (array $row): array => ['label' => $row['sport'], 'visits' => $row['visits']], $data['sports']),
        ];
    }

    /**
     * One of the four highlights, as the screen shows it: the first label, its visits and how many tie.
     *
     * @param  array<string, mixed>  $texts
     * @param  list<string>  $labels
     * @return array{label: string, value: string, detail: ?string, visits: ?int, ties: string, tied: string}
     */
    private function highlight(array $texts, string $label, array $labels, int $visits, string $tied, string $empty): array
    {
        $detail = $texts['visits'].': '.number_format($visits);
        if (count($labels) > 1) {
            $detail .= ' · '.str_replace(':count', (string) count($labels), $texts[$tied]);
        }

        return [
            'label' => $label,
            'value' => $labels[0] ?? $texts[$empty],
            'detail' => $labels === [] ? null : $detail,
            'visits' => $labels === [] ? null : $visits,
            'ties' => count($labels) > 1 ? implode(', ', $labels) : '',
            'tied' => count($labels) > 1 ? str_replace(':count', (string) count($labels), $texts[$tied]) : '',
        ];
    }

    /** @param  array<string, mixed>  $texts */
    private function date(CarbonImmutable $date, array $texts, string $pattern): string
    {
        return strtr($texts[$pattern], [
            ':weekday' => $texts['weekdays'][$date->dayOfWeek],
            ':day' => $date->day,
            ':month' => $texts['months'][$date->month - 1],
            ':Month' => $texts['months_long'][$date->month - 1],
            ':year' => $date->year,
        ]);
    }

    /** @param  array<string, mixed>  $report */
    private function pdf(array $report): string
    {
        $options = new Options;
        // Nothing from outside the page and no PHP inside it; Dompdf only lays out our escaped HTML.
        $options->setIsRemoteEnabled(false);
        $options->setIsPhpEnabled(false);
        $options->setIsJavascriptEnabled(false);
        $options->setDefaultFont('Helvetica');
        $dompdf = new Dompdf($options);
        $dompdf->loadHtml(view('statistics.download', $report)->render());
        $dompdf->setPaper('letter');
        $dompdf->render();

        // The same footer on every page: what the report is, and the page out of how many. Letter is 612 by 792 points.
        $canvas = $dompdf->getCanvas();
        $font = $dompdf->getFontMetrics()->getFont('Helvetica');
        $gray = [0.42, 0.44, 0.40];
        $canvas->page_line(54, 752, 558, 752, [0.82, 0.83, 0.79], 0.5);
        $canvas->page_text(54, 758, $report['texts']['title'].'  |  '.$report['range'], $font, 7.5, $gray);
        $pages = $report['texts']['page'];
        $width = $dompdf->getFontMetrics()->getTextWidth(strtr($pages, ['{PAGE_NUM}' => '00', '{PAGE_COUNT}' => '00']), $font, 7.5);
        $canvas->page_text(558 - $width, 758, $pages, $font, 7.5, $gray);

        return (string) $dompdf->output();
    }

    /**
     * A column chart as an SVG image, which Dompdf draws: one series from a zero baseline, light gridlines at round
     * numbers, and only the highest value written on its column. The appendix tables carry every value.
     *
     * @param  list<array{string, int}>  $rows  the label under each column and its value
     */
    private function columns(array $rows): string
    {
        [$width, $height, $left, $right, $top, $bottom] = [504, 168, 30, 500, 16, 146];
        $most = max([0, ...array_column($rows, 1)]);
        // The smallest round step that reaches the tallest column in at most five gridlines.
        $step = 1;
        foreach ([1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000] as $candidate) {
            $step = $candidate;
            if ($candidate * 5 >= $most) {
                break;
            }
        }
        $ticks = max(1, (int) ceil($most / $step));
        $ceiling = $step * $ticks;
        $y = fn (int $value): float => $bottom - $value / $ceiling * ($bottom - $top);
        $band = ($right - $left) / max(1, count($rows));
        $bar = min(24, $band * 0.62);
        // A label is about 3.7 points a character at 7 points; when they would touch, only every so many columns get one.
        $widest = max([0, ...array_map(fn (array $row): int => mb_strlen($row[0]), $rows)]) * 3.7 + 6;
        $every = max(1, (int) ceil($widest / $band));

        $svg = '';
        foreach (range(0, $ticks) as $tick) {
            $at = round($y($tick * $step), 2);
            $svg .= "<line x1=\"{$left}\" y1=\"{$at}\" x2=\"{$right}\" y2=\"{$at}\" stroke=\"".($tick === 0 ? '#8a8e80' : '#e1e3da').'" stroke-width="'.($tick === 0 ? '0.8' : '0.5').'"/>';
            $svg .= '<text x="'.($left - 6).'" y="'.($at + 2.5).'" font-family="Helvetica" font-size="7" fill="#6b7066" text-anchor="end">'.number_format($tick * $step).'</text>';
        }
        foreach ($rows as $index => [$label, $value]) {
            $center = $left + $band * ($index + 0.5);
            $x = round($center - $bar / 2, 2);
            if ($value > 0) {
                // A 2-point rounded top, square at the baseline.
                $cap = round($y($value), 2);
                $radius = min(2, $bar / 2, $bottom - $cap);
                $svg .= '<path fill="#2f6a3a" d="M'.$x.' '.$bottom.' V'.round($cap + $radius, 2)
                    .' Q'.$x.' '.$cap.' '.round($x + $radius, 2).' '.$cap.' H'.round($x + $bar - $radius, 2)
                    .' Q'.round($x + $bar, 2).' '.$cap.' '.round($x + $bar, 2).' '.round($cap + $radius, 2).' V'.$bottom.' Z"/>';
            }
            if ($value === $most && $most > 0) {
                $svg .= '<text x="'.round($center, 2).'" y="'.round($y($value) - 4, 2).'" font-family="Helvetica" font-size="7.5" font-weight="bold" fill="#1f2420" text-anchor="middle">'.number_format($value).'</text>';
            }
            if ($index % $every === 0) {
                $svg .= '<text x="'.round($center, 2).'" y="'.($bottom + 12).'" font-family="Helvetica" font-size="7" fill="#4a4f45" text-anchor="middle">'.e($label).'</text>';
            }
        }

        return 'data:image/svg+xml;base64,'.base64_encode(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{$width}\" height=\"{$height}\" viewBox=\"0 0 {$width} {$height}\">{$svg}</svg>",
        );
    }

    /**
     * One sheet per table, with numbers as numbers and dates as dates, so they can be summed and sorted.
     *
     * @param  array<string, mixed>  $report
     */
    private function excel(array $report): string
    {
        $texts = $report['texts'];
        $data = $report['data'];
        $book = new Spreadsheet;
        $book->getProperties()->setTitle($texts['title'])->setCreator('')->setLastModifiedBy('');

        $summary = $book->getActiveSheet()->setTitle($texts['sheets']['summary']);
        $rows = [
            [$texts['title']],
            [$texts['period'], $report['period']],
            [$texts['paper_log'], $report['paper']],
            [$texts['from'], CarbonImmutable::parse($data['start_date'])],
            [$texts['to'], CarbonImmutable::parse($data['end_date'])],
            [$texts['generated'], CarbonImmutable::parse(Date::now('America/Puerto_Rico')->toDateString())],
            [],
        ];
        foreach ($report['metrics'] as $label => $value) {
            $rows[] = [$label, $value ?? $texts['not_available']];
        }
        $rows[] = [];
        $headerRow = count($rows) + 1;
        $rows[] = [$texts['highlight'], $texts['value'], $texts['visits'], $texts['ties']];
        foreach ($report['highlights'] as $highlight) {
            $rows[] = [$highlight['label'], $highlight['value'], $highlight['visits'], $highlight['ties']];
        }
        $this->fill($summary, $rows);
        $summary->getStyle('A1')->getFont()->setBold(true)->setSize(14);
        $summary->getStyle("A{$headerRow}:D{$headerRow}")->getFont()->setBold(true);

        $this->table($book, $texts['sheets']['days'], [$texts['date_column'], $texts['visits'], $texts['peak_occupancy']],
            array_map(fn (array $day): array => [$day['date'], $day['visits'], $day['peak']], $report['days']));
        $this->table($book, $texts['sheets']['hours'], [$texts['hour'], $texts['visits']],
            array_map(fn (array $row): array => [$row['label'], $row['visits']], $report['hours']));
        $this->table($book, $texts['sheets']['groups'], [$texts['member_group'], $texts['visits']],
            array_map(fn (array $row): array => [$row['label'], $row['visits']], $report['groups']));
        $this->table($book, $texts['sheets']['sports'], [$texts['sport'], $texts['visits']],
            array_map(fn (array $row): array => [$row['label'], $row['visits']], $report['sports']));
        $book->setActiveSheetIndex(0);

        $path = tempnam(sys_get_temp_dir(), 'statistics');
        try {
            (new Xlsx($book))->save($path);

            return (string) file_get_contents($path);
        } finally {
            @unlink($path);
            $book->disconnectWorksheets();
        }
    }

    /**
     * @param  list<string>  $headings
     * @param  list<list<mixed>>  $rows
     */
    private function table(Spreadsheet $book, string $title, array $headings, array $rows): void
    {
        $sheet = $book->createSheet()->setTitle($title);
        $this->fill($sheet, [$headings, ...$rows]);
        $sheet->getStyle('A1:'.chr(ord('A') + count($headings) - 1).'1')->getFont()->setBold(true);
        $sheet->freezePane('A2');
    }

    /**
     * Writes the rows from A1. Text is always written as text: a sport typed as "=..." must never become a formula.
     *
     * @param  list<list<mixed>>  $rows
     */
    private function fill(Worksheet $sheet, array $rows): void
    {
        foreach ($rows as $index => $values) {
            foreach (array_values($values) as $column => $value) {
                $cell = [$column + 1, $index + 1];
                match (true) {
                    $value === null => null,
                    $value instanceof CarbonImmutable => $sheet->setCellValue($cell, ExcelDate::PHPToExcel($value))
                        ->getStyle($cell)->getNumberFormat()->setFormatCode(NumberFormat::FORMAT_DATE_YYYYMMDD),
                    is_int($value) || is_float($value) => $sheet->setCellValueExplicit($cell, $value, DataType::TYPE_NUMERIC),
                    default => $sheet->setCellValueExplicit($cell, (string) $value, DataType::TYPE_STRING),
                };
            }
        }
        foreach (range(1, max(1, ...array_map('count', $rows))) as $column) {
            $sheet->getColumnDimensionByColumn($column)->setAutoSize(true);
        }
    }
}
