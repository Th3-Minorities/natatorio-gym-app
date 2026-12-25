<?php

namespace App\Providers;

use App\Models\StoreConnection;
use App\Services\FakeMembershipStore;
use App\Services\MembershipStore;
use App\Services\WooCommerceMembershipStore;
use Illuminate\Support\ServiceProvider;

class RegistrationServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // The real store once an Administrator saved its key; before that (and in tests) nothing asks the network.
        $this->app->bind(MembershipStore::class, fn ($app) => StoreConnection::query()->exists()
            ? $app->make(WooCommerceMembershipStore::class)
            : new FakeMembershipStore);
    }
}
