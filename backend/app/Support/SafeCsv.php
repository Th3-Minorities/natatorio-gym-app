<?php

namespace App\Support;

/** CSV rows that a spreadsheet opens as plain text. */
final class SafeCsv
{
    /** A cell that starts with = + - @, a tab or a carriage return gets a leading ' so a spreadsheet does not run it as a formula. */
    public static function put($handle, array $row): void
    {
        fputcsv($handle, array_map(
            fn ($cell) => is_string($cell) && preg_match('/^[=+\-@\t\r]/', $cell) ? "'{$cell}" : $cell,
            $row,
        ), escape: '');
    }
}
