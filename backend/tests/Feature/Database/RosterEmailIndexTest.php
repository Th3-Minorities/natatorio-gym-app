<?php

namespace Tests\Feature\Database;

use App\Models\RosterRecord;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Tests\Concerns\AssertsDatabaseRules;
use Tests\TestCase;

/** One roster record per institutional email, whatever its case (2026_12_10_000001). */
class RosterEmailIndexTest extends TestCase
{
    use AssertsDatabaseRules, RefreshDatabase;

    private const INDEX = 'roster_records_institutional_email_unique';

    private function migration(): object
    {
        return require base_path('database/migrations/2026_12_10_000001_add_roster_email_unique_index.php');
    }

    private function indexExists(): bool
    {
        return DB::table('pg_indexes')->where('tablename', 'roster_records')->where('indexname', self::INDEX)->exists();
    }

    public function test_the_index_exists_and_refuses_an_email_that_differs_only_by_case(): void
    {
        $this->assertTrue($this->indexExists());
        RosterRecord::factory()->create(['institutional_email' => 'ana.rivera@upr.edu']);

        $this->assertRejected('23505', fn () => RosterRecord::factory()->create(['institutional_email' => 'Ana.Rivera@UPR.edu']));
        $this->assertSame(1, RosterRecord::query()->count());
    }

    public function test_a_withdrawn_record_keeps_its_email(): void
    {
        RosterRecord::factory()->removed()->create(['institutional_email' => 'ana.rivera@upr.edu']);

        $this->assertRejected('23505', fn () => RosterRecord::factory()->create(['institutional_email' => 'ana.rivera@upr.edu']));
    }

    public function test_the_migration_stops_with_the_count_and_deletes_nothing_when_emails_are_repeated(): void
    {
        $this->migration()->down();
        RosterRecord::factory()->create(['institutional_email' => 'ana.rivera@upr.edu']);
        RosterRecord::factory()->create(['institutional_email' => 'ANA.RIVERA@upr.edu']);
        RosterRecord::factory()->create(['institutional_email' => 'teo.velez@upr.edu']);
        RosterRecord::factory()->create(['institutional_email' => 'Teo.Velez@upr.edu']);

        try {
            $this->migration()->up();
            $this->fail('The migration ran over repeated emails.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('2 email(s)', $e->getMessage());
        }

        $this->assertFalse($this->indexExists());
        $this->assertSame(4, RosterRecord::query()->count());
    }

    public function test_the_migration_adds_and_drops_the_index(): void
    {
        $migration = $this->migration();

        $migration->down();
        $this->assertFalse($this->indexExists());

        $migration->up();
        $this->assertTrue($this->indexExists());
    }
}
