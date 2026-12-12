<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\EmailLink;
use App\Models\RosterRecord;
use App\Support\RosterFields;
use Illuminate\Support\Facades\Validator;

/**
 * An Administrator's edit of one roster athlete, the same from the A-05 form and from a pasted list (E-196, #207).
 */
class RosterEdit
{
    private const FIELDS = ['name', 'sport', 'student_number', 'institutional_email'];

    public function __construct(private AuditLog $log) {}

    /**
     * The rules the edit form checks: the four fields, and no other athlete with the number or the email.
     *
     * @param  array{name: string, sport: string, student_number: string, institutional_email: string}  $input
     */
    public function check(RosterRecord $athlete, array $input): void
    {
        $validator = Validator::make($input, RosterFields::rules());
        $validator->after(function ($validator) use ($athlete, $input) {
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
     * @param  array<string, string>  $input
     */
    public function update(RosterRecord $athlete, array $input): RosterRecord
    {
        $before = $athlete->only(self::FIELDS);
        $athlete->fill($input)->save();
        $changed = array_flip(array_keys(array_diff_assoc($athlete->only(self::FIELDS), $before)));
        // Links sent to the old email, maybe a wrong one, must not create the account; a new one goes to
        // the new email (post-merge review of #157). Used links are history and stay.
        if (isset($changed['institutional_email'])) {
            EmailLink::query()->where('roster_record_id', $athlete->id)->whereNull('used_at')
                ->whereIn('purpose', ['athlete_registration', 'athlete_link'])->delete();
        }
        if ($changed !== []) {
            $this->log->record('roster.update', $athlete, array_intersect_key($before, $changed),
                array_intersect_key($athlete->only(self::FIELDS), $changed));
        }

        return $athlete;
    }
}
