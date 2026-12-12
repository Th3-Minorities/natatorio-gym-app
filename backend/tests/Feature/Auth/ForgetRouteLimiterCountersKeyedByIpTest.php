<?php

namespace Tests\Feature\Auth;

use App\Support\IpKey;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class ForgetRouteLimiterCountersKeyedByIpTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_old_route_limiter_counters_are_deleted_and_the_rest_stay(): void
    {
        $prefix = config('cache.prefix');
        $old = [
            $prefix.md5('api198.51.100.1'),
            $prefix.md5('api198.51.100.1').':timer',
            $prefix.md5('user.password.emailuser.password.email|198.51.100.1'),
        ];
        $kept = [
            $prefix.'user-sign-in:failures:email:abc',
            $prefix.'user-sign-in:ip-bucket:'.IpKey::for('198.51.100.1'),
            $prefix.substr(md5('x'), 0, 31).'z',
        ];
        foreach (array_merge($old, $kept) as $key) {
            DB::table('cache')->insert(['key' => $key, 'value' => 'x', 'expiration' => time() + 3600]);
        }
        DB::table('cache_locks')->insert(['key' => $old[0], 'owner' => 'o', 'expiration' => time() + 5]);

        (require database_path('migrations/2026_12_12_000002_forget_route_limiter_counters_keyed_by_ip.php'))->up();

        $left = DB::table('cache')->pluck('key')->all();
        sort($left);
        sort($kept);
        $this->assertSame($kept, $left);
        $this->assertSame(0, DB::table('cache_locks')->count());
    }
}
