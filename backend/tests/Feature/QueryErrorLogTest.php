<?php

namespace Tests\Feature;

use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Monolog\Handler\StreamHandler;
use Tests\TestCase;

/** An unexpected query error must not write the person's email or password hash to the container log. */
class QueryErrorLogTest extends TestCase
{
    use RefreshDatabase;

    private const EMAIL = 'leaky.person@example.edu';

    private const HASH = '$2y$12$LeakyHashLeakyHashLeakyHashLeakyHashLeakyHashLeakyHash';

    /** @return array{0: QueryException, 1: string} the error and everything the stderr channel would print for it */
    private function logged(callable $failingQuery): array
    {
        $stream = fopen('php://memory', 'w+');
        config(['logging.default' => 'capture', 'logging.channels.capture' => [
            'driver' => 'monolog', 'handler' => StreamHandler::class, 'handler_with' => ['stream' => $stream],
        ]]);
        try {
            $failingQuery();
            $this->fail('The query should have failed.');
        } catch (QueryException $error) {
            report($error);
        }
        rewind($stream);

        return [$error, stream_get_contents($stream)];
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
}
