<?php

namespace Tests\Feature\Schedule;

use App\Models\AuditLogEntry;
use App\Models\FacilitySession;
use App\Models\ScheduleSlot;
use App\Models\StaffAccount;
use App\Models\User;
use App\Services\FacilitySessions;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** C-02 shows the schedule to every signed-in role; A-10 lets the Administrator edit it (REQ-F-55, REQ-F-58, #199). */
class ScheduleTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private StaffAccount $admin;

    protected function setUp(): void
    {
        parent::setUp();
        // A Sunday at 10:00, Puerto Rico time.
        $this->travelTo('2026-12-06 10:00:00');
        $this->admin = StaffAccount::factory()->admin()->create();
    }

    private function asAdmin(string $method, string $uri, array $data = []): TestResponse
    {
        return $this->actingAs($this->admin, 'staff')->fromThePwa()->json($method, $uri, $data);
    }

    private function asUser(): TestResponse
    {
        $user = User::factory()->create(['current_session_id' => 'device']);

        return $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()->getJson('/api/user/schedule');
    }

    private function weekly(int $weekday, string $start = '06:00', string $end = '22:00', string $type = 'regular_hours'): ScheduleSlot
    {
        return ScheduleSlot::factory()->create(['type' => $type, 'weekday' => $weekday, 'start_time' => $start, 'end_time' => $end]);
    }

    private function dated(string $type, string $startsAt, string $endsAt, ?string $textEs = null, ?string $textEn = null): ScheduleSlot
    {
        return ScheduleSlot::factory()->dated()->create([
            'type' => $type, 'starts_at' => $startsAt, 'ends_at' => $endsAt, 'text_es' => $textEs, 'text_en' => $textEn,
        ]);
    }

    // Reading (C-02)

    public function test_a_user_without_an_authorization_reads_the_schedule(): void
    {
        $monday = $this->weekly(1, '06:00', '22:00');
        $saturday = $this->weekly(6, '08:00', '12:00', 'athletes_only');
        $closure = $this->dated('closure', '2026-12-24 00:00:00', '2026-12-26 00:00:00', 'Cerrado por Navidad.', 'Closed for Christmas.');

        $this->asUser()->assertOk()
            ->assertJsonPath('state', 'closed')
            ->assertJsonPath('weekly', [
                ['id' => $monday->id, 'type' => 'regular_hours', 'weekday' => 1, 'start_time' => '06:00', 'end_time' => '22:00', 'text_es' => null, 'text_en' => null],
                ['id' => $saturday->id, 'type' => 'athletes_only', 'weekday' => 6, 'start_time' => '08:00', 'end_time' => '12:00', 'text_es' => null, 'text_en' => null],
            ])
            ->assertJsonPath('dated', [[
                'id' => $closure->id, 'type' => 'closure',
                'starts_at' => '2026-12-24T04:00:00.000000Z', 'ends_at' => '2026-12-26T04:00:00.000000Z',
                'text_es' => 'Cerrado por Navidad.', 'text_en' => 'Closed for Christmas.',
            ]]);
    }

    public function test_the_state_is_the_one_check_in_uses(): void
    {
        $this->weekly(0, '08:00', '12:00');
        $this->asUser()->assertJsonPath('state', 'open');

        $this->dated('closure', '2026-12-06 09:00:00', '2026-12-06 11:00:00', 'Fumigación.');
        $this->flushSession();
        $this->asUser()->assertJsonPath('state', 'closed');
    }

    public function test_dated_slots_that_are_over_are_left_out_and_the_rest_come_in_order(): void
    {
        $this->dated('special_hours', '2026-12-01 08:00:00', '2026-12-01 12:00:00');
        $later = $this->dated('closure', '2026-12-24 00:00:00', '2026-12-26 00:00:00', 'Navidad.');
        $now = $this->dated('athletes_only', '2026-12-06 09:00:00', '2026-12-06 11:00:00');

        $this->asUser()->assertJsonCount(2, 'dated')
            ->assertJsonPath('dated.0.id', $now->id)->assertJsonPath('dated.1.id', $later->id);
    }

    public function test_staff_read_the_same_schedule(): void
    {
        $this->weekly(1);

        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()->getJson('/api/staff/schedule')
            ->assertOk()->assertJsonCount(1, 'weekly')->assertJsonPath('state', 'closed');
    }

    public function test_sign_in_is_required(): void
    {
        $this->fromThePwa()->getJson('/api/user/schedule')->assertUnauthorized();
        $this->fromThePwa()->getJson('/api/staff/schedule')->assertUnauthorized();
    }

    // Creating, editing and deleting (A-10)

    public function test_an_administrator_adds_weekly_hours_and_the_log_keeps_them(): void
    {
        $id = $this->asAdmin('POST', '/api/staff/schedule', [
            'type' => 'regular_hours', 'weekday' => 1, 'start_time' => '06:00', 'end_time' => '22:00',
        ])->assertCreated()
            ->assertJsonPath('slot.weekday', 1)->assertJsonPath('slot.start_time', '06:00')->assertJsonPath('slot.end_time', '22:00')
            ->json('slot.id');

        $entry = AuditLogEntry::query()->sole();
        $this->assertSame('schedule.create', $entry->action);
        $this->assertSame($this->admin->id, $entry->staff_account_id);
        $this->assertSame((string) $id, (string) $entry->subject_id);
        $this->assertSame('regular_hours', $entry->after_values['type']);
    }

    public function test_each_change_reaches_the_kept_gym_state_at_once(): void
    {
        // The schedule and the occupancy answer are kept for a while (App\Support\Answers); every change drops them.
        $slot = $this->weekly(0, '08:00', '12:00');
        $user = User::factory()->create(['current_session_id' => 'device']);
        $gym = function () use ($user) {
            $gym = $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()
                ->getJson('/api/user/occupancy')->assertOk()->json('gym');
            $this->flushSession();

            return $gym;
        };
        $this->assertSame('open', $gym());

        $this->asAdmin('PATCH', "/api/staff/schedule/{$slot->id}", [
            'type' => 'regular_hours', 'weekday' => 0, 'start_time' => '11:00', 'end_time' => '12:00',
        ])->assertOk();
        $this->assertSame('closed', $gym());

        $special = $this->asAdmin('POST', '/api/staff/schedule', [
            'type' => 'special_hours', 'starts_at' => '2026-12-06T09:00:00-04:00', 'ends_at' => '2026-12-06T11:00:00-04:00',
        ])->assertCreated()->json('slot.id');
        $this->assertSame('open', $gym());

        $this->asAdmin('DELETE', "/api/staff/schedule/{$special}")->assertNoContent();
        $this->assertSame('closed', $gym());
    }

    public function test_an_administrator_adds_a_closure_with_its_reason(): void
    {
        $this->asAdmin('POST', '/api/staff/schedule', [
            'type' => 'closure', 'starts_at' => '2026-12-24T00:00:00-04:00', 'ends_at' => '2026-12-26T00:00:00-04:00',
            'text_es' => 'Cerrado por Navidad.', 'text_en' => 'Closed for Christmas.',
        ])->assertCreated()
            ->assertJsonPath('slot.starts_at', '2026-12-24T04:00:00.000000Z')
            ->assertJsonPath('slot.text_en', 'Closed for Christmas.');

        $this->assertSame('closure', ScheduleSlot::query()->sole()->type);
    }

    public function test_athletes_only_can_repeat_weekly_or_have_a_date(): void
    {
        $this->asAdmin('POST', '/api/staff/schedule', ['type' => 'athletes_only', 'weekday' => 6, 'start_time' => '08:00', 'end_time' => '12:00'])
            ->assertCreated();
        $this->asAdmin('POST', '/api/staff/schedule', [
            'type' => 'athletes_only', 'starts_at' => '2026-12-10T14:00:00-04:00', 'ends_at' => '2026-12-10T16:00:00-04:00',
        ])->assertCreated();

        $this->assertSame(2, ScheduleSlot::query()->where('type', 'athletes_only')->count());
    }

    public function test_the_fields_are_checked(): void
    {
        $this->asAdmin('POST', '/api/staff/schedule', [])->assertUnprocessable()->assertJsonPath('error.details.type', ['required']);
        $this->asAdmin('POST', '/api/staff/schedule', ['type' => 'lunch'])->assertUnprocessable()->assertJsonPath('error.details.type', ['in']);
        // Regular hours repeat every week; special hours and closures have a date.
        $this->asAdmin('POST', '/api/staff/schedule', ['type' => 'regular_hours', 'starts_at' => '2026-12-10T08:00:00-04:00', 'ends_at' => '2026-12-10T12:00:00-04:00'])
            ->assertUnprocessable()->assertJsonPath('error.details.weekday', ['required_if']);
        $this->asAdmin('POST', '/api/staff/schedule', ['type' => 'closure', 'weekday' => 1, 'start_time' => '06:00', 'end_time' => '22:00', 'text_es' => 'X'])
            ->assertUnprocessable()->assertJsonPath('error.details.weekday', ['prohibited_if']);
        $this->asAdmin('POST', '/api/staff/schedule', ['type' => 'regular_hours', 'weekday' => 7, 'start_time' => '06:00', 'end_time' => '22:00'])
            ->assertUnprocessable()->assertJsonPath('error.details.weekday', ['between']);
        $this->asAdmin('POST', '/api/staff/schedule', ['type' => 'regular_hours', 'weekday' => 1, 'start_time' => '6am', 'end_time' => '22:00'])
            ->assertUnprocessable()->assertJsonPath('error.details.start_time', ['date_format']);
        $this->asAdmin('POST', '/api/staff/schedule', ['type' => 'regular_hours', 'weekday' => 1, 'start_time' => '22:00', 'end_time' => '06:00'])
            ->assertUnprocessable()->assertJsonPath('error.details.end_time', ['after']);
        // A closure needs its reason in Spanish.
        $this->asAdmin('POST', '/api/staff/schedule', ['type' => 'closure', 'starts_at' => '2026-12-24T00:00:00-04:00', 'ends_at' => '2026-12-26T00:00:00-04:00'])
            ->assertUnprocessable()->assertJsonPath('error.details.text_es', ['required_if']);

        $this->assertSame(0, ScheduleSlot::query()->count());
    }

    public function test_a_dated_slot_must_end_after_it_starts_and_after_now(): void
    {
        $this->asAdmin('POST', '/api/staff/schedule', ['type' => 'special_hours', 'starts_at' => '2026-12-10T12:00:00-04:00', 'ends_at' => '2026-12-10T08:00:00-04:00'])
            ->assertUnprocessable()->assertJsonPath('error.details.ends_at', ['after']);
        $this->asAdmin('POST', '/api/staff/schedule', ['type' => 'special_hours', 'starts_at' => '2026-12-01T08:00:00-04:00', 'ends_at' => '2026-12-01T12:00:00-04:00'])
            ->assertUnprocessable()->assertJsonPath('error.details.ends_at', ['after']);

        $this->assertSame(0, ScheduleSlot::query()->count());
    }

    public function test_an_administrator_edits_a_slot_and_the_log_keeps_both_versions(): void
    {
        $slot = $this->weekly(1, '06:00', '22:00');

        $this->asAdmin('PATCH', "/api/staff/schedule/{$slot->id}", ['type' => 'regular_hours', 'weekday' => 1, 'start_time' => '07:00', 'end_time' => '22:00'])
            ->assertOk()->assertJsonPath('slot.start_time', '07:00');

        $entry = AuditLogEntry::query()->sole();
        $this->assertSame('schedule.update', $entry->action);
        $this->assertSame(['start_time' => '06:00'], $entry->before_values);
        $this->assertSame(['start_time' => '07:00'], $entry->after_values);
    }

    public function test_saving_the_same_values_writes_no_log_entry(): void
    {
        $slot = $this->weekly(1, '06:00', '22:00');

        $this->asAdmin('PATCH', "/api/staff/schedule/{$slot->id}", ['type' => 'regular_hours', 'weekday' => 1, 'start_time' => '06:00', 'end_time' => '22:00'])
            ->assertOk();

        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_an_edit_can_turn_a_weekly_slot_into_a_dated_one(): void
    {
        $slot = $this->weekly(6, '08:00', '12:00', 'athletes_only');

        $this->asAdmin('PATCH', "/api/staff/schedule/{$slot->id}", [
            'type' => 'athletes_only', 'starts_at' => '2026-12-12T08:00:00-04:00', 'ends_at' => '2026-12-12T12:00:00-04:00',
        ])->assertOk()->assertJsonPath('slot.weekday', null)->assertJsonPath('slot.start_time', null);

        $this->assertNull($slot->fresh()->weekday);
    }

    /** E-169: an edit that puts a closure's start in the past is published at the edit time, so it never ends a visit earlier. */
    public function test_an_upcoming_closure_edited_to_start_in_the_past_ends_an_open_visit_at_the_edit_time(): void
    {
        $session = FacilitySession::factory()->startedMinutesAgo(90)->create();
        $slot = ScheduleSlot::factory()->dated()->create([
            'type' => 'closure', 'starts_at' => '2026-12-06 14:00:00', 'ends_at' => '2026-12-06 18:00:00',
            'text_es' => 'Fumigación.', 'created_at' => '2026-12-05 10:00:00',
        ]);

        $this->asAdmin('PATCH', "/api/staff/schedule/{$slot->id}", [
            'type' => 'closure', 'starts_at' => '2026-12-06T09:00:00-04:00', 'ends_at' => '2026-12-06T18:00:00-04:00', 'text_es' => 'Fumigación.',
        ])->assertOk();
        app(FacilitySessions::class)->closeDue(now());

        $this->assertSame('closed', $session->fresh()->status);
        $this->assertSame('2026-12-06 10:00:00', $session->fresh()->ended_at->format('Y-m-d H:i:s'));
    }

    public function test_a_weekly_slot_turned_into_an_already_started_closure_ends_an_open_visit_at_the_edit_time(): void
    {
        $session = FacilitySession::factory()->startedMinutesAgo(90)->create();
        $slot = ScheduleSlot::factory()->create([
            'type' => 'regular_hours', 'weekday' => 0, 'start_time' => '06:00', 'end_time' => '22:00', 'created_at' => '2026-12-05 10:00:00',
        ]);

        $this->asAdmin('PATCH', "/api/staff/schedule/{$slot->id}", [
            'type' => 'closure', 'starts_at' => '2026-12-06T09:00:00-04:00', 'ends_at' => '2026-12-06T18:00:00-04:00', 'text_es' => 'Fumigación.',
        ])->assertOk();
        app(FacilitySessions::class)->closeDue(now());

        $this->assertSame('closed', $session->fresh()->status);
        $this->assertSame('2026-12-06 10:00:00', $session->fresh()->ended_at->format('Y-m-d H:i:s'));
    }

    public function test_an_administrator_deletes_a_slot_and_the_log_keeps_what_it_was(): void
    {
        $slot = $this->dated('closure', '2026-12-24 00:00:00', '2026-12-26 00:00:00', 'Navidad.');

        $this->asAdmin('DELETE', "/api/staff/schedule/{$slot->id}")->assertNoContent();

        $this->assertNull($slot->fresh());
        $entry = AuditLogEntry::query()->sole();
        $this->assertSame('schedule.delete', $entry->action);
        $this->assertSame('Navidad.', $entry->before_values['text_es']);
        $this->assertNull($entry->after_values);
    }

    public function test_an_unknown_slot_is_not_found(): void
    {
        $this->asAdmin('PATCH', '/api/staff/schedule/999', ['type' => 'regular_hours', 'weekday' => 1, 'start_time' => '06:00', 'end_time' => '22:00'])
            ->assertNotFound();
        $this->asAdmin('DELETE', '/api/staff/schedule/999')->assertNotFound();
    }

    // Who may change it

    public function test_staff_cannot_change_the_schedule(): void
    {
        $slot = $this->weekly(1);
        $staff = StaffAccount::factory()->create();

        foreach ([['POST', '/api/staff/schedule'], ['PATCH', "/api/staff/schedule/{$slot->id}"], ['DELETE', "/api/staff/schedule/{$slot->id}"]] as [$method, $uri]) {
            $this->actingAs($staff, 'staff')->fromThePwa()->json($method, $uri, [])
                ->assertForbidden()->assertJsonPath('error.code', 'forbidden');
        }

        $this->assertSame(1, ScheduleSlot::query()->count());
    }

    public function test_a_user_cannot_change_the_schedule(): void
    {
        $user = User::factory()->create(['current_session_id' => 'device']);

        $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()
            ->postJson('/api/staff/schedule', ['type' => 'regular_hours', 'weekday' => 1, 'start_time' => '06:00', 'end_time' => '22:00'])
            ->assertUnauthorized();

        $this->assertSame(0, ScheduleSlot::query()->count());
    }

    // Injection (#199 "Done when")

    /** @return array<string, array{string}> */
    public static function injections(): array
    {
        return ['SQL' => ["' OR '1'='1"], 'script' => ['<script>alert(1)</script>']];
    }

    #[DataProvider('injections')]
    public function test_injection_in_the_texts_is_kept_as_plain_text(string $text): void
    {
        $this->asAdmin('POST', '/api/staff/schedule', [
            'type' => 'closure', 'starts_at' => '2026-12-24T00:00:00-04:00', 'ends_at' => '2026-12-26T00:00:00-04:00',
            'text_es' => $text, 'text_en' => $text,
        ])->assertCreated()->assertJsonPath('slot.text_es', $text)->assertJsonPath('slot.text_en', $text);

        $this->assertSame(1, ScheduleSlot::query()->count());
    }

    #[DataProvider('injections')]
    public function test_injection_in_the_times_the_type_and_the_id_is_refused(string $text): void
    {
        $this->asAdmin('POST', '/api/staff/schedule', ['type' => $text])->assertUnprocessable()->assertJsonPath('error.details.type', ['in']);
        $this->asAdmin('POST', '/api/staff/schedule', ['type' => 'regular_hours', 'weekday' => $text, 'start_time' => $text, 'end_time' => $text])
            ->assertUnprocessable();
        $this->asAdmin('POST', '/api/staff/schedule', ['type' => 'special_hours', 'starts_at' => $text, 'ends_at' => $text])
            ->assertUnprocessable();
        $this->asAdmin('DELETE', '/api/staff/schedule/'.rawurlencode($text))->assertNotFound();

        $this->assertSame(0, ScheduleSlot::query()->count());
    }
}
