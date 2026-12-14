<?php

namespace App\Support;

use App\Models\Sport;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * The four fields of a roster record and their rules, kept in one place so the one-at-a-time form (A-05) and the
 * pasted rows (E-196, #207) accept exactly the same athletes.
 */
class RosterFields
{
    /**
     * @return array{name: list<mixed>, sport: list<mixed>, student_number: list<string>, institutional_email: list<string>}
     */
    public static function rules(): array
    {
        $domain = mb_strtolower((string) config('registration.institutional_email_domain'));

        return [
            'name' => ['bail', 'required', 'string', 'max:255'],
            // A sport from the list, exactly as the list writes it (#346).
            'sport' => ['bail', 'required', 'string', 'max:50', Rule::exists('sports', 'name')],
            // E-160: exactly 9 digits, whatever the first ones are.
            'student_number' => ['bail', 'required', 'string', 'digits:9'],
            // The email is lowercased before it is checked (E-196): only institutional emails go on the roster.
            'institutional_email' => ['bail', 'required', 'string', 'email', 'max:255', 'ends_with:@'.$domain],
        ];
    }

    /**
     * Inside the save's transaction: keeps the sport on the list until the save commits. A removal at the same moment
     * either waits and then clears this athlete too, or goes first and the save is refused like an unknown sport.
     */
    public static function holdSport(string $sport): void
    {
        if (Sport::query()->where('name', $sport)->sharedLock()->first(['id']) === null) {
            $failed = Validator::make([], []);
            $failed->addFailure('sport', 'exists');
            throw new ValidationException($failed);
        }
    }
}
