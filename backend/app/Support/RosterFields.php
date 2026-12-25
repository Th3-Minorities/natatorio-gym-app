<?php

namespace App\Support;

use App\Models\RosterRecord;
use App\Models\Sport;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Illuminate\Validation\Validator as ValidatorInstance;

/**
 * The four fields of a roster record and their rules, kept in one place so the one-at-a-time form (A-05) and the
 * pasted rows (E-196, #207) accept exactly the same athletes.
 */
class RosterFields
{
    /**
     * @return array{name: list<mixed>, sports: list<string>, student_number: list<string>, institutional_email: list<string>}
     */
    public static function rules(): array
    {
        $domain = mb_strtolower((string) config('registration.institutional_email_domain'));

        return [
            'name' => ['bail', 'required', 'string', 'max:255'],
            // At least one sport; checkSports() looks at the names.
            'sports' => ['bail', 'required', 'array', 'max:100'],
            // E-160: exactly 9 digits, whatever the first ones are.
            'student_number' => ['bail', 'required', 'string', 'digits:9'],
            // The email is lowercased before it is checked (E-196): only institutional emails go on the roster.
            'institutional_email' => ['bail', 'required', 'string', 'email', 'max:255', 'ends_with:@'.$domain],
        ];
    }

    /** @return list<mixed> one sport from the list, exactly as the list writes it (#346) */
    public static function sport(): array
    {
        return ['bail', 'required', 'string', 'max:50', Rule::exists('sports', 'name')];
    }

    /** Checks the names together, so an error is the field's and never one of sports.0. */
    public static function checkSports(ValidatorInstance $validator): void
    {
        if ($validator->errors()->has('sports')) {
            return;
        }
        $sports = $validator->getData()['sports'];
        $failed = match (true) {
            array_filter($sports, is_string(...)) !== $sports => 'string',
            count(array_unique($sports)) < count($sports) => 'distinct',
            Sport::query()->whereIn('name', $sports)->count() < count($sports) => 'exists',
            default => null,
        };
        if ($failed !== null) {
            $validator->addFailure('sports', $failed);
        }
    }

    /**
     * Inside the save's transaction: keeps the sports on the list until the save commits. A removal at the same moment
     * either waits and then clears this athlete too, or goes first and the save is refused like an unknown sport.
     *
     * @param  list<string>  $names  with no repeats
     * @return list<int> their ids
     */
    public static function holdSports(array $names, string $field = 'sports'): array
    {
        $ids = Sport::query()->whereIn('name', $names)->sharedLock()->pluck('id')->all();
        if (count($ids) < count($names)) {
            $failed = Validator::make([], []);
            $failed->addFailure($field, 'exists');
            throw new ValidationException($failed);
        }

        return $ids;
    }

    /** @return array{name: string, sports: list<string>, student_number: string, institutional_email: string} */
    public static function values(RosterRecord $athlete): array
    {
        return [
            'name' => $athlete->name, 'sports' => $athlete->sportNames(),
            'student_number' => $athlete->student_number, 'institutional_email' => $athlete->institutional_email,
        ];
    }
}
