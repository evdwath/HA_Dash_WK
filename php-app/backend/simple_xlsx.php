<?php
declare(strict_types=1);

function xlsx_col_name(int $indexZeroBased): string {
    $name = '';
    $n = $indexZeroBased + 1;
    while ($n > 0) {
        $mod = ($n - 1) % 26;
        $name = chr(65 + $mod) . $name;
        $n = intdiv($n - $mod - 1, 26);
    }
    return $name;
}

function xlsx_esc(string $s): string {
    return htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
}

function xlsx_build_sheet_xml(array $rows): string {
    $xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
    foreach ($rows as $rIdx => $row) {
        $rNum = $rIdx + 1;
        $xml .= '<row r="' . $rNum . '">';
        foreach ($row as $cIdx => $val) {
            if ($val === null || $val === '') continue;
            $ref = xlsx_col_name($cIdx) . $rNum;
            if (is_int($val) || is_float($val)) {
                $xml .= '<c r="' . $ref . '"><v>' . $val . '</v></c>';
            } else {
                $xml .= '<c r="' . $ref . '" t="inlineStr"><is><t>' . xlsx_esc((string)$val) . '</t></is></c>';
            }
        }
        $xml .= '</row>';
    }
    $xml .= '</sheetData></worksheet>';
    return $xml;
}

function generate_excel_report(array $opts): string {
    $branding = $opts['branding'];
    $site = $opts['site'];
    $kpis = $opts['kpis'];
    $history = $opts['history'];
    $alarms = $opts['alarms'];
    $from = (int)$opts['from'];
    $to = (int)$opts['to'];
    $iso = static fn(int $ms): string => gmdate('Y-m-d H:i:s', (int)floor($ms / 1000));

    // Sheet 1: Summary & KPIs
    $sheet1 = [
        [$branding['company_name'], $branding['tagline'] ?? ''],
        ['Site', "{$site['name']} ({$site['code']})", 'Location', $site['location'] ?: 'N/A'],
        ['Report Window (UTC)', $iso($from) . ' to ' . $iso($to), 'Generated', $iso(now_ms())],
        [],
        ['Metric', 'Value', 'Notes'],
        ['Connectivity Uptime', $kpis['uptime_pct'] . '%', 'Based on site heartbeat'],
        ['VSD Pump Runtime', $kpis['pump_runtime_hours'] . ' hrs', $kpis['pump_starts'] . ' start cycles'],
        ['Pump Energy Consumed', $kpis['energy_kwh'] . ' kWh', ''],
    ];
    if ($kpis['water_pumped_m3'] !== null) {
        $sheet1[] = ['Water Meter Volume', $kpis['water_pumped_m3'] . ' m3', ''];
    }
    if ($kpis['avg_pressure_bar'] !== null) {
        $sheet1[] = ['Average Line Pressure', $kpis['avg_pressure_bar'] . ' bar', ''];
    }
    $sheet1[] = [];
    $sheet1[] = ['Sensor', 'Latest', 'Min', 'Avg', 'Max'];
    foreach ($kpis['sensor_stats'] as $s) {
        $sheet1[] = [
            $s['label'],
            $s['latest_val'],
            $s['min_val'] !== null ? trim($s['min_val'] . ' ' . $s['unit']) : '-',
            $s['avg_val'] !== null ? trim($s['avg_val'] . ' ' . $s['unit']) : '-',
            $s['max_val'] !== null ? trim($s['max_val'] . ' ' . $s['unit']) : '-',
        ];
    }

    // Sheet 2: Sensor Telemetry
    $tsSet = [];
    $lookup = [];
    foreach ($history as $s) {
        $m = [];
        foreach ($s['points'] as $pt) {
            $tsSet[$pt['ts']] = true;
            $m[$pt['ts']] = $pt['val'];
        }
        $lookup[(string)$s['sensor_id']] = $m;
    }
    $sortedTs = array_keys($tsSet);
    sort($sortedTs, SORT_NUMERIC);

    $sheet2Header = ['Timestamp (UTC)'];
    foreach ($history as $s) {
        $sheet2Header[] = $s['unit'] !== '' ? "{$s['label']} ({$s['unit']})" : $s['label'];
    }
    $sheet2 = [$sheet2Header];
    foreach ($sortedTs as $ts) {
        $row = [$iso((int)$ts)];
        foreach ($history as $s) {
            $row[] = $lookup[(string)$s['sensor_id']][$ts] ?? null;
        }
        $sheet2[] = $row;
    }

    // Sheet 3: Alarm Audit Log
    $sheet3 = [['Triggered (UTC)', 'Severity', 'Status', 'Type', 'Message', 'Trigger Value', 'Resolved (UTC)', 'Note']];
    foreach ($alarms as $a) {
        $sheet3[] = [
            $iso((int)$a['triggered_at']),
            $a['severity'],
            $a['status'],
            $a['alarm_type'],
            $a['message'],
            $a['trigger_value'] ?? '',
            $a['resolved_at'] !== null ? $iso((int)$a['resolved_at']) : '',
            $a['ack_note'] ?? '',
        ];
    }

    $tmp = tempnam(sys_get_temp_dir(), 'wp_xlsx_');
    $zip = new ZipArchive();
    $zip->open($tmp, ZipArchive::CREATE | ZipArchive::OVERWRITE);

    $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        . '<Default Extension="xml" ContentType="application/xml"/>'
        . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        . '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        . '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        . '<Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        . '</Types>');

    $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        . '</Relationships>');

    $zip->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        . '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>'
        . '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>'
        . '</Relationships>');

    $zip->addFromString('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        . '<sheets>'
        . '<sheet name="Summary &amp; KPIs" sheetId="1" r:id="rId1"/>'
        . '<sheet name="Sensor Telemetry" sheetId="2" r:id="rId2"/>'
        . '<sheet name="Alarm Audit Log" sheetId="3" r:id="rId3"/>'
        . '</sheets></workbook>');

    $zip->addFromString('xl/worksheets/sheet1.xml', xlsx_build_sheet_xml($sheet1));
    $zip->addFromString('xl/worksheets/sheet2.xml', xlsx_build_sheet_xml($sheet2));
    $zip->addFromString('xl/worksheets/sheet3.xml', xlsx_build_sheet_xml($sheet3));
    $zip->close();

    $bytes = file_get_contents($tmp);
    @unlink($tmp);
    return $bytes === false ? '' : $bytes;
}

function generate_csv_report(array $history): string {
    $tsSet = [];
    $lookup = [];
    foreach ($history as $s) {
        $m = [];
        foreach ($s['points'] as $pt) {
            $tsSet[$pt['ts']] = true;
            $m[$pt['ts']] = $pt['val'];
        }
        $lookup[(string)$s['sensor_id']] = $m;
    }
    $sortedTs = array_keys($tsSet);
    sort($sortedTs, SORT_NUMERIC);

    $fp = fopen('php://temp', 'r+');
    $header = ['timestamp_utc'];
    foreach ($history as $s) {
        $header[] = $s['unit'] !== '' ? "{$s['sensor_key']} ({$s['unit']})" : $s['sensor_key'];
    }
    fputcsv($fp, $header, ',', '"', '');

    foreach ($sortedTs as $ts) {
        $row = [gmdate('Y-m-d H:i:s', (int)floor(((int)$ts) / 1000))];
        foreach ($history as $s) {
            $row[] = $lookup[(string)$s['sensor_id']][$ts] ?? '';
        }
        fputcsv($fp, $row, ',', '"', '');
    }

    rewind($fp);
    $csv = stream_get_contents($fp);
    fclose($fp);
    return $csv === false ? '' : $csv;
}
