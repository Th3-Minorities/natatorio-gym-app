<?php

namespace Tests\Concerns;

use App\Models\StaffAccount;
use App\Models\StoreConnection;
use Illuminate\Support\Facades\Http;
use OutOfBoundsException;

/**
 * WooCommerce orders written by hand with fake people, in the shape the wc/v3 orders endpoint returns
 * (key names checked once against the real store; no real value is kept).
 */
trait FakesTheStore
{
    protected const KEY = 'ck_0123456789abcdef0123456789abcdef01234567';

    protected const SECRET = 'cs_fedcba9876543210fedcba9876543210fedcba98';

    protected function connectTheStore(): StoreConnection
    {
        config(['services.woocommerce.url' => 'https://store.test']);

        $connection = new StoreConnection;
        $connection->forceFill([
            'consumer_key' => self::KEY, 'consumer_secret' => self::SECRET, 'key_last7' => substr(self::KEY, -7),
            'saved_by' => StaffAccount::factory()->admin()->create(['name' => 'Ada Admin'])->id, 'saved_at' => now(),
        ])->save();

        return $connection;
    }

    /** @return array<string, mixed> */
    protected function order(int $id, array $overrides = []): array
    {
        return array_replace([
            'id' => $id,
            'status' => 'completed',
            'date_paid_gmt' => now()->utc()->format('Y-m-d\TH:i:s'),
            'billing' => [
                'first_name' => 'Ana', 'last_name' => "Prueba{$id}", 'email' => "ana{$id}@example.com",
                'address_1' => 'Calle Falsa 123', 'city' => 'Mayagüez', 'phone' => '787-555-0100',
            ],
            'customer_ip_address' => '192.0.2.10',
            'meta_data' => [
                ['id' => 1, 'key' => 'billing_id', 'value' => '802000001'],
                ['id' => 2, 'key' => 'PGPAY_AUTHNUM', 'value' => "ab{$id}"],
            ],
            'line_items' => [[
                'name' => 'Membresía Gimnasio', 'variation_id' => 9,
                'meta_data' => [['key' => 'membresia', 'value' => 'Estudiante']],
            ]],
        ], $overrides);
    }

    protected function withNumber(int $id, string $number, array $overrides = []): array
    {
        return $this->order($id, ['meta_data' => [['id' => 2, 'key' => 'PGPAY_AUTHNUM', 'value' => $number]], ...$overrides]);
    }

    /** @var list<array{0: array, 1: int}> pages not answered yet */
    private array $storePages = [];

    private bool $storeFaked = false;

    /** Each argument is one page of orders of one run. A later call queues the pages of the next run. */
    protected function storeAnswers(array ...$pages): void
    {
        foreach ($pages as $page) {
            $this->storePages[] = [$page, count($pages)];
        }
        if (! $this->storeFaked) {
            $this->storeFaked = true;
            Http::fake(['store.test/*' => function () {
                [$page, $total] = array_shift($this->storePages) ?? throw new OutOfBoundsException('No store answer left.');

                return Http::response($page, 200, ['X-WP-TotalPages' => (string) $total]);
            }]);
        }
    }
}
