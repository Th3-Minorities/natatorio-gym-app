<?php

namespace App\Support;

/**
 * The key a rate limit counts a client address under (REQ-NF-21: no IP is stored). IPv6 clients share their /64,
 * since one client can pick any address in it. The keyed hash needs the app key, so a stored key cannot be matched
 * to an address by hashing every IPv4 address.
 */
final class IpKey
{
    public static function for(?string $ip): string
    {
        $packed = $ip === null ? false : @inet_pton($ip);
        $network = match (true) {
            $packed === false => $ip ?? 'none',
            strlen($packed) === 16 => bin2hex(substr($packed, 0, 8)),
            default => $ip,
        };

        return hash_hmac('sha256', $network, (string) config('app.key'));
    }
}
