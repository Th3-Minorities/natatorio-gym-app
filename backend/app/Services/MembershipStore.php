<?php

namespace App\Services;

use App\Models\ImportedMembership;

interface MembershipStore
{
    /** @param  float  $seconds  the most this ask may take, network included */
    public function find(string $authorizationNumber, float $seconds): ?ImportedMembership;
}
