<?php

namespace App\Services;

use App\Models\RosterRecord;

/**
 * Reads one sport's rows pasted from the department's list (E-196, #207) and says what saving them would do. A row is
 * a line with a name, a student number and an institutional email, split by tabs (a table copied from Word) or commas,
 * in any order. Nothing is saved here.
 */
class RosterPaste
{
    /** More than any sport's list; the whole roster is about 300 athletes. */
    public const MAX_ROWS = 500;

    /**
     * @return list<array{line: int, name: ?string, student_number: ?string, institutional_email: ?string, result: string, errors: list<string>, athlete?: array<string, string>, same_as?: int}>
     */
    public function review(string $text): array
    {
        $rows = [];
        foreach (preg_split('/\r\n|\r|\n/', $text) as $index => $line) {
            if (trim($line) !== '') {
                $rows[] = $this->read($index + 1, $line);
            }
        }

        $numbers = array_values(array_filter(array_column(array_filter($rows, fn (array $row) => $row['errors'] === []), 'student_number')));
        $existing = RosterRecord::query()->whereIn('student_number', $numbers)->get()->keyBy('student_number');

        $first = [];
        foreach ($rows as &$row) {
            if ($row['errors'] !== []) {
                $row['result'] = 'error';
            } elseif (isset($first[$row['student_number']])) {
                $row['result'] = 'repeated';
                $row['same_as'] = $first[$row['student_number']];
            } elseif ($athlete = $existing[$row['student_number']] ?? null) {
                $first[$row['student_number']] = $row['line'];
                $row['result'] = 'on_roster';
                $row['athlete'] = ['name' => $athlete->name, 'sport' => $athlete->sport, 'status' => $athlete->removed_at === null ? 'active' : 'withdrawn'];
            } else {
                $first[$row['student_number']] = $row['line'];
                $row['result'] = 'new';
            }
        }

        return $rows;
    }

    /**
     * @param  list<array{result: string}>  $rows
     * @return array{new: int, on_roster: int, repeated: int, error: int}
     */
    public static function counts(array $rows): array
    {
        $counts = ['new' => 0, 'on_roster' => 0, 'repeated' => 0, 'error' => 0];
        foreach ($rows as $row) {
            $counts[$row['result']]++;
        }

        return $counts;
    }

    /** @return array{line: int, name: ?string, student_number: ?string, institutional_email: ?string, result: string, errors: list<string>} */
    private function read(int $line, string $text): array
    {
        $separator = str_contains($text, "\t") ? "\t" : ',';
        $cells = array_values(array_filter(array_map('trim', explode($separator, $text)), fn (string $cell) => $cell !== ''));

        $names = $numbers = $emails = [];
        foreach ($cells as $cell) {
            $digits = preg_replace('/[\s-]+/', '', $cell);
            if (str_contains($cell, '@')) {
                $emails[] = mb_strtolower($cell);
            } elseif (preg_match('/^\d+$/D', $digits)) {
                $numbers[] = $digits;
            } else {
                $names[] = $cell;
            }
        }

        $row = [
            'line' => $line,
            'name' => $names === [] ? null : mb_substr(implode(' ', $names), 0, 255),
            'student_number' => $numbers[0] ?? null,
            'institutional_email' => $emails[0] ?? null,
            'result' => 'error',
            'errors' => [],
        ];
        if (count($numbers) > 1 || count($emails) > 1) {
            $row['errors'][] = 'columns';

            return $row;
        }
        if ($row['name'] === null) {
            $row['errors'][] = 'name_missing';
        }
        if ($row['student_number'] === null) {
            $row['errors'][] = 'student_number_missing';
        } elseif (strlen($row['student_number']) !== 9) {
            // E-160: exactly 9 digits.
            $row['errors'][] = 'student_number_digits';
        }
        $email = $row['institutional_email'];
        if ($email === null || mb_strlen($email) > 255 || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            $row['errors'][] = 'email_missing';
        } elseif (! str_ends_with($email, '@'.mb_strtolower((string) config('registration.institutional_email_domain')))) {
            $row['errors'][] = 'email_not_institutional';
        }

        return $row;
    }
}
