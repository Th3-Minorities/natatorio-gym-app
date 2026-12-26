<?php

namespace App\Services;

use App\Models\RosterRecord;
use App\Support\RosterFields;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/**
 * Reads one sport's rows pasted from the department's list (E-196, #207) and says what saving them would do. A row is
 * a line with a name, a student number and an institutional email, split by tabs (a table copied from Word) or commas,
 * in any order. Nothing is saved here.
 */
class RosterPaste
{
    /** More than any sport's list; the whole roster is about 300 athletes. */
    public const MAX_ROWS = 500;

    /** What Word and other lists put inside a number: spaces, no-break spaces and the hyphen variants (U+2010 to U+2013). */
    private const NUMBER_SEPARATORS = '/[\s\x{00A0}\x{2010}-\x{2013}-]+/u';

    /** The words of a list's header row, in Spanish or English, without accents. "de" only joins them. */
    private const HEADER_WORDS = ['nombre', 'name', 'numero', 'num', 'estudiante', 'student', 'number', 'correo', 'email', 'institucional', 'deporte', 'sport', 'de'];

    /**
     * The row code for the first rule a field breaks; `*` covers any other rule. The rules are RosterFields', the ones
     * the one-at-a-time form uses.
     */
    private const CODES = [
        'name' => ['required' => 'name_missing', '*' => 'name_invalid'],
        'student_number' => ['required' => 'student_number_missing', '*' => 'student_number_digits'],
        'institutional_email' => ['required' => 'email_missing', 'ends_with' => 'email_not_institutional', '*' => 'email_invalid'],
    ];

    /**
     * @return list<array{line: int, name: ?string, student_number: ?string, institutional_email: ?string, result: string, errors: list<string>, athlete_id?: int, differences?: array<string, array{list: string, app: ?string}>, status?: string, same_as?: int}>
     */
    public function review(string $text, string $sport): array
    {
        $rows = [];
        foreach (preg_split('/\r\n|\r|\n/', $text) as $index => $line) {
            if (trim($line) !== '' && ! self::isHeader($line)) {
                $rows[] = $this->read($index + 1, $line);
            }
        }

        $valid = array_filter($rows, fn (array $row) => $row['errors'] === []);
        $byNumber = RosterRecord::query()->with('sports')->whereIn('student_number', array_column($valid, 'student_number'))->get()->keyBy('student_number');
        $byEmail = RosterRecord::query()->with('sports')->whereIn(DB::raw('lower(institutional_email)'), array_column($valid, 'institutional_email'))
            ->orderBy('id')->get()->unique(fn (RosterRecord $athlete) => mb_strtolower($athlete->institutional_email))
            ->keyBy(fn (RosterRecord $athlete) => mb_strtolower($athlete->institutional_email));

        // The line where each number and each email first appeared, so a later row with either is not saved twice.
        $firstNumber = $firstEmail = [];
        foreach ($rows as &$row) {
            if ($row['errors'] !== []) {
                $row['result'] = 'error';

                continue;
            }
            $number = $row['student_number'];
            $email = $row['institutional_email'];
            if (isset($firstNumber[$number])) {
                $row['result'] = 'repeated';
                $row['same_as'] = $firstNumber[$number];
            } elseif (isset($firstEmail[$email])) {
                // Another number with an email already seen: one email never belongs to two athletes.
                $row['result'] = 'repeated';
                $row['same_as'] = $firstEmail[$email];
            } else {
                $firstNumber[$number] = $firstEmail[$email] = $row['line'];
                // A row matches the roster by its number, or else by its email under another number.
                if ($athlete = $byNumber[$number] ?? $byEmail[$email] ?? null) {
                    // Only what saving would change is reported: an athlete with the same data is left out (#207).
                    $pasted = ['name' => $row['name'], 'sport' => $sport, 'student_number' => $number, 'institutional_email' => $email];
                    // The list's sport is one more for the athlete, so it differs only when they do not have it yet (#346).
                    $sports = $athlete->sportNames();
                    $current = ['sport' => in_array($sport, $sports, true) ? $sport : (implode(', ', $sports) ?: null)] + $athlete->only(array_keys($pasted));
                    $differences = [];
                    foreach ($pasted as $field => $value) {
                        if ($value !== $current[$field]) {
                            $differences[$field] = ['list' => $value, 'app' => $current[$field]];
                        }
                    }
                    $status = $athlete->removed_at === null ? 'active' : 'withdrawn';
                    // A withdrawn athlete on the coach's list is back (E-233): never left out, saving reinstates them.
                    if ($differences === [] && $status === 'active') {
                        $row['result'] = 'unchanged';

                        continue;
                    }
                    $row['result'] = 'different';
                    $row['athlete_id'] = $athlete->id;
                    $row['differences'] = $differences;
                    $row['status'] = $status;
                } else {
                    $row['result'] = 'new';
                }
            }
        }
        unset($row);

        return array_values(array_filter($rows, fn (array $row) => $row['result'] !== 'unchanged'));
    }

    /**
     * @param  list<array{result: string}>  $rows
     * @return array{new: int, different: int, repeated: int, error: int}
     */
    public static function counts(array $rows): array
    {
        $counts = ['new' => 0, 'different' => 0, 'repeated' => 0, 'error' => 0];
        foreach ($rows as $row) {
            $counts[$row['result']]++;
        }

        return $counts;
    }

    /** A header row has no @, no digit, and only header words: it is skipped, never reported. */
    private static function isHeader(string $line): bool
    {
        if (str_contains($line, '@') || preg_match('/[0-9]/', $line)) {
            return false;
        }
        $words = preg_split('/[^a-z]+/', mb_strtolower(Str::ascii($line)), -1, PREG_SPLIT_NO_EMPTY);

        return array_diff($words, ['de']) !== [] && array_diff($words, self::HEADER_WORDS) === [];
    }

    /** @return array{line: int, name: ?string, student_number: ?string, institutional_email: ?string, result: string, errors: list<string>} */
    private function read(int $line, string $text): array
    {
        $separator = str_contains($text, "\t") ? "\t" : ',';
        // A comma line is read as CSV, so a quoted name such as "Rivera, Ana" stays one cell.
        $split = $separator === "\t" ? explode("\t", $text) : str_getcsv($text, ',', '"', '');
        $cells = array_values(array_filter(array_map(fn (?string $cell) => trim((string) $cell), $split), fn (string $cell) => $cell !== ''));

        // Only a cell of exactly 9 digits is the student number (E-160). A cell of any other number of digits, a phone
        // for one, is never part of the name: it is dropped from the row and, with no 9-digit cell, makes it an error.
        $names = $numbers = $wrongLength = $emails = [];
        foreach ($cells as $cell) {
            $digits = (string) preg_replace(self::NUMBER_SEPARATORS, '', $cell);
            if (str_contains($cell, '@')) {
                $emails[] = mb_strtolower($cell);
            } elseif (preg_match('/^[0-9]{9}$/D', $digits)) {
                $numbers[] = $digits;
            } elseif (preg_match('/^[0-9]+$/D', $digits)) {
                $wrongLength[] = $digits;
            } else {
                $names[] = $cell;
            }
        }

        $row = [
            'line' => $line,
            'name' => $names === [] ? null : (string) preg_replace('/[\s\x{00A0}]+/u', ' ', implode(' ', $names)),
            'student_number' => $numbers[0] ?? null,
            'institutional_email' => $emails[0] ?? null,
            'result' => 'error',
            'errors' => [],
        ];
        if (count($numbers) > 1 || count($emails) > 1) {
            $row['errors'][] = 'columns';

            return $row;
        }

        $fields = array_keys(self::CODES);
        $validator = Validator::make(Arr::only($row, $fields), Arr::only(RosterFields::rules(), $fields));
        $failed = $validator->fails() ? $validator->failed() : [];
        foreach (self::CODES as $field => $codes) {
            if (! isset($failed[$field])) {
                continue;
            }
            $row['errors'][] = $field === 'student_number' && $wrongLength !== []
                ? $codes['*']
                : ($codes[Str::snake((string) array_key_first($failed[$field]))] ?? $codes['*']);
        }

        return $row;
    }
}
