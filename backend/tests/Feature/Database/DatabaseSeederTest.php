<?php

namespace Tests\Feature\Database;

use App\Models\Authorization;
use App\Models\StaffAccount;
use App\Models\User;
use Database\Seeders\FakeDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** The seeder fills every data model table with fake data that follows every rule (issue #13). */
class DatabaseSeederTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    /** The data model tables; Laravel's framework tables (cache, jobs, password_reset_tokens) stay empty. */
    private const TABLES = [
        'settings', 'notices', 'facility_information', 'schedule_slots',
        'academic_terms', 'imports', 'imported_memberships',
        'staff_accounts', 'staff_password_reset_tokens', 'audit_log_entries',
        'users', 'roster_records', 'email_links', 'waiver_acceptances', 'authorizations',
        'sign_in_sessions', 'facility_sessions', 'manual_visit_counts', 'daily_visit_totals',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        // The seeder writes placeholder photos; keep them off the real photo volume.
        Storage::fake('local');
    }

    public function test_staff_see_a_photo_for_every_seeded_person_with_one(): void
    {
        $this->seed();

        $paths = Authorization::query()->whereNotNull('photo_path')->pluck('photo_path');
        $this->assertNotEmpty($paths);
        foreach ($paths as $path) {
            Storage::disk('local')->assertExists($path);
        }

        $member = User::query()->where('email', FakeDataSeeder::CHECK_IN_EMAIL)->firstOrFail();
        $staff = StaffAccount::query()->where('email', 'staff@example.com')->firstOrFail();
        $response = $this->actingAs($staff, 'staff')->fromThePwa()->get("/api/staff/people/{$member->id}/photo")->assertOk();
        $this->assertSame('image/jpeg', $response->headers->get('Content-Type'));
    }

    public function test_every_data_model_table_gets_rows(): void
    {
        $this->seed();

        foreach (self::TABLES as $table) {
            $this->assertGreaterThan(0, DB::table($table)->count(), "The seeder left {$table} empty.");
        }
    }

    public function test_the_fake_data_covers_each_kind_of_row(): void
    {
        $this->seed();

        $this->assertSame(['athlete', 'manual', 'paid'], $this->distinct('authorizations', 'type'));
        $this->assertSame(['athlete_link', 'athlete_registration', 'staff_invite'], $this->distinct('email_links', 'purpose'));
        $this->assertSame(['admin', 'staff'], $this->distinct('staff_accounts', 'role'));
        $this->assertSame(['employee', 'student'], $this->distinct('imported_memberships', 'member_group'));
        $this->assertSame(['athlete', 'manual', 'paid'], $this->distinct('facility_sessions', 'authorization_type'));
        $this->assertContains('checked_out', $this->distinct('facility_sessions', 'status'));
        $this->assertContains('active', $this->distinct('facility_sessions', 'status'));
        $this->assertContains('expired', $this->distinct('facility_sessions', 'status'));
        $this->assertContains('ended_early', $this->distinct('facility_sessions', 'status'));
        $this->assertContains('void', $this->distinct('facility_sessions', 'status'));
        $this->assertGreaterThan(0, DB::table('facility_sessions')->whereNotNull('entered_by_staff_account_id')->count());
    }

    public function test_every_seeded_person_has_an_email_that_matches_the_name(): void
    {
        $this->seed();

        $people = DB::table('waiver_acceptances')->join('users', 'users.id', '=', 'waiver_acceptances.user_id')
            ->get(['waiver_acceptances.full_name', 'users.email', 'waiver_acceptances.email as waiver_email']);

        $this->assertNotEmpty($people);
        foreach ($people as $person) {
            $this->assertSame($person->email, $person->waiver_email);
            $this->assertEmailMatchesName($person->full_name, $person->email);
        }

        foreach ([['staff_accounts', 'name', 'email'], ['roster_records', 'name', 'institutional_email'], ['imported_memberships', 'name', 'email']] as [$table, $nameColumn, $emailColumn]) {
            $rows = DB::table($table)->get([$nameColumn, $emailColumn]);

            $this->assertNotEmpty($rows, "The seeder left {$table} empty.");
            foreach ($rows as $row) {
                $this->assertEmailMatchesName($row->$nameColumn, $row->$emailColumn);
            }
        }
    }

    public function test_every_seeded_student_number_has_nine_digits_and_one_athlete_is_free_to_register(): void
    {
        $this->seed();

        $numbers = DB::table('roster_records')->pluck('student_number');
        $this->assertNotEmpty($numbers);
        foreach ($numbers as $number) {
            $this->assertMatchesRegularExpression('/^\d{9}$/', $number);
        }

        $free = DB::table('roster_records')->where('student_number', FakeDataSeeder::FREE_STUDENT_NUMBER)
            ->whereNull('removed_at')->whereNotIn('id', DB::table('authorizations')->whereNotNull('roster_record_id')->select('roster_record_id'))
            ->count();
        $this->assertSame(1, $free);

        $claimed = DB::table('roster_records')->where('student_number', FakeDataSeeder::CLAIMED_WITHOUT_ACCOUNT_STUDENT_NUMBER)
            ->whereNull('removed_at')->sole();
        $this->assertDatabaseHas('authorizations', ['roster_record_id' => $claimed->id]);
        $this->assertFalse(User::query()->whereRaw('lower(email) = lower(?)', [$claimed->institutional_email])->exists());
    }

    public function test_the_load_test_waivers_use_the_account_email(): void
    {
        $this->seed();
        $this->artisan('db:seed', ['--class' => 'LoadTestSeeder'])->assertSuccessful();

        $waivers = DB::table('waiver_acceptances')->join('users', 'users.id', '=', 'waiver_acceptances.user_id')
            ->where('users.email', 'like', 'load-%')->get(['users.email', 'waiver_acceptances.email as waiver_email']);

        $this->assertCount(100, $waivers);
        foreach ($waivers as $waiver) {
            $this->assertSame($waiver->email, $waiver->waiver_email);
        }
    }

    public function test_the_help_number_is_the_office_line(): void
    {
        $this->seed();

        // The office's direct line with its area code, from the gym meeting (#62 question 24). Not personal data.
        $this->assertSame('787-265-3866', DB::table('settings')->where('name', 'contact_phone')->value('value'));
    }

    public function test_the_information_topics_keep_their_titles(): void
    {
        $this->seed();

        $this->assertSame(['Reglas', 'Toalla', 'Calzado', 'Ubicación'], DB::table('facility_information')->orderBy('position')->pluck('title_es')->all());
    }

    public function test_it_seeds_the_browser_test_user_outside_production(): void
    {
        $this->seed();

        $email = env('E2E_USER_EMAIL', 'user@example.com');
        $password = env('E2E_USER_PASSWORD', 'test-user-password-129');
        $user = User::query()->where('email', $email)->firstOrFail();

        $this->assertTrue(Hash::check($password, $user->password));
        $this->fromThePwa()->postJson('/api/user/sign-in', compact('email', 'password'))->assertOk();
        $this->assertAuthenticatedAs($user, 'web');
    }

    public function test_it_does_not_seed_fake_data_in_production(): void
    {
        $this->app->detectEnvironment(fn () => 'production');

        $this->artisan('db:seed', ['--force' => true])->assertSuccessful();

        $this->assertDatabaseCount('users', 0);
        $this->assertDatabaseCount('staff_accounts', 0);
        $this->assertDatabaseCount('settings', 0);
    }

    public function test_the_denied_access_cases_have_no_current_authorization_and_the_valid_ones_do(): void
    {
        $this->seed();

        foreach (['pago-vencido', 'atleta-removido', 'orden-cancelada', 'sin-autorizacion'] as $name) {
            $user = User::query()->where('email', "{$name}@example.com")->firstOrFail();
            $this->assertNull($user->currentAuthorization(), "{$name} must not have a current authorization.");
        }

        foreach (['paid', 'athlete'] as $type) {
            $user = Authorization::query()->where('type', $type)->where('status', 'active')->firstOrFail()->user;
            $this->assertNotNull($user->currentAuthorization(), "A {$type} user must have a current authorization.");
        }
    }

    public function test_the_demo_crowd_has_current_authorizations_and_weeks_of_visits(): void
    {
        $this->seed();

        $this->assertSame(FakeDataSeeder::CROWD_MEMBERS, User::query()->where('email', 'like', 'socio-___@example.com')->count());
        $this->assertSame(FakeDataSeeder::CROWD_ATHLETES, User::query()->where('email', 'like', 'atleta-___@example.com')->count());
        foreach (['socio-001', 'atleta-001'] as $name) {
            $this->assertNotNull(User::query()->where('email', "{$name}@example.com")->sole()->currentAuthorization());
        }
        $this->assertGreaterThan(1000, DB::table('facility_sessions')->count());
        // At least 4 whole weeks back, so the User statistics show their full window.
        $this->assertNotNull(DB::table('facility_sessions')->where('started_at', '<=', today()->subWeeks(4))->value('id'));
    }

    public function test_the_load_test_seeder_creates_no_users_in_production(): void
    {
        $this->app->detectEnvironment(fn () => 'production');

        $this->artisan('db:seed', ['--class' => 'LoadTestSeeder', '--force' => true])->assertSuccessful();

        $this->assertSame(0, User::query()->where('email', 'like', 'load-%')->count());
    }

    private function assertEmailMatchesName(string $name, string $email): void
    {
        if (! str_ends_with($email, '@example.com')) {
            $this->assertSame(Str::slug($name, '.'), explode('@', $email)[0], "{$email} does not match {$name}.");
        }
    }

    /** @return list<string> */
    private function distinct(string $table, string $column): array
    {
        return DB::table($table)->distinct()->orderBy($column)->pluck($column)->all();
    }
}
