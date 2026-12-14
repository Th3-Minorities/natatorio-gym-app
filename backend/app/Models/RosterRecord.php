<?php

namespace App\Models;

use App\Models\Concerns\SavesDatesInAppTimezone;
use Database\Factories\RosterRecordFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/**
 * The department's one list of athletes. A removed athlete keeps the row with removed_at set (D16). An athlete can
 * have several sports, or none once theirs were removed from the list (#346).
 */
#[Fillable(['student_number', 'name', 'institutional_email', 'removed_at'])]
class RosterRecord extends Model
{
    /** @use HasFactory<RosterRecordFactory> */
    use HasFactory, SavesDatesInAppTimezone;

    /** What a visit stores, and the roster file shows, for an athlete with no sport. */
    public const NO_SPORT = 'Sin deporte';

    protected function casts(): array
    {
        return ['removed_at' => 'datetime'];
    }

    /** @return BelongsToMany<Sport, $this> */
    public function sports(): BelongsToMany
    {
        // By the key, like the list of sports.
        return $this->belongsToMany(Sport::class, 'athlete_sports')->orderBy('sports.key');
    }

    /** @return list<string> */
    public function sportNames(): array
    {
        return $this->sports->pluck('name')->all();
    }
}
