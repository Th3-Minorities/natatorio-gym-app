<?php

namespace Tests\Feature\Content;

use App\Models\AuditLogEntry;
use App\Models\FacilityInformation;
use App\Models\Setting;
use App\Models\StaffAccount;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/**
 * C-04 facility information (rules, towel, footwear, the gym's contact number) and A-12, where the Administrator
 * edits it with the contact number and the membership store link (REQ-F-55, REQ-F-58, E-66, #200).
 */
class FacilityInformationTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private StaffAccount $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = StaffAccount::factory()->admin()->create();
    }

    private function asAdmin(string $method, string $uri, array $data = []): TestResponse
    {
        return $this->actingAs($this->admin, 'staff')->fromThePwa()->json($method, $uri, $data);
    }

    private function asUser(string $uri): TestResponse
    {
        $user = User::factory()->create(['current_session_id' => 'device']);

        return $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()->getJson($uri);
    }

    // Reading

    public function test_a_user_reads_the_three_topics_in_order_and_the_contact_number(): void
    {
        FacilityInformation::query()->create(['topic' => 'footwear', 'text_es' => 'Tenis cerrados', 'text_en' => 'Closed shoes']);
        FacilityInformation::query()->create(['topic' => 'rules', 'text_es' => 'Recoge las pesas', 'text_en' => null]);
        FacilityInformation::query()->create(['topic' => 'machines', 'text_es' => 'De la guía de máquinas', 'text_en' => null]);
        Setting::query()->create(['name' => 'contact_phone', 'value' => '787-265-3866']);

        $this->asUser('/api/user/facility-information')->assertOk()->assertExactJson([
            'topics' => [
                ['topic' => 'rules', 'text_es' => 'Recoge las pesas', 'text_en' => null],
                ['topic' => 'towel', 'text_es' => null, 'text_en' => null],
                ['topic' => 'footwear', 'text_es' => 'Tenis cerrados', 'text_en' => 'Closed shoes'],
            ],
            'contact_number' => '787-265-3866',
        ]);
    }

    public function test_staff_read_it_too_and_the_contact_number_has_a_default(): void
    {
        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()
            ->getJson('/api/staff/facility-information')->assertOk()->assertJsonPath('contact_number', '265-3866');
    }

    public function test_reading_needs_sign_in(): void
    {
        $this->fromThePwa()->getJson('/api/user/facility-information')->assertUnauthorized();
        $this->fromThePwa()->getJson('/api/staff/facility-information')->assertUnauthorized();
    }

    // Topics

    public function test_the_administrator_writes_a_topic_and_the_log_keeps_it(): void
    {
        $this->asAdmin('PUT', '/api/staff/facility-information/towel', ['text_es' => 'Trae toalla', 'text_en' => 'Bring a towel'])
            ->assertOk()->assertJsonPath('topic.text_es', 'Trae toalla');

        $row = FacilityInformation::query()->where('topic', 'towel')->sole();
        $entry = AuditLogEntry::query()->where('action', 'facility_information.update')->sole();
        $this->assertSame($row->id, $entry->subject_id);
        $this->assertNull($entry->before_values);
        $this->assertEquals(['topic' => 'towel', 'text_es' => 'Trae toalla', 'text_en' => 'Bring a towel'], $entry->after_values);
    }

    public function test_editing_a_topic_keeps_one_row_and_logs_the_change(): void
    {
        FacilityInformation::query()->create(['topic' => 'rules', 'text_es' => 'Antes', 'text_en' => null]);

        $this->asAdmin('PUT', '/api/staff/facility-information/rules', ['text_es' => 'Después'])->assertOk();

        $this->assertSame('Después', FacilityInformation::query()->where('topic', 'rules')->sole()->text_es);
        $entry = AuditLogEntry::query()->where('action', 'facility_information.update')->sole();
        $this->assertEquals(['text_es' => 'Antes'], $entry->before_values);
        $this->assertEquals(['text_es' => 'Después'], $entry->after_values);
    }

    public function test_only_this_issues_topics_can_be_written(): void
    {
        $this->asAdmin('PUT', '/api/staff/facility-information/machines', ['text_es' => 'No'])->assertNotFound();
        $this->asAdmin('PUT', '/api/staff/facility-information/rules', ['text_es' => ''])->assertUnprocessable();
        $this->asAdmin('PUT', '/api/staff/facility-information/rules', ['text_es' => str_repeat('a', 3001)])->assertUnprocessable();
        $this->assertSame(0, FacilityInformation::query()->count());
    }

    public function test_one_topic_has_one_row(): void
    {
        FacilityInformation::query()->create(['topic' => 'rules', 'text_es' => 'Una', 'text_en' => null]);

        $this->expectException(UniqueConstraintViolationException::class);
        FacilityInformation::query()->create(['topic' => 'rules', 'text_es' => 'Otra', 'text_en' => null]);
    }

    public function test_script_and_sql_text_is_kept_as_plain_text(): void
    {
        $this->asAdmin('PUT', '/api/staff/facility-information/rules', [
            'text_es' => '<img src=x onerror=alert(1)>', 'text_en' => "'; DROP TABLE facility_information; --",
        ])->assertOk();

        $this->assertTrue(Schema::hasTable('facility_information'));
        $this->asUser('/api/user/facility-information')
            ->assertJsonPath('topics.0.text_es', '<img src=x onerror=alert(1)>')
            ->assertJsonPath('topics.0.text_en', "'; DROP TABLE facility_information; --");
    }

    // Contact number and store link

    public function test_the_administrator_reads_and_changes_the_contact_number_and_store_link(): void
    {
        Setting::query()->create(['name' => 'contact_phone', 'value' => '265-3866']);

        $this->asAdmin('GET', '/api/staff/gym-settings')->assertOk()
            ->assertExactJson(['contact_number' => '265-3866', 'store_url' => null]);

        $this->asAdmin('PUT', '/api/staff/gym-settings', ['contact_number' => '787-832-4040', 'store_url' => 'https://tienda.uprm.edu/gym'])
            ->assertOk()->assertExactJson(['contact_number' => '787-832-4040', 'store_url' => 'https://tienda.uprm.edu/gym']);

        $entry = AuditLogEntry::query()->where('action', 'gym_settings.update')->sole();
        $this->assertEquals(['contact_number' => '265-3866', 'store_url' => null], $entry->before_values);
        $this->assertEquals(['contact_number' => '787-832-4040', 'store_url' => 'https://tienda.uprm.edu/gym'], $entry->after_values);
        // The new number is the one shown before sign in, on the privacy notice and the registration help.
        $this->fromThePwa()->getJson('/api/privacy')->assertJsonPath('contact_number', '787-832-4040');
    }

    public function test_saving_the_same_values_writes_no_log_entry(): void
    {
        Setting::query()->create(['name' => 'contact_phone', 'value' => '265-3866']);

        $this->asAdmin('PUT', '/api/staff/gym-settings', ['contact_number' => '265-3866', 'store_url' => null])->assertOk();

        $this->assertSame(0, AuditLogEntry::query()->where('action', 'gym_settings.update')->count());
    }

    public function test_the_server_refuses_a_bad_number_or_link(): void
    {
        foreach ([
            ['contact_number' => '', 'store_url' => null],
            ['contact_number' => 'llama', 'store_url' => null],
            ['contact_number' => '265-3866<script>', 'store_url' => null],
            ['contact_number' => '265-3866', 'store_url' => 'http://tienda.uprm.edu'],
            ['contact_number' => '265-3866', 'store_url' => 'javascript:alert(1)'],
            ['contact_number' => '265-3866', 'store_url' => 'https://'.str_repeat('a', 500).'.com'],
        ] as $body) {
            $this->asAdmin('PUT', '/api/staff/gym-settings', $body)->assertUnprocessable();
        }
        $this->assertSame(0, Setting::query()->count());
    }

    public function test_staff_cannot_write_the_information_or_the_settings(): void
    {
        $staff = StaffAccount::factory()->create();

        $this->actingAs($staff, 'staff')->fromThePwa()->putJson('/api/staff/facility-information/rules', ['text_es' => 'No'])->assertForbidden();
        $this->actingAs($staff, 'staff')->fromThePwa()->getJson('/api/staff/gym-settings')->assertForbidden();
        $this->actingAs($staff, 'staff')->fromThePwa()->putJson('/api/staff/gym-settings', ['contact_number' => '265-3866'])->assertForbidden();
        $this->assertSame(0, FacilityInformation::query()->count());
    }

    /** @return array<string, array{string}> */
    public static function injections(): array
    {
        return ['SQL' => ["' OR '1'='1"], 'script' => ['<script>alert(1)</script>']];
    }

    #[DataProvider('injections')]
    public function test_injection_in_the_topic_is_not_found(string $text): void
    {
        $this->asAdmin('PUT', '/api/staff/facility-information/'.rawurlencode($text), ['text_es' => 'Hola'])->assertNotFound();

        $this->assertSame(0, FacilityInformation::query()->count());
    }
}
