<?php

namespace Tests\Feature;

use App\Models\StaffAccount;
use App\Models\User;
use App\Services\Backups;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Process;
use Monolog\Handler\StreamHandler;
use PDOException;
use ReflectionMethod;
use RuntimeException;
use Tests\TestCase;
use Throwable;

/** An unexpected query error must not write the person's email or password hash to the container log. */
class QueryErrorLogTest extends TestCase
{
    use RefreshDatabase;

    private const EMAIL = 'leaky.person@example.edu';

    private const HASH = '$2y$12$LeakyHashLeakyHashLeakyHashLeakyHashLeakyHashLeakyHash';

    /** Everything the stderr channel would print for this reported exception. */
    private function loggedReport(callable $report): string
    {
        $stream = fopen('php://memory', 'w+');
        // A channel is built once, so a second capture in the same test needs a new one.
        Log::forgetChannel('capture');
        config(['logging.default' => 'capture', 'logging.channels.capture' => [
            'driver' => 'monolog', 'handler' => StreamHandler::class, 'handler_with' => ['stream' => $stream],
        ]]);
        report($report());
        rewind($stream);

        return stream_get_contents($stream);
    }

    /** @return array{0: QueryException, 1: string} the error and everything the stderr channel would print for it */
    private function logged(callable $failingQuery): array
    {
        $error = null;
        $output = $this->loggedReport(function () use ($failingQuery, &$error) {
            try {
                $failingQuery();
            } catch (QueryException $error) {
                return $error;
            }
            $this->fail('The query should have failed.');
        });

        return [$error, $output];
    }

    public function test_a_unique_violation_logs_neither_the_email_nor_the_hash_and_keeps_its_code(): void
    {
        $row = ['email' => self::EMAIL, 'password' => self::HASH, 'created_at' => now(), 'updated_at' => now()];
        DB::table('users')->insert($row);

        [$error, $output] = $this->logged(fn () => DB::table('users')->insert($row));

        $this->assertStringContainsString('Database error', $output, 'The error is still logged.');
        $this->assertStringContainsString('values (?, ?, ?, ?)', $output, 'With its SQL and placeholders.');
        $this->assertStringContainsString('"sqlstate":"23505"', $output);
        $this->assertStringNotContainsString(self::EMAIL, $output);
        $this->assertStringNotContainsString(self::HASH, $output);
        $this->assertSame('23505', $error->getCode());
    }

    public function test_a_check_violation_logs_neither_the_email_nor_the_hash(): void
    {
        [, $output] = $this->logged(fn () => DB::table('users')->insert(['email' => self::EMAIL, 'password' => self::HASH, 'locale' => 'xx']));

        $this->assertStringContainsString('Database error', $output);
        $this->assertStringNotContainsString(self::EMAIL, $output);
        $this->assertStringNotContainsString(self::HASH, $output);
    }

    public function test_a_unique_violation_names_the_constraint_but_not_the_value(): void
    {
        $row = ['email' => self::EMAIL, 'password' => self::HASH, 'created_at' => now(), 'updated_at' => now()];
        DB::table('users')->insert($row);

        [, $output] = $this->logged(fn () => DB::table('users')->insert($row));

        $this->assertStringContainsString('duplicate key value violates unique constraint', $output);
        $this->assertStringContainsString('users_email', $output, 'The constraint is named.');
        $this->assertStringNotContainsString('Key (', $output, 'The DETAIL line is not there.');
    }

    public function test_a_data_exception_logs_its_code_but_not_the_value_its_message_quotes(): void
    {
        [$error, $output] = $this->logged(fn () => DB::select('select ?::integer', [self::EMAIL]));

        $this->assertStringContainsString('22P02', $error->getPrevious()->getMessage());
        $this->assertStringContainsString('"sqlstate":"22P02"', $output);
        $this->assertStringContainsString('Database error', $output);
        $this->assertStringNotContainsString(self::EMAIL, $output);
        $this->assertStringNotContainsString('invalid input syntax', $output, 'Class 22 gives no driver message.');
    }

    public function test_a_query_error_inside_another_exception_is_logged_without_its_values(): void
    {
        $row = ['email' => self::EMAIL, 'password' => self::HASH, 'created_at' => now(), 'updated_at' => now()];
        DB::table('users')->insert($row);
        try {
            DB::table('users')->insert($row);
        } catch (QueryException $query) {
        }

        $output = $this->loggedReport(fn () => new RuntimeException("Could not save {$row['email']}", 0, $query));

        $this->assertStringContainsString('Database error', $output);
        $this->assertStringContainsString('"sqlstate":"23505"', $output);
        $this->assertStringContainsString('RuntimeException', $output, 'The outer exception is named.');
        $this->assertStringNotContainsString(self::EMAIL, $output, 'Nor the outer message, which may repeat it.');
        $this->assertStringNotContainsString(self::HASH, $output);
    }

    public function test_a_bare_pdo_exception_keeps_why_the_connection_failed(): void
    {
        $message = 'SQLSTATE[08006] [7] connection to server at "db" (10.0.0.2), port 5432 failed: FATAL:  password authentication failed for user "natatorio"';

        $output = $this->loggedReport(fn () => new PDOException($message, 7));

        $this->assertStringContainsString('Database error', $output);
        $this->assertStringContainsString('password authentication failed for user', $output, 'A refused connection is told from a wrong password.');
    }

    public function test_an_exception_with_no_pdo_exception_is_logged_as_before(): void
    {
        $output = $this->loggedReport(fn () => new RuntimeException('Something else broke'));

        $this->assertStringContainsString('Something else broke', $output);
        $this->assertStringNotContainsString('Database error', $output);
    }

    public function test_the_log_has_who_was_signed_in_and_survives_a_guard_that_fails(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user);
        $output = $this->loggedReport(fn () => new PDOException('SQLSTATE[08006] [7] connection to server failed', 7));
        $this->assertStringContainsString("\"userId\":{$user->id}", $output);

        $staff = StaffAccount::factory()->create();
        $this->actingAs($staff, 'staff');
        $this->assertStringContainsString("\"staffId\":{$staff->id}", $this->loggedReport(fn () => new PDOException('SQLSTATE[08006] [7] connection to server failed', 7)));
        auth()->shouldUse('web');
        auth()->extend('broken', fn () => throw new RuntimeException('no database'));
        config(['auth.guards.web.driver' => 'broken']);
        auth()->forgetGuards();

        $output = $this->loggedReport(fn () => new PDOException('SQLSTATE[08006] [7] connection to server failed', 7));

        $this->assertStringContainsString('Database error', $output, 'A failing guard does not stop the logging.');
    }

    public function test_a_failed_backup_command_does_not_repeat_the_row_in_its_message(): void
    {
        Process::fake(fn (PendingProcess $process) => Process::result(exitCode: 3, errorOutput: 'psql:database.sql:41: ERROR:  duplicate key value violates unique constraint "users_email_unique"'
            .PHP_EOL.'DETAIL:  Key (email)=('.self::EMAIL.') already exists.'.PHP_EOL.'CONTEXT:  COPY users, line 2: "1'."\t".self::EMAIL."\t".self::HASH.'"'));
        $run = new ReflectionMethod(Backups::class, 'run');

        try {
            $run->invoke(app(Backups::class), ['psql']);
            $this->fail('The command should have failed.');
        } catch (Throwable $e) {
            $this->assertInstanceOf(RuntimeException::class, $e);
        }

        $this->assertStringContainsString('users_email_unique', $e->getMessage(), 'The ERROR line stays.');
        $this->assertStringContainsString('DETAIL:', $e->getMessage());
        $this->assertStringNotContainsString(self::EMAIL, $e->getMessage());
        $this->assertStringNotContainsString(self::HASH, $e->getMessage());
    }
}
