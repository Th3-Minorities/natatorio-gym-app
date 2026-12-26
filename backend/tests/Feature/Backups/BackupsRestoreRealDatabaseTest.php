<?php

namespace Tests\Feature\Backups;

use App\Models\RosterRecord;
use App\Models\StaffAccount;
use App\Services\AuditLog;
use App\Services\Backups;
use App\Services\RosterWithdrawal;
use App\Services\StaffAccountChanges;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Group;
use RuntimeException;
use Tests\TestCase;

// Serial (backend.yml): a restore puts the app in maintenance mode, which every parallel test process would see.
/**
 * A restore with the real pg_dump, pg_restore, psql and migrations, in scratch databases of its own. No
 * RefreshDatabase: the restore drops and recreates the schema, which a wrapping transaction would block, and the
 * suite's own database is never touched (the connection points at a scratch database during each test).
 */
#[Group('serial')]
class BackupsRestoreRealDatabaseTest extends TestCase
{
    /** The migrations of the copy: everything before the gym machines and the store connections (2026-12-11). */
    private const OLDER_THAN = '2026_12_11';

    private string $connection;

    private string $suiteDatabase;

    private string $scratch;

    private string $folder;

    private string $oldMigrations;

    private string $role;

    private string $shims;

    private string|false $path;

    protected function setUp(): void
    {
        parent::setUp();
        $this->connection = config('database.default');
        $this->suiteDatabase = config("database.connections.{$this->connection}.database");
        $id = getmypid().'_'.uniqid();
        $this->scratch = "restore_scratch_{$id}_test";
        $this->role = "restore_ghost_{$id}";
        $this->folder = sys_get_temp_dir()."/backups-real-{$id}";
        $this->oldMigrations = sys_get_temp_dir()."/migrations-old-{$id}";
        $this->shims = sys_get_temp_dir()."/shims-{$id}";
        $this->path = getenv('PATH');
        config(['backups.path' => $this->folder]);
        Storage::fake('local');
        File::ensureDirectoryExists($this->oldMigrations);
        foreach (File::files(database_path('migrations')) as $file) {
            if ($file->getFilename() < self::OLDER_THAN) {
                File::copy($file->getPathname(), "{$this->oldMigrations}/{$file->getFilename()}");
            }
        }
        DB::statement("CREATE DATABASE {$this->scratch}");
        $this->useDatabase($this->scratch);
    }

    protected function tearDown(): void
    {
        $this->useDatabase($this->suiteDatabase);
        DB::statement("DROP DATABASE IF EXISTS {$this->scratch} WITH (FORCE)");
        DB::statement("DROP ROLE IF EXISTS {$this->role}");
        File::deleteDirectory($this->folder);
        File::deleteDirectory($this->oldMigrations);
        File::deleteDirectory($this->shims);
        putenv("PATH={$this->path}");
        parent::tearDown();
    }

    private function useDatabase(string $database): void
    {
        config(["database.connections.{$this->connection}.database" => $database]);
        DB::purge($this->connection);
    }

    private function migrateOld(): void
    {
        $this->assertSame(0, Artisan::call('migrate', ['--path' => $this->oldMigrations, '--realpath' => true, '--force' => true]), Artisan::output());
    }

    private function migrate(): void
    {
        $this->assertSame(0, Artisan::call('migrate', ['--force' => true]), Artisan::output());
    }

    /**
     * What the schema holds: columns with their types, constraint names and kinds, index names and the extensions.
     * Not pg_dump's text: a dump read back and written again words some CHECK expressions differently.
     */
    private function schema(): array
    {
        return json_decode(json_encode([
            DB::select("SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position"),
            DB::select("SELECT conrelid::regclass::text AS tbl, conname, contype FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY conrelid::regclass::text, conname"),
            DB::select("SELECT tablename, indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY tablename, indexname"),
            DB::select('SELECT extname FROM pg_extension ORDER BY extname'),
        ]), true);
    }

    /** The owner and grants of the public schema, and the extensions with the schema they live in. */
    private function schemaFacts(): array
    {
        return json_decode(json_encode([
            DB::select("SELECT nspowner::regrole::text AS owner, nspacl::text AS acl, obj_description(oid, 'pg_namespace') AS comment FROM pg_namespace WHERE nspname = 'public'"),
            DB::select('SELECT extname, extnamespace::regnamespace::text AS schema FROM pg_extension ORDER BY extname'),
        ]), true);
    }

    private function tables(): array
    {
        return array_column(DB::select("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"), 'tablename');
    }

    /** A stored copy (the app's own encrypted tar) with this dump in it. */
    private function copyOf(string $dump): string
    {
        $work = "{$this->folder}/work-test";
        File::ensureDirectoryExists("{$work}/photos");
        File::copy($dump, "{$work}/database.dump");
        $tar = Process::run(['tar', '--create', "--file={$work}/plain.tar", "--directory={$work}", 'database.dump', 'photos']);
        $this->assertTrue($tar->successful(), $tar->errorOutput());
        $name = 'backup-2026-12-01-020000.tar';
        $out = fopen("{$this->folder}/{$name}", 'wb');
        app(Backups::class)->writeEncrypted("{$work}/plain.tar", config('app.key'), $out);
        fclose($out);
        File::deleteDirectory($work);

        return $name;
    }

    /** A real pg_dump of the scratch database, in a file of its own. */
    private function dumpToFile(): string
    {
        $db = config("database.connections.{$this->connection}");
        File::ensureDirectoryExists($this->folder);
        $file = "{$this->folder}/own.dump";
        $result = Process::env(['PGPASSWORD' => (string) $db['password']])->run(['pg_dump', '--format=custom', "--file={$file}",
            "--host={$db['host']}", "--port={$db['port']}", "--username={$db['username']}", "--dbname={$db['database']}"]);
        $this->assertTrue($result->successful(), $result->errorOutput());

        return $file;
    }

    /**
     * Makes this real program fail when its arguments contain $needle, and run for real otherwise: the way to run out
     * of disk space or lose the connection at one exact step.
     */
    private function failWhen(string $program, string $needle, string $message): void
    {
        File::ensureDirectoryExists($this->shims);
        $real = trim((string) shell_exec('command -v '.escapeshellarg($program)));
        file_put_contents("{$this->shims}/{$program}", "#!/bin/sh\ncase \"\$*\" in *{$needle}*) echo '{$message}' >&2; exit 1;; esac\nexec {$real} \"\$@\"\n");
        chmod("{$this->shims}/{$program}", 0755);
        putenv("PATH={$this->shims}:{$this->path}");
    }

    /** A migration that fails, after the real pending ones have run: registered for this test only. */
    private function failingMigration(): void
    {
        $dir = "{$this->shims}/migrations";
        File::ensureDirectoryExists($dir);
        file_put_contents("{$dir}/2099_01_01_000000_fail_for_the_test.php", "<?php\nreturn new class extends Illuminate\\Database\\Migrations\\Migration { public function up(): void { throw new RuntimeException('simulated migration failure'); } };\n");
        app('migrator')->path($dir);
    }

    private function restoreThrows(string $name, string $fragment): void
    {
        try {
            app(Backups::class)->restore($name);
        } catch (RuntimeException $e) {
            $this->assertStringContainsString($fragment, $e->getMessage());

            return;
        }
        $this->fail('The restore should have failed.');
    }

    /** @return array<string, mixed> */
    private function lastRestore(): array
    {
        return app(Backups::class)->state()['last_restore'];
    }

    /** The restore must stop in this program, not before it or somewhere else, so the rollback is what the test proves. */
    private function restoreFails(string $name, string $program): void
    {
        try {
            app(Backups::class)->restore($name);
        } catch (RuntimeException $e) {
            $this->assertStringStartsWith("{$program} failed: ", $e->getMessage());

            return;
        }
        $this->fail('The restore should have failed.');
    }

    public function test_a_copy_from_an_older_schema_is_restored_as_it_was_and_then_migrated(): void
    {
        $this->migrateOld();
        $before = StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        $this->assertNotContains('athlete_sports', $this->tables());
        $athleteId = DB::table('roster_records')->insertGetId(['student_number' => '802000001', 'name' => 'Test Athlete',
            'institutional_email' => 'athlete@example.com', 'sport' => 'Natación', 'created_at' => now(), 'updated_at' => now()]);
        $name = app(Backups::class)->create();
        // The app moves on: new migrations (foreign keys to tables the copy does not have), then new data.
        $this->migrate();
        $this->assertContains('athlete_sports', $this->tables());
        $this->assertContains('store_connections', $this->tables());
        $facts = $this->schemaFacts();
        $after = StaffAccount::factory()->admin()->create(['email' => 'after-the-copy@example.com']);
        // Withdrawn after the copy, with the real service and its audit entry: the restore redoes it on the copy's schema.
        $athlete = RosterRecord::query()->findOrFail($athleteId);
        $log = app(AuditLog::class);
        DB::transaction(fn () => app(RosterWithdrawal::class)->withdraw($athlete, fn (array $before, array $after) => $log->recordSystem('roster.withdraw', $athlete, $before, $after)));
        $this->assertNotNull($athlete->fresh()->removed_at);

        $this->assertTrue(app(Backups::class)->restore($name));

        $this->assertDatabaseHas('staff_accounts', ['id' => $before->id]);
        $this->assertDatabaseMissing('staff_accounts', ['id' => $after->id]);
        $this->assertNotNull(RosterRecord::query()->findOrFail($athleteId)->removed_at, 'The withdrawal made after the copy is redone.');
        $this->assertSame($facts, $this->schemaFacts(), 'The public schema keeps its owner and grants, and btree_gist its place.');
        $this->assertSame(count(File::files(database_path('migrations'))), DB::table('migrations')->count());
        $restored = $this->schema();
        // The same schema as a database migrated from nothing: no table left from before, none missing.
        $this->useDatabase($this->suiteDatabase);
        DB::statement("DROP DATABASE {$this->scratch} WITH (FORCE)");
        DB::statement("CREATE DATABASE {$this->scratch}");
        $this->useDatabase($this->scratch);
        $this->migrate();
        $this->assertSame($this->schema(), $restored);
    }

    public function test_a_table_that_is_not_in_the_copy_and_has_no_foreign_key_is_gone_after_the_restore(): void
    {
        $this->migrate();
        $name = app(Backups::class)->create();
        $schema = $this->schema();
        DB::statement('CREATE TABLE only_after_the_copy (id integer PRIMARY KEY)');
        DB::statement('INSERT INTO only_after_the_copy VALUES (1)');

        $this->assertTrue(app(Backups::class)->restore($name));

        $this->assertNotContains('only_after_the_copy', $this->tables());
        $this->assertSame($schema, $this->schema());
    }

    public function test_a_damaged_dump_fails_the_restore_and_leaves_the_current_data_and_schema_alone(): void
    {
        $this->migrate();
        StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        $dump = $this->dumpToFile();
        file_put_contents($dump, substr((string) file_get_contents($dump), 0, (int) (filesize($dump) / 2)));
        $name = $this->copyOf($dump);
        $current = StaffAccount::factory()->admin()->create(['email' => 'current@example.com']);
        $schema = $this->schema();
        $rows = DB::table('staff_accounts')->count();

        $this->restoreFails($name, 'pg_restore');

        $this->assertDatabaseHas('staff_accounts', ['id' => $current->id]);
        $this->assertSame($rows, DB::table('staff_accounts')->count());
        $this->assertSame($schema, $this->schema());
        $this->assertFalse(app()->isDownForMaintenance());
    }

    public function test_a_dump_that_fails_halfway_through_loading_rolls_back_the_drop_too(): void
    {
        $this->migrate();
        StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        // A policy for a role that will not exist when the copy loads: the SQL runs for a while, then stops.
        DB::statement("CREATE ROLE {$this->role}");
        DB::statement('CREATE TABLE ghost (id integer)');
        DB::statement("CREATE POLICY ghost_policy ON ghost TO {$this->role} USING (true)");
        $name = $this->copyOf($this->dumpToFile());
        DB::statement('DROP TABLE ghost');
        DB::statement("DROP ROLE {$this->role}");
        $current = StaffAccount::factory()->admin()->create(['email' => 'current@example.com']);
        DB::statement('CREATE TABLE only_after_the_copy (id integer PRIMARY KEY)');
        $schema = $this->schema();
        $rows = DB::table('staff_accounts')->count();

        $this->restoreFails($name, 'psql');

        $this->assertDatabaseHas('staff_accounts', ['id' => $current->id]);
        $this->assertSame($rows, DB::table('staff_accounts')->count());
        $this->assertContains('only_after_the_copy', $this->tables());
        $this->assertSame($schema, $this->schema());
        $this->assertFalse(app()->isDownForMaintenance());
    }

    public function test_a_migration_that_fails_after_the_load_puts_the_present_data_back(): void
    {
        $this->migrateOld();
        $inTheCopy = StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        $name = app(Backups::class)->create();
        $this->migrate();
        // The present data: a new account, the copy's account gone, a session, and the schema the migrations made.
        $present = StaffAccount::factory()->admin()->create(['email' => 'present@example.com']);
        $inTheCopy->delete();
        DB::table('sign_in_sessions')->insert(['id' => 'present-session', 'payload' => 'x', 'last_activity' => time()]);
        $schema = $this->schema();
        $migrations = DB::table('migrations')->count();
        $this->failingMigration();

        $this->restoreThrows($name, 'simulated migration failure');

        $this->assertDatabaseHas('staff_accounts', ['id' => $present->id]);
        $this->assertDatabaseMissing('staff_accounts', ['id' => $inTheCopy->id]);
        $this->assertSame(1, DB::table('sign_in_sessions')->where('id', 'present-session')->count(), 'Nobody is signed out for a restore that changed nothing.');
        $this->assertSame($schema, $this->schema(), 'The migrations that ran before the failing one are gone too.');
        $this->assertSame($migrations, DB::table('migrations')->count());
        $this->assertTrue($this->lastRestore()['rolled_back']);
        $this->assertFalse($this->lastRestore()['ok']);
        $this->assertFalse(app()->isDownForMaintenance());
        $this->assertSame([], glob("{$this->folder}/safety-*"), 'A roll back that worked leaves no dump behind.');
    }

    public function test_a_redo_that_fails_twice_puts_the_present_data_back(): void
    {
        $this->migrate();
        $account = StaffAccount::factory()->create(['email' => 'to-deactivate@example.com']);
        // The copy refuses a deactivation, so the redo of the one made after it cannot work, before or after migrating.
        DB::unprepared("CREATE FUNCTION refuse_deactivation() RETURNS trigger LANGUAGE plpgsql AS \$\$ BEGIN RAISE EXCEPTION 'simulated redo failure'; END \$\$;
            CREATE TRIGGER refuse_deactivation BEFORE UPDATE ON staff_accounts FOR EACH ROW WHEN (NEW.deactivated_at IS NOT NULL) EXECUTE FUNCTION refuse_deactivation()");
        $name = app(Backups::class)->create();
        DB::unprepared('DROP TRIGGER refuse_deactivation ON staff_accounts; DROP FUNCTION refuse_deactivation()');
        sleep(1);
        app(StaffAccountChanges::class)->deactivate(StaffAccount::factory()->admin()->create(), $account);
        $schema = $this->schema();

        $this->restoreThrows($name, 'simulated redo failure');

        $this->assertSame('deactivated', $account->fresh()->status(), 'The deactivation made after the copy is still there.');
        $this->assertSame($schema, $this->schema(), 'The copy\'s trigger is gone with the copy.');
        $this->assertTrue($this->lastRestore()['rolled_back']);
    }

    public function test_a_dump_of_the_present_data_that_cannot_be_written_stops_before_the_database_is_touched(): void
    {
        $this->migrate();
        StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        $name = app(Backups::class)->create();
        $present = StaffAccount::factory()->admin()->create(['email' => 'present@example.com']);
        $schema = $this->schema();
        $this->failWhen('pg_dump', 'current.dump', 'pg_dump: error: could not write to output file: No space left on device');

        $this->restoreThrows($name, 'pg_dump failed: ');

        $this->assertDatabaseHas('staff_accounts', ['id' => $present->id]);
        $this->assertSame($schema, $this->schema());
        $this->assertArrayNotHasKey('rolled_back', $this->lastRestore());
        $this->assertFalse($this->lastRestore()['ok']);
        $this->assertFalse(app()->isDownForMaintenance());
    }

    public function test_a_roll_back_that_fails_keeps_the_present_data_encrypted_and_says_where(): void
    {
        $this->migrate();
        StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        $name = app(Backups::class)->create();
        StaffAccount::factory()->admin()->create(['email' => 'present@example.com']);
        $this->failingMigration();
        $this->failWhen('psql', 'current.sql', 'psql: error: connection to server failed');
        Log::spy();

        $this->restoreThrows($name, 'simulated migration failure');

        $kept = glob("{$this->folder}/safety-*.dump.enc");
        $this->assertCount(1, $kept);
        $this->assertSame(basename($kept[0]), app(Backups::class)->state()['safety_copy']);
        $this->assertFalse($this->lastRestore()['rolled_back']);
        $stored = (string) file_get_contents($kept[0]);
        $this->assertStringStartsWith('Salted__', $stored);
        $this->assertStringNotContainsString('present@example.com', $stored);
        // The same openssl enc format as the copies: with the app key it is a pg_dump of the present data.
        $derived = hash_pbkdf2('sha256', config('app.key'), substr($stored, 8, 8), 600000, 48, true);
        $dump = "{$this->folder}/opened.dump";
        file_put_contents($dump, openssl_decrypt(substr($stored, 16), 'aes-256-cbc', substr($derived, 0, 32), OPENSSL_RAW_DATA, substr($derived, 32, 16)));
        $list = Process::run(['pg_restore', '--list', $dump]);
        $this->assertTrue($list->successful(), $list->errorOutput());
        $this->assertStringContainsString('staff_accounts', $list->output());
        $this->assertSame([], glob("{$this->folder}/restore-*"), 'No plain dump is left in the work folder.');
        Log::shouldHaveReceived('critical')->once();
    }
}
