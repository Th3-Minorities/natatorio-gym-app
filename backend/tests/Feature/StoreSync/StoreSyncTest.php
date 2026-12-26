<?php

namespace Tests\Feature\StoreSync;

use App\Console\Commands\DeleteExpiredData;
use App\Exceptions\StoreSyncFailed;
use App\Models\AcademicTerm;
use App\Models\AuditLogEntry;
use App\Models\Authorization;
use App\Models\Import;
use App\Models\ImportedMembership;
use App\Models\StoreConnection;
use App\Services\StoreSync;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Tests\Concerns\FakesTheStore;
use Tests\TestCase;

class StoreSyncTest extends TestCase
{
    use FakesTheStore, RefreshDatabase;

    private AcademicTerm $term;

    protected function setUp(): void
    {
        parent::setUp();
        Cache::flush();
        Http::preventStrayRequests();
        $this->term = AcademicTerm::factory()->create(['starts_on' => today()->subMonth(), 'ends_on' => today()->addMonth()]);
        $this->connectTheStore();
    }

    private function sync(string $kind = 'scheduled'): Import
    {
        return app(StoreSync::class)->run($kind);
    }

    public function test_it_pages_through_the_orders_with_basic_auth_over_https_and_keeps_only_the_needed_fields(): void
    {
        $this->storeAnswers(array_map(fn ($id) => $this->order($id), range(1, 100)), [$this->order(101)]);

        $import = $this->sync();

        $this->assertSame([101, 0, 0, 0], [$import->created_count, $import->updated_count, $import->revoked_count, $import->skipped_count]);
        $this->assertSame(101, ImportedMembership::query()->count());
        Http::assertSentCount(2);
        Http::assertSent(fn (Request $request) => str_starts_with($request->url(), 'https://store.test/wp-json/wc/v3/orders?')
            && (string) $request['page'] === '2' && (string) $request['per_page'] === '100'
            && $request->hasHeader('Authorization', 'Basic '.base64_encode(self::KEY.':'.self::SECRET))
            && ! str_contains($request->url(), 'consumer_'));
        $membership = ImportedMembership::query()->where('order_reference', '7')->sole();
        $this->assertSame(['AB7', 'Ana Prueba7', 'ana7@example.com', 'student', 'completed', $this->term->id],
            [$membership->authorization_number, $membership->name, $membership->email, $membership->member_group,
                $membership->order_status, $membership->academic_term_id]);
        $stored = json_encode(DB::table('imported_memberships')->get());
        foreach (['Calle Falsa', 'Mayag', '787-555', '192.0.2.10', '802000001'] as $neverKept) {
            $this->assertStringNotContainsString($neverKept, $stored);
        }
    }

    public function test_the_scheduled_and_the_manual_sync_ask_only_for_orders_inside_the_retention_period(): void
    {
        $this->freezeTime();
        $this->storeAnswers([$this->order(1)]);
        $this->storeAnswers([$this->order(1)]);

        $this->sync();
        $this->sync('sync_now');

        $after = now()->subYears(DeleteExpiredData::RETENTION_YEARS)->utc()->format('Y-m-d\TH:i:s');
        Http::assertSentCount(2);
        Http::recorded()->each(function (array $exchange) use ($after) {
            $this->assertSame([$after, 'true', false], [$exchange[0]['after'], $exchange[0]['dates_are_gmt'], isset($exchange[0]['modified_after'])]);
        });
    }

    public function test_a_lookup_reads_the_newest_orders_and_a_scheduled_sync_reads_from_the_oldest(): void
    {
        $this->storeAnswers([$this->order(1)]);
        $this->storeAnswers([$this->order(1)]);

        app(StoreSync::class)->run('lookup');
        $this->sync();

        $directions = Http::recorded()->map(fn (array $exchange) => $exchange[0]['order'])->all();
        $this->assertSame(['desc', 'asc'], $directions);
    }

    public function test_a_lookup_applies_its_page_oldest_first_so_the_older_order_keeps_a_repeated_number(): void
    {
        $this->storeAnswers([$this->withNumber(2, 'AB12C3'), $this->withNumber(1, 'AB12C3')]);

        $import = app(StoreSync::class)->run('lookup');

        $this->assertSame('1', ImportedMembership::query()->where('authorization_number', 'AB12C3')->value('order_reference'));
        $this->assertSame(['skipped' => [['order_reference' => '2', 'reason' => 'repeated_authorization_number']]], $import->result);
    }

    public function test_reading_an_order_again_updates_or_confirms_the_same_record(): void
    {
        $this->storeAnswers([$this->order(1), $this->order(2)]);
        $this->sync();
        $this->storeAnswers([$this->order(1), $this->order(2, ['billing' => ['first_name' => 'Eva', 'last_name' => 'Nueva', 'email' => 'eva@example.com']])]);

        $import = $this->sync();

        $this->assertSame([0, 1, 0, 0], [$import->created_count, $import->updated_count, $import->revoked_count, $import->skipped_count]);
        $this->assertSame(2, ImportedMembership::query()->count());
        $this->assertSame('Eva Nueva', ImportedMembership::query()->where('order_reference', '2')->value('name'));
        $this->assertSame(2, Import::query()->count());
        $runs = AuditLogEntry::query()->where('action', 'store_sync.run')->orderBy('id')->get();
        $this->assertCount(2, $runs);
        $this->assertNull($runs->last()->staff_account_id);
        $this->assertEquals(['kind' => 'scheduled', 'created_count' => 0, 'updated_count' => 1, 'revoked_count' => 0, 'skipped_count' => 0], $runs->last()->after_values);
    }

    public function test_a_second_order_with_the_same_number_in_any_letter_case_is_skipped_and_listed_without_names(): void
    {
        $this->storeAnswers([$this->withNumber(1, 'ab12c3'), $this->withNumber(2, 'AB12C3')]);

        $import = $this->sync();

        $this->assertSame(1, $import->created_count);
        $this->assertSame(['skipped' => [['order_reference' => '2', 'reason' => 'repeated_authorization_number']]], $import->result);
        $this->assertSame('1', ImportedMembership::query()->where('authorization_number', 'AB12C3')->value('order_reference'));
        $this->assertStringNotContainsString('example.com', json_encode(DB::table('imports')->get()));
        $this->assertStringNotContainsString('Prueba', json_encode(AuditLogEntry::query()->get()));
    }

    public function test_an_order_paid_outside_every_term_is_skipped_and_each_order_goes_to_the_term_of_its_payment(): void
    {
        $next = AcademicTerm::factory()->create(['starts_on' => today()->addMonths(2), 'ends_on' => today()->addMonths(6)]);
        $this->storeAnswers([
            $this->order(1, ['date_paid_gmt' => today()->addYears(2)->format('Y-m-d\T12:00:00')]),
            $this->order(2, ['date_paid_gmt' => today()->addMonths(3)->format('Y-m-d\T12:00:00')]),
            $this->order(3, ['line_items' => [['name' => 'Membresía', 'meta_data' => [['key' => 'membresia', 'value' => 'Empleado']]]]]),
            $this->order(4, ['line_items' => [['name' => 'Toalla']]]),
            $this->order(5, ['meta_data' => []]),
        ]);

        $import = $this->sync();

        $this->assertSame([
            ['order_reference' => '1', 'reason' => 'outside_terms'],
            ['order_reference' => '4', 'reason' => 'unknown_membership_type'],
            ['order_reference' => '5', 'reason' => 'missing_authorization_number'],
        ], $import->result['skipped']);
        $this->assertSame(3, $import->skipped_count);
        $this->assertSame($next->id, ImportedMembership::query()->where('order_reference', '2')->value('academic_term_id'));
        $this->assertSame('employee', ImportedMembership::query()->where('order_reference', '3')->value('member_group'));
    }

    public function test_the_member_group_comes_from_the_membresia_attribute_and_a_name_that_names_both_groups_is_unknown(): void
    {
        $item = fn (string $name, ?string $membresia = null) => ['line_items' => [[
            'name' => $name, 'meta_data' => $membresia === null ? [] : [['key' => 'membresia', 'value' => $membresia]],
        ]]];
        $this->storeAnswers([
            $this->order(1, $item('Membresía para estudiantes y empleados')),
            $this->order(2, $item('Membresía para estudiantes y empleados', 'Estudiante')),
            $this->order(3, $item('Membresía Empleado')),
            $this->order(4, $item('Membresía', ' EMPLEADO ')),
            $this->order(5, $item('Membresía', 'Student')),
            $this->order(6, $item('Membresía', 'Estudiante o empleado')),
            $this->order(7, $item('Membresía Estudiante', 'Visitante')),
            $this->order(8, ['line_items' => [$item('Membresía', 'Estudiante')['line_items'][0], $item('Membresía', 'Empleado')['line_items'][0]]]),
        ]);

        $import = $this->sync();

        $groups = ImportedMembership::query()->orderBy('id')->pluck('member_group', 'order_reference')->all();
        $this->assertSame(['2' => 'student', '3' => 'employee', '4' => 'employee', '5' => 'student'], $groups);
        $this->assertSame([
            ['order_reference' => '1', 'reason' => 'unknown_membership_type'],
            ['order_reference' => '6', 'reason' => 'unknown_membership_type'],
            ['order_reference' => '7', 'reason' => 'unknown_membership_type'],
            ['order_reference' => '8', 'reason' => 'unknown_membership_type'],
        ], $import->result['skipped']);
    }

    public function test_a_new_order_that_is_not_completed_is_not_kept(): void
    {
        $this->storeAnswers([$this->order(1, ['status' => 'pending']), $this->order(2, ['status' => 'processing'])]);

        $import = $this->sync();

        $this->assertSame([0, 0], [$import->created_count, $import->skipped_count]);
        $this->assertSame(0, ImportedMembership::query()->count());
    }

    public function test_a_cancelled_or_refunded_order_revokes_its_authorization_and_logs_each_revoke(): void
    {
        $this->storeAnswers([$this->order(1), $this->order(2), $this->order(3)]);
        $this->sync();
        $claims = ImportedMembership::query()->orderBy('id')->get()->take(2)
            ->map(fn ($membership) => Authorization::factory()->paid($membership)->create(['academic_term_id' => $this->term->id]));
        $this->storeAnswers([$this->order(1, ['status' => 'cancelled']), $this->order(2, ['status' => 'refunded']), $this->order(3, ['status' => 'cancelled'])]);

        $import = $this->sync();

        $this->assertSame([3, 2], [$import->updated_count, $import->revoked_count]);
        $this->assertSame([['revoked', 'order cancelled'], ['revoked', 'order refunded']],
            $claims->map(fn ($claim) => [$claim->fresh()->status, $claim->fresh()->reason])->all());
        $this->assertSame(2, AuditLogEntry::query()->where('action', 'store_sync.revoke')->whereNull('staff_account_id')->count());
        $this->assertSame(1, $claims[0]->user()->count(), 'The account stays.');

        // Reading the same cancelled order again revokes nothing more.
        $this->storeAnswers([$this->order(1, ['status' => 'cancelled'])]);
        $this->assertSame(0, $this->sync()->revoked_count);
    }

    public function test_an_authorization_an_administrator_set_active_again_stays_active_when_the_cancelled_order_is_read_again(): void
    {
        $this->storeAnswers([$this->order(1)]);
        $this->sync();
        $claim = Authorization::factory()->paid(ImportedMembership::query()->sole())->create(['academic_term_id' => $this->term->id]);
        $this->storeAnswers([$this->order(1, ['status' => 'cancelled'])]);
        $this->assertSame(1, $this->sync()->revoked_count);
        $this->assertSame('revoked', $claim->fresh()->status);

        $claim->fresh()->forceFill(['status' => 'active', 'reason' => null])->save();
        $this->storeAnswers([$this->order(1, ['status' => 'cancelled'])]);
        $import = $this->sync();

        $this->assertSame('active', $claim->fresh()->status);
        $this->assertSame(0, $import->revoked_count);
    }

    public function test_an_order_cancelled_after_its_term_ended_keeps_its_authorization_as_it_was(): void
    {
        $ended = AcademicTerm::factory()->create(['starts_on' => today()->subYear(), 'ends_on' => today()->subMonths(2)]);
        $this->storeAnswers([$this->order(1), $this->order(2)]);
        $this->sync();
        $claims = ImportedMembership::query()->orderBy('id')->get()
            ->map(fn ($membership, $index) => Authorization::factory()->paid($membership)->create(['academic_term_id' => $index === 0 ? $ended->id : $this->term->id]));
        $this->storeAnswers([$this->order(1, ['status' => 'cancelled']), $this->order(2, ['status' => 'cancelled'])]);

        $import = $this->sync();

        $this->assertSame([2, 1], [$import->updated_count, $import->revoked_count]);
        $this->assertSame(['active', 'revoked'], $claims->map(fn ($claim) => $claim->fresh()->status)->all());
        $this->assertSame(1, AuditLogEntry::query()->where('action', 'store_sync.revoke')->count());
    }

    public function test_a_store_that_never_ends_its_pages_fails_after_500_pages(): void
    {
        $pages = 0;
        Http::fake(['store.test/*' => function () use (&$pages) {
            $pages++;

            return Http::response(array_map(fn ($id) => ['id' => $pages * 1000 + $id], range(1, 100)), 200);
        }]);

        try {
            $this->sync();
            $this->fail('The sync should fail.');
        } catch (StoreSyncFailed $failure) {
            $this->assertSame('store_unreachable', $failure->errorCode);
        }

        $this->assertSame(500, $pages);
        $this->assertSame(0, Import::query()->count());
    }

    public function test_a_failed_page_changes_no_record_and_keeps_the_error(): void
    {
        Http::fake(['store.test/*' => Http::sequence()
            ->push(array_map(fn ($id) => $this->order($id), range(1, 100)), 200, ['X-WP-TotalPages' => '2'])
            ->push(['code' => 'internal_server_error'], 500)
            ->push([$this->order(1)], 200, ['X-WP-TotalPages' => '1'])]);

        try {
            $this->sync();
            $this->fail('The sync should fail.');
        } catch (StoreSyncFailed $failure) {
            $this->assertSame('store_unreachable', $failure->errorCode);
        }

        $this->assertSame([0, 0], [ImportedMembership::query()->count(), Import::query()->count()]);
        $this->assertSame('store_unreachable', StoreConnection::query()->value('last_error'));
        $this->assertSame(['kind' => 'scheduled', 'error' => 'store_unreachable'],
            AuditLogEntry::query()->where('action', 'store_sync.failed')->sole()->after_values);

        $this->sync();
        $this->assertNull(StoreConnection::query()->value('last_error'));
    }

    public function test_the_key_never_reaches_a_log_or_an_error_message(): void
    {
        $logged = [];
        Event::listen(MessageLogged::class, function (MessageLogged $event) use (&$logged) {
            $logged[] = $event->message.json_encode($event->context);
        });
        Http::fake(fn () => throw new ConnectionException('cURL error 28 to https://store.test'));

        try {
            $this->sync();
            $this->fail('The sync should fail.');
        } catch (StoreSyncFailed $failure) {
            $this->assertNull($failure->getPrevious());
            $this->assertStringNotContainsString(self::SECRET, $failure->getMessage().$failure->getTraceAsString());
        }

        foreach ([self::KEY, self::SECRET, base64_encode(self::KEY.':'.self::SECRET)] as $secret) {
            $this->assertStringNotContainsString($secret, implode("\n", $logged));
            $this->assertStringNotContainsString($secret, json_encode(AuditLogEntry::query()->get()));
        }
    }

    public function test_a_key_that_no_longer_decrypts_is_reported_as_unreadable(): void
    {
        DB::table('store_connections')->update(['consumer_key' => 'not encrypted with this APP_KEY']);

        $this->expectExceptionObject(new StoreSyncFailed('store_key_unreadable'));
        $this->sync();
    }

    public function test_the_key_is_stored_encrypted(): void
    {
        $row = DB::table('store_connections')->first();

        $this->assertStringNotContainsString(self::KEY, $row->consumer_key);
        $this->assertStringNotContainsString(self::SECRET, $row->consumer_secret);
        $this->assertSame(self::SECRET, StoreConnection::query()->first()->consumer_secret);
        $this->assertArrayNotHasKey('consumer_secret', StoreConnection::query()->first()->toArray());
    }

    public function test_a_store_on_a_subsite_path_is_read_under_that_path(): void
    {
        // The real store lives under a path of the university site; the site root answers 404.
        config(['services.woocommerce.url' => 'https://store.test/actividadesatleticas/']);
        $this->storeAnswers([$this->order(1)]);

        $this->sync();

        Http::assertSent(fn (Request $request) => str_starts_with($request->url(), 'https://store.test/actividadesatleticas/wp-json/wc/v3/orders?'));
    }

    public function test_an_http_store_address_is_never_called(): void
    {
        config(['services.woocommerce.url' => 'http://store.test']);
        Http::fake();

        $this->expectExceptionObject(new StoreSyncFailed('store_not_configured'));
        try {
            $this->sync();
        } finally {
            Http::assertNothingSent();
        }
    }

    public function test_the_full_sync_runs_at_least_three_times_a_day_once_a_key_is_saved(): void
    {
        $this->artisan('schedule:list')->assertSuccessful();
        $event = collect(app(Schedule::class)->events())->first(fn ($event) => $event->description === 'store-sync');

        $this->assertNotNull($event);
        $day = Carbon::parse('2030-01-01 00:00:00');
        $dueHours = collect(range(0, 24 * 60 - 1))->filter(function ($minute) use ($event, $day) {
            $this->travelTo($day->copy()->addMinutes($minute));

            return $event->isDue($this->app);
        })->map(fn ($minute) => intdiv($minute, 60))->unique();
        $this->travelBack();
        $this->assertGreaterThanOrEqual(3, $dueHours->count());
        $this->assertTrue($event->filtersPass($this->app));
        StoreConnection::query()->delete();
        $this->assertFalse($event->filtersPass($this->app));
    }

    public function test_the_scheduled_run_swallows_a_recorded_failure_but_not_an_unexpected_error(): void
    {
        $event = collect(app(Schedule::class)->events())->first(fn ($event) => $event->description === 'store-sync');
        $this->mock(StoreSync::class)->shouldReceive('run')->with('scheduled')->twice()
            ->andThrowExceptions([new StoreSyncFailed('store_unreachable'), new RuntimeException('database is gone')]);

        $event->run($this->app);

        $this->expectExceptionObject(new RuntimeException('database is gone'));
        $event->run($this->app);
    }

    public function test_store_values_with_script_or_sql_are_kept_as_plain_text_or_skipped(): void
    {
        $this->storeAnswers([
            $this->order(1, ['billing' => ['first_name' => '<script>alert(1)</script>', 'last_name' => "O'Brien'); DROP TABLE users;--", 'email' => 'x1@example.com']]),
            $this->withNumber(2, "1' OR '1'='1"),
        ]);

        $import = $this->sync();

        $this->assertSame("<script>alert(1)</script> O'Brien'); DROP TABLE users;--", ImportedMembership::query()->where('order_reference', '1')->value('name'));
        $this->assertSame([['order_reference' => '2', 'reason' => 'invalid_authorization_number']], $import->result['skipped']);
        $this->assertTrue(DB::getSchemaBuilder()->hasTable('users'));
    }
}
