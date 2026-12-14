<?php

namespace App\Models;

use App\Models\Concerns\SavesDatesInAppTimezone;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** The store's read-only key (#25). The key and secret are never serialized or returned by any route. */
#[Hidden(['consumer_key', 'consumer_secret'])]
class StoreConnection extends Model
{
    use SavesDatesInAppTimezone;

    protected function casts(): array
    {
        return [
            'consumer_key' => 'encrypted',
            'consumer_secret' => 'encrypted',
            'saved_at' => 'datetime',
            'last_error_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<StaffAccount, $this> */
    public function savedBy(): BelongsTo
    {
        return $this->belongsTo(StaffAccount::class, 'saved_by');
    }
}
