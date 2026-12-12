<?php

namespace Tests\Unit;

use App\Support\IpKey;
use Tests\TestCase;

class IpKeyTest extends TestCase
{
    public function test_an_ipv4_address_written_as_ipv6_counts_as_that_ipv4_address(): void
    {
        // A dual-stack socket reports an IPv4 client as ::ffff:a.b.c.d. Its first 8 bytes are the same for every
        // IPv4 client, so counting it per /64 would put all of them in one bucket.
        $this->assertSame(IpKey::for('198.51.100.7'), IpKey::for('::ffff:198.51.100.7'));
        $this->assertNotSame(IpKey::for('::ffff:198.51.100.7'), IpKey::for('::ffff:198.51.100.8'));
    }

    public function test_ipv6_addresses_count_per_64(): void
    {
        $this->assertSame(IpKey::for('2001:db8:1:2::1'), IpKey::for('2001:db8:1:2:ffff::9'));
        $this->assertNotSame(IpKey::for('2001:db8:1:2::1'), IpKey::for('2001:db8:1:3::1'));
    }
}
