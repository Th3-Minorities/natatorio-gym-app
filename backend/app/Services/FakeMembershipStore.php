<?php

namespace App\Services;

use App\Models\ImportedMembership;

/** Used while no store key is saved, and in tests. Never performs a network request. */
class FakeMembershipStore implements MembershipStore
{
    public function find(string $authorizationNumber, float $seconds): ?ImportedMembership
    {
        return null;
    }
}
