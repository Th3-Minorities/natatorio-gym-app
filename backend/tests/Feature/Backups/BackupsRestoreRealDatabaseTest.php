<?php

namespace Tests\Feature\Backups;

use App\Models\RosterRecord;
use App\Models\StaffAccount;
use App\Services\AuditLog;
use App\Services\Backups;
use App\Services\RosterWithdrawal;
use App\Services\StaffAccountChanges;
use Illuminate\Filesystem\Filesystem;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Group;
use RuntimeException;
use Tests\TestCase;
use Throwable;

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
        Artisan::call('up');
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
    private function failWhen(string $program, string $needle, string $message, string $first = ':'): void
    {
        File::ensureDirectoryExists($this->shims);
        $real = trim((string) shell_exec('command -v '.escapeshellarg($program)));
        file_put_contents("{$this->shims}/{$program}", "#!/bin/sh\ncase \"\$*\" in *{$needle}*) {$first}; echo '{$message}' >&2; exit 1;; esac\nexec {$real} \"\$@\"\n");
        chmod("{$this->shims}/{$program}", 0755);
        putenv("PATH={$this->shims}:{$this->path}");
    }

    /** Makes this real program do its work and then exit 1 when its arguments contain $needle: a psql whose connection drops after COMMIT. */
    private function failAfterWorking(string $program, string $needle, string $message): void
    {
        $real = trim((string) shell_exec('command -v '.escapeshellarg($program)));
        $this->failWhen($program, $needle, $message, "{$real} \"\$@\"");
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
        } catch (Throwable $e) {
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

    /** The present data is encrypted in the backup folder and named in state.json before the copy loads. */
    public function test_the_safety_copy_is_named_in_state_json_before_the_database_is_touched(): void
    {
        $this->migrate();
        StaffAccount::factory()->admin()->create(['email' => 'present@example.com']);
        $name = app(Backups::class)->create();
        // What state.json and the folder hold at the moment the copy starts to load.
        $this->failWhen('psql', 'database.sql', 'psql: error: simulated', "cp {$this->folder}/state.json {$this->folder}/seen.json; ls {$this->folder} > {$this->folder}/seen.txt");

        $this->restoreThrows($name, 'psql failed: ');

        $seen = json_decode((string) file_get_contents("{$this->folder}/seen.json"), true);
        $this->assertMatchesRegularExpression('/^safety-\d{4}-\d{2}-\d{2}-\d{6}\.dump\.enc$/', $seen['safety_copy']);
        $this->assertStringContainsString($seen['safety_copy'], (string) file_get_contents("{$this->folder}/seen.txt"), 'The file existed when the load started.');
        // The load failed in its transaction, so the safety copy was dropped again, and state.json no longer names it.
        $this->assertSame([], glob("{$this->folder}/safety-*"));
        $this->assertNull(app(Backups::class)->state()['safety_copy']);
    }

    public function test_a_safety_copy_that_cannot_be_encrypted_stops_the_restore_before_the_database_is_touched(): void
    {
        $this->migrate();
        StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        $name = app(Backups::class)->create();
        $present = StaffAccount::factory()->admin()->create(['email' => 'present@example.com']);
        $schema = $this->schema();
        // The file the safety copy is written to cannot be created: the way a full disk fails.
        $this->travelTo('2026-12-26 10:00:00');
        mkdir("{$this->folder}/safety-2026-12-26-100000.dump.enc.partial");

        $this->restoreThrows($name, 'Is a directory');

        $this->assertDatabaseHas('staff_accounts', ['id' => $present->id]);
        $this->assertSame($schema, $this->schema());
        $this->assertSame([], glob("{$this->folder}/safety-*.dump.enc"));
        $this->assertSame([], glob("{$this->folder}/restore-*/current.dump"), 'The plain dump goes with the work folder.');
        $this->assertArrayNotHasKey('safety_copy', app(Backups::class)->state());
        $this->assertArrayNotHasKey('rolled_back', $this->lastRestore());
        $this->assertFalse(app()->isDownForMaintenance());
    }

    public function test_a_load_back_that_fails_in_pg_restore_keeps_the_safety_copy_and_leaves_the_app_in_maintenance(): void
    {
        $this->migrate();
        StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        $name = app(Backups::class)->create();
        StaffAccount::factory()->admin()->create(['email' => 'present@example.com']);
        $this->failingMigration();
        $this->failWhen('pg_restore', 'current.sql', 'pg_restore: error: could not write to output file: No space left on device');

        $this->restoreThrows($name, 'simulated migration failure');

        $kept = glob("{$this->folder}/safety-*.dump.enc");
        $this->assertCount(1, $kept);
        $this->assertSame(basename($kept[0]), app(Backups::class)->state()['safety_copy']);
        $this->assertFalse($this->lastRestore()['rolled_back']);
        $this->assertTrue(app()->isDownForMaintenance(), 'The database is the copy\'s, so the app stays in maintenance for the operator.');
        $this->assertSame([], glob("{$this->folder}/restore-*"), 'No plain dump or SQL is left behind.');
    }

    public function test_the_app_stays_in_maintenance_after_a_failed_roll_back_and_returns_after_a_good_one(): void
    {
        $this->migrate();
        $name = app(Backups::class)->create();
        $this->failingMigration();
        $this->failWhen('psql', 'current.sql', 'psql: error: connection to server failed');
        $this->restoreThrows($name, 'simulated migration failure');
        $this->assertTrue(app()->isDownForMaintenance());
        Artisan::call('up');

        putenv("PATH={$this->path}");
        $this->restoreThrows($name, 'simulated migration failure');

        $this->assertFalse(app()->isDownForMaintenance(), 'A roll back that worked leaves the app as it was.');
    }

    public function test_old_photos_that_cannot_be_deleted_after_the_swap_do_not_undo_the_restore(): void
    {
        $this->migrate();
        $inTheCopy = StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        Storage::disk('local')->put('photos/in-the-copy.jpg', 'a photo');
        $name = app(Backups::class)->create();
        $present = StaffAccount::factory()->admin()->create(['email' => 'present@example.com']);
        Storage::disk('local')->put('photos/present.jpg', 'a photo');
        $files = new Filesystem;
        File::partialMock()->shouldReceive('deleteDirectory')->andReturnUsing(fn (string $directory, bool $preserve = false) => str_contains($directory, '.old-')
            ? throw new RuntimeException('simulated failure deleting the old photos')
            : $files->deleteDirectory($directory, $preserve));

        $this->assertTrue(app(Backups::class)->restore($name));

        $this->assertDatabaseMissing('staff_accounts', ['id' => $present->id]);
        Storage::disk('local')->assertExists('photos/in-the-copy.jpg');
        Storage::disk('local')->assertMissing('photos/present.jpg');
        $this->assertTrue($this->lastRestore()['ok']);
        $this->assertArrayNotHasKey('rolled_back', $this->lastRestore());
        $this->assertSame([], glob("{$this->folder}/safety-*"), 'The restore is done: nothing is left to go back to.');
        $this->assertFalse(app()->isDownForMaintenance());
    }

    public function test_photos_that_cannot_be_put_back_stay_in_the_old_folder_and_the_roll_back_is_not_reported_as_good(): void
    {
        $this->migrate();
        StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        Storage::disk('local')->put('photos/in-the-copy.jpg', 'a photo');
        $name = app(Backups::class)->create();
        $present = StaffAccount::factory()->admin()->create(['email' => 'present@example.com']);
        Storage::disk('local')->put('photos/present.jpg', 'a photo');
        // The copy's photos cannot be moved in, and neither can the old ones be moved back.
        app()->bind(Backups::class, fn () => new class extends Backups
        {
            protected function move(string $from, string $to): void
            {
                if (str_contains($from, '.restore-') || str_contains($from, '.old-')) {
                    throw new RuntimeException('simulated failure moving photos');
                }
                parent::move($from, $to);
            }
        });

        $this->restoreThrows($name, 'The photos could not be put back');

        $this->assertDatabaseHas('staff_accounts', ['id' => $present->id]);
        $this->assertCount(1, glob(Storage::disk('local')->path('').'.old-*/present.jpg'), 'The present photos are still in the old folder.');
        $this->assertFalse($this->lastRestore()['rolled_back']);
        $this->assertCount(1, glob("{$this->folder}/safety-*.dump.enc"));
        $this->assertTrue(app()->isDownForMaintenance());
    }

    public function test_after_a_roll_back_the_result_lists_no_redone_changes_and_no_job_lock_is_left(): void
    {
        $this->migrate();
        $account = StaffAccount::factory()->create(['email' => 'to-deactivate@example.com']);
        $name = app(Backups::class)->create();
        sleep(1);
        app(StaffAccountChanges::class)->deactivate(StaffAccount::factory()->admin()->create(), $account);
        // A job lock that the safety copy holds: it would block that job for hours.
        DB::table('cache_locks')->insert(['key' => 'a-job', 'owner' => 'x', 'expiration' => time() + 86400]);
        $this->failingMigration();

        $this->restoreThrows($name, 'simulated migration failure');

        $this->assertSame('deactivated', $account->fresh()->status());
        $this->assertSame([], $this->lastRestore()['staff_deactivated'], 'The redo went back with the database: it changed nothing.');
        $this->assertSame(0, DB::table('cache_locks')->count());
    }

    public function test_a_psql_that_fails_after_its_commit_went_in_puts_the_present_data_back(): void
    {
        $this->migrate();
        StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        $name = app(Backups::class)->create();
        $present = StaffAccount::factory()->admin()->create(['email' => 'present@example.com']);
        $this->failAfterWorking('psql', 'database.sql', 'psql: error: server closed the connection unexpectedly');

        $this->restoreFails($name, 'psql');

        $this->assertDatabaseHas('staff_accounts', ['id' => $present->id]);
        $this->assertTrue($this->lastRestore()['rolled_back']);
        $this->assertSame([], glob("{$this->folder}/safety-*"), 'The roll back worked: nothing is left to go back to.');
        $this->assertFalse(app()->isDownForMaintenance());
    }

    public function test_a_failed_load_whose_schema_cannot_be_read_afterwards_keeps_the_safety_copy_and_the_app_in_maintenance(): void
    {
        $this->migrate();
        StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        $name = app(Backups::class)->create();
        $present = StaffAccount::factory()->admin()->create(['email' => 'present@example.com']);
        $this->failAfterWorking('psql', 'database.sql', 'psql: error: server closed the connection unexpectedly');
        // The first read (before the load) works; the one after the failure does not.
        app()->bind(Backups::class, fn () => new class extends Backups
        {
            private int $reads = 0;

            protected function schemaOid(): ?int
            {
                return ++$this->reads === 1 ? parent::schemaOid() : null;
            }
        });
        Log::spy();

        $this->restoreFails($name, 'psql');

        $this->assertDatabaseMissing('staff_accounts', ['id' => $present->id]);
        $kept = glob("{$this->folder}/safety-*.dump.enc");
        $this->assertCount(1, $kept);
        $this->assertSame(basename($kept[0]), app(Backups::class)->state()['safety_copy']);
        $this->assertFalse($this->lastRestore()['rolled_back']);
        $this->assertTrue(app()->isDownForMaintenance());
        Log::shouldHaveReceived('critical')->once();
    }

    public function test_photos_that_cannot_be_put_back_are_logged_with_the_safety_copy_name_and_no_personal_data(): void
    {
        $this->migrate();
        StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        Storage::disk('local')->put('photos/in-the-copy.jpg', 'a photo');
        $name = app(Backups::class)->create();
        StaffAccount::factory()->admin()->create(['email' => 'present@example.com']);
        Storage::disk('local')->put('photos/present.jpg', 'a photo');
        app()->bind(Backups::class, fn () => new class extends Backups
        {
            protected function move(string $from, string $to): void
            {
                if (str_contains($from, '.restore-') || str_contains($from, '.old-')) {
                    throw new RuntimeException('simulated failure moving photos');
                }
                parent::move($from, $to);
            }
        });
        Log::spy();

        $this->restoreThrows($name, 'The photos could not be put back');

        $safety = app(Backups::class)->state()['safety_copy'];
        $this->assertStringStartsWith('safety-', $safety);
        Log::shouldHaveReceived('critical')->once()->withArgs(fn (string $message) => str_contains($message, $safety)
            && ! str_contains($message, 'present@example.com') && ! str_contains($message, 'present.jpg'));
    }

    /** A restore whose roll back failed in the database and in the photos: the safety copy and .old-<stamp> are left, the app is down. */
    private function failedRestoreAndRollBack(): array
    {
        $this->migrate();
        StaffAccount::factory()->admin()->create(['email' => 'in-the-copy@example.com']);
        Storage::disk('local')->put('photos/in-the-copy.jpg', 'a photo');
        $name = app(Backups::class)->create();
        $present = StaffAccount::factory()->admin()->create(['email' => 'present@example.com']);
        Storage::disk('local')->put('photos/present.jpg', 'a photo');
        DB::table('cache_locks')->insert(['key' => 'a-job', 'owner' => 'x', 'expiration' => time() + 86400]);
        $this->failWhen('psql', 'current.sql', 'psql: error: connection to server failed');
        app()->bind(Backups::class, fn () => new class extends Backups
        {
            protected function move(string $from, string $to): void
            {
                if (str_contains($from, '.restore-') || str_contains($from, '.old-')) {
                    throw new RuntimeException('simulated failure moving photos');
                }
                parent::move($from, $to);
            }
        });
        $this->restoreThrows($name, 'The photos could not be put back');
        app()->bind(Backups::class, fn () => new Backups);
        $this->assertTrue(app()->isDownForMaintenance());
        $this->assertCount(1, glob(Storage::disk('local')->path('').'.old-*/present.jpg'));

        return [$present, basename(glob("{$this->folder}/safety-*.dump.enc")[0])];
    }

    public function test_the_recover_command_puts_the_database_and_the_photos_back_and_opens_the_app(): void
    {
        [$present, $safety] = $this->failedRestoreAndRollBack();
        putenv("PATH={$this->path}");

        $this->artisan('backups:recover', ['--force' => true])->expectsOutputToContain('The present data is back')->assertExitCode(0);

        $this->assertDatabaseHas('staff_accounts', ['id' => $present->id]);
        $this->assertSame(0, DB::table('cache_locks')->count());
        Storage::disk('local')->assertExists('photos/present.jpg');
        $this->assertSame([], glob(Storage::disk('local')->path('').'.old-*'));
        $this->assertFileDoesNotExist("{$this->folder}/{$safety}");
        $this->assertNull(app(Backups::class)->state()['safety_copy']);
        $this->assertTrue($this->lastRestore()['rolled_back']);
        $this->assertFalse(app()->isDownForMaintenance());
        $this->assertSame([], glob("{$this->folder}/recover-*"));
    }

    public function test_a_recovery_that_fails_keeps_the_safety_copy_and_the_maintenance_mode_and_works_when_run_again(): void
    {
        [$present, $safety] = $this->failedRestoreAndRollBack();

        // The shim is still on the path: the load of the safety copy fails again.
        $this->artisan('backups:recover', ['--force' => true])->expectsOutputToContain('psql failed')->assertExitCode(1);

        $this->assertFileExists("{$this->folder}/{$safety}");
        $this->assertSame($safety, app(Backups::class)->state()['safety_copy']);
        $this->assertTrue(app()->isDownForMaintenance());
        $this->assertCount(1, glob(Storage::disk('local')->path('').'.old-*/present.jpg'));
        $this->assertFalse($this->lastRestore()['rolled_back']);

        putenv("PATH={$this->path}");
        $this->artisan('backups:recover', ['--force' => true])->assertExitCode(0);

        $this->assertDatabaseHas('staff_accounts', ['id' => $present->id]);
        Storage::disk('local')->assertExists('photos/present.jpg');
        $this->assertFileDoesNotExist("{$this->folder}/{$safety}");
        $this->assertFalse(app()->isDownForMaintenance());
    }

    public function test_the_recover_command_asks_first_and_changes_nothing_when_the_answer_is_no(): void
    {
        [$present, $safety] = $this->failedRestoreAndRollBack();
        putenv("PATH={$this->path}");

        $this->artisan('backups:recover')->expectsConfirmation("Load {$safety} (made ".app(Backups::class)->waitingSafetyCopy()['at']->toDateTimeString().') over the database and open the app?', 'no')->assertExitCode(1);

        $this->assertFileExists("{$this->folder}/{$safety}");
        $this->assertTrue(app()->isDownForMaintenance());
        $this->assertCount(1, glob(Storage::disk('local')->path('').'.old-*/present.jpg'));
    }

    public function test_the_recover_command_refuses_when_no_safety_copy_is_named_or_its_file_is_gone(): void
    {
        $this->migrate();
        $account = StaffAccount::factory()->admin()->create(['email' => 'present@example.com']);
        File::ensureDirectoryExists($this->folder);

        $this->artisan('backups:recover', ['--force' => true])->expectsOutputToContain('No safety copy is waiting')->assertExitCode(1);

        File::put("{$this->folder}/state.json", json_encode(['safety_copy' => 'safety-2026-12-01-020000.dump.enc']));
        $this->artisan('backups:recover', ['--force' => true])->expectsOutputToContain('No safety copy is waiting')->assertExitCode(1);
        $this->assertDatabaseHas('staff_accounts', ['id' => $account->id]);
    }

    public function test_the_recover_command_refuses_while_a_backup_or_restore_runs_and_says_when_a_dead_mark_stops_counting(): void
    {
        $this->migrate();
        File::ensureDirectoryExists($this->folder);
        File::put("{$this->folder}/safety-2026-12-01-020000.dump.enc", 'x');
        File::put("{$this->folder}/state.json", json_encode(['safety_copy' => 'safety-2026-12-01-020000.dump.enc']));
        app(Backups::class)->start('restore', 'backup-2026-12-01-020000.tar');

        $this->artisan('backups:recover', ['--force' => true])->expectsOutputToContain('counts as dead after 6 hours')->assertExitCode(1);

        $this->assertFileExists("{$this->folder}/safety-2026-12-01-020000.dump.enc");
    }

    public function test_the_recover_command_refuses_when_the_app_is_open_and_the_newer_data_survives(): void
    {
        [$present, $safety] = $this->failedRestoreAndRollBack();
        putenv("PATH={$this->path}");
        Artisan::call('up');
        $newer = StaffAccount::factory()->admin()->create(['email' => 'newer@example.com']);

        $this->artisan('backups:recover', ['--force' => true])->expectsOutputToContain('not in maintenance')->assertExitCode(1);

        $this->assertDatabaseHas('staff_accounts', ['id' => $newer->id]);
        $this->assertFileExists("{$this->folder}/{$safety}");
    }

    public function test_the_recover_command_works_when_the_photos_folder_and_the_old_folder_both_exist(): void
    {
        [$present, $safety] = $this->failedRestoreAndRollBack();
        putenv("PATH={$this->path}");
        // A restore killed after its photo swap: the copy's photos are in place and the present ones are in .old-<stamp>.
        Storage::disk('local')->put('photos/copys-photo.jpg', 'a photo');

        $this->artisan('backups:recover', ['--force' => true])->assertExitCode(0);

        Storage::disk('local')->assertExists('photos/present.jpg');
        Storage::disk('local')->assertMissing('photos/copys-photo.jpg');
        $this->assertCount(1, glob(Storage::disk('local')->path('').'.restore-*/copys-photo.jpg'), 'The copy\'s photos are set aside for the daily cleanup.');
        $this->assertSame([], glob(Storage::disk('local')->path('').'.old-*'));
        $this->assertFalse(app()->isDownForMaintenance());
    }

    public function test_the_recover_command_holds_the_running_mark_while_it_loads_and_lets_go_after(): void
    {
        $this->failedRestoreAndRollBack();
        $real = trim((string) shell_exec('PATH='.escapeshellarg($this->path).' command -v psql'));
        // Replaces the failing shim: loads for real and notes whether the mark was there.
        file_put_contents("{$this->shims}/psql", "#!/bin/sh\ncase \"\$*\" in *current.sql*) test -f '{$this->folder}/running' && touch '{$this->folder}/saw-running';; esac\nexec {$real} \"\$@\"\n");

        $this->artisan('backups:recover', ['--force' => true])->assertExitCode(0);

        $this->assertFileExists("{$this->folder}/saw-running");
        $this->assertFileDoesNotExist("{$this->folder}/running");
    }

    public function test_the_schema_oid_is_unreadable_when_the_load_still_holds_its_locks(): void
    {
        $this->migrate();
        $holder = DB::connectUsing('lock-holder', config("database.connections.{$this->connection}"), true);
        $holder->beginTransaction();
        $holder->statement('LOCK TABLE migrations IN ACCESS EXCLUSIVE MODE');
        $backups = new class extends Backups
        {
            protected function oidLockTimeout(): string
            {
                return '300ms';
            }

            public function oid(): ?int
            {
                return $this->schemaOid();
            }
        };

        $started = microtime(true);
        $locked = $backups->oid();
        $holder->rollBack();
        DB::purge('lock-holder');

        $this->assertNull($locked);
        $this->assertLessThan(5, microtime(true) - $started);
        $this->assertIsInt($backups->oid(), 'Readable once the lock is released.');
    }
}
