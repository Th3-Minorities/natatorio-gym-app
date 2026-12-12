<?php

namespace App\Providers;

use App\Support\GymBoundary;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        GymBoundary::assertNearTheGym();

        RateLimiter::for('user.check-in', fn (Request $request) => Limit::perMinute(10)->by('check-in|'.$request->user('web')?->id));
        // Each photo update runs Imagick on up to 10 MB.
        RateLimiter::for('user.photo-update', fn (Request $request) => Limit::perMinute(10)->by('photo-update|'.$request->user('web')?->id));

        foreach (['user.password.email' => 10, 'user.password.validate' => 30, 'user.password.reset' => 10,
            'staff.invitation.validate' => 30, 'staff.invitation.accept' => 10, 'user.registration.athlete.validate' => 30,
            'user.registration.athlete.complete' => 10, 'user.athlete-link.validate' => 30, 'user.athlete-link.complete' => 10,
            'staff.password.email' => 10, 'staff.password.validate' => 30, 'staff.password.reset' => 10] as $name => $limit) {
            RateLimiter::for($name, fn (Request $request) => Limit::perMinute($limit)
                ->by($request->route()->getName().'|'.$request->ip()));
        }

        // Each invitation sends an email, so one Administrator cannot flood inboxes.
        RateLimiter::for('staff.invite', fn (Request $request) => Limit::perMinute(10)
            ->by('staff.invite|'.$request->user('staff')?->getAuthIdentifier()));
        // Sync now and the key replace call the store, and the replace checks the password.
        RateLimiter::for('staff.store-sync', fn (Request $request) => Limit::perMinute(5)
            ->by('staff.store-sync|'.$request->user('staff')?->getAuthIdentifier()));
    }
}
