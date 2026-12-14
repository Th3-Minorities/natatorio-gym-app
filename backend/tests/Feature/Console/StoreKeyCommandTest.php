<?php

namespace Tests\Feature\Console;

use App\Models\AcademicTerm;
use App\Models\AuditLogEntry;
use App\Models\ImportedMembership;
use App\Models\StoreConnection;
use App\Services\StoreSync;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\FakesTheStore;
use Tests\TestCase;

/** `store:key` saves the store key from the server until A-07 is built (E-221, #25). */
class StoreKeyCommandTest extends TestCase
{
    use FakesTheStore, RefreshDatabase;

    private const NEW_KEY = 'ck_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1234567';

    private const NEW_SECRET = 'cs_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

    public function test_the_key_is_saved_encrypted_audited_without_its_value_and_used_by_the_next_sync(): void
    {
        $this->connectTheStore();
        Http::fake(['store.test/*' => Http::response([], 200, ['X-WP-TotalPages' => '1'])]);

        $this->artisan('store:key')
            ->expectsQuestion('Consumer key (ck_...)', self::NEW_KEY)
            ->expectsQuestion('Consumer secret (cs_...)', self::NEW_SECRET)
            ->expectsOutputToContain('1234567')
            ->doesntExpectOutputToContain(self::NEW_KEY)
            ->doesntExpectOutputToContain(self::NEW_SECRET)
            ->assertSuccessful();

        $this->assertSame([self::NEW_KEY, self::NEW_SECRET], [StoreConnection::query()->sole()->consumer_key, StoreConnection::query()->sole()->consumer_secret]);
        $raw = json_encode(DB::table('store_connections')->get());
        $entry = AuditLogEntry::query()->where('action', 'store_key.replace')->sole();
        $this->assertSame([['key_last7' => substr(self::KEY, -7)], ['key_last7' => '1234567'], null],
            [$entry->before_values, $entry->after_values, $entry->staff_account_id]);
        foreach ([self::NEW_KEY, self::NEW_SECRET, 'aaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbb'] as $never) {
            $this->assertStringNotContainsString($never, $raw);
            $this->assertStringNotContainsString($never, json_encode(AuditLogEntry::query()->get()));
        }

        app(StoreSync::class)->run('sync_now');

        Http::assertSent(fn (Request $request) => (int) $request['per_page'] === 100
            && $request->hasHeader('Authorization', 'Basic '.base64_encode(self::NEW_KEY.':'.self::NEW_SECRET)));
    }

    public function test_saving_the_key_runs_the_first_sync_so_a_new_number_is_found_right_away(): void
    {
        $this->freezeTime();
        AcademicTerm::factory()->create(['starts_on' => today()->subMonth(), 'ends_on' => today()->addMonth()]);
        $this->connectTheStore();
        // One answer for the key test, then the first sync's page.
        $this->storeAnswers([]);
        $this->storeAnswers([$this->withNumber(7, 'AB12C3')]);

        $this->artisan('store:key')
            ->expectsQuestion('Consumer key (ck_...)', self::NEW_KEY)
            ->expectsQuestion('Consumer secret (cs_...)', self::NEW_SECRET)
            ->assertSuccessful();

        $this->assertSame('7', ImportedMembership::query()->where('authorization_number', 'AB12C3')->value('order_reference'));
    }

    public function test_a_failed_first_sync_keeps_the_saved_key_and_says_so(): void
    {
        $this->connectTheStore();
        Http::fake(['store.test/*' => Http::sequence()
            ->push([], 200, ['X-WP-TotalPages' => '1'])
            ->push(['code' => 'woocommerce_rest_authentication_error'], 401)]);

        $this->artisan('store:key')
            ->expectsQuestion('Consumer key (ck_...)', self::NEW_KEY)
            ->expectsQuestion('Consumer secret (cs_...)', self::NEW_SECRET)
            ->expectsOutputToContain('store_key_rejected')
            ->assertFailed();

        $this->assertSame(self::NEW_KEY, StoreConnection::query()->sole()->consumer_key);
    }

    public function test_a_key_the_store_rejects_is_not_saved_and_not_printed(): void
    {
        $this->connectTheStore();
        Http::fake(['store.test/*' => Http::response(['code' => 'woocommerce_rest_authentication_error', 'message' => 'Consumer key is invalid.'], 401)]);

        $this->artisan('store:key')
            ->expectsQuestion('Consumer key (ck_...)', self::NEW_KEY)
            ->expectsQuestion('Consumer secret (cs_...)', self::NEW_SECRET)
            ->expectsOutputToContain('store_key_rejected')
            ->doesntExpectOutputToContain(self::NEW_KEY)
            ->doesntExpectOutputToContain(self::NEW_SECRET)
            ->assertFailed();

        $this->assertSame(self::KEY, StoreConnection::query()->sole()->consumer_key);
        $this->assertSame(0, AuditLogEntry::query()->where('action', 'store_key.replace')->count());
    }

    public static function badInput(): array
    {
        return [
            'empty key' => ['', self::NEW_SECRET],
            'empty secret' => [self::NEW_KEY, ''],
            'secret typed as the key' => [self::NEW_SECRET, self::NEW_SECRET],
        ];
    }

    #[DataProvider('badInput')]
    public function test_an_empty_or_malformed_key_is_refused_before_asking_the_store(string $key, string $secret): void
    {
        config(['services.woocommerce.url' => 'https://store.test']);
        Http::fake();

        $this->artisan('store:key')
            ->expectsQuestion('Consumer key (ck_...)', $key)
            ->expectsQuestion('Consumer secret (cs_...)', $secret)
            ->doesntExpectOutputToContain(self::NEW_SECRET)
            ->assertFailed();

        Http::assertNothingSent();
        $this->assertSame(0, StoreConnection::query()->count());
        $this->assertSame(0, AuditLogEntry::query()->count());
    }
}
