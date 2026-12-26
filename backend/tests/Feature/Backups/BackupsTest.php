<?php

namespace Tests\Feature\Backups;

use App\Models\AcademicTerm;
use App\Models\AuditLogEntry;
use App\Models\Authorization;
use App\Models\EmailLink;
use App\Models\ImportedMembership;
use App\Models\RosterRecord;
use App\Models\StaffAccount;
use App\Models\User;
use App\Models\WaiverAcceptance;
use App\Services\AuditLog;
use App\Services\Backups;
use App\Services\StaffAccountChanges;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Database\Events\NoPendingMigrations;
use Illuminate\Filesystem\Filesystem;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Group;
use RuntimeException;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

// Serial (backend.yml): a restore puts the app in maintenance mode, which every parallel test process would see.
/** A-16 backups (#86): roles, the 2 kept copies, one at a time, the encrypted download and the restore. */
#[Group('serial')]
class BackupsTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private const PASSWORD = 'correct horse battery';

    private StaffAccount $admin;

    private string $folder;

    /** Commands that fail in this test, by program name. */
    private array $failing = [];

    /** The pg_restore commands that ran, and what ran in order. */
    private array $restores = [];

    private array $ran = [];

    /** What each "tar --extract" read. */
    private array $extracted = [];

    /** Runs when pg_restore does, to break something in this test. */
    private ?\Closure $whenRestoring = null;

    /** Every table as it was when the safety dump was made, and how many times psql loaded a dump. */
    private array $present = [];

    private int $loads = 0;

    /** Every table as the failed restore left it, just before the roll back. */
    private array $beforeRollBack = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2026-11-18 10:15:00');
        $this->folder = sys_get_temp_dir().'/backups-test-'.uniqid();
        config(['backups.path' => $this->folder]);
        Storage::fake('local');
        $this->admin = StaffAccount::factory()->admin()->create();

        // No real pg_dump, pg_restore or tar: "tar --create" writes a small file where the backup goes.
        Process::fake(function (PendingProcess $process) {
            $command = $process->command;
            $this->ran[] = $command[0];
            if (in_array($command[0], $this->failing, true)) {
                return Process::result(exitCode: 1, errorOutput: 'simulated failure');
            }
            if ($command[0] === 'tar' && $command[1] === '--create') {
                file_put_contents(substr($command[2], strlen('--file=')), 'database and photos');
            }
            if ($command[0] === 'tar' && $command[1] === '--extract') {
                $this->extracted[] = file_get_contents(substr($command[2], strlen('--file=')));
            }

            // The safety dump of the present data: a copy of every table, to put back when the roll back loads it.
            if ($command[0] === 'pg_dump' && str_ends_with($command[2], 'current.dump')) {
                file_put_contents(substr($command[2], strlen('--file=')), 'the present data');
                $this->present = $this->snapshot();
                $this->loads = 0;
            }
            if ($command[0] === 'pg_restore') {
                $this->restores[] = $command;
                // Only the load of the copy brings the copy's data, not the load of the safety dump (after one psql).
                if ($this->whenRestoring && $this->loads === 0) {
                    ($this->whenRestoring)();
                }
            }
            // The second load is the roll back: the present data comes back.
            if ($command[0] === 'psql' && ++$this->loads === 2) {
                // What the redo and the migration left, just before the roll back puts the present data back.
                $this->beforeRollBack = $this->snapshot();
                $this->putBack($this->present);
            }

            return Process::result();
        });
        // The test database is migrated already, so migrate runs and reports nothing to do.
        Event::listen(NoPendingMigrations::class, fn () => $this->ran[] = 'migrate');
    }

    /** @return array<string, list<array>> */
    private function snapshot(): array
    {
        $tables = [];
        foreach (DB::select("SELECT tablename FROM pg_tables WHERE schemaname = 'public'") as $table) {
            $tables[$table->tablename] = array_map(fn ($row) => (array) $row, DB::table($table->tablename)->get()->all());
        }

        return $tables;
    }

    /** A row as the failed restore left it, just before the roll back; null when the table had no such row. */
    private function beforeRollBack(string $table, int $id, string $key = 'id'): ?array
    {
        return collect($this->beforeRollBack[$table])->firstWhere($key, $id);
    }

    /** What loading the safety dump does: every table holds the rows it had. */
    private function putBack(array $tables): void
    {
        DB::statement('SET session_replication_role = replica');
        foreach ($tables as $table => $rows) {
            DB::table($table)->delete();
            foreach (array_chunk($rows, 100) as $chunk) {
                DB::table($table)->insert($chunk);
            }
        }
        DB::statement('SET session_replication_role = DEFAULT');
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->folder);
        parent::tearDown();
    }

    private function copy(string $stamp, string $content = 'a backup'): string
    {
        File::ensureDirectoryExists($this->folder);
        file_put_contents("{$this->folder}/backup-{$stamp}.tar", $content);

        return "backup-{$stamp}.tar";
    }

    /** A copy stored the way the app stores it now: encrypted with the app key. */
    private function encryptedCopy(string $stamp, string $content): string
    {
        $name = $this->copy($stamp, $content);
        $plain = "{$this->folder}/plain";
        rename("{$this->folder}/{$name}", $plain);
        $out = fopen("{$this->folder}/{$name}", 'wb');
        app(Backups::class)->writeEncrypted($plain, config('app.key'), $out);
        fclose($out);
        unlink($plain);

        return $name;
    }

    /** openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass pass:<password> */
    private function decrypt(string $encrypted, string $password): string|false
    {
        $derived = hash_pbkdf2('sha256', $password, substr($encrypted, 8, 8), 600000, 48, true);

        return openssl_decrypt(substr($encrypted, 16), 'aes-256-cbc', substr($derived, 0, 32), OPENSSL_RAW_DATA, substr($derived, 32, 16));
    }

    private function asAdmin(): static
    {
        return $this->actingAs($this->admin, 'staff')->fromThePwa();
    }

    public function test_only_administrators_reach_the_backups(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $staff = StaffAccount::factory()->create();
        $routes = [
            ['GET', '/api/staff/backups', []],
            ['POST', '/api/staff/backups', []],
            ['POST', "/api/staff/backups/{$name}/download", ['password' => self::PASSWORD, 'password_confirmation' => self::PASSWORD]],
            ['POST', "/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR']],
        ];

        foreach ($routes as [$method, $uri, $data]) {
            $this->fromThePwa()->json($method, $uri, $data)->assertUnauthorized();
        }
        foreach ($routes as [$method, $uri, $data]) {
            $this->actingAs($staff, 'staff')->fromThePwa()->json($method, $uri, $data)->assertForbidden();
        }
        Process::assertNothingRan();
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_the_list_shows_each_copy_newest_first_and_the_next_automatic_backup(): void
    {
        $this->copy('2026-10-21-020000', str_repeat('x', 20));
        $this->copy('2026-11-04-020000', str_repeat('x', 30));

        $this->asAdmin()->getJson('/api/staff/backups')->assertOk()->assertJson([
            'running' => false,
            'backups' => [
                ['name' => 'backup-2026-11-04-020000.tar', 'size' => 30],
                ['name' => 'backup-2026-10-21-020000.tar', 'size' => 20],
            ],
            // 14 days after 4 nov is 18 nov, and 2:00 already passed today, so the next is tomorrow at 2:00.
            'next_at' => '2026-11-19T06:00:00.000000Z',
            'failed_at' => null,
            'last_restore' => null,
        ]);
    }

    public function test_back_up_now_dumps_the_database_and_photos_keeps_two_and_writes_the_audit_log(): void
    {
        $this->copy('2026-10-21-020000');
        $this->copy('2026-11-04-020000');

        $this->asAdmin()->postJson('/api/staff/backups')->assertStatus(202);

        Process::assertRan(fn (PendingProcess $process) => $process->command[0] === 'pg_dump'
            && in_array('--format=custom', $process->command, true));
        Process::assertRan(fn (PendingProcess $process) => $process->command[0] === 'tar' && in_array('photos', $process->command, true));
        $names = array_column(app(Backups::class)->list(), 'name');
        $this->assertSame(['backup-2026-11-18-101500.tar', 'backup-2026-11-04-020000.tar'], $names, 'The oldest copy is deleted.');
        $entry = AuditLogEntry::query()->sole();
        $this->assertSame('backup.create', $entry->action);
        $this->assertSame($this->admin->id, $entry->staff_account_id);
        $this->assertSame(['name' => 'backup-2026-11-18-101500.tar'], $entry->after_values);
        $this->assertFalse(app(Backups::class)->running());
    }

    public function test_a_second_backup_or_a_restore_is_refused_while_one_runs(): void
    {
        $name = $this->copy('2026-11-04-020000');
        file_put_contents("{$this->folder}/running", '');

        $this->asAdmin()->postJson('/api/staff/backups')->assertStatus(409)->assertJsonPath('error.code', 'backup_running');
        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])
            ->assertStatus(409)->assertJsonPath('error.code', 'backup_running');
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('running', true);
        Process::assertNothingRan();
    }

    public function test_a_running_mark_left_by_a_dead_process_does_not_block_forever(): void
    {
        File::ensureDirectoryExists($this->folder);
        touch("{$this->folder}/running", time() - 7 * 3600);

        $this->asAdmin()->postJson('/api/staff/backups')->assertStatus(202);
    }

    public function test_a_failed_backup_keeps_the_copies_shows_the_failure_and_writes_the_audit_log(): void
    {
        $this->copy('2026-11-04-020000');
        $this->failing = ['pg_dump'];

        $this->asAdmin()->postJson('/api/staff/backups')->assertStatus(202);

        $this->asAdmin()->getJson('/api/staff/backups')->assertOk()
            ->assertJsonPath('running', false)
            ->assertJsonPath('failed_at', '2026-11-18T14:15:00.000000Z')
            ->assertJsonCount(1, 'backups');
        $this->assertSame('backup.failed', AuditLogEntry::query()->sole()->action);
    }

    public function test_the_download_is_encrypted_with_the_password_in_openssl_format(): void
    {
        $content = random_bytes(70000);
        $name = $this->copy('2026-11-04-020000', $content);

        $response = $this->asAdmin()->postJson("/api/staff/backups/{$name}/download", [
            'password' => self::PASSWORD, 'password_confirmation' => self::PASSWORD,
        ])->assertOk();

        $this->assertSame("attachment; filename={$name}.enc", $response->headers->get('Content-Disposition'));
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $encrypted = $response->streamedContent();
        // openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 does exactly this.
        $this->assertStringStartsWith('Salted__', $encrypted);
        $derived = hash_pbkdf2('sha256', self::PASSWORD, substr($encrypted, 8, 8), 600000, 48, true);
        $plain = openssl_decrypt(substr($encrypted, 16), 'aes-256-cbc', substr($derived, 0, 32), OPENSSL_RAW_DATA, substr($derived, 32, 16));
        $this->assertSame($content, $plain);
        $this->assertStringNotContainsString($content, $encrypted);

        $entry = AuditLogEntry::query()->sole();
        $this->assertSame('backup.download', $entry->action);
        $this->assertSame(['name' => $name], $entry->after_values);
        $this->assertStringNotContainsString(self::PASSWORD, json_encode($entry->toArray()));
    }

    public function test_the_download_treats_a_hostile_password_as_plain_text(): void
    {
        $password = "'; DROP TABLE staff_accounts; --<script>alert(1)</script>";
        $name = $this->copy('2026-11-04-020000', 'a backup');

        $response = $this->asAdmin()->postJson("/api/staff/backups/{$name}/download", [
            'password' => $password, 'password_confirmation' => $password,
        ])->assertOk();

        $encrypted = $response->streamedContent();
        $derived = hash_pbkdf2('sha256', $password, substr($encrypted, 8, 8), 600000, 48, true);
        $plain = openssl_decrypt(substr($encrypted, 16), 'aes-256-cbc', substr($derived, 0, 32), OPENSSL_RAW_DATA, substr($derived, 32, 16));
        $this->assertSame('a backup', $plain);
        $this->assertDatabaseHas('staff_accounts', ['id' => $this->admin->id]);
    }

    public function test_the_download_refuses_a_password_typed_differently_or_missing(): void
    {
        $name = $this->copy('2026-11-04-020000');

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/download", [
            'password' => self::PASSWORD, 'password_confirmation' => self::PASSWORD.'x',
        ])->assertStatus(422)->assertJsonPath('error.details.password', ['confirmed']);
        $this->asAdmin()->postJson("/api/staff/backups/{$name}/download", [])
            ->assertStatus(422)->assertJsonPath('error.details.password', ['required']);
        $this->asAdmin()->postJson("/api/staff/backups/{$name}/download", ['password' => 'short', 'password_confirmation' => 'short'])
            ->assertStatus(422)->assertJsonPath('error.details.password', ['min']);
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_only_copies_in_the_backup_folder_can_be_reached(): void
    {
        $data = ['password' => self::PASSWORD, 'password_confirmation' => self::PASSWORD];

        $this->asAdmin()->postJson('/api/staff/backups/backup-2026-01-01-000000.tar/download', $data)
            ->assertNotFound()->assertJsonPath('error.code', 'backup_not_found');
        $this->asAdmin()->postJson('/api/staff/backups/..%2F..%2F.env/download', $data)->assertNotFound();
        $this->asAdmin()->postJson('/api/staff/backups/state.json/restore', ['confirmation' => 'RESTAURAR'])->assertNotFound();
    }

    public function test_a_restore_needs_restaurar_typed_exactly(): void
    {
        $name = $this->copy('2026-11-04-020000');

        foreach ([null, 'restaurar', 'RESTAURAR.', "RESTAURAR'; DROP TABLE staff_accounts; --", '<script>alert(1)</script>'] as $typed) {
            $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => $typed])
                ->assertStatus(422)->assertJsonPath('error.code', 'validation_failed');
        }
        Process::assertNothingRan();
        $this->assertSame(0, AuditLogEntry::query()->count());
        $this->assertDatabaseHas('staff_accounts', ['id' => $this->admin->id]);
    }

    public function test_a_restore_replaces_the_database_and_photos_and_brings_the_app_back(): void
    {
        $name = $this->copy('2026-11-04-020000');
        Storage::disk('local')->put('photos/newer.jpg', 'a photo taken after the backup');

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        Process::assertRan(fn (PendingProcess $process) => $process->command[0] === 'psql'
            && in_array('--single-transaction', $process->command, true));
        $this->assertFalse(app()->isDownForMaintenance());
        Storage::disk('local')->assertMissing('photos/newer.jpg');
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.name', $name)
            ->assertJsonPath('last_restore.ok', true)->assertJsonPath('running', false);
        $entry = AuditLogEntry::query()->sole();
        $this->assertSame('backup.restore', $entry->action);
        $this->assertSame($this->admin->id, $entry->staff_account_id);
    }

    public function test_a_restore_migrates_after_pg_restore_and_restores_every_table(): void
    {
        $name = $this->copy('2026-11-04-020000');

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        $restore = array_values(array_filter($this->ran, fn ($ran) => in_array($ran, ['pg_restore', 'psql', 'migrate'], true)));
        $this->assertSame(['pg_restore', 'psql', 'migrate'], $restore, 'One pg_restore to SQL, one psql that loads it, then migrate.');
        $this->assertCount(1, $this->restores);
        $this->assertNotContains('-L', $this->restores[0], 'No table is left out, the audit log included.');
        Process::assertRan(fn (PendingProcess $process) => $process->command[0] === 'psql'
            && in_array('--single-transaction', $process->command, true)
            && in_array('--set=ON_ERROR_STOP=1', $process->command, true)
            && collect($process->command)->contains(fn ($part) => str_contains($part, 'DROP SCHEMA public CASCADE')));
    }

    public function test_a_restore_saves_the_audit_entries_made_after_the_copy_in_a_csv_before_replacing_the_database(): void
    {
        $name = $this->copy('2026-11-04-020000');
        AuditLogEntry::factory()->create(['occurred_at' => '2026-11-03 09:00:00', 'action' => 'before.copy']);
        $after = AuditLogEntry::factory()->create([
            'occurred_at' => '2026-11-10 09:00:00', 'action' => 'after.copy', 'user_agent' => '=HYPERLINK("http://evil")',
            'reason' => "Line one\nline, two \"quoted\"",
        ]);
        $csvWhenRestoring = null;
        // The CSV must exist already when pg_restore starts: it is the only place those entries survive.
        $this->whenRestoring = function () use (&$csvWhenRestoring) {
            $csvWhenRestoring = glob("{$this->folder}/audit-after-*.csv");
        };

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        $file = 'audit-after-2026-11-04-020000-restored-2026-11-18-101500.csv';
        $this->assertSame(["{$this->folder}/{$file}"], $csvWhenRestoring);
        $this->assertSame([], glob("{$this->folder}/*.partial"));
        $handle = fopen("{$this->folder}/{$file}", 'rb');
        $rows = [];
        while (($row = fgetcsv($handle, escape: '')) !== false) {
            $rows[] = $row;
        }
        fclose($handle);
        $this->assertSame(['id', 'staff_account_id', 'occurred_at', 'ip_address', 'user_agent', 'action', 'subject_table',
            'subject_id', 'before_values', 'after_values', 'reason', 'created_at', 'updated_at'], $rows[0]);
        $this->assertCount(2, $rows, 'The header and the one entry after the copy.');
        $entry = array_combine($rows[0], $rows[1]);
        $this->assertSame((string) $after->id, $entry['id']);
        $this->assertSame('after.copy', $entry['action']);
        $this->assertSame((string) $after->staff_account_id, $entry['staff_account_id']);
        $this->assertSame('{"status": "active"}', $entry['before_values']);
        $this->assertSame("Line one\nline, two \"quoted\"", $entry['reason']);
        $this->assertSame('\'=HYPERLINK("http://evil")', $entry['user_agent'], 'A formula does not run when the file is opened.');
        $this->assertStringNotContainsString('before.copy', (string) file_get_contents("{$this->folder}/{$file}"));
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.audit_csv', $file);
    }

    public function test_the_audit_csv_is_listed_even_when_the_restore_fails_and_is_not_taken_for_a_copy(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $this->failing = ['pg_restore'];

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        $file = 'audit-after-2026-11-04-020000-restored-2026-11-18-101500.csv';
        $this->assertFileExists("{$this->folder}/{$file}");
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.audit_csv', $file);
        $this->assertSame([$name], array_column(app(Backups::class)->list(), 'name'));
    }

    public function test_a_restore_signs_everybody_out_drops_reset_links_and_empties_the_cache(): void
    {
        $name = $this->copy('2026-11-04-020000');
        DB::table('sign_in_sessions')->insert(['id' => 'attacker', 'payload' => 'x', 'last_activity' => time()]);
        DB::table('cache')->insert(['key' => 'k', 'value' => 'v', 'expiration' => time() + 3600]);
        DB::table('cache_locks')->insert(['key' => 'l', 'owner' => 'o', 'expiration' => time() + 3600]);
        Cache::put('in-memory', 'v');
        $member = User::factory()->create(['current_session_id' => 'device']);
        $member->forceFill(['remember_token' => 'remembered-device'])->save();
        $other = User::factory()->create();
        $other->forceFill(['remember_token' => 'other-device'])->save();
        DB::table('password_reset_tokens')->insert(['email' => $member->email, 'token' => 'hash', 'created_at' => now()]);
        DB::table('staff_password_reset_tokens')->insert(['email' => 'staff@example.com', 'token' => 'hash', 'created_at' => now()]);

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        // Nobody keeps an account state from after the copy: every reset link goes, and every remember token.
        $this->assertSame(0, DB::table('password_reset_tokens')->count());
        $this->assertSame(0, DB::table('staff_password_reset_tokens')->count());
        $this->assertSame(0, User::query()->whereNotNull('remember_token')->count());
        // Members sign in with "remember me": their remember token and current session go too.
        $this->assertNull($member->fresh()->remember_token);
        $this->assertNull($member->fresh()->current_session_id);
        $this->actingAs($member->fresh(), 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()
            ->getJson('/api/user/me')->assertUnauthorized()->assertJsonPath('error.code', 'user_session_replaced');
        $this->assertSame(0, DB::table('sign_in_sessions')->count());
        $this->assertSame(0, DB::table('cache')->count());
        $this->assertSame(0, DB::table('cache_locks')->count());
        $this->assertNull(Cache::get('in-memory'));
        // The result is read from the backup folder, not the database, so it survives the emptying.
        $this->assertSame(
            ['name' => $name, 'ok' => true, 'prune_ok' => true, 'at' => '2026-11-18T14:15:00.000000Z', 'audit_csv' => 'audit-after-2026-11-04-020000-restored-2026-11-18-101500.csv',
                'staff_deactivated' => [], 'staff_password_reset' => [], 'staff_role_removed' => [], 'staff_role_given' => [],
                'users_deleted' => [], 'authorizations_revoked' => [], 'athletes_withdrawn' => [], 'authorizations_released' => []],
            app(Backups::class)->state()['last_restore'],
        );
    }

    public function test_a_failed_migration_after_pg_restore_puts_the_present_data_back_and_reports_the_failure(): void
    {
        $name = $this->copy('2026-11-04-020000');
        DB::table('sign_in_sessions')->insert(['id' => 'attacker', 'payload' => 'x', 'last_activity' => time()]);
        $member = User::factory()->create(['current_session_id' => 'device']);
        $member->forceFill(['remember_token' => 'remembered-device'])->save();
        Event::listen(NoPendingMigrations::class, fn () => throw new RuntimeException('simulated migration failure'));

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        // Right after the load and before the roll back everybody was signed out, so a failed migration never left restored sessions alive.
        $this->assertSame(0, count($this->beforeRollBack['sign_in_sessions']));
        $this->assertNull($this->beforeRollBack('users', $member->id)['remember_token']);
        $this->assertNull($this->beforeRollBack('users', $member->id)['current_session_id']);
        // The restore changed nothing, so nobody is signed out for it: the sessions of the present data are back.
        $this->assertSame(1, DB::table('sign_in_sessions')->where('id', 'attacker')->count());
        $this->assertSame('remembered-device', $member->fresh()->remember_token);
        $this->assertFalse(app()->isDownForMaintenance(), 'The app comes back up.');
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.name', $name)
            ->assertJsonPath('last_restore.ok', false)
            ->assertJsonPath('last_restore.prune_ok', null)
            ->assertJsonPath('last_restore.rolled_back', true);
    }

    public function test_a_restore_keeps_the_staff_deactivations_and_password_resets_made_after_the_copy(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $gone = StaffAccount::factory()->create();
        $back = StaffAccount::factory()->create();
        $reset = StaffAccount::factory()->create(['password' => 'old password 123']);
        $oldHash = $reset->password;
        $changes = app(StaffAccountChanges::class);
        $this->travelTo('2026-11-10 09:00:00');
        $changes->deactivate($this->admin, $gone);
        $changes->deactivate($this->admin, $back);
        $changes->reactivate($this->admin, $back);
        $reset->forceFill(['password' => 'new password 456'])->save();
        app(AuditLog::class)->record('staff.password_reset', $reset, by: $reset);
        $this->travelTo('2026-11-18 10:15:00');
        // pg_restore brings back the copy: every account active with its old password, and no audit entry after the copy.
        $this->whenRestoring = function () use ($oldHash, $reset) {
            DB::table('staff_accounts')->update(['deactivated_at' => null]);
            DB::table('staff_accounts')->where('id', $reset->id)->update(['password' => $oldHash]);
            DB::table('audit_log_entries')->delete();
        };

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        $this->assertSame('deactivated', $gone->fresh()->status());
        $this->assertSame('2026-11-10 09:00:00', $gone->fresh()->deactivated_at->format('Y-m-d H:i:s'), 'The date of the real deactivation.');
        $this->assertSame('active', $back->fresh()->status(), 'Reactivated after the copy: nothing to redo.');
        $this->assertSame('active', $reset->fresh()->status());
        $this->assertFalse(Hash::check('old password 123', $reset->fresh()->password), 'The old password no longer works.');
        $this->assertFalse(Hash::check('new password 456', $reset->fresh()->password), 'A new reset is needed.');
        $this->assertSame([
            ['staff.deactivate', $gone->id, null, "Restored from {$name}"],
            ['staff.password_invalidate', $reset->id, null, "Restored from {$name}"],
        ], AuditLogEntry::query()->where('subject_table', 'staff_accounts')->orderBy('id')->get()
            ->map(fn (AuditLogEntry $entry) => [$entry->action, $entry->subject_id, $entry->staff_account_id, $entry->reason])->all());
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.staff_deactivated', [$gone->email])
            ->assertJsonPath('last_restore.staff_password_reset', [$reset->email]);
    }

    public function test_the_staff_changes_are_redone_all_or_none(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $first = StaffAccount::factory()->create();
        $second = StaffAccount::factory()->create();
        $changes = app(StaffAccountChanges::class);
        $this->travelTo('2026-11-10 09:00:00');
        $changes->deactivate($this->admin, $first);
        $changes->deactivate($this->admin, $second);
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = function () use ($second) {
            DB::table('staff_accounts')->update(['deactivated_at' => null]);
            DB::table('audit_log_entries')->delete();
            StaffAccount::saving(fn (StaffAccount $account) => $account->id === $second->id
                ? throw new RuntimeException('simulated failure on the second account')
                : null);
        };

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        // Before the roll back the change was all or none: neither account was deactivated, and the redo wrote no entry.
        $this->assertNull($this->beforeRollBack('staff_accounts', $first->id)['deactivated_at'], 'The first change was rolled back with the second.');
        $this->assertNull($this->beforeRollBack('staff_accounts', $second->id)['deactivated_at']);
        $this->assertSame(0, collect($this->beforeRollBack['audit_log_entries'])->where('subject_table', 'staff_accounts')->count());
        $this->assertSame('deactivated', $first->fresh()->status(), 'The present data is back, with both changes made after the copy.');
        $this->assertSame('deactivated', $second->fresh()->status());
        $this->assertSame(0, AuditLogEntry::query()->where('subject_table', 'staff_accounts')->where('reason', 'like', 'Restored from%')->count());
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.ok', false)
            ->assertJsonPath('last_restore.staff_deactivated', [])
            ->assertJsonPath('last_restore.staff_password_reset', []);
    }

    public function test_staff_changes_made_before_the_copy_are_not_redone(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $deactivated = StaffAccount::factory()->create();
        $reset = StaffAccount::factory()->create(['password' => 'old password 123']);
        $log = app(AuditLog::class);
        // The copy already has these changes, so a restore must leave the accounts as they are.
        $this->travelTo('2026-11-02 09:00:00');
        $log->record('staff.deactivate', $deactivated, by: $this->admin);
        $log->record('staff.password_reset', $reset, by: $reset);
        $this->travelTo('2026-11-18 10:15:00');

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        $this->assertSame('active', $deactivated->fresh()->status());
        $this->assertTrue(Hash::check('old password 123', $reset->fresh()->password));
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.ok', true)
            ->assertJsonPath('last_restore.staff_deactivated', [])
            ->assertJsonPath('last_restore.staff_password_reset', []);
    }

    public function test_a_restore_keeps_the_administrator_roles_given_and_taken_away_after_the_copy(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $demoted = StaffAccount::factory()->admin()->create();
        $promoted = StaffAccount::factory()->create();
        $changes = app(StaffAccountChanges::class);
        $this->travelTo('2026-11-10 09:00:00');
        $changes->changeRole($this->admin, $demoted, 'staff');
        $changes->changeRole($this->admin, $promoted, 'admin');
        $this->travelTo('2026-11-18 10:15:00');
        // The copy has the old roles and no audit entry after it.
        $this->whenRestoring = function () use ($demoted, $promoted) {
            DB::table('staff_accounts')->where('id', $demoted->id)->update(['role' => 'admin']);
            DB::table('staff_accounts')->where('id', $promoted->id)->update(['role' => 'staff']);
            DB::table('audit_log_entries')->delete();
        };

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        $this->assertSame('staff', $demoted->fresh()->role);
        $this->assertSame('admin', $promoted->fresh()->role, 'A role given after the copy is given again.');
        $this->assertSame([
            ['staff.role_change', $promoted->id, ['role' => 'staff'], ['role' => 'admin'], "Restored from {$name}"],
            ['staff.role_change', $demoted->id, ['role' => 'admin'], ['role' => 'staff'], "Restored from {$name}"],
        ], AuditLogEntry::query()->where('subject_table', 'staff_accounts')->orderBy('id')->get()
            ->map(fn (AuditLogEntry $entry) => [$entry->action, $entry->subject_id, $entry->before_values, $entry->after_values, $entry->reason])->all());
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.staff_role_removed', [$demoted->email])
            ->assertJsonPath('last_restore.staff_role_given', [$promoted->email]);
    }

    public function test_a_restore_closes_an_invitation_accepted_after_the_copy(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $invited = StaffAccount::factory()->create(['password' => null]);
        $link = EmailLink::query()->create([
            'purpose' => 'staff_invite', 'token_hash' => hash('sha256', 'old-invitation'),
            'staff_account_id' => $invited->id, 'expires_at' => '2026-11-30 00:00:00',
        ]);
        $this->travelTo('2026-11-05 09:00:00');
        $this->postJson('/api/staff/invitation/accept', [
            'token' => 'old-invitation', 'password' => 'a new password 789', 'password_confirmation' => 'a new password 789',
        ])->assertNoContent();
        $this->travelTo('2026-11-06 10:00:00');
        // The copy has the account still invited and the link not used.
        $this->whenRestoring = function () use ($invited, $link) {
            DB::table('staff_accounts')->where('id', $invited->id)->update(['password' => null]);
            DB::table('email_links')->where('id', $link->id)->update(['used_at' => null]);
            DB::table('audit_log_entries')->delete();
        };

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        $this->postJson('/api/staff/invitation/validate', ['token' => 'old-invitation'])->assertUnprocessable()
            ->assertJsonPath('error.code', 'staff_invite_link_invalid');
        $this->assertSame('active', $invited->fresh()->status(), 'The person asks for a new password, like after a reset.');
        $this->assertFalse(Hash::check('a new password 789', $invited->fresh()->password));
        $this->assertDatabaseMissing('email_links', ['id' => $link->id]);
        $this->assertSame([['staff.password_invalidate', $invited->id, "Restored from {$name}"]],
            AuditLogEntry::query()->where('subject_table', 'staff_accounts')->get()
                ->map(fn (AuditLogEntry $entry) => [$entry->action, $entry->subject_id, $entry->reason])->all());
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.staff_password_reset', [$invited->email]);
    }

    public function test_a_restore_gives_the_role_to_the_account_promoted_after_the_copy_and_takes_it_from_the_one_demoted(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $changes = app(StaffAccountChanges::class);
        $this->travelTo('2026-11-10 09:00:00');
        $newAdmin = StaffAccount::factory()->create();
        $changes->changeRole($this->admin, $newAdmin, 'admin');
        $changes->changeRole($newAdmin, $this->admin, 'staff');
        $this->travelTo('2026-11-18 10:15:00');
        // In the copy the other account is still Staff and this one is the only Administrator.
        $this->whenRestoring = function () use ($newAdmin) {
            DB::table('staff_accounts')->where('id', $this->admin->id)->update(['role' => 'admin']);
            DB::table('staff_accounts')->where('id', $newAdmin->id)->update(['role' => 'staff']);
            DB::table('audit_log_entries')->delete();
        };

        $this->actingAs($newAdmin->fresh(), 'staff')->fromThePwa()
            ->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        $this->assertSame('admin', $newAdmin->fresh()->role);
        $this->assertSame('staff', $this->admin->fresh()->role);
        $this->actingAs($newAdmin->fresh(), 'staff')->fromThePwa()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.staff_role_given', [$newAdmin->email])
            ->assertJsonPath('last_restore.staff_role_removed', [$this->admin->email]);
    }

    public function test_a_restore_never_leaves_the_app_without_an_active_administrator(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $other = StaffAccount::factory()->create();
        $changes = app(StaffAccountChanges::class);
        $this->travelTo('2026-11-10 09:00:00');
        // Administrator A promotes B, and B deactivates A. The copy has A as the only Administrator.
        $changes->changeRole($this->admin, $other, 'admin');
        $changes->deactivate($other, $this->admin);
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = function () use ($other) {
            DB::table('staff_accounts')->where('id', $this->admin->id)->update(['deactivated_at' => null]);
            DB::table('staff_accounts')->where('id', $other->id)->update(['role' => 'staff']);
            DB::table('audit_log_entries')->delete();
        };

        $this->actingAs($other->fresh(), 'staff')->fromThePwa()
            ->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        $this->assertSame('deactivated', $this->admin->fresh()->status());
        $this->assertSame('admin', $other->fresh()->role);
        $this->assertSame('active', $other->fresh()->status());
        $this->assertSame(1, StaffAccount::query()->where('role', 'admin')->whereNull('deactivated_at')->whereNotNull('password')->count(),
            'Somebody must still be able to manage the app.');
        $this->actingAs($other->fresh(), 'staff')->fromThePwa()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.staff_deactivated', [$this->admin->email])
            ->assertJsonPath('last_restore.staff_role_given', [$other->email]);
    }

    public function test_a_restore_does_not_deactivate_the_only_administrator_when_the_one_who_deactivated_it_is_not_in_the_copy(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $newAdmin = StaffAccount::factory()->admin()->create();
        $changes = app(StaffAccountChanges::class);
        $this->travelTo('2026-11-10 09:00:00');
        // After the copy, B is invited as Administrator, accepts, and deactivates A. The copy has only A.
        $changes->deactivate($newAdmin, $this->admin);
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = function () use ($newAdmin) {
            DB::table('staff_accounts')->where('id', $this->admin->id)->update(['deactivated_at' => null]);
            DB::table('audit_log_entries')->delete();
            DB::table('staff_accounts')->where('id', $newAdmin->id)->delete();
        };

        $this->actingAs($newAdmin->fresh(), 'staff')->fromThePwa()
            ->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        $this->assertSame('active', $this->admin->fresh()->status());
        $this->assertGreaterThanOrEqual(1, StaffAccount::query()->where('role', 'admin')->whereNull('deactivated_at')->whereNotNull('password')->count(),
            'Somebody must still be able to manage the app.');
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.staff_deactivated', []);
    }

    public function test_a_restore_never_takes_the_role_from_the_last_active_administrator(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $other = StaffAccount::factory()->create();
        $changes = app(StaffAccountChanges::class);
        $this->travelTo('2026-11-10 09:00:00');
        $changes->changeRole($this->admin, $other, 'admin');
        $changes->deactivate($this->admin, $other);
        // The audit log says this account lost the role after the copy, but the only other Administrator is deactivated.
        app(AuditLog::class)->record('staff.role_change', $this->admin, ['role' => 'admin'], ['role' => 'staff'], by: $other);
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = function () use ($other) {
            DB::table('staff_accounts')->where('id', $other->id)->update(['role' => 'staff', 'deactivated_at' => null]);
            DB::table('audit_log_entries')->delete();
        };

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        $this->assertSame('admin', $this->admin->fresh()->role, 'Somebody must still be able to manage the app.');
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.staff_role_removed', []);
    }

    public function test_an_account_deactivated_again_after_the_copy_gets_the_later_date_without_a_new_entry(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $account = StaffAccount::factory()->create(['deactivated_at' => '2026-11-01 08:00:00']);
        $changes = app(StaffAccountChanges::class);
        $this->travelTo('2026-11-10 09:00:00');
        $changes->reactivate($this->admin, $account);
        $this->travelTo('2026-11-12 09:00:00');
        $changes->deactivate($this->admin, $account);
        $this->travelTo('2026-11-18 10:15:00');
        // The copy has the account deactivated on the first date.
        $this->whenRestoring = function () use ($account) {
            DB::table('staff_accounts')->where('id', $account->id)->update(['deactivated_at' => '2026-11-01 08:00:00']);
            DB::table('audit_log_entries')->delete();
        };

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        $this->assertSame('2026-11-12 09:00:00', $account->fresh()->deactivated_at->format('Y-m-d H:i:s'), 'Retention counts from the last deactivation.');
        $this->assertSame(0, AuditLogEntry::query()->where('subject_table', 'staff_accounts')->count());
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.staff_deactivated', []);
    }

    /**
     * A member with a photo and an active authorization, as a copy taken now has them.
     *
     * @return array{User, Authorization, array<string, list<object>>} the member, the authorization and the rows of the copy
     */
    private function memberInTheCopy(): array
    {
        $user = User::factory()->create(['email' => 'mariela.torres@example.edu', 'current_session_id' => 'device']);
        WaiverAcceptance::factory()->create(['user_id' => $user->id, 'full_name' => 'Mariela Torres Rivera']);
        $term = AcademicTerm::query()->create(['name' => 'Agosto - diciembre 2026', 'starts_on' => '2026-08-10', 'ends_on' => '2026-12-18']);
        $authorization = Authorization::factory()->manual()->create([
            'user_id' => $user->id, 'academic_term_id' => $term->id, 'photo_path' => 'photos/mariela.jpg',
        ]);
        Storage::disk('local')->put('photos/mariela.jpg', 'photo');
        $copy = [];
        foreach (['users' => 'id', 'waiver_acceptances' => 'user_id', 'authorizations' => 'user_id'] as $table => $column) {
            $copy[$table] = DB::table($table)->where($column, $user->id)->get()->all();
        }

        return [$user, $authorization, $copy];
    }

    /** What pg_restore and tar bring back: the copy's rows, no audit entry after it, and the copy's photos folder. */
    private function bringBackTheCopy(array $copy): void
    {
        foreach ($copy as $table => $rows) {
            foreach ($rows as $row) {
                DB::table($table)->updateOrInsert(['id' => $row->id], (array) $row);
            }
        }
        DB::table('audit_log_entries')->delete();
        $photos = rtrim(Storage::disk('local')->path(''), '/').'/.restore-2026-11-18-101500/photos';
        File::ensureDirectoryExists($photos);
        file_put_contents("{$photos}/mariela.jpg", 'photo');
    }

    private function restoreNow(string $name): void
    {
        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);
    }

    /** The entries the restore wrote about the changes it redid, not the ones about the restore itself. */
    private function entriesOfTheRedo()
    {
        return AuditLogEntry::query()->where('action', 'not like', 'backup.%')->orderBy('id')->get();
    }

    public function test_a_restore_deletes_again_an_account_the_person_deleted_after_the_copy(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$user, $authorization, $copy] = $this->memberInTheCopy();
        // Minutes before the restore: the Administrator's session ends after a long pause.
        $this->travelTo('2026-11-18 10:05:00');
        // An Administrator revokes the access, then the person deletes the account (a refused deletion needs access that is not active).
        $this->asAdmin()->postJson("/api/staff/authorizations/{$authorization->id}/revoke", ['reason' => 'Membership refunded in the payment gateway.'])->assertOk();
        $this->actingAs($user->fresh(), 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()
            ->deleteJson('/api/user/account')->assertNoContent();
        $this->travelTo('2026-11-18 10:15:00');
        // The copy has the account with its data and the access still active.
        $this->whenRestoring = fn () => $this->bringBackTheCopy($copy);

        $this->restoreNow($name);

        $this->assertNotNull($user->fresh()->deleted_at);
        $this->assertNull($user->fresh()->email);
        $this->assertDatabaseMissing('authorizations', ['user_id' => $user->id]);
        $this->assertDatabaseMissing('waiver_acceptances', ['user_id' => $user->id]);
        Storage::disk('local')->assertMissing('photos/mariela.jpg');
        $this->assertDatabaseCount('pending_photo_deletions', 0);
        $entries = $this->entriesOfTheRedo();
        $this->assertSame([['user.delete', 'users', $user->id, null, null, null, "Restored from {$name}"]],
            $entries->map(fn (AuditLogEntry $entry) => [$entry->action, $entry->subject_table, $entry->subject_id, $entry->staff_account_id, $entry->before_values, $entry->after_values, $entry->reason])->all(),
            'One entry, with no data of the person, and none for the access the deletion took.');
        $this->assertStringNotContainsString('mariela', strtolower($entries->toJson()));
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.users_deleted', [$user->id])
            ->assertJsonPath('last_restore.authorizations_revoked', []);
    }

    /** @return array{0: User, 1: Authorization, 2: ImportedMembership, 3: array} a paid member with active access, as the copy has it */
    private function paidMemberInTheCopy(): array
    {
        [$user, , $copy] = $this->memberInTheCopy();
        $term = AcademicTerm::query()->firstOrFail();
        $order = ImportedMembership::factory()->create(['academic_term_id' => $term->id, 'authorization_number' => 'REFUND1', 'paid_at' => '2026-09-01 10:00:00']);
        DB::table('authorizations')->where('user_id', $user->id)->delete();
        $authorization = Authorization::factory()->paid($order)->create(['user_id' => $user->id, 'academic_term_id' => $term->id, 'photo_path' => 'photos/mariela.jpg']);
        $copy['authorizations'] = DB::table('authorizations')->where('user_id', $user->id)->get()->all();

        return [$user, $authorization, $order, $copy];
    }

    private function assertTheRefundSurvives(User $user, Authorization $authorization, ImportedMembership $order, string $refundedAt): void
    {
        $this->assertNotNull($user->fresh()->deleted_at);
        $kept = $authorization->fresh();
        $this->assertSame([$order->id, 'revoked', 'order refunded', null, null], [$kept->imported_membership_id, $kept->status, $kept->reason, $kept->photo_path, $kept->new_photo_path]);
        $this->assertNotSame($user->id, $kept->user_id, 'Kept on an empty account, not the deleted person.');
        $this->assertSame($refundedAt, $kept->updated_at->format('Y-m-d H:i:s'), 'The refund keeps the date it was made, not the restore\'s.');
        Storage::disk('local')->assertMissing('photos/mariela.jpg');
        $this->assertSame(['authorization.revoke', 'user.delete'], $this->entriesOfTheRedo()->pluck('action')->all());
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.users_deleted', [$user->id])
            ->assertJsonPath('last_restore.authorizations_revoked', [$authorization->id]);

        $this->app['auth']->forgetGuards();
        $this->fromThePwa();
        $notice = $this->getJson('/api/user/registration/privacy')->assertOk();
        $this->postJson('/api/user/registration/privacy', ['version' => $notice->json('version')])->assertNoContent();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'REFUND1'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'registration_number_unavailable');
    }

    public function test_a_restore_keeps_a_refund_made_and_deleted_after_the_copy_so_the_number_stays_unavailable(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$user, $authorization, $order, $copy] = $this->paidMemberInTheCopy();
        $this->travelTo('2026-11-18 10:05:00');
        $this->asAdmin()->postJson("/api/staff/authorizations/{$authorization->id}/revoke", ['reason' => 'Membership refunded in the payment gateway.', 'refund' => true])->assertOk();
        $this->actingAs($user->fresh(), 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()
            ->deleteJson('/api/user/account')->assertNoContent();
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = fn () => $this->bringBackTheCopy($copy);

        $this->restoreNow($name);

        $this->assertTheRefundSurvives($user, $authorization, $order, '2026-11-18 10:05:00');
    }

    public function test_a_restore_keeps_a_refund_the_store_sync_made_after_the_copy_when_the_account_was_deleted(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$user, $authorization, $order, $copy] = $this->paidMemberInTheCopy();
        $this->travelTo('2026-11-18 10:05:00');
        // What StoreSync::revoke does for a refunded order: the row and a store_sync.revoke entry.
        $authorization->forceFill(['status' => 'revoked', 'reason' => 'order refunded'])->save();
        app(AuditLog::class)->recordSystem('store_sync.revoke', $authorization, ['status' => 'active', 'reason' => null], ['status' => 'revoked', 'reason' => 'order refunded'], 'order refunded');
        $this->travelTo('2026-11-18 10:06:00');
        $this->actingAs($user->fresh(), 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()
            ->deleteJson('/api/user/account')->assertNoContent();
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = fn () => $this->bringBackTheCopy($copy);

        $this->restoreNow($name);

        $this->assertTheRefundSurvives($user, $authorization, $order, '2026-11-18 10:05:00');
    }

    public function test_a_restore_deletes_again_an_account_an_administrator_deleted_after_the_copy(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$user, $authorization, $copy] = $this->memberInTheCopy();
        // Minutes before the restore: the Administrator's session ends after a long pause.
        $this->travelTo('2026-11-18 10:05:00');
        $this->asAdmin()->postJson("/api/staff/authorizations/{$authorization->id}/revoke", ['reason' => 'Membership refunded in the payment gateway.'])->assertOk();
        $this->asAdmin()->deleteJson("/api/staff/users/{$user->id}")->assertNoContent();
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = fn () => $this->bringBackTheCopy($copy);

        $this->restoreNow($name);

        $this->assertNotNull($user->fresh()->deleted_at);
        $this->assertDatabaseMissing('authorizations', ['user_id' => $user->id]);
        Storage::disk('local')->assertMissing('photos/mariela.jpg');
        $this->assertSame([['user.delete', $user->id, null, "Restored from {$name}"]],
            $this->entriesOfTheRedo()->map(fn (AuditLogEntry $entry) => [$entry->action, $entry->subject_id, $entry->staff_account_id, $entry->reason])->all());
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.users_deleted', [$user->id]);
    }

    public function test_a_restore_revokes_again_an_access_revoked_after_the_copy_with_its_reason(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$user, $authorization, $copy] = $this->memberInTheCopy();
        $reason = 'Membership refunded in the payment gateway.';
        // Minutes before the restore: the Administrator's session ends after a long pause.
        $this->travelTo('2026-11-18 10:05:00');
        $this->asAdmin()->postJson("/api/staff/authorizations/{$authorization->id}/revoke", ['reason' => $reason])->assertOk();
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = fn () => $this->bringBackTheCopy($copy);

        $this->restoreNow($name);

        $this->assertNull($user->fresh()->deleted_at, 'The account stays.');
        $this->assertSame('revoked', $authorization->fresh()->status);
        $this->assertSame($reason, $authorization->fresh()->reason);
        $this->assertEquals([['authorization.revoke', $authorization->id, null, ['status' => 'active', 'reason' => 'Granted at the front desk after a payment check.'],
            ['status' => 'revoked', 'reason' => $reason], "Restored from {$name}"]],
            $this->entriesOfTheRedo()->map(fn (AuditLogEntry $entry) => [$entry->action, $entry->subject_id, $entry->staff_account_id, $entry->before_values, $entry->after_values, $entry->reason])->all());
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.authorizations_revoked', [$authorization->id])
            ->assertJsonPath('last_restore.users_deleted', []);
    }

    public function test_a_second_restore_of_the_same_copy_keeps_the_reason_the_administrator_typed_for_a_revocation(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$user, $authorization, $copy] = $this->memberInTheCopy();
        $reason = 'Membership refunded in the payment gateway.';
        // Minutes before the restore: the Administrator's session ends after a long pause.
        $this->travelTo('2026-11-18 10:05:00');
        $this->asAdmin()->postJson("/api/staff/authorizations/{$authorization->id}/revoke", ['reason' => $reason])->assertOk();
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = fn () => $this->bringBackTheCopy($copy);
        $this->restoreNow($name);

        // The same copy again: it has the access active, and the log has the entry the first restore wrote.
        $this->travelTo('2026-11-18 10:20:00');
        $this->whenRestoring = fn () => DB::table('authorizations')->where('id', $authorization->id)
            ->update(['status' => 'active', 'reason' => $copy['authorizations'][0]->reason]);
        $this->restoreNow($name);

        $this->assertSame('revoked', $authorization->fresh()->status);
        $this->assertSame($reason, $authorization->fresh()->reason);
        $revocations = AuditLogEntry::query()->where('action', 'authorization.revoke')->orderBy('id')->get();
        $this->assertCount(2, $revocations);
        $this->assertSame($reason, $revocations->last()->after_values['reason']);
        $this->assertSame("Restored from {$name}", $revocations->last()->reason);
    }

    public function test_a_restore_runs_the_five_year_cleanup_again(): void
    {
        $name = $this->copy('2026-11-04-020000');
        // Inactive for more than 5 years: the cleanup deleted it after the copy, and the copy has it.
        $old = User::factory()->create(['email' => 'old.member@example.edu', 'created_at' => '2020-01-01 08:00:00', 'last_signed_in_at' => '2020-02-01 08:00:00']);
        Authorization::factory()->manual()->create(['user_id' => $old->id, 'photo_path' => 'photos/mariela.jpg']);
        Storage::disk('local')->put('photos/mariela.jpg', 'photo');
        $recent = User::factory()->create(['last_signed_in_at' => '2026-11-01 08:00:00']);
        $this->whenRestoring = function () {
            $photos = rtrim(Storage::disk('local')->path(''), '/').'/.restore-2026-11-18-101500/photos';
            File::ensureDirectoryExists($photos);
            file_put_contents("{$photos}/mariela.jpg", 'photo');
        };

        $this->restoreNow($name);

        $this->assertNotNull($old->fresh()->deleted_at);
        $this->assertNull($old->fresh()->email);
        $this->assertDatabaseMissing('authorizations', ['user_id' => $old->id]);
        Storage::disk('local')->assertMissing('photos/mariela.jpg');
        $this->assertNull($recent->fresh()->deleted_at, 'An account that signed in lately stays.');
        $this->assertSame([['user.delete', $old->id, null, "Restored from {$name}"]],
            $this->entriesOfTheRedo()->map(fn (AuditLogEntry $entry) => [$entry->action, $entry->subject_id, $entry->staff_account_id, $entry->reason])->all());
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.users_deleted', [$old->id]);
    }

    public function test_a_cleanup_that_fails_on_the_second_account_still_records_the_first_it_deleted(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $first = User::factory()->create(['created_at' => '2020-01-01 08:00:00', 'last_signed_in_at' => '2020-02-01 08:00:00']);
        $second = User::factory()->create(['created_at' => '2020-01-01 08:00:00', 'last_signed_in_at' => '2020-02-01 08:00:00']);
        User::saving(fn (User $user) => $user->deleted_at !== null && $user->id === $second->id ? throw new RuntimeException('simulated cleanup failure') : null);

        $this->restoreNow($name);

        $this->assertNotNull($first->fresh()->deleted_at);
        $this->assertNull($second->fresh()->deleted_at);
        $this->assertSame([['user.delete', $first->id, "Restored from {$name}"]],
            $this->entriesOfTheRedo()->map(fn (AuditLogEntry $entry) => [$entry->action, $entry->subject_id, $entry->reason])->all());
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.ok', true)
            ->assertJsonPath('last_restore.prune_ok', false)
            ->assertJsonPath('last_restore.users_deleted', [$first->id]);
    }

    public function test_the_deletions_and_revocations_made_before_the_copy_are_not_redone(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$user, $authorization] = $this->memberInTheCopy();
        $log = app(AuditLog::class);
        // The copy already has these changes, so a restore must leave the account and the access as they are.
        $this->travelTo('2026-11-02 09:00:00');
        $log->recordSystem('user.delete', $user);
        $log->record('authorization.revoke', $authorization, by: $this->admin);
        $this->travelTo('2026-11-18 10:15:00');

        $this->restoreNow($name);

        $this->assertNull($user->fresh()->deleted_at);
        $this->assertSame('active', $authorization->fresh()->status);
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.users_deleted', [])
            ->assertJsonPath('last_restore.authorizations_revoked', []);
    }

    public function test_the_user_changes_are_redone_all_or_none(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$user, $authorization, $copy] = $this->memberInTheCopy();
        // Minutes before the restore: the Administrator's session ends after a long pause.
        $this->travelTo('2026-11-18 10:05:00');
        $this->asAdmin()->postJson("/api/staff/authorizations/{$authorization->id}/revoke", ['reason' => 'Membership refunded in the payment gateway.'])->assertOk();
        $this->asAdmin()->deleteJson("/api/staff/users/{$user->id}")->assertNoContent();
        $this->travelTo('2026-11-18 10:15:00');
        $other = User::factory()->create();
        $otherAuthorization = Authorization::factory()->manual()->create(['user_id' => $other->id, 'academic_term_id' => $authorization->academic_term_id]);
        $this->asAdmin()->postJson("/api/staff/authorizations/{$otherAuthorization->id}/revoke", ['reason' => 'Membership refunded in the payment gateway.'])->assertOk();
        $this->whenRestoring = function () use ($copy, $otherAuthorization) {
            $this->bringBackTheCopy($copy);
            DB::table('authorizations')->where('id', $otherAuthorization->id)->update(['status' => 'active']);
            Authorization::saving(fn (Authorization $row) => $row->id === $otherAuthorization->id
                ? throw new RuntimeException('simulated failure on the second change')
                : null);
        };

        $this->restoreNow($name);

        // Before the roll back the redo was all or none: the deletion went with the failed change, and no entry was written.
        $this->assertNull($this->beforeRollBack('users', $user->id)['deleted_at']);
        $this->assertSame('active', $this->beforeRollBack('authorizations', $otherAuthorization->id)['status']);
        $this->assertSame(0, collect($this->beforeRollBack['audit_log_entries'])->filter(fn ($entry) => str_starts_with((string) $entry['reason'], 'Restored from'))->count());
        $this->assertNotNull($user->fresh()->deleted_at, 'The present data is back: the deletion made after the copy is still there.');
        $this->assertSame('revoked', $otherAuthorization->fresh()->status);
        $this->assertCount(0, $this->entriesOfTheRedo()->filter(fn (AuditLogEntry $entry) => str_starts_with((string) $entry->reason, 'Restored from')));
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.ok', false)
            ->assertJsonPath('last_restore.users_deleted', [])
            ->assertJsonPath('last_restore.authorizations_revoked', []);
    }

    public function test_a_redo_that_fails_is_tried_once_more_after_migrating(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$user, $authorization, $copy] = $this->memberInTheCopy();
        // Minutes before the restore: the Administrator's session ends after a long pause.
        $this->travelTo('2026-11-18 10:05:00');
        $this->asAdmin()->postJson("/api/staff/authorizations/{$authorization->id}/revoke", ['reason' => 'Membership refunded in the payment gateway.'])->assertOk();
        $this->travelTo('2026-11-18 10:15:00');
        $failed = false;
        $this->whenRestoring = function () use ($copy, $authorization, &$failed) {
            $this->bringBackTheCopy($copy);
            Authorization::saving(function (Authorization $row) use ($authorization, &$failed) {
                if ($row->id === $authorization->id && ! $failed) {
                    $failed = true;
                    throw new RuntimeException('simulated failure of the first attempt');
                }
            });
        };

        $this->restoreNow($name);

        $this->assertTrue($failed, 'The first attempt failed.');
        $this->assertSame('revoked', $authorization->fresh()->status);
        $this->assertCount(1, $this->entriesOfTheRedo());
        $this->assertSame(2, array_count_values($this->ran)['migrate'], 'Once before the second attempt and once at the end.');
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.ok', true)
            ->assertJsonPath('last_restore.authorizations_revoked', [$authorization->id]);
    }

    /** @return array{0: RosterRecord, 1: Authorization, 2: array<string, list<object>>} an athlete with an active authorization, and the copy's rows of both */
    private function athleteInTheCopy(string $name = 'Alina Mercado Cruz'): array
    {
        $term = AcademicTerm::query()->firstOrCreate(['name' => 'Agosto - diciembre 2026'], ['starts_on' => '2026-08-10', 'ends_on' => '2026-12-18']);
        $athlete = RosterRecord::factory()->create(['name' => $name]);
        $authorization = Authorization::factory()->athlete($athlete)->create(['academic_term_id' => $term->id, 'photo_path' => 'photos/mariela.jpg']);
        $copy = [
            'roster_records' => DB::table('roster_records')->where('id', $athlete->id)->get()->all(),
            'authorizations' => DB::table('authorizations')->where('id', $authorization->id)->get()->all(),
        ];

        return [$athlete, $authorization, $copy];
    }

    /** @return array{0: Authorization, 1: array<string, list<object>>} a paid authorization with its photo, and the copy's row of it */
    private function paidInTheCopy(): array
    {
        $term = AcademicTerm::query()->firstOrCreate(['name' => 'Agosto - diciembre 2026'], ['starts_on' => '2026-08-10', 'ends_on' => '2026-12-18']);
        $authorization = Authorization::factory()->create(['academic_term_id' => $term->id, 'photo_path' => 'photos/mariela.jpg']);
        Storage::disk('local')->put('photos/mariela.jpg', 'photo');

        return [$authorization, ['authorizations' => DB::table('authorizations')->where('id', $authorization->id)->get()->all()]];
    }

    public function test_a_restore_withdraws_again_an_athlete_withdrawn_after_the_copy(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$athlete, $authorization, $copy] = $this->athleteInTheCopy();
        // Minutes before the restore: the Administrator's session ends after a long pause.
        $this->travelTo('2026-11-18 10:05:00');
        $this->asAdmin()->postJson("/api/staff/roster/{$athlete->id}/withdraw")->assertOk();
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = fn () => $this->bringBackTheCopy($copy);

        $this->restoreNow($name);

        $this->assertNotNull($athlete->fresh()->removed_at);
        $this->assertSame('revoked', $authorization->fresh()->status);
        $this->assertSame('removed from roster', $authorization->fresh()->reason);
        $this->assertEquals([['roster.withdraw', 'roster_records', $athlete->id, null,
            ['status' => 'active', 'authorizations' => [$authorization->id => 'active']],
            ['status' => 'withdrawn', 'authorizations' => [$authorization->id => 'revoked']], "Restored from {$name}"]],
            $this->entriesOfTheRedo()->map(fn (AuditLogEntry $entry) => [$entry->action, $entry->subject_table, $entry->subject_id, $entry->staff_account_id, $entry->before_values, $entry->after_values, $entry->reason])->all());
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.athletes_withdrawn', [$athlete->id])
            ->assertJsonPath('last_restore.authorizations_revoked', []);
    }

    public function test_a_restore_does_not_withdraw_again_an_athlete_reinstated_after_the_copy(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$athlete, $authorization, $copy] = $this->athleteInTheCopy();
        $this->travelTo('2026-11-18 10:05:00');
        $this->asAdmin()->postJson("/api/staff/roster/{$athlete->id}/withdraw")->assertOk();
        $this->asAdmin()->postJson("/api/staff/roster/{$athlete->id}/reinstate", ['reason' => 'Retirado por error, sigue en el equipo.'])->assertOk();
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = fn () => $this->bringBackTheCopy($copy);

        $this->restoreNow($name);

        $this->assertNull($athlete->fresh()->removed_at);
        $this->assertSame('active', $authorization->fresh()->status);
        $this->assertCount(0, $this->entriesOfTheRedo());
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.athletes_withdrawn', []);
    }

    public function test_a_restore_skips_a_withdrawal_of_an_athlete_the_copy_does_not_have_or_already_has_withdrawn(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$missing] = $this->athleteInTheCopy('Alina Mercado Cruz');
        [$withdrawn, $withdrawnAuthorization] = $this->athleteInTheCopy('Rafael Soto Vega');
        // The copy has this athlete withdrawn already; after it, the athlete came back and was withdrawn again.
        $withdrawn->forceFill(['removed_at' => '2026-11-03 09:00:00'])->save();
        $withdrawnAuthorization->forceFill(['status' => 'revoked', 'reason' => 'removed from roster'])->save();
        $copy = [
            'roster_records' => DB::table('roster_records')->where('id', $withdrawn->id)->get()->all(),
            'authorizations' => DB::table('authorizations')->where('id', $withdrawnAuthorization->id)->get()->all(),
        ];
        $this->travelTo('2026-11-18 10:05:00');
        $this->asAdmin()->postJson("/api/staff/roster/{$missing->id}/withdraw")->assertOk();
        $this->asAdmin()->postJson("/api/staff/roster/{$withdrawn->id}/reinstate", ['reason' => 'Retirado por error, sigue en el equipo.'])->assertOk();
        $this->asAdmin()->postJson("/api/staff/roster/{$withdrawn->id}/withdraw")->assertOk();
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = function () use ($copy, $missing) {
            DB::table('authorizations')->where('roster_record_id', $missing->id)->delete();
            DB::table('roster_records')->where('id', $missing->id)->delete();
            $this->bringBackTheCopy($copy);
        };

        $this->restoreNow($name);

        $this->assertDatabaseMissing('roster_records', ['id' => $missing->id]);
        $this->assertCount(0, $this->entriesOfTheRedo(), 'No entry for an athlete the copy lacks or already has withdrawn.');
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.ok', true)->assertJsonPath('last_restore.athletes_withdrawn', []);
    }

    public function test_a_restore_releases_again_an_authorization_number_released_after_the_copy(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$authorization, $copy] = $this->paidInTheCopy();
        $number = $authorization->importedMembership->authorization_number;
        $this->travelTo('2026-11-18 10:05:00');
        $this->asAdmin()->deleteJson("/api/staff/authorizations/{$authorization->id}")->assertNoContent();
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = fn () => $this->bringBackTheCopy($copy);

        $this->restoreNow($name);

        $this->assertDatabaseMissing('authorizations', ['id' => $authorization->id]);
        $this->assertNull($authorization->user->fresh()->deleted_at, 'The account stays.');
        $this->assertDatabaseHas('imported_memberships', ['id' => $authorization->imported_membership_id]);
        Storage::disk('local')->assertMissing('photos/mariela.jpg');
        $this->assertDatabaseCount('pending_photo_deletions', 0);
        $this->assertEquals([['authorization.release', 'authorizations', $authorization->id, null,
            ['number' => $number, 'user_id' => $authorization->user_id, 'term' => 'Agosto - diciembre 2026', 'status' => 'active'], null, "Restored from {$name}"]],
            $this->entriesOfTheRedo()->map(fn (AuditLogEntry $entry) => [$entry->action, $entry->subject_table, $entry->subject_id, $entry->staff_account_id, $entry->before_values, $entry->after_values, $entry->reason])->all());
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.authorizations_released', [$authorization->id])
            ->assertJsonPath('last_restore.authorizations_revoked', []);
    }

    public function test_a_restore_skips_a_release_of_an_authorization_the_copy_does_not_have(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$authorization] = $this->paidInTheCopy();
        $this->travelTo('2026-11-18 10:05:00');
        $this->asAdmin()->deleteJson("/api/staff/authorizations/{$authorization->id}")->assertNoContent();
        $this->travelTo('2026-11-18 10:15:00');
        // The authorization was made after the copy, so the copy has no row for it.
        $this->whenRestoring = fn () => $this->bringBackTheCopy([]);

        $this->restoreNow($name);

        $this->assertCount(0, $this->entriesOfTheRedo());
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.ok', true)->assertJsonPath('last_restore.authorizations_released', []);
    }

    public function test_the_withdrawals_and_releases_made_before_the_copy_are_not_redone(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$athlete, $athleteAuthorization] = $this->athleteInTheCopy();
        [$paid] = $this->paidInTheCopy();
        $log = app(AuditLog::class);
        // The copy already has these changes, so a restore must leave the athlete and the authorization as they are.
        $this->travelTo('2026-11-02 09:00:00');
        $log->record('roster.withdraw', $athlete, by: $this->admin);
        $log->record('authorization.release', $paid, by: $this->admin);
        $this->travelTo('2026-11-18 10:15:00');

        $this->restoreNow($name);

        $this->assertNull($athlete->fresh()->removed_at);
        $this->assertSame('active', $athleteAuthorization->fresh()->status);
        $this->assertNotNull($paid->fresh());
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.athletes_withdrawn', [])
            ->assertJsonPath('last_restore.authorizations_released', []);
    }

    public function test_the_withdrawals_and_releases_are_redone_with_the_other_changes_all_or_none(): void
    {
        $name = $this->copy('2026-11-04-020000');
        [$athlete, $athleteAuthorization, $athleteCopy] = $this->athleteInTheCopy();
        [$paid, $paidCopy] = $this->paidInTheCopy();
        $this->travelTo('2026-11-18 10:05:00');
        $this->asAdmin()->postJson("/api/staff/roster/{$athlete->id}/withdraw")->assertOk();
        $this->asAdmin()->deleteJson("/api/staff/authorizations/{$paid->id}")->assertNoContent();
        $this->travelTo('2026-11-18 10:15:00');
        $this->whenRestoring = function () use ($athleteCopy, $paidCopy, $paid) {
            $this->bringBackTheCopy(['roster_records' => $athleteCopy['roster_records'], 'authorizations' => [...$athleteCopy['authorizations'], ...$paidCopy['authorizations']]]);
            Authorization::deleting(fn (Authorization $row) => $row->id === $paid->id
                ? throw new RuntimeException('simulated failure on the release')
                : null);
        };

        $this->restoreNow($name);

        // Before the roll back the redo was all or none: the withdrawal went with the failed release, and no entry was written.
        $this->assertNull($this->beforeRollBack('roster_records', $athlete->id)['removed_at']);
        $this->assertSame('active', $this->beforeRollBack('authorizations', $athleteAuthorization->id)['status']);
        $this->assertNotNull($this->beforeRollBack('authorizations', $paid->id));
        $this->assertSame(0, collect($this->beforeRollBack['audit_log_entries'])->filter(fn ($entry) => str_starts_with((string) $entry['reason'], 'Restored from'))->count());
        $this->assertNotNull($athlete->fresh()->removed_at, 'The present data is back: the withdrawal made after the copy is still there.');
        $this->assertSame('revoked', $athleteAuthorization->fresh()->status);
        $this->assertNull($paid->fresh(), 'And the release.');
        $this->assertCount(0, $this->entriesOfTheRedo()->filter(fn (AuditLogEntry $entry) => str_starts_with((string) $entry->reason, 'Restored from')));
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.ok', false)
            ->assertJsonPath('last_restore.athletes_withdrawn', [])
            ->assertJsonPath('last_restore.authorizations_released', []);
    }

    public function test_a_failed_cleanup_after_the_swap_leaves_the_restore_done_and_says_which_step_failed(): void
    {
        $name = $this->copy('2026-11-04-020000');
        Storage::disk('local')->put('photos/current.jpg', 'a photo');
        // Inactive for more than 5 years, so the cleanup deletes it, and the deletion fails.
        User::factory()->create(['created_at' => '2020-01-01 08:00:00', 'last_signed_in_at' => '2020-02-01 08:00:00']);
        User::saving(fn (User $user) => $user->deleted_at !== null ? throw new RuntimeException('simulated cleanup failure') : null);
        $this->whenRestoring = function () {
            $photos = rtrim(Storage::disk('local')->path(''), '/').'/.restore-2026-11-18-101500/photos';
            File::ensureDirectoryExists($photos);
            file_put_contents("{$photos}/from-the-copy.jpg", 'photo');
        };

        $this->restoreNow($name);

        Storage::disk('local')->assertExists('photos/from-the-copy.jpg');
        Storage::disk('local')->assertMissing('photos/current.jpg');
        $this->assertFalse(app()->isDownForMaintenance());
        $this->asAdmin()->getJson('/api/staff/backups')
            ->assertJsonPath('last_restore.name', $name)
            ->assertJsonPath('last_restore.ok', true)
            ->assertJsonPath('last_restore.prune_ok', false);
        $entry = AuditLogEntry::query()->where('action', 'like', 'backup.restore%')->sole();
        $this->assertSame('backup.restore', $entry->action);
        $this->assertSame(['name' => $name, 'prune_ok' => false], $entry->after_values);
    }

    public function test_the_list_says_which_job_runs_and_on_which_copy(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('running_kind', null)->assertJsonPath('running_name', null);

        app(Backups::class)->start('restore', $name);
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('running', true)
            ->assertJsonPath('running_kind', 'restore')->assertJsonPath('running_name', $name);
        app(Backups::class)->finish();

        app(Backups::class)->start('backup');
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('running_kind', 'backup')->assertJsonPath('running_name', null);
    }

    public function test_a_restore_leaves_the_app_in_maintenance_if_it_was_already_there(): void
    {
        $name = $this->copy('2026-11-04-020000');
        Artisan::call('down');
        try {
            app(Backups::class)->restore($name);

            $this->assertTrue(app()->isDownForMaintenance());
        } finally {
            Artisan::call('up');
        }
    }

    public function test_photos_that_cannot_be_moved_in_leave_the_old_photos_where_they_were(): void
    {
        $name = $this->copy('2026-11-04-020000');
        Storage::disk('local')->put('photos/current.jpg', 'a photo');
        // The restored photos vanish after pg_restore, so the rename fails with a warning, which Laravel throws.
        $this->whenRestoring = fn () => File::deleteDirectory(glob(Storage::disk('local')->path('.restore-*'))[0].'/photos');

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        Storage::disk('local')->assertExists('photos/current.jpg');
        $this->assertSame([], glob(Storage::disk('local')->path('.old-*')));
        $this->assertFalse(app()->isDownForMaintenance());
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.name', $name)
            ->assertJsonPath('last_restore.ok', false)
            ->assertJsonPath('last_restore.rolled_back', true);
    }

    public function test_a_failed_restore_brings_the_app_back_keeps_the_photos_and_reports_it(): void
    {
        $name = $this->copy('2026-11-04-020000');
        Storage::disk('local')->put('photos/current.jpg', 'a photo');
        $this->failing = ['pg_restore'];

        $this->asAdmin()->postJson("/api/staff/backups/{$name}/restore", ['confirmation' => 'RESTAURAR'])->assertStatus(202);

        $this->assertFalse(app()->isDownForMaintenance());
        Storage::disk('local')->assertExists('photos/current.jpg');
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.name', $name)
            ->assertJsonPath('last_restore.ok', false);
        $this->assertSame('backup.restore_failed', AuditLogEntry::query()->sole()->action);
    }

    public function test_the_automatic_backup_runs_only_when_the_last_copy_is_two_weeks_old(): void
    {
        $this->copy('2026-11-05-020000');
        app(Backups::class)->runIfDue(app(AuditLog::class));
        Process::assertNothingRan();

        $this->travelTo('2026-11-19 02:00:00');
        app(Backups::class)->runIfDue(app(AuditLog::class));

        $this->assertCount(2, app(Backups::class)->list());
        $entry = AuditLogEntry::query()->sole();
        $this->assertSame('backup.create', $entry->action);
        $this->assertNull($entry->staff_account_id);
    }

    public function test_each_stored_copy_is_encrypted_with_the_app_key(): void
    {
        $this->asAdmin()->postJson('/api/staff/backups')->assertStatus(202);

        $stored = file_get_contents("{$this->folder}/backup-2026-11-18-101500.tar");
        $this->assertStringStartsWith('Salted__', $stored);
        $this->assertStringNotContainsString('database and photos', $stored);
        $this->assertSame('database and photos', $this->decrypt($stored, config('app.key')));
        $this->assertSame(['backup-2026-11-18-101500.tar'], array_values(array_filter(scandir($this->folder), fn ($f) => str_ends_with($f, '.tar'))), 'No plain tar is left behind.');
    }

    public function test_an_encrypted_copy_downloads_with_the_password_and_restores(): void
    {
        $content = random_bytes(70000);
        $name = $this->encryptedCopy('2026-11-04-020000', $content);

        $encrypted = $this->asAdmin()->postJson("/api/staff/backups/{$name}/download", [
            'password' => self::PASSWORD, 'password_confirmation' => self::PASSWORD,
        ])->assertOk()->streamedContent();
        $this->assertSame($content, $this->decrypt($encrypted, self::PASSWORD));

        $this->restoreNow($name);
        $this->assertSame([$content, $content], $this->extracted, 'tar reads the decrypted copy.');
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.ok', true);
    }

    public function test_a_plain_copy_stored_before_encryption_still_restores(): void
    {
        $name = $this->copy('2026-11-04-020000', 'an old plain copy');

        $this->restoreNow($name);

        $this->assertSame(['an old plain copy', 'an old plain copy'], $this->extracted);
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.ok', true);
    }

    public function test_a_state_file_that_cannot_be_written_never_hides_the_error_that_failed_the_restore(): void
    {
        $name = $this->copy('2026-11-04-020000');
        // After the safety copy is named in state.json: from then on state.json cannot be written (it is a folder).
        $this->whenRestoring = function () {
            unlink("{$this->folder}/state.json");
            mkdir("{$this->folder}/state.json");
        };
        Event::listen(NoPendingMigrations::class, fn () => throw new RuntimeException('simulated migration failure'));

        try {
            app(Backups::class)->restore($name);
            $this->fail('The restore should have failed.');
        } catch (RuntimeException $e) {
            $this->assertSame('simulated migration failure', $e->getMessage());
        }
        $this->assertFalse(app()->isDownForMaintenance());
    }

    public function test_the_daily_cleanup_deletes_the_safety_copies_older_than_four_weeks_and_forgets_them(): void
    {
        File::ensureDirectoryExists($this->folder);
        $old = "{$this->folder}/safety-2026-10-01-020000.dump.enc";
        $recent = "{$this->folder}/safety-2026-11-01-020000.dump.enc";
        file_put_contents($old, 'x');
        file_put_contents($recent, 'x');
        touch($old, now()->subDays(29)->getTimestamp());
        touch($recent, now()->subDays(27)->getTimestamp());
        file_put_contents("{$this->folder}/state.json", json_encode(['safety_copy' => 'safety-2026-10-01-020000.dump.enc']));

        app(Backups::class)->deleteOldSafetyCopies();

        $this->assertFileDoesNotExist($old);
        $this->assertFileExists($recent);
        $this->assertNull(app(Backups::class)->state()['safety_copy']);
        $this->assertContains('backup-safety-cleanup', collect(app(Schedule::class)->events())->map(fn ($event) => $event->description)->all());
    }

    public function test_the_daily_cleanup_never_deletes_the_safety_copy_a_failed_roll_back_waits_for(): void
    {
        File::ensureDirectoryExists($this->folder);
        $waiting = "{$this->folder}/safety-2026-09-01-020000.dump.enc";
        $other = "{$this->folder}/safety-2026-09-02-020000.dump.enc";
        file_put_contents($waiting, 'x');
        file_put_contents($other, 'x');
        touch($waiting, now()->subDays(60)->getTimestamp());
        touch($other, now()->subDays(60)->getTimestamp());
        file_put_contents("{$this->folder}/state.json", json_encode(['safety_copy' => basename($waiting), 'last_restore' => ['rolled_back' => false]]));

        app(Backups::class)->deleteOldSafetyCopies();

        $this->assertFileExists($waiting);
        $this->assertFileDoesNotExist($other);
        $this->assertSame(basename($waiting), app(Backups::class)->state()['safety_copy']);
    }

    /** A work folder as a killed backup or restore leaves it, with a plain dump inside. */
    private function leftover(string $path, int $days): string
    {
        File::ensureDirectoryExists($path);
        file_put_contents("{$path}/database.dump", 'personal data');
        touch($path, now()->subDays($days)->getTimestamp());

        return $path;
    }

    public function test_the_daily_cleanup_deletes_the_work_folders_a_killed_job_left_after_one_day(): void
    {
        $oldWork = $this->leftover("{$this->folder}/work-2026-11-10-020000", 2);
        $oldRestore = $this->leftover("{$this->folder}/restore-2026-11-10-020000", 2);
        $newWork = $this->leftover("{$this->folder}/work-2026-11-18-020000", 0);
        $newRestore = $this->leftover("{$this->folder}/restore-2026-11-18-020000", 0);
        $oldPhotos = $this->leftover(Storage::disk('local')->path('.old-2026-11-10-020000'), 2);
        $newPhotos = $this->leftover(Storage::disk('local')->path('.old-2026-11-18-020000'), 0);
        $oldIncoming = $this->leftover(Storage::disk('local')->path('.restore-2026-11-10-020000'), 2);
        $newIncoming = $this->leftover(Storage::disk('local')->path('.restore-2026-11-18-020000'), 0);

        app(Backups::class)->deleteLeftovers();

        $this->assertDirectoryDoesNotExist($oldWork);
        $this->assertDirectoryDoesNotExist($oldRestore);
        $this->assertDirectoryDoesNotExist($oldPhotos);
        $this->assertDirectoryExists($newWork);
        $this->assertDirectoryExists($newRestore);
        $this->assertDirectoryExists($newPhotos);
        $this->assertDirectoryDoesNotExist($oldIncoming);
        $this->assertDirectoryExists($newIncoming);
        $this->assertContains('backup-leftover-cleanup', collect(app(Schedule::class)->events())->map(fn ($event) => $event->description)->all());
    }

    public function test_the_daily_cleanup_keeps_the_old_photos_while_a_safety_copy_is_named(): void
    {
        $photos = $this->leftover(Storage::disk('local')->path('.old-2026-11-10-020000'), 2);
        $work = $this->leftover("{$this->folder}/restore-2026-11-10-020000", 2);
        $incoming = $this->leftover(Storage::disk('local')->path('.restore-2026-11-10-020000'), 2);
        file_put_contents("{$this->folder}/state.json", json_encode(['safety_copy' => 'safety-2026-11-10-020000.dump.enc']));

        app(Backups::class)->deleteLeftovers();

        $this->assertDirectoryExists($photos, 'A failed roll back may still need the present photos.');
        $this->assertDirectoryDoesNotExist($work);
        $this->assertDirectoryDoesNotExist($incoming, 'The copy\'s photos are never needed for the way back.');
    }

    public function test_the_daily_cleanup_leaves_every_folder_alone_while_a_backup_or_restore_runs(): void
    {
        $work = $this->leftover("{$this->folder}/restore-2026-11-10-020000", 2);
        $photos = $this->leftover(Storage::disk('local')->path('.old-2026-11-10-020000'), 2);
        $incoming = $this->leftover(Storage::disk('local')->path('.restore-2026-11-10-020000'), 2);
        app(Backups::class)->start('restore', 'backup-2026-11-04-020000.tar');

        app(Backups::class)->deleteLeftovers();

        $this->assertDirectoryExists($work);
        $this->assertDirectoryExists($photos);
        $this->assertDirectoryExists($incoming);
        app(Backups::class)->finish();
        app(Backups::class)->deleteLeftovers();
        $this->assertDirectoryDoesNotExist($work);
    }

    public function test_the_daily_cleanup_deletes_the_recover_folders_older_than_a_day(): void
    {
        $old = $this->leftover("{$this->folder}/recover-2026-11-10-020000", 2);
        $new = $this->leftover("{$this->folder}/recover-2026-11-18-020000", 0);

        app(Backups::class)->deleteLeftovers();

        $this->assertDirectoryDoesNotExist($old);
        $this->assertDirectoryExists($new);
    }

    public function test_the_safety_copy_is_already_gone_when_the_old_photos_are_deleted(): void
    {
        $name = $this->copy('2026-11-04-020000');
        Storage::disk('local')->put('photos/current.jpg', 'a photo');
        $files = new Filesystem;
        $goneFirst = null;
        File::partialMock()->shouldReceive('deleteDirectory')->andReturnUsing(function (string $directory, bool $preserve = false) use (&$goneFirst, $files) {
            if (str_contains($directory, '.old-')) {
                // A kill here must not leave the present database gone and the present photos deleted.
                $goneFirst = glob("{$this->folder}/safety-*") === [] && app(Backups::class)->state()['safety_copy'] === null;
            }

            return $files->deleteDirectory($directory, $preserve);
        });

        app(Backups::class)->restore($name);

        $this->assertTrue($goneFirst);
        $this->assertSame([], glob(Storage::disk('local')->path('.old-*')));
    }

    public function test_a_folder_that_cannot_be_deleted_after_a_failed_restore_hides_neither_the_failure_nor_the_app_coming_back(): void
    {
        $name = $this->copy('2026-11-04-020000');
        $this->failing = ['pg_restore'];
        $files = new Filesystem;
        File::partialMock()->shouldReceive('deleteDirectory')->andReturnUsing(fn (string $directory, bool $preserve = false) => str_contains($directory, 'restore-')
            ? throw new RuntimeException('simulated failure deleting a folder')
            : $files->deleteDirectory($directory, $preserve));

        try {
            app(Backups::class)->restore($name);
            $this->fail('The restore should have failed.');
        } catch (RuntimeException $e) {
            $this->assertStringStartsWith('pg_restore failed: ', $e->getMessage());
        }

        $this->assertFalse(app()->isDownForMaintenance());
    }

    public function test_a_copy_encrypted_with_another_key_fails_the_restore_before_pg_restore(): void
    {
        $name = $this->encryptedCopy('2026-11-04-020000', 'a copy from another server');
        $path = "{$this->folder}/{$name}";
        // A wrong key opens the last block by chance one time in 256: write the copy again until it does not.
        $plain = "{$this->folder}/plain";
        do {
            file_put_contents($plain, 'a copy from another server');
            $out = fopen($path, 'wb');
            app(Backups::class)->writeEncrypted($plain, 'base64:'.base64_encode(random_bytes(32)), $out);
            fclose($out);
        } while ($this->decrypt((string) file_get_contents($path), config('app.key')) !== false);
        unlink($plain);

        $this->restoreNow($name);

        $this->assertNotContains('pg_restore', $this->ran);
        $this->assertSame([], $this->restores);
        $this->assertFalse(app()->isDownForMaintenance());
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.name', $name)
            ->assertJsonPath('last_restore.ok', false)->assertJsonPath('running', false);
        $this->assertSame('backup.restore_failed', AuditLogEntry::query()->sole()->action);
    }

    public function test_a_corrupted_stored_copy_fails_the_restore_before_pg_restore(): void
    {
        $name = $this->encryptedCopy('2026-11-04-020000', random_bytes(5000));
        $path = "{$this->folder}/{$name}";
        file_put_contents($path, substr((string) file_get_contents($path), 0, -5));

        $this->restoreNow($name);

        $this->assertNotContains('pg_restore', $this->ran);
        $this->asAdmin()->getJson('/api/staff/backups')->assertJsonPath('last_restore.name', $name)
            ->assertJsonPath('last_restore.ok', false);
    }
}
