<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\EmailLink;
use App\Models\RosterRecord;
use App\Support\RosterFields;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Validator;

/**
 * An Administrator's edit of one roster athlete, the same from the A-05 form and from a pasted list (E-196, #207).
 */
class RosterEdit
{
    public function __construct(private AuditLog $log) {}

    /**
     * The rules the edit form checks: the fields, and no other athlete with the number or the email.
     *
     * @param  array{name: string, sports: list<string>, student_number: string, institutional_email: string}  $input
     */
    public function check(RosterRecord $athlete, array $input): void
    {
        $validator = Validator::make($input, RosterFields::rules());
        $validator->after(function ($validator) use ($athlete, $input) {
            RosterFields::checkSports($validator);
            if (! $validator->errors()->has('institutional_email') && RosterRecord::query()->whereKeyNot($athlete->id)
                ->whereRaw('lower(institutional_email) = ?', [mb_strtolower($input['institutional_email'])])->exists()) {
                $validator->addFailure('institutional_email', 'unique');
            }
        });
        $validator->validate();

        $other = RosterRecord::query()->where('student_number', $input['student_number'])->whereKeyNot($athlete->id)->first();
        if ($other) {
            throw new ApiException('roster_student_number_taken', 422, ['athlete' => ['id' => $other->id, 'name' => $other->name]]);
        }
    }

    /**
     * Saves the fields and writes one roster.update entry with only what changed.
     *
     * @param  array{name: string, sports: list<string>, student_number: string, institutional_email: string}  $input
     */
    public function update(RosterRecord $athlete, array $input): RosterRecord
    {
        $sports = RosterFields::holdSports($input['sports']);
        // Another edit of the same athlete waits here, so the two never add the same sport at once.
        $athlete = RosterRecord::query()->whereKey($athlete->id)->lockForUpdate()->firstOrFail();
        $before = RosterFields::values($athlete);
        $athlete->fill(Arr::except($input, 'sports'))->save();
        $athlete->sports()->sync($sports);
        // Read again by key, so the same sports sent in another order are no change.
        $after = RosterFields::values($athlete->load('sports'));
        $changed = array_filter($after, fn ($value, string $field) => $value !== $before[$field], ARRAY_FILTER_USE_BOTH);
        // Links sent to the old email, maybe a wrong one, must not create the account; a new one goes to
        // the new email (post-merge review of #157). Used links are history and stay.
        if (isset($changed['institutional_email'])) {
            EmailLink::query()->where('roster_record_id', $athlete->id)->whereNull('used_at')
                ->whereIn('purpose', ['athlete_registration', 'athlete_link'])->delete();
        }
        if ($changed !== []) {
            $this->log->record('roster.update', $athlete, array_intersect_key($before, $changed), $changed);
        }

        return $athlete;
    }
}
