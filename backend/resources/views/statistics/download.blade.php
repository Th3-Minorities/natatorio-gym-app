{{-- The PDF statistics report (REQ-F-101, E-141). Dompdf reads this page with remote files and PHP turned off; every
     value is escaped. The charts are SVG images that the controller draws; the footer is added on each page after the
     layout, in the controller. --}}
@php
    $number = fn ($value) => $value === null ? $texts['not_available'] : (is_float($value) && floor($value) !== $value
        ? rtrim(rtrim(number_format($value, 2), '0'), '.')
        : number_format($value));
    $percent = fn (int $value, int $total) => $total > 0 ? number_format($value / $total * 100, 1).'%' : '0%';
    $groupTotal = array_sum(array_column($groups, 'visits'));
    // A visit counts in each sport of the athlete, so the total is the athletes' visits and not the sum of the rows.
    $sportTotal = $data['member_visits']['athlete'];
    $periodWord = $monthly ? 'month' : 'day';
@endphp
<!DOCTYPE html>
<html lang="{{ $locale }}">
<head>
    <meta charset="utf-8">
    <title>{{ $texts['title'] }}</title>
    <style>
        @page { margin: 50pt 54pt 64pt; }
        body { font-family: Helvetica, sans-serif; font-size: 9pt; line-height: 1.35; color: #1f2420; }
        .brand { font-size: 7pt; letter-spacing: 0.08em; text-transform: uppercase; color: #2f6a3a; font-weight: bold; }
        .kicker { font-size: 8pt; color: #6b7066; margin-top: 14pt; }
        h1 { font-size: 20pt; line-height: 1.1; margin: 2pt 0 3pt; font-weight: bold; }
        .subtitle { font-size: 11pt; color: #3d4238; margin: 0; }
        .rule { border-top: 1.2pt solid #1f2420; margin: 12pt 0 8pt; }
        .meta { width: 100%; border-collapse: collapse; font-size: 8pt; }
        .meta td { padding: 1.5pt 0; vertical-align: top; }
        .meta .key { color: #6b7066; width: 58pt; }
        h2 { font-size: 10.5pt; margin: 20pt 0 8pt; padding-bottom: 3pt; border-bottom: 0.5pt solid #c9ccc0; }
        .kpis { width: 100%; border-collapse: collapse; }
        .kpis td { width: 25%; padding: 2pt 10pt 2pt 10pt; border-left: 0.5pt solid #c9ccc0; vertical-align: top; }
        .kpis td.first { border-left: 0; padding-left: 0; }
        .kpis .value { font-size: 19pt; font-weight: bold; line-height: 1.1; }
        .kpis .name { font-size: 7.5pt; color: #6b7066; margin-top: 2pt; }
        .caption { font-size: 8pt; color: #6b7066; margin: -4pt 0 4pt; }
        .note { font-size: 7.5pt; color: #6b7066; margin: 3pt 0 0; }
        .empty { color: #6b7066; font-style: italic; margin: 0; }
        table.data { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
        table.data th { font-size: 7pt; text-transform: uppercase; letter-spacing: 0.05em; color: #4a4f45; text-align: left;
            font-weight: bold; padding: 0 6pt 3pt 0; border-bottom: 0.8pt solid #1f2420; }
        table.data td { padding: 3.5pt 6pt 3.5pt 0; border-bottom: 0.4pt solid #e1e3da; vertical-align: top; }
        table.data .num { text-align: right; padding-right: 0; padding-left: 6pt; white-space: nowrap; }
        table.data tr.total td { border-top: 0.8pt solid #1f2420; border-bottom: 0; font-weight: bold; }
        table.data .aside { display: block; font-size: 7pt; color: #6b7066; }
        .figure { page-break-inside: avoid; margin-bottom: 4pt; }
        .figure img { width: 504pt; height: 168pt; }
        .keep { page-break-inside: avoid; }
        table.data th.num, table.data td.num { width: 90pt; }
        ol.notes { margin: 0; padding-left: 12pt; font-size: 8pt; color: #3d4238; }
        ol.notes li { margin-bottom: 3pt; }
    </style>
</head>
<body>
    <div class="brand">{{ $texts['brand'] }}</div>
    <div class="kicker">{{ $texts['report'] }}</div>
    <h1>{{ $texts['title'] }}</h1>
    <p class="subtitle">{{ $range_long }}</p>
    <div class="rule"></div>
    <table class="meta">
        <tr>
            <td class="key">{{ $texts['period'] }}</td><td>{{ $period }}</td>
            <td class="key">{{ $texts['generated'] }}</td><td>{{ $made }}</td>
        </tr>
        <tr>
            <td class="key">{{ $texts['source'] }}</td><td colspan="3">{{ $source }}</td>
        </tr>
        <tr>
            <td class="key">{{ $texts['paper_log'] }}</td><td colspan="3">{{ $paper }}</td>
        </tr>
    </table>

    <h2>{{ $texts['summary'] }}</h2>
    <table class="kpis">
        <tr>
            @foreach ($metrics as $label => $value)
                <td class="{{ $loop->first ? 'first' : '' }}">
                    <div class="value">{{ $number($value) }}</div>
                    <div class="name">{{ $label }}</div>
                </td>
            @endforeach
        </tr>
    </table>
    @if ($data['visits'] === 0)
        <p class="note">{{ $texts['no_check_ins'] }}</p>
    @endif

    <div class="keep">
        <h2>{{ $texts['usage'] }}</h2>
        <table class="data">
            <thead>
                <tr><th>{{ $texts['indicator'] }}</th><th>{{ $texts['result'] }}</th><th class="num">{{ $texts['visits'] }}</th></tr>
            </thead>
            <tbody>
                @foreach ($highlights as $highlight)
                    <tr>
                        <td>{{ $highlight['label'] }}</td>
                        <td>
                            {{ $highlight['value'] }}
                            @if ($highlight['tied'] !== '')
                                <span class="aside">{{ $highlight['tied'] }}</span>
                            @endif
                        </td>
                        <td class="num">{{ $highlight['visits'] === null ? '' : $number($highlight['visits']) }}</td>
                    </tr>
                @endforeach
            </tbody>
        </table>
    </div>

    {{-- Each heading stays on the page of its chart. --}}
    <div class="figure">
        <h2>{{ $monthly ? $texts['visits_by_month'] : $texts['visits_by_day'] }}</h2>
        <img src="{{ $charts['visits'] }}" alt="">
    </div>

    <div class="figure">
        <h2>{{ $texts['peak_by_'.$periodWord] }}</h2>
        <p class="caption">{{ $texts['peak_basis_'.$periodWord] }}</p>
        <img src="{{ $charts['peak'] }}" alt="">
    </div>

    <div class="figure">
        <h2>{{ $texts['visits_by_hour'] }}</h2>
        <p class="caption">{{ $texts['hour_basis'] }}</p>
        <img src="{{ $charts['hours'] }}" alt="">
    </div>

    <div class="keep">
        <h2>{{ $texts['visits_by_group'] }}</h2>
        <table class="data">
            <thead>
                <tr><th>{{ $texts['member_group'] }}</th><th class="num">{{ $texts['visits'] }}</th><th class="num">{{ $texts['share'] }}</th></tr>
            </thead>
            <tbody>
                @foreach ($groups as $row)
                    <tr><td>{{ $row['label'] }}</td><td class="num">{{ $number($row['visits']) }}</td><td class="num">{{ $percent($row['visits'], $groupTotal) }}</td></tr>
                @endforeach
                <tr class="total"><td>{{ $texts['total'] }}</td><td class="num">{{ $number($groupTotal) }}</td><td class="num">{{ $percent($groupTotal, $groupTotal) }}</td></tr>
            </tbody>
        </table>
    </div>

    <div class="keep">
        <h2>{{ $texts['visits_by_sport'] }}</h2>
        @if ($sports === [])
            <p class="empty">{{ $texts['no_sports'] }}</p>
        @else
            <p class="caption">{{ $texts['sport_basis'] }}</p>
            <table class="data">
                <thead>
                    <tr><th>{{ $texts['sport'] }}</th><th class="num">{{ $texts['visits'] }}</th><th class="num">{{ $texts['share'] }}</th></tr>
                </thead>
                <tbody>
                    @foreach ($sports as $row)
                        <tr><td>{{ $row['label'] }}</td><td class="num">{{ $number($row['visits']) }}</td><td class="num">{{ $percent($row['visits'], $sportTotal) }}</td></tr>
                    @endforeach
                    <tr class="total"><td>{{ $texts['total'] }}</td><td class="num">{{ $number($sportTotal) }}</td><td class="num">{{ $percent($sportTotal, $sportTotal) }}</td></tr>
                </tbody>
            </table>
        @endif
    </div>

    <div class="appendix">
        <h2>{{ $texts['appendix_periods_'.$periodWord] }}</h2>
        <table class="data">
            <thead>
                <tr>
                    <th>{{ $monthly ? $texts['month_column'] : $texts['date_column'] }}</th>
                    <th class="num">{{ $texts['visits'] }}</th>
                    <th class="num">{{ $texts['maximum_occupancy'] }}</th>
                </tr>
            </thead>
            <tbody>
                @foreach ($periods as $row)
                    <tr><td>{{ $row['label'] }}</td><td class="num">{{ $number($row['visits']) }}</td><td class="num">{{ $number($row['peak']) }}</td></tr>
                @endforeach
                <tr class="total"><td>{{ $texts['total'] }}</td><td class="num">{{ $number($data['visits']) }}</td><td class="num"></td></tr>
            </tbody>
        </table>

        <div class="keep">
            <h2>{{ $texts['appendix_hours'] }}</h2>
            <table class="data">
                <thead>
                    <tr><th>{{ $texts['hour'] }}</th><th class="num">{{ $texts['visits'] }}</th></tr>
                </thead>
                <tbody>
                    @foreach ($hours as $row)
                        <tr><td>{{ $row['label'] }}</td><td class="num">{{ $number($row['visits']) }}</td></tr>
                    @endforeach
                    <tr class="total"><td>{{ $texts['total'] }}</td><td class="num">{{ $number(array_sum(array_column($hours, 'visits'))) }}</td></tr>
                </tbody>
            </table>
        </div>

        <div class="keep">
            <h2>{{ $texts['notes'] }}</h2>
            <ol class="notes">
                <li>{{ $source }}.</li>
                <li>{{ $texts['hour_basis'] }}</li>
                <li>{{ $texts['average_basis'] }}</li>
                <li>{{ $texts['quiet_basis'] }}</li>
                @if ($data['paper'] && $data['paper_visits'] > 0)
                    <li>{{ $texts['paper_basis'] }}</li>
                @endif
                @if ($data['unique_people'] === null)
                    <li>{{ $texts['old_totals'] }}</li>
                @endif
            </ol>
        </div>
    </div>
</body>
</html>
