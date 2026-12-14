<?php

namespace Tests\Feature\Content;

use App\Models\AuditLogEntry;
use App\Models\FacilityInformation;
use App\Models\Setting;
use App\Models\StaffAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/**
 * C-04 facility information (the topics, the gym's contact number and email) and A-12, where the Administrator creates,
 * edits and deletes the topics and edits the contact number, email and store link (REQ-F-55, REQ-F-58, E-66, #200, #349).
 */
class FacilityInformationTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private StaffAccount $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = StaffAccount::factory()->admin()->create();
        // The three topics the migration leaves on a new install; set here, since other tests may empty the table.
        FacilityInformation::query()->delete();
        foreach ([['Reglas', 'Rules'], ['Toalla', 'Towel'], ['Calzado', 'Footwear']] as $position => [$es, $en]) {
            FacilityInformation::query()->create(['title_es' => $es, 'title_en' => $en, 'text_es' => null, 'position' => $position + 1]);
        }
    }

    private function migration(): object
    {
        return require database_path('migrations/2026_12_13_000001_turn_facility_topics_into_records.php');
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

    private function topics(): array
    {
        return FacilityInformation::query()->orderBy('position')->orderBy('id')->get()
            ->map(fn (FacilityInformation $topic) => $topic->only('title_es', 'text_es'))->all();
    }

    // Reading

    public function test_on_a_new_install_the_migration_makes_rules_towel_and_footwear_with_their_titles_and_order(): void
    {
        $this->migration()->down();
        DB::table('facility_information')->delete();
        $this->migration()->up();

        $this->asUser('/api/user/facility-information')->assertOk()
            ->assertJsonPath('topics.*.title_es', ['Reglas', 'Toalla', 'Calzado'])
            ->assertJsonPath('topics.*.title_en', ['Rules', 'Towel', 'Footwear'])
            ->assertJsonPath('topics.*.text_es', [null, null, null])
            ->assertJsonPath('contact_email', null);
    }

    public function test_the_migration_moves_saved_texts_in_screen_order_and_drops_the_unshown_topics(): void
    {
        $migration = $this->migration();
        $migration->down();
        DB::table('facility_information')->delete();
        DB::table('facility_information')->insert([
            ['topic' => 'footwear', 'text_es' => 'Tenis cerrados', 'text_en' => 'Closed shoes'],
            ['topic' => 'machines', 'text_es' => 'De la guía', 'text_en' => null],
            ['topic' => 'rules', 'text_es' => 'Recoge las pesas', 'text_en' => null],
        ]);

        $migration->up();

        $this->asUser('/api/user/facility-information')->assertOk()
            ->assertJsonPath('topics.*.title_es', ['Reglas', 'Toalla', 'Calzado'])
            ->assertJsonPath('topics.*.text_es', ['Recoge las pesas', null, 'Tenis cerrados'])
            ->assertJsonPath('topics.*.text_en', [null, null, 'Closed shoes']);
    }

    public function test_a_user_reads_the_topics_in_creation_order_and_the_contact_number_and_email(): void
    {
        $this->asAdmin('POST', '/api/staff/facility-information', ['title_es' => 'Piscina', 'text_es' => 'Trae gorro.'])->assertCreated();
        $this->asAdmin('POST', '/api/staff/facility-information', ['title_es' => 'Lockers', 'text_es' => 'Trae candado.'])->assertCreated();
        Setting::query()->create(['name' => 'contact_phone', 'value' => '787-265-3866']);
        Setting::query()->create(['name' => 'contact_email', 'value' => 'gimnasio@uprm.edu']);

        $this->asUser('/api/user/facility-information')->assertOk()
            ->assertJsonPath('topics.*.title_es', ['Reglas', 'Toalla', 'Calzado', 'Piscina', 'Lockers'])
            ->assertJsonPath('contact_number', '787-265-3866')
            ->assertJsonPath('contact_email', 'gimnasio@uprm.edu');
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

    public function test_the_administrator_creates_a_topic_and_the_log_keeps_it(): void
    {
        $body = ['title_es' => 'Piscina', 'title_en' => 'Pool', 'text_es' => 'Trae gorro.', 'text_en' => 'Bring a cap.'];
        $id = $this->asAdmin('POST', '/api/staff/facility-information', $body)->assertCreated()
            ->assertJsonPath('topic.title_es', 'Piscina')->json('topic.id');

        $entry = AuditLogEntry::query()->where('action', 'facility_information.create')->sole();
        $this->assertSame($id, $entry->subject_id);
        $this->assertNull($entry->before_values);
        $this->assertEquals($body, $entry->after_values);
    }

    public function test_editing_a_topic_changes_it_and_logs_only_the_change(): void
    {
        $rules = FacilityInformation::query()->where('title_es', 'Reglas')->sole();

        $this->asAdmin('PATCH', "/api/staff/facility-information/{$rules->id}", ['title_es' => 'Reglas', 'title_en' => 'Rules', 'text_es' => 'Recoge las pesas.'])
            ->assertOk()->assertJsonPath('topic.text_es', 'Recoge las pesas.');

        $this->assertSame('Recoge las pesas.', $rules->fresh()->text_es);
        $entry = AuditLogEntry::query()->where('action', 'facility_information.update')->sole();
        $this->assertSame($rules->id, $entry->subject_id);
        $this->assertEquals(['text_es' => null], $entry->before_values);
        $this->assertEquals(['text_es' => 'Recoge las pesas.'], $entry->after_values);
    }

    public function test_deleting_a_topic_removes_it_and_the_log_keeps_what_it_said(): void
    {
        $towel = FacilityInformation::query()->where('title_es', 'Toalla')->sole();
        $towel->update(['text_es' => 'Trae toalla.']);

        $this->asAdmin('DELETE', "/api/staff/facility-information/{$towel->id}")->assertNoContent();

        $this->assertSame([['title_es' => 'Reglas', 'text_es' => null], ['title_es' => 'Calzado', 'text_es' => null]], $this->topics());
        $entry = AuditLogEntry::query()->where('action', 'facility_information.delete')->sole();
        $this->assertSame($towel->id, $entry->subject_id);
        $this->assertEquals(['title_es' => 'Toalla', 'title_en' => 'Towel', 'text_es' => 'Trae toalla.', 'text_en' => null], $entry->before_values);
        $this->assertNull($entry->after_values);
    }

    public function test_every_topic_can_be_deleted_and_then_there_are_none(): void
    {
        foreach (FacilityInformation::query()->pluck('id') as $id) {
            $this->asAdmin('DELETE', "/api/staff/facility-information/{$id}")->assertNoContent();
        }

        $this->asUser('/api/user/facility-information')->assertOk()->assertJsonPath('topics', []);
    }

    public function test_a_topic_needs_a_spanish_title_and_text_within_their_limits(): void
    {
        $rules = FacilityInformation::query()->where('title_es', 'Reglas')->sole();
        foreach ([
            ['title_es' => '', 'text_es' => 'Texto'],
            ['title_es' => 'Título', 'text_es' => ''],
            ['title_es' => str_repeat('a', 101), 'text_es' => 'Texto'],
            ['title_es' => 'Título', 'title_en' => str_repeat('a', 101), 'text_es' => 'Texto'],
            ['title_es' => 'Título', 'text_es' => str_repeat('a', 3001)],
            ['title_es' => 'Título', 'text_es' => 'Texto', 'text_en' => str_repeat('a', 3001)],
            ['title_es' => ['Título'], 'text_es' => 'Texto'],
        ] as $body) {
            $this->asAdmin('POST', '/api/staff/facility-information', $body)->assertUnprocessable();
            $this->asAdmin('PATCH', "/api/staff/facility-information/{$rules->id}", $body)->assertUnprocessable();
        }
        $this->assertSame(3, FacilityInformation::query()->count());
        $this->assertNull($rules->fresh()->text_es);
    }

    public function test_an_unknown_topic_is_not_found(): void
    {
        $this->asAdmin('PATCH', '/api/staff/facility-information/999999', ['title_es' => 'A', 'text_es' => 'B'])->assertNotFound();
        $this->asAdmin('DELETE', '/api/staff/facility-information/999999')->assertNotFound();
        $this->asAdmin('PUT', '/api/staff/facility-information/rules', ['text_es' => 'B'])->assertNotFound();
    }

    public function test_script_and_sql_text_is_kept_as_plain_text(): void
    {
        $this->asAdmin('POST', '/api/staff/facility-information', [
            'title_es' => "x' OR '1'='1", 'title_en' => '<script>alert(1)</script>',
            'text_es' => '<img src=x onerror=alert(1)>', 'text_en' => "'; DROP TABLE facility_information; --",
        ])->assertCreated();

        $this->assertTrue(Schema::hasTable('facility_information'));
        $this->asUser('/api/user/facility-information')
            ->assertJsonPath('topics.3.title_es', "x' OR '1'='1")
            ->assertJsonPath('topics.3.title_en', '<script>alert(1)</script>')
            ->assertJsonPath('topics.3.text_es', '<img src=x onerror=alert(1)>')
            ->assertJsonPath('topics.3.text_en', "'; DROP TABLE facility_information; --");
    }

    // Contact number and store link

    public function test_the_administrator_reads_and_changes_the_contact_number_and_store_link(): void
    {
        Setting::query()->create(['name' => 'contact_phone', 'value' => '265-3866']);

        $this->asAdmin('GET', '/api/staff/gym-settings')->assertOk()
            ->assertExactJson(['contact_number' => '265-3866', 'store_url' => null, 'contact_email' => null]);

        $after = ['contact_number' => '787-832-4040', 'store_url' => 'https://tienda.uprm.edu/gym', 'contact_email' => 'gimnasio@uprm.edu'];
        $this->asAdmin('PUT', '/api/staff/gym-settings', $after)->assertOk()->assertExactJson($after);

        $entry = AuditLogEntry::query()->where('action', 'gym_settings.update')->sole();
        $this->assertEquals(['contact_number' => '265-3866', 'store_url' => null, 'contact_email' => null], $entry->before_values);
        $this->assertEquals($after, $entry->after_values);
        // The new number is the one shown before sign in, on the privacy notice and the registration help.
        $this->fromThePwa()->getJson('/api/privacy')->assertJsonPath('contact_number', '787-832-4040');
    }

    public function test_clearing_the_email_removes_it_and_logs_the_change(): void
    {
        Setting::query()->create(['name' => 'contact_email', 'value' => 'gimnasio@uprm.edu']);

        $this->asAdmin('PUT', '/api/staff/gym-settings', ['contact_number' => '265-3866', 'contact_email' => ''])
            ->assertOk()->assertJsonPath('contact_email', null);

        $this->assertNull(Setting::query()->where('name', 'contact_email')->value('value'));
        $entry = AuditLogEntry::query()->where('action', 'gym_settings.update')->sole();
        $this->assertEquals(['contact_email' => 'gimnasio@uprm.edu'], array_intersect_key($entry->before_values, ['contact_email' => 1]));
        $this->assertEquals(['contact_email' => null], array_intersect_key($entry->after_values, ['contact_email' => 1]));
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
            ['contact_number' => '265-3866', 'contact_email' => 'gimnasio'],
            ['contact_number' => '265-3866', 'contact_email' => '<script>alert(1)</script>@uprm.edu'],
            ['contact_number' => '265-3866', 'contact_email' => "x' OR '1'='1@uprm.edu"],
            ['contact_number' => '265-3866', 'contact_email' => str_repeat('a', 64).'@'.str_repeat(str_repeat('b', 61).'.', 3).'eduu'],
        ] as $body) {
            $this->asAdmin('PUT', '/api/staff/gym-settings', $body)->assertUnprocessable();
        }
        $this->assertSame(0, Setting::query()->count());
    }

    public function test_staff_cannot_write_the_information_or_the_settings(): void
    {
        $staff = StaffAccount::factory()->create();

        $rules = FacilityInformation::query()->where('title_es', 'Reglas')->sole();
        $topic = ['title_es' => 'No', 'text_es' => 'No'];

        $this->actingAs($staff, 'staff')->fromThePwa()->postJson('/api/staff/facility-information', $topic)->assertForbidden();
        $this->actingAs($staff, 'staff')->fromThePwa()->patchJson("/api/staff/facility-information/{$rules->id}", $topic)->assertForbidden();
        $this->actingAs($staff, 'staff')->fromThePwa()->deleteJson("/api/staff/facility-information/{$rules->id}")->assertForbidden();
        $this->actingAs($staff, 'staff')->fromThePwa()->getJson('/api/staff/gym-settings')->assertForbidden();
        $this->actingAs($staff, 'staff')->fromThePwa()->putJson('/api/staff/gym-settings', ['contact_number' => '265-3866', 'contact_email' => 'a@b.co'])->assertForbidden();
        $this->assertSame([['title_es' => 'Reglas', 'text_es' => null], ['title_es' => 'Toalla', 'text_es' => null], ['title_es' => 'Calzado', 'text_es' => null]], $this->topics());
        $this->assertSame(0, Setting::query()->count());
    }

    /** @return array<string, array{string}> */
    public static function injections(): array
    {
        return ['SQL' => ["' OR '1'='1"], 'script' => ['<script>alert(1)</script>']];
    }

    #[DataProvider('injections')]
    public function test_injection_in_the_topic_id_is_not_found(string $text): void
    {
        $this->asAdmin('PATCH', '/api/staff/facility-information/'.rawurlencode($text), ['title_es' => 'Hola', 'text_es' => 'Hola'])->assertNotFound();
        $this->asAdmin('DELETE', '/api/staff/facility-information/'.rawurlencode($text))->assertNotFound();

        $this->assertSame(3, FacilityInformation::query()->count());
    }
}
