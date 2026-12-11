<?php

namespace Tests\Feature\Content;

use App\Models\AuditLogEntry;
use App\Models\Notice;
use App\Models\StaffAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** C-03 notices for every signed-in role and A-11, the Administrator's notices editor (REQ-F-55, REQ-F-58, #200). */
class NoticesTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private StaffAccount $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-12-07 10:00:00', config('app.timezone')));
        $this->admin = StaffAccount::factory()->admin()->create();
    }

    private function asAdmin(string $method, string $uri, array $data = []): TestResponse
    {
        return $this->actingAs($this->admin, 'staff')->fromThePwa()->json($method, $uri, $data);
    }

    private function asUser(string $uri): TestResponse
    {
        // A User with no gym authorization still reads the notices (REQ-F-55).
        $user = User::factory()->create(['current_session_id' => 'device']);

        return $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()->getJson($uri);
    }

    private function notice(string $from, ?string $until, string $text = 'Aviso'): Notice
    {
        return Notice::query()->create([
            'text_es' => $text, 'text_en' => null,
            'shown_from' => Carbon::parse($from, config('app.timezone')),
            'shown_until' => $until === null ? null : Carbon::parse($until, config('app.timezone')),
        ]);
    }

    // Reading

    public function test_a_user_without_authorization_reads_only_the_current_notices_newest_first(): void
    {
        $this->notice('2026-12-01', null, 'Sin fin');
        $this->notice('2026-12-05', '2026-12-08', 'Mantenimiento');
        $this->notice('2026-11-01', '2026-11-30', 'Viejo');
        $this->notice('2026-12-08', null, 'Futuro');

        $this->asUser('/api/user/notices')->assertOk()
            ->assertJsonCount(2, 'notices')
            ->assertJsonPath('notices.0.text_es', 'Mantenimiento')
            ->assertJsonPath('notices.0.shown_from', '2026-12-05')
            ->assertJsonPath('notices.0.shown_until', '2026-12-07')
            ->assertJsonPath('notices.1.text_es', 'Sin fin')
            ->assertJsonPath('notices.1.shown_until', null);
    }

    public function test_staff_read_the_same_current_notices(): void
    {
        $this->notice('2026-12-01', null, 'Para todos');

        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()
            ->getJson('/api/staff/notices')->assertOk()->assertJsonPath('notices.0.text_es', 'Para todos');
    }

    public function test_reading_needs_sign_in(): void
    {
        $this->fromThePwa()->getJson('/api/user/notices')->assertUnauthorized();
        $this->fromThePwa()->getJson('/api/staff/notices')->assertUnauthorized();
    }

    // The editor list

    public function test_the_administrator_sees_every_notice_with_its_state(): void
    {
        $this->notice('2026-12-01', null, 'Ahora');
        $this->notice('2026-12-20', null, 'Luego');
        $this->notice('2026-11-01', '2026-11-30', 'Antes');

        $this->asAdmin('GET', '/api/staff/notices/manage')->assertOk()
            ->assertJsonPath('notices.0.text_es', 'Luego')->assertJsonPath('notices.0.status', 'upcoming')
            ->assertJsonPath('notices.1.text_es', 'Ahora')->assertJsonPath('notices.1.status', 'current')
            ->assertJsonPath('notices.2.text_es', 'Antes')->assertJsonPath('notices.2.status', 'past');
    }

    public function test_staff_cannot_open_the_editor_or_write(): void
    {
        $notice = $this->notice('2026-12-01', null);
        $staff = StaffAccount::factory()->create();
        $body = ['text_es' => 'Hola', 'shown_from' => '2026-12-07'];

        $this->actingAs($staff, 'staff')->fromThePwa()->getJson('/api/staff/notices/manage')->assertForbidden();
        $this->actingAs($staff, 'staff')->fromThePwa()->postJson('/api/staff/notices', $body)->assertForbidden();
        $this->actingAs($staff, 'staff')->fromThePwa()->patchJson("/api/staff/notices/{$notice->id}", $body)->assertForbidden();
        $this->actingAs($staff, 'staff')->fromThePwa()->deleteJson("/api/staff/notices/{$notice->id}")->assertForbidden();
        $this->assertSame(1, Notice::query()->count());
    }

    // Writing

    public function test_the_administrator_publishes_a_notice_and_the_log_keeps_it(): void
    {
        $this->asAdmin('POST', '/api/staff/notices', [
            'text_es' => 'La máquina de remo está en reparación.', 'text_en' => 'The rowing machine is being repaired.',
            'shown_from' => '2026-12-07', 'shown_until' => '2026-12-10',
        ])->assertCreated()->assertJsonPath('notice.status', 'current')->assertJsonPath('notice.shown_until', '2026-12-10');

        $notice = Notice::query()->sole();
        // The last day is shown in full: the notice leaves at the start of the next day.
        $this->assertSame('2026-12-11 00:00:00', $notice->shown_until->setTimezone(config('app.timezone'))->format('Y-m-d H:i:s'));
        $entry = AuditLogEntry::query()->where('action', 'notice.create')->sole();
        $this->assertSame($notice->id, $entry->subject_id);
        $this->assertSame($this->admin->id, $entry->staff_account_id);
        $this->assertEquals([
            'text_es' => 'La máquina de remo está en reparación.', 'text_en' => 'The rowing machine is being repaired.',
            'shown_from' => '2026-12-07', 'shown_until' => '2026-12-10',
        ], $entry->after_values);
    }

    public function test_english_is_optional_and_empty_english_is_saved_as_none(): void
    {
        $this->asAdmin('POST', '/api/staff/notices', ['text_es' => 'Solo español', 'text_en' => '', 'shown_from' => '2026-12-07'])
            ->assertCreated()->assertJsonPath('notice.text_en', null)->assertJsonPath('notice.shown_until', null);
    }

    public function test_an_edit_logs_only_what_changed(): void
    {
        $notice = $this->notice('2026-12-01', null, 'Antes');

        $this->asAdmin('PATCH', "/api/staff/notices/{$notice->id}", ['text_es' => 'Después', 'shown_from' => '2026-12-01'])
            ->assertOk()->assertJsonPath('notice.text_es', 'Después');

        $entry = AuditLogEntry::query()->where('action', 'notice.update')->sole();
        $this->assertEquals(['text_es' => 'Antes'], $entry->before_values);
        $this->assertEquals(['text_es' => 'Después'], $entry->after_values);
    }

    public function test_deleting_a_notice_removes_it_and_the_log_keeps_its_text(): void
    {
        $notice = $this->notice('2026-12-01', null, 'Se va');

        $this->asAdmin('DELETE', "/api/staff/notices/{$notice->id}")->assertNoContent();

        $this->assertSame(0, Notice::query()->count());
        $entry = AuditLogEntry::query()->where('action', 'notice.delete')->sole();
        $this->assertSame('Se va', $entry->before_values['text_es']);
        $this->assertNull($entry->after_values);
    }

    public function test_an_unknown_notice_is_not_found(): void
    {
        $this->asAdmin('DELETE', '/api/staff/notices/999')->assertNotFound();
    }

    public function test_the_server_refuses_missing_or_wrong_values(): void
    {
        $this->asAdmin('POST', '/api/staff/notices', ['text_es' => '', 'shown_from' => '2026-12-07'])->assertUnprocessable();
        $this->asAdmin('POST', '/api/staff/notices', ['text_es' => str_repeat('a', 1001), 'shown_from' => '2026-12-07'])->assertUnprocessable();
        $this->asAdmin('POST', '/api/staff/notices', ['text_es' => 'Hola', 'shown_from' => '07/12/2026'])->assertUnprocessable();
        $this->asAdmin('POST', '/api/staff/notices', ['text_es' => 'Hola', 'shown_from' => '2026-12-07', 'shown_until' => '2026-12-06'])->assertUnprocessable();
        $this->asAdmin('POST', '/api/staff/notices', ['text_es' => ['Hola'], 'shown_from' => '2026-12-07'])->assertUnprocessable();
        $this->assertSame(0, Notice::query()->count());
    }

    public function test_script_and_sql_text_is_kept_as_plain_text(): void
    {
        $script = '<script>alert(1)</script>';
        $sql = "'; DROP TABLE notices; --";

        $this->asAdmin('POST', '/api/staff/notices', ['text_es' => $script, 'text_en' => $sql, 'shown_from' => '2026-12-07'])->assertCreated();

        $this->assertTrue(Schema::hasTable('notices'));
        $this->asUser('/api/user/notices')->assertOk()
            ->assertJsonPath('notices.0.text_es', $script)->assertJsonPath('notices.0.text_en', $sql)
            ->assertHeader('Content-Type', 'application/json');
    }

    /** @return array<string, array{string}> */
    public static function injections(): array
    {
        return ['SQL' => ["' OR '1'='1"], 'script' => ['<script>alert(1)</script>']];
    }

    #[DataProvider('injections')]
    public function test_injection_in_the_dates_is_refused(string $text): void
    {
        $this->asAdmin('POST', '/api/staff/notices', ['text_es' => 'Hola', 'shown_from' => $text])
            ->assertUnprocessable()->assertJsonStructure(['error' => ['details' => ['shown_from']]]);
        $this->asAdmin('POST', '/api/staff/notices', ['text_es' => 'Hola', 'shown_from' => '2026-12-07', 'shown_until' => $text])
            ->assertUnprocessable()->assertJsonStructure(['error' => ['details' => ['shown_until']]]);

        $this->assertSame(0, Notice::query()->count());
    }
}
