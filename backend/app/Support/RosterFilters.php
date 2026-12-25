<?php

namespace App\Support;

use App\Models\RosterRecord;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Validation\Rule;

/**
 * The filters of the roster table, in one place so the download with filters has exactly the athletes the table shows
 * (REQ-F-100, #346).
 */
class RosterFilters
{
    /** @return array<string, list<mixed>> */
    public static function rules(): array
    {
        return [
            'status' => ['sometimes', 'string', Rule::in(['active', 'withdrawn', 'all'])],
            'search' => ['sometimes', 'nullable', 'string', 'max:255'],
            // The athletes who have this sport, exactly as the list writes it, or the ones with no sport (#346).
            'sport' => ['sometimes', 'nullable', 'string', 'max:50'],
            'no_sport' => ['sometimes', 'boolean'],
        ];
    }

    /**
     * The roster with the filters on, in the order the table shows it. No filter at all is the whole roster.
     *
     * @param  array{status?: string, search?: ?string, sport?: ?string, no_sport?: bool}  $input
     * @return Builder<RosterRecord>
     */
    public static function query(array $input): Builder
    {
        $status = $input['status'] ?? 'all';
        $search = trim((string) ($input['search'] ?? ''));
        $noSport = (bool) ($input['no_sport'] ?? false);
        $sport = $noSport ? null : ($input['sport'] ?? null);

        return RosterRecord::query()->with('sports')
            ->when($status === 'active', fn (Builder $query) => $query->whereNull('removed_at'))
            ->when($status === 'withdrawn', fn (Builder $query) => $query->whereNotNull('removed_at'))
            ->when($search !== '', fn (Builder $query) => self::search($query, $search))
            ->when($noSport, fn (Builder $query) => $query->whereDoesntHave('sports'))
            ->when($sport !== null, fn (Builder $query) => $query->whereHas('sports', fn (Builder $query) => $query->where('name', $sport)))
            ->orderBy('name')->orderBy('id');
    }

    /** Name in any case, or part of the student number. % and _ are searched as plain text. */
    private static function search(Builder $query, string $text): void
    {
        $like = '%'.addcslashes($text, '\\%_').'%';
        $query->where(fn (Builder $query) => $query->where('name', 'ilike', $like)->orWhere('student_number', 'like', $like));
    }
}
