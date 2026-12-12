<?php

namespace Tests\Feature\Auth;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class ForgetSignInCountersKeyedByIpTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_old_counters_keyed_by_ip_are_deleted_and_the_rest_stay(): void
    {
        $old = [
            'app-cache-user-sign-in:ip-bucket:ip:198.51.100.1',
            'app-cache-staff-sign-in:reset-emails:ip:198.51.100.1',
            'app-cache-user-sign-in:consecutive-ips:email:abc',
            'app-cache-registration:ip:'.hash('sha256', '198.51.100.1'),
        ];
        $kept = ['app-cache-user-sign-in:consecutive:email:abc', 'app-cache-user-sign-in:failures:email:abc'];
        foreach (array_merge($old, $kept) as $key) {
            DB::table('cache')->insert(['key' => $key, 'value' => 'x', 'expiration' => time() + 3600]);
        }
        DB::table('cache_locks')->insert(['key' => $old[0].':lock', 'owner' => 'o', 'expiration' => time() + 5]);

        (require database_path('migrations/2026_12_12_000001_forget_sign_in_counters_keyed_by_ip.php'))->up();

        $this->assertSame($kept, DB::table('cache')->orderBy('key')->pluck('key')->all());
        $this->assertSame(0, DB::table('cache_locks')->count());
    }
}
