<?php

namespace App\Services;

use App\Support\IpKey;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\RateLimiter;

/**
 * Failed sign-in counters per email and per IP (REQ-F-07). After 10 failures in an hour that email
 * waits, and each new lockout waits longer. An IP has a bucket of 100 failures that refills evenly over
 * a day, like Auth0's Suspicious IP Throttling. Counters live in the cache table and expire on
 * their own, so nothing personal stays once the wait ends (E-91). An IP is only ever stored as IpKey: a keyed hash, with
 * IPv6 counted per /64 (REQ-NF-21).
 *
 * After 100 failed sign-ins in a row the password stops working until a password reset (NIST SP 800-63B-4,
 * 3.2.2). One IP adds at most 20 of those 100, so one address alone cannot lock a member out; its later failures
 * still spend its bucket and get the wrong-password answer. A failure from an IP whose bucket was already empty does
 * not count toward those 100. Reset emails are
 * capped at 5 an hour per IP, not per email, so a stranger who knows the email cannot use up the owner's resets.
 * A password reset clears the account's counters, because it proves the owner is there; it never goes through
 * ensureNotLocked.
 */
class SignInThrottle
{
    private const MAX_FAILURES = 10;

    /** Seconds to wait after the 1st, 2nd, 3rd and every later lockout. */
    private const WAITS = [60, 300, 900, 3600];

    /** Failures older than this start again from zero. */
    private const FAILURE_WINDOW = 3600;

    /** The lockout number, which makes the next wait longer, is forgotten a day after the last one. */
    private const LOCKOUT_MEMORY = 86400;

    /** Failures an IP may make, and the seconds it takes to earn one back: 100 in 24 hours, about one every 14.4 minutes. */
    private const IP_CAPACITY = 100;

    private const IP_REFILL_SECONDS = 86400;

    /** Failed sign-ins in a row after which only a password reset opens the account. */
    private const HARD_LIMIT = 100;

    /** Failures one IP may add to an account's count in a row. */
    private const HARD_LIMIT_PER_IP = 20;

    /** Reset emails per IP and hour. */
    private const RESET_EMAILS_PER_HOUR = 5;

    /** The count of failures in a row waits this long (a year) for the reset that clears it. */
    private const HARD_LIMIT_MEMORY = 31536000;

    /** @param  string  $prefix  keeps staff and User counters apart, for example "staff-sign-in" */
    public function __construct(private string $prefix) {}

    /** Refuses with 429 and Retry-After while the email waits or the IP has no failures left. */
    public function ensureNotLocked(string $email, ?string $ip): void
    {
        $ipWait = $ip === null ? 0 : $this->ipSecondsLeft(IpKey::for($ip));
        $wait = max($this->secondsLeft($this->emailSubject($email)), $ipWait);

        if ($wait > 0) {
            throw new ThrottleRequestsException(headers: ['Retry-After' => $wait]);
        }
    }

    /** True after 100 failures in a row: even the right password is refused until a password reset. */
    public function passwordRefused(string $email): bool
    {
        return (int) Cache::get($this->key('consecutive', $this->emailSubject($email)), 0) >= self::HARD_LIMIT;
    }

    /** True while the IP has reset emails left this hour; the request counts, whether or not the account exists. */
    public function allowResetEmail(?string $ip): bool
    {
        $key = $this->key('reset-emails', IpKey::for($ip));

        return RateLimiter::attempt($key, self::RESET_EMAILS_PER_HOUR, static fn () => true, 3600);
    }

    /** @return list<string> what this failure locked: "email", "ip", both or none */
    public function recordFailure(string $email, ?string $ip): array
    {
        $locked = [];
        $ipKey = $ip === null ? null : IpKey::for($ip);
        [$ipWasEmpty, $ipEmptied] = $ipKey === null ? [false, false] : $this->spendIpFailure($ipKey);
        $subject = $this->emailSubject($email);

        // A blocked IP only gets here with requests sent at the same time, so they do not count toward the 100 in a row.
        if (! $ipWasEmpty && ! $this->passwordRefused($email)) {
            $inARow = $this->key('consecutive', $subject);
            $newCount = Cache::add($inARow, 0, self::HARD_LIMIT_MEMORY);
            if ($this->takeIpShare($subject, $ipKey, $newCount)) {
                Cache::increment($inARow);
            }
        }

        Cache::add($this->key('failures', $subject), 0, self::FAILURE_WINDOW);

        if (Cache::increment($this->key('failures', $subject)) >= self::MAX_FAILURES) {
            $this->lock($subject);
            $locked[] = 'email';
        }

        if ($ipEmptied) {
            $locked[] = 'ip';
        }

        return $locked;
    }

    /** A right password starts the email again from zero. The IP keeps its count. */
    public function clearAccount(string $email): void
    {
        Cache::forget($this->key('failures', $this->emailSubject($email)));
        Cache::forget($this->key('consecutive', $this->emailSubject($email)));
        Cache::forget($this->key('consecutive-ips', $this->emailSubject($email)));
    }

    /** A password reset also ends the wait and forgets the lockouts, so the owner can sign in at once. The IP keeps its count. */
    public function clearAfterReset(string $email): void
    {
        $this->clearAccount($email);
        $subject = $this->emailSubject($email);
        Cache::forget($this->key('locked_until', $subject));
        Cache::forget($this->key('lockouts', $subject));
    }

    /**
     * True while this IP has added fewer than 20 failures to the account's count, and counts this one.
     * The shares are one map per account, keyed by IpKey, so a right password or a reset clears them with one key.
     * A new count starts a new map, and the map expires with the count, so it never outlives the count it splits.
     */
    private function takeIpShare(string $subject, ?string $ipKey, bool $newCount): bool
    {
        $key = $this->key('consecutive-ips', $subject);
        if ($ipKey === null) {
            if ($newCount) {
                Cache::forget($key);
            }

            return true;
        }

        $take = static function () use ($key, $ipKey, $newCount): bool {
            $map = $newCount ? null : Cache::get($key);
            if (! isset($map['until'], $map['shares'])) {
                $map = ['until' => now()->getTimestamp() + self::HARD_LIMIT_MEMORY, 'shares' => []];
            }
            if (($map['shares'][$ipKey] ?? 0) >= self::HARD_LIMIT_PER_IP) {
                return false;
            }
            $map['shares'][$ipKey] = ($map['shares'][$ipKey] ?? 0) + 1;
            Cache::put($key, $map, max(1, $map['until'] - now()->getTimestamp()));

            return true;
        };

        try {
            return Cache::lock("{$key}:lock", 5)->block(2, $take);
        } catch (LockTimeoutException) {
            return $take();
        }
    }

    private function lock(string $subject): void
    {
        $lockouts = (int) Cache::get($this->key('lockouts', $subject), 0);
        $wait = self::WAITS[min($lockouts, count(self::WAITS) - 1)];

        Cache::put($this->key('locked_until', $subject), now()->getTimestamp() + $wait, $wait);
        Cache::put($this->key('lockouts', $subject), $lockouts + 1, self::LOCKOUT_MEMORY);
        Cache::forget($this->key('failures', $subject));
    }

    /**
     * The bucket is kept as a debt in seconds: each failure adds one refill interval and every second pays one back.
     * Integers keep the seconds to wait exact.
     *
     * @return array{bool, bool} whether the bucket was already empty before this failure, and whether it is empty now
     */
    private function spendIpFailure(string $ipKey): array
    {
        // One failure at a time per IP, so parallel requests cannot read the same debt and each add to it.
        // If the lock stays taken for 2 seconds the failure is still counted, only without the lock.
        try {
            return Cache::lock($this->key('ip-bucket', $ipKey).':lock', 5)->block(2, fn () => $this->addIpFailure($ipKey));
        } catch (LockTimeoutException) {
            return $this->addIpFailure($ipKey);
        }
    }

    /** @return array{bool, bool} */
    private function addIpFailure(string $ipKey): array
    {
        $step = self::IP_REFILL_SECONDS / self::IP_CAPACITY;
        $wasEmpty = $this->ipSecondsLeft($ipKey) > 0;
        $debt = min(self::IP_REFILL_SECONDS, $this->ipDebt($ipKey) + $step);
        // The entry goes away when the debt is paid, so nothing stays about an IP that stopped failing.
        Cache::put($this->key('ip-bucket', $ipKey), [$debt, now()->getTimestamp()], $debt);

        return [$wasEmpty, $debt > self::IP_REFILL_SECONDS - $step];
    }

    private function ipDebt(string $ipKey): int
    {
        [$debt, $at] = Cache::get($this->key('ip-bucket', $ipKey), [0, 0]);

        return max(0, $debt - (now()->getTimestamp() - $at));
    }

    /** Seconds until the IP has one failure to spend again. */
    private function ipSecondsLeft(string $ipKey): int
    {
        return max(0, $this->ipDebt($ipKey) - (self::IP_REFILL_SECONDS - self::IP_REFILL_SECONDS / self::IP_CAPACITY));
    }

    private function secondsLeft(string $subject): int
    {
        $until = Cache::get($this->key('locked_until', $subject));

        return $until === null ? 0 : max(0, (int) $until - now()->getTimestamp());
    }

    private function emailSubject(string $email): string
    {
        // Hashed so a long email still fits the cache key; the case is ignored like at sign-in.
        return 'email:'.hash('sha256', mb_strtolower(trim($email)));
    }

    private function key(string $counter, string $subject): string
    {
        return "{$this->prefix}:{$counter}:{$subject}";
    }
}
