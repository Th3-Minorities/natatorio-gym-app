<?php

namespace Tests\Feature\StoreSync;

use App\Models\AcademicTerm;
use App\Models\AuditLogEntry;
use App\Models\Import;
use App\Models\ImportedMembership;
use App\Models\Setting;
use App\Models\StoreConnection;
use App\Services\MembershipStore;
use App\Support\IpKey;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\Concerns\FakesTheStore;
use Tests\TestCase;

/** REQ-F-97: a number the app does not have makes it ask the store at once, then look again. */
class StoreLookupTest extends TestCase
{
    use CallsTheApiFromThePwa, FakesTheStore, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->fromThePwa();
        Cache::flush();
        Http::preventStrayRequests();
        AcademicTerm::factory()->create(['starts_on' => today()->subMonth(), 'ends_on' => today()->addMonth()]);
        $notice = $this->getJson('/api/user/registration/privacy')->assertOk();
        $this->postJson('/api/user/registration/privacy', ['version' => $notice->json('version')])->assertNoContent();
    }

    private function lookup(string $number)
    {
        return $this->postJson('/api/user/registration/lookup', ['authorization_number' => $number]);
    }

    public function test_an_unknown_number_asks_the_store_for_orders_changed_since_the_last_run_and_registers_at_once(): void
    {
        $this->freezeTime();
        $this->connectTheStore();
        Import::factory()->create(['file_name' => 'scheduled', 'created_at' => now()->subHours(3)]);
        $this->storeAnswers([$this->withNumber(42, 'xy42z')]);

        $this->lookup('XY42Z')->assertOk()->assertJsonPath('state', 'ready')->assertJsonPath('masked_email', 'a***2@example.com');

        Http::assertSent(fn (Request $request) => $request['modified_after'] === now()->subHours(3)->subMinutes(10)->utc()->format('Y-m-d\TH:i:s')
            && $request['dates_are_gmt'] === 'true');
        $this->assertSame('lookup', Import::query()->latest('id')->value('file_name'));
        $this->assertSame('XY42Z', ImportedMembership::query()->sole()->authorization_number);
    }

    public function test_a_known_number_never_asks_the_store(): void
    {
        $this->connectTheStore();
        ImportedMembership::factory()->create(['authorization_number' => 'KNOWN1']);
        Http::fake();

        $this->lookup('known1')->assertOk();
        Http::assertNothingSent();
    }

    public function test_a_number_the_store_does_not_have_either_is_denied_like_before(): void
    {
        $this->connectTheStore();
        Import::factory()->create(['file_name' => 'scheduled']);
        $this->storeAnswers([$this->withNumber(1, 'OTHER1')]);

        $this->lookup('NOPE99')->assertUnprocessable()->assertJsonPath('error.code', 'registration_number_unavailable');
        Http::assertSentCount(1);
    }

    public function test_when_the_store_does_not_answer_the_person_is_told_to_try_later_with_the_contact_number(): void
    {
        $this->connectTheStore();
        Import::factory()->create(['file_name' => 'scheduled']);
        Setting::query()->create(['name' => 'contact_phone', 'value' => '787-555-0199']);
        Http::fake(fn () => throw new ConnectionException('timed out'));

        $this->lookup('NEW1')->assertStatus(503)->assertExactJson(['error' => [
            'code' => 'registration_store_unavailable', 'details' => ['contact_number' => ['787-555-0199']],
        ]]);

        // The ask went through the per-IP limit (REQ-F-71).
        $this->assertSame(1, RateLimiter::attempts('registration:ip:'.IpKey::for('127.0.0.1')));
        // A person's lookup is not a sync run: no failed entry, and the Administrator's screen shows no error.
        $this->assertNull(StoreConnection::query()->value('last_error'));
        $this->assertSame(0, AuditLogEntry::query()->where('action', 'like', 'store_sync.%')->count());
    }

    public function test_a_lookup_that_changes_nothing_leaves_no_import_and_no_audit_entry(): void
    {
        $this->connectTheStore();
        Import::factory()->create(['file_name' => 'scheduled']);
        $this->storeAnswers([$this->withNumber(1, 'OTHER1', ['status' => 'pending'])]);

        $this->lookup('NOPE99')->assertUnprocessable();

        $this->assertSame(1, Import::query()->count());
        $this->assertSame(0, AuditLogEntry::query()->where('action', 'like', 'store_sync.%')->count());
    }

    public function test_a_lookup_that_creates_a_membership_is_recorded_like_a_sync(): void
    {
        $this->connectTheStore();
        Import::factory()->create(['file_name' => 'scheduled']);
        $this->storeAnswers([$this->withNumber(1, 'NEW1')]);

        $this->lookup('NEW1')->assertOk();

        $this->assertSame(['scheduled', 'lookup'], Import::query()->orderBy('id')->pluck('file_name')->all());
        $this->assertSame(1, AuditLogEntry::query()->where('action', 'store_sync.run')->count());
    }

    public function test_before_any_sync_has_run_the_store_is_not_asked(): void
    {
        $this->connectTheStore();
        Http::fake();

        $this->lookup('NEW1')->assertStatus(503)->assertJsonPath('error.code', 'registration_store_unavailable');
        Http::assertNothingSent();
    }

    public function test_a_slow_store_still_answers_within_the_floor_and_asks_one_page_with_a_timeout_below_it(): void
    {
        config(['registration.lookup_floor_milliseconds' => 1000]);
        $this->connectTheStore();
        Import::factory()->create(['file_name' => 'scheduled']);
        $timeouts = [];
        Http::fake(['store.test/*' => function (Request $request, array $options) use (&$timeouts) {
            $timeouts[] = $options['timeout'];
            usleep(900_000);

            // A full page that says more pages follow: the lookup still stops here.
            return Http::response(array_map(fn ($id) => $this->order($id, ['status' => 'pending']), range(1, 100)), 200, ['X-WP-TotalPages' => '3']);
        }]);

        $started = microtime(true);
        $this->lookup('NOPE99')->assertUnprocessable();
        $elapsed = microtime(true) - $started;

        // The floor counts from the start, so a 0.9 s store reply ends near 1 s, not 0.9 s plus a whole floor.
        $this->assertGreaterThanOrEqual(1.0, $elapsed);
        $this->assertLessThan(1.8, $elapsed);
        $this->assertCount(1, $timeouts);
        $this->assertLessThanOrEqual(0.7, $timeouts[0]);
        $this->assertGreaterThan(0.4, $timeouts[0]);
    }

    public function test_a_running_sync_is_not_waited_for(): void
    {
        $this->connectTheStore();
        Import::factory()->create(['file_name' => 'scheduled']);
        Http::fake();
        // phpunit.xml sets the sync wait to 0; give it a real wait so a lookup that blocks on the lock is caught.
        config(['services.woocommerce.lock_wait_seconds' => 15]);
        $lock = Cache::lock('store-sync', 30);
        $this->assertTrue($lock->get());

        $started = microtime(true);
        $this->lookup('NEW1')->assertStatus(503)->assertJsonPath('error.code', 'registration_store_unavailable');

        $this->assertLessThan(5, microtime(true) - $started);
        Http::assertNothingSent();
        $lock->release();
    }

    public function test_a_fourth_lookup_at_the_same_time_gets_429_before_any_read(): void
    {
        $nested = [];
        $calls = 0;
        $this->mock(MembershipStore::class)->shouldReceive('find')->times(3)->andReturnUsing(function () use (&$calls, &$nested) {
            // Each store ask starts the next lookup while the earlier ones still hold their place.
            $nested[] = $this->lookup('N'.++$calls);

            return null;
        });
        $queries = [];
        DB::listen(function ($query) use (&$queries) {
            $queries[] = json_encode($query->bindings);
        });

        $this->lookup('N0')->assertUnprocessable();

        $this->assertSame(3, $calls);
        $this->assertSame([429, 422, 422], array_map(fn ($response) => $response->status(), $nested));
        $this->assertSame('5', $nested[0]->headers->get('Retry-After'));
        $this->assertSame([], array_filter($queries, fn ($bindings) => str_contains($bindings, 'N3')));
        // Every place was given back: three new lookups can hold all three at once again.
        $cache = Cache::driver(config('cache.limiter'));
        $held = array_map(fn ($i) => $cache->lock("registration:lookup-slot:$i", 5), [1, 2, 3]);
        foreach ($held as $lock) {
            $this->assertTrue($lock->get());
            $lock->release();
        }
    }

    public function test_known_and_unknown_numbers_take_at_least_the_same_time(): void
    {
        config(['registration.lookup_floor_milliseconds' => 300]);
        ImportedMembership::factory()->create(['authorization_number' => 'KNOWN1']);
        $times = [];
        foreach (['KNOWN1', 'UNKNOWN1'] as $number) {
            $started = microtime(true);
            $this->lookup($number);
            $times[$number] = microtime(true) - $started;
        }

        $this->assertGreaterThanOrEqual(0.3, $times['KNOWN1']);
        $this->assertGreaterThanOrEqual(0.3, $times['UNKNOWN1']);
    }
}
