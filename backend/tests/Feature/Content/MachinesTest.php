<?php

namespace Tests\Feature\Content;

use App\Models\AuditLogEntry;
use App\Models\GymMachine;
use App\Models\StaffAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/**
 * The machine guide (#201): Staff see the machines, each an animation and a name; the Administrator adds machines from the
 * exercise set and removes them. The set is a folder outside git, so each test writes a small one.
 */
class MachinesTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private const PRESS = '11111111-1111-4111-8111-111111111111';

    private const ROW = '22222222-2222-4222-8222-222222222222';

    private const CURL = '33333333-3333-4333-8333-333333333333';

    private const BIKE = '44444444-4444-4444-8444-444444444444';

    private const NO_GIF = '55555555-5555-4555-8555-555555555555';

    private const COPY = '66666666-6666-4666-8666-666666666666';

    private string $folder;

    private StaffAccount $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->folder = storage_path('framework/testing/machines-'.getmypid());
        File::ensureDirectoryExists($this->folder.'/webp');
        config(['machines.path' => $this->folder, 'machines.steps_es' => $this->folder.'/steps.es.json']);
        File::put($this->folder.'/steps.es.json', json_encode(['Fit the seat to your body.' => 'Ajusta el asiento a tu cuerpo.']));
        $this->writeSet([
            ['exerciseId' => self::PRESS, 'name' => 'sled 45Ã‚Â° leg press', 'equipments' => ['sled machine']],
            ['exerciseId' => self::ROW, 'name' => 'Machine Seated Row', 'equipments' => ['leverage machine'],
                'bodyParts' => ['back'], 'targetMuscles' => ['upper back'], 'secondaryMuscles' => ['biceps', 'deltoids'],
                'instructions' => ['Step:1 Fit the seat to your body.', 'Step:2 Pull the handles to your chest.']],
            ['exerciseId' => self::CURL, 'name' => 'dumbbell curl', 'equipments' => ['dumbbell']],
            ['exerciseId' => self::BIKE, 'name' => 'stationary bike walk', 'equipments' => ['stationary bike']],
            ['exerciseId' => self::NO_GIF, 'name' => 'Machine Shrug', 'equipments' => ['leverage machine']],
            ['exerciseId' => self::COPY, 'name' => 'machine seated row', 'equipments' => ['leverage machine']],
        ], gifs: [self::PRESS, self::ROW, self::CURL, self::BIKE, self::COPY]);
        GymMachine::query()->delete();
        $this->admin = StaffAccount::factory()->admin()->create();
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->folder);
        parent::tearDown();
    }

    /** @param list<array<string, mixed>> $exercises */
    private function writeSet(array $exercises, array $gifs): void
    {
        File::put($this->folder.'/exercises.json', json_encode($exercises));
        foreach ($gifs as $id) {
            File::put($this->folder."/webp/$id.webp", 'RIFF');
            File::put($this->folder."/webp/$id-still.webp", 'RIFF');
        }
    }

    private function asAdmin(string $method, string $uri, array $data = []): TestResponse
    {
        return $this->actingAs($this->admin, 'staff')->fromThePwa()->json($method, $uri, $data);
    }

    private function asStaff(string $method, string $uri, array $data = []): TestResponse
    {
        return $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()->json($method, $uri, $data);
    }

    public function test_the_guide_starts_with_the_gyms_twenty_machines(): void
    {
        // Run on its own: other tests empty every table, so the rows the first migration left may be gone.
        Schema::drop('gym_machines');
        (require database_path('migrations/2026_12_11_000002_create_gym_machines_table.php'))->up();

        $machines = GymMachine::query()->orderBy('position')->pluck('name')->all();
        $this->assertCount(20, $machines);
        $this->assertSame('Barbell deadlift', $machines[0]);
        $this->assertSame('Walk elliptical cross trainer', $machines[19]);
    }

    public function test_staff_see_the_machines_in_order(): void
    {
        GymMachine::query()->create(['exercise_id' => self::ROW, 'name' => 'Machine Seated Row', 'position' => 2]);
        GymMachine::query()->create(['exercise_id' => self::PRESS, 'name' => 'Sled 45° leg press', 'position' => 1]);

        $this->asStaff('GET', '/api/staff/machines')->assertOk()->assertExactJson(['machines' => [
            ['id' => self::PRESS, 'name' => 'Sled 45° leg press'],
            ['id' => self::ROW, 'name' => 'Machine Seated Row'],
        ]]);
    }

    public function test_staff_get_a_gif_and_the_browser_keeps_it(): void
    {
        $response = $this->asStaff('GET', '/api/staff/machines/'.self::ROW.'/gif')->assertOk();

        $this->assertSame('image/webp', $response->headers->get('Content-Type'));
        $this->assertStringContainsString('max-age=604800', (string) $response->headers->get('Cache-Control'));
    }

    public function test_staff_get_the_still_frame_and_the_browser_keeps_it(): void
    {
        $response = $this->asStaff('GET', '/api/staff/machines/'.self::ROW.'/still')->assertOk();

        $this->assertSame('image/webp', $response->headers->get('Content-Type'));
        $this->assertStringContainsString('max-age=604800', (string) $response->headers->get('Cache-Control'));
    }

    public function test_a_missing_still_frame_or_a_bad_id_is_not_found_for_staff(): void
    {
        $this->asStaff('GET', '/api/staff/machines/'.self::NO_GIF.'/still')->assertNotFound();
        $this->asStaff('GET', '/api/staff/machines/..%2F..%2Fexercises/still')->assertNotFound();
    }

    public function test_a_missing_gif_or_a_bad_id_is_not_found(): void
    {
        $this->asStaff('GET', '/api/staff/machines/'.self::NO_GIF.'/gif')->assertNotFound();
        $this->asStaff('GET', '/api/staff/machines/..%2F..%2Fexercises/gif')->assertNotFound();
    }

    public function test_the_catalog_lists_only_machines_with_a_gif_once_each_with_clean_names(): void
    {
        $this->asAdmin('GET', '/api/staff/machines/catalog')->assertOk()->assertExactJson(['machines' => [
            ['id' => self::ROW, 'name' => 'Machine Seated Row'],
            ['id' => self::PRESS, 'name' => 'Sled 45° leg press'],
            ['id' => self::BIKE, 'name' => 'Stationary bike walk'],
        ]]);
    }

    public function test_the_catalog_keeps_a_machine_the_guide_shows_even_if_it_is_not_a_machine(): void
    {
        GymMachine::query()->create(['exercise_id' => self::CURL, 'name' => 'Dumbbell curl', 'position' => 1]);

        $this->asAdmin('GET', '/api/staff/machines/catalog')->assertOk()
            ->assertJsonFragment(['id' => self::CURL, 'name' => 'Dumbbell curl']);
    }

    public function test_staff_cannot_see_the_catalog_or_change_the_guide(): void
    {
        $this->asStaff('GET', '/api/staff/machines/catalog')->assertForbidden();
        $this->asStaff('PUT', '/api/staff/machines', ['ids' => [self::ROW]])->assertForbidden();
    }

    public function test_the_administrator_adds_removes_and_orders_machines_at_once(): void
    {
        GymMachine::query()->create(['exercise_id' => self::ROW, 'name' => 'Machine Seated Row', 'position' => 1]);
        GymMachine::query()->create(['exercise_id' => self::BIKE, 'name' => 'Stationary bike walk', 'position' => 2]);

        $this->asAdmin('PUT', '/api/staff/machines', ['ids' => [self::PRESS, self::ROW]])->assertOk()->assertExactJson(['machines' => [
            ['id' => self::PRESS, 'name' => 'Sled 45° leg press'],
            ['id' => self::ROW, 'name' => 'Machine Seated Row'],
        ]]);

        $entry = AuditLogEntry::query()->where('action', 'machines.update')->sole();
        $this->assertSame($this->admin->id, $entry->staff_account_id);
        $this->assertSame(['machines' => 'Machine Seated Row, Stationary bike walk'], $entry->before_values);
        $this->assertSame(['machines' => 'Sled 45° leg press, Machine Seated Row'], $entry->after_values);
    }

    public function test_saving_the_same_list_writes_no_audit_entry(): void
    {
        GymMachine::query()->create(['exercise_id' => self::ROW, 'name' => 'Machine Seated Row', 'position' => 1]);

        $this->asAdmin('PUT', '/api/staff/machines', ['ids' => [self::ROW]])->assertOk();

        $this->assertSame(0, AuditLogEntry::query()->where('action', 'machines.update')->count());
    }

    public function test_the_administrator_can_empty_the_guide(): void
    {
        GymMachine::query()->create(['exercise_id' => self::ROW, 'name' => 'Machine Seated Row', 'position' => 1]);

        $this->asAdmin('PUT', '/api/staff/machines', ['ids' => []])->assertOk()->assertExactJson(['machines' => []]);
    }

    public function test_only_machines_from_the_catalog_can_be_added(): void
    {
        $this->asAdmin('PUT', '/api/staff/machines', ['ids' => [self::ROW, self::CURL]])->assertUnprocessable()
            ->assertJsonPath('error.code', 'validation_failed')->assertJsonPath('error.details', ['ids.1' => ['exists']]);
        $this->asAdmin('PUT', '/api/staff/machines', ['ids' => [self::NO_GIF]])->assertUnprocessable();
        $this->asAdmin('PUT', '/api/staff/machines', ['ids' => [self::ROW, self::ROW]])->assertUnprocessable();
        $this->asAdmin('PUT', '/api/staff/machines', ['ids' => ['not-a-uuid']])->assertUnprocessable();
        $this->asAdmin('PUT', '/api/staff/machines', [])->assertUnprocessable();

        $this->assertSame(0, GymMachine::query()->count());
    }

    public function test_sql_or_script_in_the_ids_is_rejected_and_the_guide_does_not_change(): void
    {
        GymMachine::query()->create(['exercise_id' => self::ROW, 'name' => 'Machine Seated Row', 'position' => 1]);

        $this->asAdmin('PUT', '/api/staff/machines', ['ids' => ["' OR 1=1 --", '<script>alert(1)</script>']])
            ->assertUnprocessable()->assertJsonPath('error.code', 'validation_failed');

        $this->assertSame([[self::ROW, 'Machine Seated Row', 1]], GymMachine::query()->get()
            ->map(fn (GymMachine $machine) => [$machine->exercise_id, $machine->name, $machine->position])->all());
        $this->assertSame(0, AuditLogEntry::query()->where('action', 'machines.update')->count());
    }

    public function test_a_machine_on_the_guide_stays_when_the_set_is_missing(): void
    {
        GymMachine::query()->create(['exercise_id' => self::ROW, 'name' => 'Machine Seated Row', 'position' => 1]);
        File::deleteDirectory($this->folder);

        $this->asAdmin('GET', '/api/staff/machines/catalog')->assertOk()->assertExactJson(['machines' => []]);
        $this->asAdmin('PUT', '/api/staff/machines', ['ids' => [self::ROW]])->assertOk()
            ->assertJsonPath('machines.0.name', 'Machine Seated Row');
        $this->asStaff('GET', '/api/staff/machines/'.self::ROW.'/gif')->assertNotFound();
    }

    public function test_a_signed_in_user_is_refused_on_the_staff_machine_routes(): void
    {
        foreach (['/api/staff/machines', '/api/staff/machines/catalog', '/api/staff/machines/'.self::ROW.'/gif', '/api/staff/machines/'.self::ROW.'/still'] as $uri) {
            $this->asUser($uri)->assertUnauthorized();
        }
    }

    private function asUser(string $uri): TestResponse
    {
        $user = User::factory()->create(['current_session_id' => 'device']);

        return $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()->getJson($uri);
    }

    public function test_users_get_each_machine_with_its_zones_muscles_and_steps_in_both_languages(): void
    {
        GymMachine::query()->create(['exercise_id' => self::ROW, 'name' => 'Machine Seated Row', 'position' => 1]);

        $this->asUser('/api/user/machines')->assertOk()->assertExactJson(['machines' => [[
            'id' => self::ROW,
            'name' => 'Machine Seated Row',
            'body_parts' => ['back'],
            'target_muscles' => ['upper back'],
            'secondary_muscles' => ['biceps', 'deltoids'],
            'steps_en' => ['Fit the seat to your body.', 'Pull the handles to your chest.'],
            // The step with no translation stays in English.
            'steps_es' => ['Ajusta el asiento a tu cuerpo.', 'Pull the handles to your chest.'],
        ]]]);
    }

    public function test_users_still_get_the_names_when_the_set_is_missing(): void
    {
        GymMachine::query()->create(['exercise_id' => self::ROW, 'name' => 'Machine Seated Row', 'position' => 1]);
        File::deleteDirectory($this->folder);

        $this->asUser('/api/user/machines')->assertOk()->assertJsonPath('machines.0.name', 'Machine Seated Row')
            ->assertJsonPath('machines.0.steps_es', []);
    }

    public function test_users_get_the_animation_and_its_still_frame_and_the_browser_keeps_them(): void
    {
        foreach (['gif', 'still'] as $file) {
            $response = $this->asUser('/api/user/machines/'.self::ROW.'/'.$file)->assertOk();
            $this->assertSame('image/webp', $response->headers->get('Content-Type'));
            $this->assertStringContainsString('max-age=604800', (string) $response->headers->get('Cache-Control'));
        }
    }

    public function test_a_missing_still_frame_or_a_bad_id_is_not_found(): void
    {
        $this->asUser('/api/user/machines/'.self::NO_GIF.'/still')->assertNotFound();
        $this->asUser('/api/user/machines/..%2F..%2Fexercises/still')->assertNotFound();
    }

    public function test_signed_out_visitors_get_nothing(): void
    {
        $this->fromThePwa()->getJson('/api/staff/machines')->assertUnauthorized();
        $this->fromThePwa()->getJson('/api/staff/machines/'.self::ROW.'/gif')->assertUnauthorized();
        $this->fromThePwa()->getJson('/api/staff/machines/'.self::ROW.'/still')->assertUnauthorized();
        $this->fromThePwa()->getJson('/api/user/machines')->assertUnauthorized();
        $this->fromThePwa()->getJson('/api/user/machines/'.self::ROW.'/gif')->assertUnauthorized();
        $this->fromThePwa()->getJson('/api/user/machines/'.self::ROW.'/still')->assertUnauthorized();
    }
}
