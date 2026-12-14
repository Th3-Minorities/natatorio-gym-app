<?php

namespace App\Providers;

use App\Support\GymBoundary;
use App\Support\IpKey;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Contracts\Validation\UncompromisedVerifier;
use Illuminate\Http\Client\Factory as HttpFactory;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;
use Illuminate\Validation\NotPwnedVerifier;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        // The HaveIBeenPwned check of new passwords waits 5 s instead of Laravel's 30 s, so a slow answer does not hold
        // one of the 8 PHP workers; on a timeout it still lets the password through (REQ-NF-51). extend() because
        // Laravel's deferred validation provider binds the verifier after this provider registers.
        $this->app->extend(UncompromisedVerifier::class, fn ($verifier, $app) => $verifier instanceof NotPwnedVerifier
            ? new NotPwnedVerifier($app->make(HttpFactory::class), 5)
            : $verifier);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        GymBoundary::assertNearTheGym();

        // Every /api request (API4). The app's own polling is under 10 a minute per screen (occupancy, S-01 list and
        // Check In every 25 s, session checks and User statistics every 60 s, A-16 every 3 s only while a backup runs);
        // the burst is S-01 opening with one photo request per person inside (40 by default), so a signed-in account
        // gets 240 a minute. Guests only sign in, register or open a link, 2 to 5 requests each, but many phones can
        // share one campus NAT address and the load test signs in 100 accounts from one host (tests/load), so a guest
        // IP gets 300 a minute.
        RateLimiter::for('api', function (Request $request) {
            $account = $request->user('staff') ?? $request->user('web');

            return $account
                ? Limit::perMinute(240)->by($account::class.'|'.$account->getAuthIdentifier())
                : Limit::perMinute(300)->by(IpKey::for($request->ip()));
        });
        // C-05 runs uncached queries over any range back to 2000 and the exports build whole files: one request per
        // filter change or click is far below these.
        RateLimiter::for('staff.statistics', fn (Request $request) => Limit::perMinute(30)
            ->by('staff.statistics|'.$request->user('staff')?->getAuthIdentifier()));
        RateLimiter::for('staff.export', fn (Request $request) => Limit::perMinute(10)
            ->by('staff.export|'.$request->user('staff')?->getAuthIdentifier()));

        RateLimiter::for('user.check-in', fn (Request $request) => Limit::perMinute(10)->by('check-in|'.$request->user('web')?->id));
        // Each photo update runs Imagick on up to 10 MB.
        RateLimiter::for('user.photo-update', fn (Request $request) => Limit::perMinute(10)->by('photo-update|'.$request->user('web')?->id));

        foreach (['user.password.email' => 10, 'user.password.validate' => 30, 'user.password.reset' => 10,
            'staff.invitation.validate' => 30, 'staff.invitation.accept' => 10, 'user.registration.athlete.validate' => 30,
            'user.registration.athlete.complete' => 10, 'user.athlete-link.validate' => 30, 'user.athlete-link.complete' => 10,
            'staff.password.email' => 10, 'staff.password.validate' => 30, 'staff.password.reset' => 10] as $name => $limit) {
            RateLimiter::for($name, fn (Request $request) => Limit::perMinute($limit)
                ->by($request->route()->getName().'|'.IpKey::for($request->ip())));
        }

        // Each invitation sends an email, so one Administrator cannot flood inboxes.
        RateLimiter::for('staff.invite', fn (Request $request) => Limit::perMinute(10)
            ->by('staff.invite|'.$request->user('staff')?->getAuthIdentifier()));
        // Sync now and the key replace call the store, and the replace checks the password.
        RateLimiter::for('staff.store-sync', fn (Request $request) => Limit::perMinute(5)
            ->by('staff.store-sync|'.$request->user('staff')?->getAuthIdentifier()));
    }
}
