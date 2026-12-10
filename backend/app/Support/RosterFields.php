<?php

namespace App\Support;

/**
 * The four fields of a roster record and their rules, kept in one place so the one-at-a-time form (A-05) and the
 * pasted rows (E-196, #207) accept exactly the same athletes.
 */
class RosterFields
{
    /**
     * @return array{name: list<string>, sport: list<string>, student_number: list<string>, institutional_email: list<string>}
     */
    public static function rules(): array
    {
        $domain = mb_strtolower((string) config('registration.institutional_email_domain'));

        return [
            'name' => ['bail', 'required', 'string', 'max:255'],
            'sport' => ['bail', 'required', 'string', 'max:50'],
            // E-160: exactly 9 digits, whatever the first ones are.
            'student_number' => ['bail', 'required', 'string', 'digits:9'],
            // The email is lowercased before it is checked (E-196): only institutional emails go on the roster.
            'institutional_email' => ['bail', 'required', 'string', 'email', 'max:255', 'ends_with:@'.$domain],
        ];
    }
}
