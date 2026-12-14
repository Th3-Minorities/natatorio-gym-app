<?php

namespace Tests\Feature\StoreSync;

use App\Models\AcademicTerm;
use App\Models\AuditLogEntry;
use App\Models\StaffAccount;
use App\Models\StoreConnection;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\Concerns\FakesTheStore;
use Tests\TestCase;

class StoreSyncScreenTest extends TestCase
{
    use CallsTheApiFromThePwa, FakesTheStore, RefreshDatabase;

    private const NEW_KEY = 'ck_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1234567';

    private const NEW_SECRET = 'cs_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

    private StaffAccount $admin;

    protected function setUp(): void
    {
        parent::setUp();
        Cache::flush();
        Http::preventStrayRequests();
        AcademicTerm::factory()->create(['starts_on' => today()->subMonth(), 'ends_on' => today()->addMonth()]);
        $this->admin = StaffAccount::factory()->admin()->create(['name' => 'Beto Admin']);
        config(['services.woocommerce.url' => 'https://store.test']);
    }

    private function asAdmin(): static
    {
        return $this->actingAs($this->admin, 'staff')->fromThePwa();
    }

    private function replace(array $input = []): array
    {
        return ['current_password' => 'password', 'consumer_key' => self::NEW_KEY, 'consumer_secret' => self::NEW_SECRET, ...$input];
    }

    public function test_staff_get_forbidden_and_guests_unauthenticated_on_every_route(): void
    {
        $this->connectTheStore();
        $routes = [['GET', '/api/staff/store-sync', []], ['POST', '/api/staff/store-sync', []], ['PUT', '/api/staff/store-sync/key', $this->replace()]];
        foreach ($routes as [$method, $uri, $data]) {
            $this->fromThePwa()->json($method, $uri, $data)->assertUnauthorized();
            $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()->json($method, $uri, $data)->assertForbidden();
            $this->app['auth']->forgetGuards();
        }
        Http::assertNothingSent();
        $this->assertSame(substr(self::KEY, -7), StoreConnection::query()->value('key_last7'));
    }

    public function test_status_before_anything_is_set_up(): void
    {
        $this->asAdmin()->getJson('/api/staff/store-sync')->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertExactJson(['last_sync' => null, 'key' => null, 'last_error' => null]);
    }

    public function test_sync_now_runs_the_sync_names_the_administrator_and_shows_the_counts_without_the_key(): void
    {
        $this->connectTheStore();
        $this->storeAnswers([$this->order(1), $this->withNumber(2, 'AB1'), $this->order(3, ['date_paid_gmt' => '2001-01-01T00:00:00'])]);

        $response = $this->asAdmin()->postJson('/api/staff/store-sync')->assertOk()
            ->assertJsonPath('last_sync.kind', 'sync_now')
            ->assertJsonPath('last_sync.created', 1)->assertJsonPath('last_sync.skipped', 2)
            ->assertJsonPath('key.last7', substr(self::KEY, -7))->assertJsonPath('key.saved_by', 'Ada Admin')
            ->assertJsonPath('last_error', null);
        $this->assertEquals([
            ['order_reference' => '2', 'reason' => 'repeated_authorization_number'],
            ['order_reference' => '3', 'reason' => 'outside_terms'],
        ], $response->json('last_sync.skipped_orders'));

        foreach ([self::KEY, self::SECRET, 'ana2@example.com', 'Prueba3'] as $never) {
            $this->assertStringNotContainsString($never, $response->getContent());
        }
        $this->assertSame($this->admin->id, AuditLogEntry::query()->where('action', 'store_sync.run')->sole()->staff_account_id);
    }

    /** @return array<string, array{0: mixed, 1: int, 2: string}> */
    public static function storeErrors(): array
    {
        return [
            'wrong key or secret' => [['code' => 'woocommerce_rest_authentication_error', 'message' => 'Consumer secret is invalid.'], 401, 'store_key_rejected'],
            // The store's real answer to a request without a key (read from the production VM on 2026-12-11).
            'no or revoked key' => [['code' => 'woocommerce_rest_cannot_view', 'message' => 'Sorry, you cannot list resources.', 'data' => ['status' => 401]], 401, 'store_key_rejected'],
            'no read permission' => [['code' => 'woocommerce_rest_authentication_error', 'message' => 'The API key provided does not have read permissions.'], 401, 'store_key_no_read'],
            'owner lost rights' => [['code' => 'woocommerce_rest_cannot_view', 'message' => 'Sorry, you cannot list resources.'], 403, 'store_owner_lost_rights'],
            'store error' => [['code' => 'internal_server_error'], 500, 'store_unreachable'],
            'redirect' => [[], 301, 'store_unreachable'],
        ];
    }

    #[DataProvider('storeErrors')]
    public function test_sync_now_maps_each_store_error_to_a_stable_code_and_shows_it_in_the_status(mixed $body, int $status, string $code): void
    {
        $this->connectTheStore();
        Http::fake(['store.test/*' => Http::response($body, $status, $status === 301 ? ['Location' => 'http://elsewhere.test/'] : [])]);

        $this->asAdmin()->postJson('/api/staff/store-sync')->assertStatus($code === 'store_unreachable' ? 502 : 422)
            ->assertExactJson(['error' => ['code' => $code]]);

        $this->asAdmin()->getJson('/api/staff/store-sync')->assertJsonPath('last_error.code', $code)->assertJsonPath('last_sync', null);
        Http::assertSentCount(1);
    }

    public function test_sync_now_says_when_the_store_does_not_answer_or_no_key_is_saved(): void
    {
        $this->asAdmin()->postJson('/api/staff/store-sync')->assertUnprocessable()->assertJsonPath('error.code', 'store_key_missing');

        $this->connectTheStore();
        Http::fake(fn () => throw new ConnectionException('timed out'));
        $this->asAdmin()->postJson('/api/staff/store-sync')->assertStatus(502)->assertJsonPath('error.code', 'store_unreachable');
    }

    public function test_sync_now_while_another_sync_runs_is_a_conflict(): void
    {
        $this->connectTheStore();
        Http::fake();
        $lock = Cache::lock('store-sync', 300);
        $lock->get();

        $this->asAdmin()->postJson('/api/staff/store-sync')->assertConflict()->assertJsonPath('error.code', 'store_sync_running');
        $lock->release();
        Http::assertNothingSent();
    }

    public function test_replacing_the_key_tests_it_first_saves_it_encrypted_and_never_echoes_it(): void
    {
        $this->connectTheStore();
        Http::fake(['store.test/*' => Http::response([['id' => 1]], 200, ['X-WP-TotalPages' => '1'])]);

        $response = $this->asAdmin()->putJson('/api/staff/store-sync/key', $this->replace())->assertOk()
            ->assertJsonPath('key.last7', '1234567')->assertJsonPath('key.saved_by', 'Beto Admin');

        Http::assertSent(fn (Request $request) => $request->hasHeader('Authorization', 'Basic '.base64_encode(self::NEW_KEY.':'.self::NEW_SECRET))
            && ! str_contains($request->url(), 'ck_') && ! str_contains($request->url(), 'cs_') && str_starts_with($request->url(), 'https://'));
        $connection = StoreConnection::query()->sole();
        $this->assertSame([self::NEW_KEY, self::NEW_SECRET], [$connection->consumer_key, $connection->consumer_secret]);
        $raw = json_encode(DB::table('store_connections')->get());
        $entry = AuditLogEntry::query()->where('action', 'store_key.replace')->sole();
        $this->assertSame([['key_last7' => substr(self::KEY, -7)], ['key_last7' => '1234567'], $this->admin->id],
            [$entry->before_values, $entry->after_values, $entry->staff_account_id]);
        foreach ([self::NEW_KEY, self::NEW_SECRET, 'aaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbb'] as $never) {
            $this->assertStringNotContainsString($never, $response->getContent());
            $this->assertStringNotContainsString($never, $raw);
            $this->assertStringNotContainsString($never, json_encode(AuditLogEntry::query()->get()));
        }
    }

    public function test_the_first_key_can_be_saved(): void
    {
        Http::fake(['store.test/*' => Http::response([], 200)]);

        $this->asAdmin()->putJson('/api/staff/store-sync/key', $this->replace())->assertOk()->assertJsonPath('key.last7', '1234567');

        $this->assertNull(AuditLogEntry::query()->where('action', 'store_key.replace')->sole()->before_values);
    }

    public function test_saving_a_key_clears_the_last_error(): void
    {
        $this->connectTheStore()->forceFill(['last_error' => 'store_unreachable', 'last_error_at' => now()])->save();
        Http::fake(['store.test/*' => Http::response([], 200)]);

        $this->asAdmin()->putJson('/api/staff/store-sync/key', $this->replace())->assertOk();

        $connection = StoreConnection::query()->sole();
        $this->assertNull($connection->last_error);
        $this->assertNull($connection->last_error_at);
    }

    public function test_a_key_the_store_rejects_is_not_saved(): void
    {
        $this->connectTheStore();
        Http::fake(['store.test/*' => Http::response(['code' => 'woocommerce_rest_authentication_error', 'message' => 'Consumer key is invalid.'], 401)]);

        $this->asAdmin()->putJson('/api/staff/store-sync/key', $this->replace())->assertUnprocessable()
            ->assertExactJson(['error' => ['code' => 'store_key_rejected']]);

        $this->assertSame(self::KEY, StoreConnection::query()->sole()->consumer_key);
        $this->assertSame(0, AuditLogEntry::query()->where('action', 'store_key.replace')->count());
    }

    public function test_replacing_the_key_needs_the_administrators_password(): void
    {
        $this->connectTheStore();
        Http::fake();

        $response = $this->asAdmin()->putJson('/api/staff/store-sync/key', $this->replace(['current_password' => 'wrong password']))
            ->assertUnprocessable()->assertJsonPath('error.details.current_password', ['current_password']);
        $this->asAdmin()->putJson('/api/staff/store-sync/key', $this->replace(['current_password' => null]))->assertUnprocessable();

        $this->assertStringNotContainsString(self::NEW_SECRET, $response->getContent());
        Http::assertNothingSent();
        $this->assertSame(self::KEY, StoreConnection::query()->sole()->consumer_key);
    }

    /** @return array<string, array{0: array<string, mixed>}> */
    public static function badKeys(): array
    {
        return [
            'sql in the key' => [['consumer_key' => "ck_' OR 1=1; DROP TABLE store_connections;--"]],
            'script in the key' => [['consumer_key' => 'ck_<script>alert(1)</script>']],
            'secret in the key field' => [['consumer_key' => self::NEW_SECRET]],
            'short secret' => [['consumer_secret' => 'cs_123']],
            'upper case hex' => [['consumer_secret' => 'cs_BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB']],
            'space inside the key' => [['consumer_key' => 'ck_0123456789abcdef 123456789abcdef01234567']],
            'array' => [['consumer_secret' => [self::NEW_SECRET]]],
            'sql in the password' => [['current_password' => "' OR '1'='1"]],
        ];
    }

    #[DataProvider('badKeys')]
    public function test_bad_or_injected_input_is_refused_before_the_store_is_called(array $input): void
    {
        $this->connectTheStore();
        Http::fake();

        $this->asAdmin()->putJson('/api/staff/store-sync/key', $this->replace($input))->assertUnprocessable()
            ->assertJsonPath('error.code', 'validation_failed');

        Http::assertNothingSent();
        $this->assertSame(self::KEY, StoreConnection::query()->sole()->consumer_key);
    }

    public function test_sync_now_and_the_key_replace_are_rate_limited(): void
    {
        $this->connectTheStore();
        Http::fake(['store.test/*' => Http::response([], 200)]);

        for ($i = 0; $i < 5; $i++) {
            $this->asAdmin()->putJson('/api/staff/store-sync/key', $this->replace(['current_password' => 'guess '.$i]))->assertUnprocessable();
        }
        $this->asAdmin()->putJson('/api/staff/store-sync/key', $this->replace())->assertTooManyRequests();
    }
}
