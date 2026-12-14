<?php

namespace Tests\Feature\CheckIn;

use App\Http\Controllers\StatisticsController;
use App\Http\Controllers\StatisticsDownloadController;
use App\Models\AcademicTerm;
use App\Models\FacilitySession;
use App\Models\ManualVisitCount;
use App\Models\ScheduleSlot;
use App\Models\StaffAccount;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Testing\TestResponse;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Shared\Date as ExcelDate;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** The Administrator downloads the statistics of the chosen period as PDF or Excel (REQ-F-101, E-141, E-142). */
class StatisticsDownloadTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

    /** A sport typed as a spreadsheet formula, to check it stays text. */
    private const FORMULA = '=HYPERLINK("https://example.com","x")';

    private StaffAccount $admin;

    protected function setUp(): void
    {
        parent::setUp();
        // Thursday 10 December at noon. The gym opens Monday to Friday, 6 a.m. to 10 p.m.
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));
        foreach (range(1, 5) as $weekday) {
            ScheduleSlot::factory()->create(['weekday' => $weekday, 'start_time' => '06:00', 'end_time' => '22:00']);
        }
        $this->admin = StaffAccount::factory()->admin()->create(['locale' => 'es']);
        $this->visit('2026-12-07 07:10');
        $this->visit('2026-12-07 07:30');
        $this->visit('2026-12-07 18:00', ['authorization_type' => 'athlete', 'member_group' => null, 'sports' => [self::FORMULA]]);
        $this->visit('2026-12-09 18:30', ['member_group' => 'employee']);
    }

    private function download(string $query, ?StaffAccount $as = null): TestResponse
    {
        return $this->actingAs($as ?? $this->admin, 'staff')->fromThePwa()
            ->get("/api/staff/statistics/download?{$query}", ['Accept' => 'application/json']);
    }

    private function book(TestResponse $response): Spreadsheet
    {
        $path = tempnam(sys_get_temp_dir(), 'statistics');
        file_put_contents($path, $response->getContent());
        try {
            return IOFactory::load($path);
        } finally {
            unlink($path);
        }
    }

    public function test_the_excel_file_has_the_numbers_of_the_screen_as_numbers(): void
    {
        $response = $this->download('format=xlsx&period=week')->assertOk();

        $this->assertSame(self::XLSX, $response->headers->get('Content-Type'));
        $this->assertSame('attachment; filename=estadisticas-2026-12-07-2026-12-13.xlsx', $response->headers->get('Content-Disposition'));
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $book = $this->book($response);
        $this->assertSame(['Resumen', 'Por día', 'Por hora', 'Por tipo de miembro', 'Por deporte'], $book->getSheetNames());

        $summary = $book->getSheetByName('Resumen');
        $this->assertSame('Semana', $summary->getCell('B2')->getValue());
        $this->assertSame(['Registro en papel', 'Incluido; visitas del papel: 0'], [$summary->getCell('A3')->getValue(), $summary->getCell('B3')->getValue()]);
        $this->assertSame('2026-12-07', ExcelDate::excelToDateTimeObject($summary->getCell('B4')->getValue())->format('Y-m-d'));
        $this->assertSame('2026-12-13', ExcelDate::excelToDateTimeObject($summary->getCell('B5')->getValue())->format('Y-m-d'));
        $this->assertSame(['Visitas', 4], [$summary->getCell('A8')->getValue(), $summary->getCell('B8')->getValue()]);
        // Monday 3, Tuesday 0 and Wednesday 1. Today and the weekend are not the quietest day.
        $this->assertSame(['Día con menos visitas', 'mar, 8 dic 2026', 0], [
            $summary->getCell('A17')->getValue(), $summary->getCell('B17')->getValue(), $summary->getCell('C17')->getValue(),
        ]);

        $days = $book->getSheetByName('Por día');
        $this->assertSame(['Fecha', 'Visitas', 'Pico de ocupación'], $days->rangeToArray('A1:C1')[0]);
        $this->assertSame(DataType::TYPE_NUMERIC, $days->getCell('A2')->getDataType());
        $this->assertSame('2026-12-07', ExcelDate::excelToDateTimeObject($days->getCell('A2')->getValue())->format('Y-m-d'));
        $this->assertSame([3, 2], [$days->getCell('B2')->getValue(), $days->getCell('C2')->getValue()]);
        $this->assertSame(8, $days->getHighestRow(), 'One row for each day of the week.');

        $hours = $book->getSheetByName('Por hora');
        $this->assertSame(['7 a. m.', 2], [$hours->getCell('A3')->getValue(), $hours->getCell('B3')->getValue()]);
        $groups = $book->getSheetByName('Por tipo de miembro')->rangeToArray('A2:B4', null, false, false);
        $this->assertSame([['Socios estudiantes', 2], ['Socios empleados', 1], ['Atletas', 1]], $groups);
    }

    public function test_text_typed_as_a_formula_stays_text_in_the_excel_file(): void
    {
        $sports = $this->book($this->download('format=xlsx&period=week')->assertOk())->getSheetByName('Por deporte');

        $this->assertSame(DataType::TYPE_STRING, $sports->getCell('A2')->getDataType());
        $this->assertSame(self::FORMULA, $sports->getCell('A2')->getValue());
        $this->assertFalse($sports->getCell('A2')->isFormula());
    }

    public function test_the_pdf_file_has_the_totals_and_highlights_of_the_period(): void
    {
        $response = $this->download('format=pdf&period=week')->assertOk();

        $this->assertSame('application/pdf', $response->headers->get('Content-Type'));
        $this->assertSame('attachment; filename=estadisticas-2026-12-07-2026-12-13.pdf', $response->headers->get('Content-Disposition'));
        $this->assertStringStartsWith('%PDF-', (string) $response->getContent());

        $html = $this->page('period=week');
        foreach (['Estadísticas del gimnasio', 'Semana', '7 de diciembre de 2026 a 13 de diciembre de 2026', 'Hora pico', '7 a. m.', 'Día con más visitas', 'lun, 7 dic 2026', 'Día con menos visitas', 'mar, 8 dic 2026', 'Visitas por hora', 'Visitas por deporte'] as $text) {
            $this->assertStringContainsString($text, $html);
        }
        $this->assertStringContainsString(e(self::FORMULA), $html, 'Typed text is escaped.');
    }

    public function test_the_download_uses_the_period_of_the_screen(): void
    {
        $response = $this->download('format=xlsx&period=custom&start_date=2026-12-08&end_date=2026-12-09')->assertOk();

        $this->assertSame('attachment; filename=estadisticas-2026-12-08-2026-12-09.xlsx', $response->headers->get('Content-Disposition'));
        $summary = $this->book($response)->getSheetByName('Resumen');
        $this->assertSame(['Personalizado', 1], [$summary->getCell('B2')->getValue(), $summary->getCell('B8')->getValue()]);
        $screen = $this->actingAs($this->admin, 'staff')->fromThePwa()
            ->getJson('/api/staff/statistics?period=custom&start_date=2026-12-08&end_date=2026-12-09')->assertOk();
        $this->assertSame($screen->json('visits'), $summary->getCell('B8')->getValue());
    }

    public function test_a_year_groups_the_pdf_chart_by_month(): void
    {
        $html = $this->page('period=year');

        $this->assertStringContainsString('Visitas por mes', $html);
        $this->assertStringContainsString('dic 2026', $html);
        $this->assertStringNotContainsString('lun, 7 dic 2026</td>', $html);
    }

    public function test_the_file_follows_the_administrator_language(): void
    {
        $english = StaffAccount::factory()->admin()->create(['locale' => 'en']);

        $response = $this->download('format=xlsx&period=week', $english)->assertOk();

        $this->assertSame('attachment; filename=statistics-2026-12-07-2026-12-13.xlsx', $response->headers->get('Content-Disposition'));
        $book = $this->book($response);
        $this->assertSame('Summary', $book->getSheetNames()[0]);
        $this->assertSame('7 AM', $book->getSheetByName('By hour')->getCell('A3')->getValue());
    }

    public function test_staff_cannot_download_the_statistics(): void
    {
        $this->download('format=pdf', StaffAccount::factory()->create())->assertForbidden();
    }

    public function test_a_guest_cannot_download_the_statistics(): void
    {
        $this->fromThePwa()->getJson('/api/staff/statistics/download?format=pdf')->assertUnauthorized();
    }

    public function test_the_format_and_period_are_validated(): void
    {
        $this->download('format=docx')->assertStatus(422)->assertJsonPath('error.details.format', ['in']);
        $this->download('period=week')->assertStatus(422)->assertJsonPath('error.details.format', ['required']);
        $this->download('format=pdf&period=decade')->assertStatus(422)->assertJsonPath('error.code', 'validation_failed');
    }

    public function test_the_file_says_whether_it_includes_the_paper_log(): void
    {
        $this->visit('2026-12-08 09:00', ['entered_by_staff_account_id' => $this->admin->id]);
        ManualVisitCount::factory()->create([
            'starts_at' => CarbonImmutable::parse('2026-12-08 14:00', 'America/Puerto_Rico'),
            'ends_at' => CarbonImmutable::parse('2026-12-08 16:00', 'America/Puerto_Rico'),
            'visits' => 3, 'entered_by_staff_account_id' => $this->admin->id,
        ]);

        $with = $this->page('period=week');
        $this->assertStringContainsString('Check-ins digitales de la app y entradas del registro en papel', $with);
        $this->assertStringContainsString('Incluido; visitas del papel: 4', $with);
        $this->assertStringContainsString('no a la ocupación ni a las personas únicas', $with);

        $without = $this->page('period=week&paper=0');
        $this->assertStringContainsString('No incluido; visitas del papel fuera de este informe: 4', $without);
        $this->assertStringNotContainsString('entradas del registro en papel', $without);
        $this->assertStringNotContainsString('no a la ocupación ni a las personas únicas', $without);

        $summary = $this->book($this->download('format=xlsx&period=week&paper=0')->assertOk())->getSheetByName('Resumen');
        $this->assertSame(['No incluido; visitas del papel fuera de este informe: 4', 4], [$summary->getCell('B3')->getValue(), $summary->getCell('B8')->getValue()]);
        $summary = $this->book($this->download('format=xlsx&period=week')->assertOk())->getSheetByName('Resumen');
        $this->assertSame(8, $summary->getCell('B8')->getValue());
    }

    public function test_injection_text_in_every_filter_is_a_validation_error(): void
    {
        $clean = ['format' => 'pdf', 'period' => 'custom', 'start_date' => '2026-12-07', 'end_date' => '2026-12-08'];
        $payloads = ["2026-12-07'; DROP TABLE facility_sessions; --", '<script>alert(1)</script>'];
        $rules = ['format' => 'in', 'period' => 'in', 'date' => 'date_format', 'start_date' => 'date_format', 'end_date' => 'date_format', 'paper' => 'in'];
        // 13 downloads in a row: more than the export limit, which ApiRateLimitTest covers.
        $this->withoutMiddleware(ThrottleRequests::class);
        foreach ($rules as $field => $rule) {
            foreach ($payloads as $payload) {
                $response = $this->download(http_build_query([...$clean, $field => $payload]));

                $response->assertUnprocessable()->assertJsonPath('error.code', 'validation_failed')
                    ->assertJsonPath("error.details.$field.0", $rule);
                $this->assertStringNotContainsString('script', $response->getContent());
            }
        }
        // The table is still there and a clean request still gives the file.
        $this->assertDatabaseCount('facility_sessions', 4);
        $this->download(http_build_query($clean))->assertOk()->assertHeader('Content-Type', 'application/pdf');
    }

    public function test_html_in_a_sport_is_shown_as_text_in_the_pdf(): void
    {
        $this->visit('2026-12-08 09:00', ['authorization_type' => 'athlete', 'member_group' => null, 'sports' => ['<script>alert(1)</script>']]);

        $html = $this->page('period=week');

        $this->assertStringContainsString('&lt;script&gt;alert(1)&lt;/script&gt;', $html);
        $this->assertStringNotContainsString('<script>', $html);
    }

    /** The total is the athletes' visits, not the sum of the rows (#346). */
    public function test_a_visit_with_two_sports_is_in_both_rows_and_once_in_the_total(): void
    {
        FacilitySession::query()->delete();
        $this->visit('2026-12-08 09:00', ['authorization_type' => 'athlete', 'member_group' => null, 'sports' => ['Judo', 'Natación']]);

        $html = $this->page('period=week');

        $row = fn (string $label) => "<td>{$label}</td><td class=\"num\">1</td><td class=\"num\">100.0%</td>";
        $this->assertStringContainsString($row('Judo'), $html);
        $this->assertStringContainsString($row('Natación'), $html);
        // One total for the groups and one for the sports.
        $this->assertSame(2, substr_count($html, $row('Total')));
    }

    public function test_a_date_between_terms_has_no_file(): void
    {
        AcademicTerm::factory()->create(['starts_on' => '2026-08-10', 'ends_on' => '2026-12-18']);

        $this->download('format=pdf&period=term&date=2026-08-09')
            ->assertUnprocessable()
            ->assertExactJson(['error' => ['code' => 'statistics_no_term']]);
    }

    /** The HTML that Dompdf lays out, for the Administrator and the period in the query. */
    private function page(string $query): string
    {
        parse_str($query, $filters);
        $data = app(StatisticsController::class)->statistics(Request::create('/', 'GET', $filters));

        return view('statistics.download', app(StatisticsDownloadController::class)->report($data, $this->admin))->render();
    }

    /** @param  array<string, mixed>  $overrides */
    private function visit(string $local, array $overrides = []): void
    {
        $start = CarbonImmutable::parse($local, 'America/Puerto_Rico');
        FacilitySession::factory()->paid()->create([
            'started_at' => $start,
            'ends_at' => $start->addHours(2),
            'ended_at' => $start->addMinutes(30),
            'status' => 'checked_out',
            'member_group' => 'student',
            ...$overrides,
        ]);
    }
}
