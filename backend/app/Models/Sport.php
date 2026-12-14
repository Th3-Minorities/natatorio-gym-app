<?php

namespace App\Models;

use App\Models\Concerns\SavesDatesInAppTimezone;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Support\Str;

/**
 * A sport an athlete can have on the roster. The presets come with the app and are never removed; an Administrator
 * adds and removes the others.
 */
#[Fillable(['name', 'key', 'preset'])]
class Sport extends Model
{
    use SavesDatesInAppTimezone;

    protected function casts(): array
    {
        return ['preset' => 'boolean'];
    }

    /** @return BelongsToMany<RosterRecord, $this> */
    public function athletes(): BelongsToMany
    {
        return $this->belongsToMany(RosterRecord::class, 'athlete_sports');
    }

    /** The name as it is saved: no spaces at the ends, one space between words. */
    public static function clean(string $name): string
    {
        return (string) preg_replace('/\s+/u', ' ', trim($name));
    }

    /**
     * What makes two names the same sport: case, accents and spaces do not count. The multiplication sign is read as an
     * x first ("5×5" is "5x5"), since the ASCII spelling would drop it.
     */
    public static function keyFor(string $name): string
    {
        return self::clean(mb_strtolower(Str::ascii(str_replace('×', 'x', $name))));
    }
}
