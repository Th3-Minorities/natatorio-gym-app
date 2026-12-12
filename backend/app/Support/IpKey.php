<?php

namespace App\Support;

/**
 * The key a rate limit counts a client address under (REQ-NF-21: no IP is stored). IPv6 clients share their /64,
 * since one client can pick any address in it. An IPv4 address written as IPv6 (::ffff:a.b.c.d) counts as itself. The keyed hash needs the app key, so a stored key cannot be matched
 * to an address by hashing every IPv4 address.
 */
final class IpKey
{
    public static function for(?string $ip): string
    {
        $packed = $ip === null ? false : @inet_pton($ip);
        // An IPv4 client on a dual-stack socket shows up as ::ffff:a.b.c.d; it counts as a.b.c.d, not as the /64 that
        // every IPv4 client would share.
        if ($packed !== false && strlen($packed) === 16 && str_starts_with($packed, str_repeat("\0", 10)."\xff\xff")) {
            $packed = substr($packed, 12);
            $ip = (string) inet_ntop($packed);
        }
        $network = match (true) {
            $packed === false => $ip ?? 'none',
            strlen($packed) === 16 => bin2hex(substr($packed, 0, 8)),
            default => $ip,
        };

        return hash_hmac('sha256', $network, (string) config('app.key'));
    }
}
