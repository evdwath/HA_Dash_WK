<?php
declare(strict_types=1);

require_once __DIR__ . '/../kpi.php';
require_once __DIR__ . '/../history.php';
require_once __DIR__ . '/../simple_pdf.php';
require_once __DIR__ . '/../simple_xlsx.php';

function prepare_report_context(array $user): array {
    $body = read_json_body();
    $siteId = (string)($body['siteId'] ?? '');
    $from = (int)($body['from'] ?? 0);
    $to = (int)($body['to'] ?? 0);
    $rawInterval = (string)($body['interval'] ?? '1h');
    $interval = in_array($rawInterval, ['raw', '5m', '1h', '1d'], true) ? $rawInterval : '1h';
    $sensorIds = isset($body['sensorIds']) && is_array($body['sensorIds']) ? $body['sensorIds'] : null;
    $sections = isset($body['sections']) && is_array($body['sections'])
        ? $body['sections']
        : ['kpis' => true, 'charts' => true, 'sensorTable' => true, 'alarms' => true];

    if ($siteId === '' || $from <= 0 || $to <= $from) {
        json_error('Invalid report site or date range', 400);
    }
    if (!can_user_access_site($user, $siteId)) {
        json_error('Forbidden', 403);
    }

    $site = db_query_one('SELECT * FROM sites WHERE id = ? AND is_active = 1', [$siteId]);
    if ($site === null) {
        json_error('Site not found', 404);
    }

    $branding = get_branding();
    $allSensors = db_query('SELECT * FROM sensors WHERE site_id = ? AND is_enabled = 1 ORDER BY sort_order ASC', [$siteId]);
    $hiddenMap = array_flip(get_hidden_sensor_ids_for_user($user, $siteId));
    $requestedMap = ($sensorIds !== null && count($sensorIds) > 0) ? array_flip(array_filter($sensorIds, 'is_string')) : null;

    $permittedSensors = array_values(array_filter(
        $allSensors,
        static fn(array $s): bool => !isset($hiddenMap[(string)$s['id']]) && ($requestedMap === null || isset($requestedMap[(string)$s['id']]))
    ));

    $alarms = db_query(
        'SELECT * FROM alarm_events WHERE site_id = ? AND triggered_at >= ? AND triggered_at <= ? ORDER BY triggered_at DESC',
        [$siteId, $from, $to]
    );

    $kpis = compute_site_kpis($siteId, $permittedSensors, $from, $to);
    $history = query_sensor_history($siteId, $permittedSensors, $from, $to, $interval);

    return [
        'branding' => $branding,
        'site' => $site,
        'kpis' => $kpis,
        'history' => $history,
        'alarms' => $alarms,
        'from' => $from,
        'to' => $to,
        'sections' => $sections,
    ];
}

function handle_report_routes(string $method, string $path): never {
    if ($method !== 'POST') {
        json_error('Method not allowed', 405);
    }
    $user = require_auth();
    $ctx = prepare_report_context($user);
    $dateTag = gmdate('Y-m-d');
    $code = strtolower((string)$ctx['site']['code']);

    if ($path === '/api/reports/pdf') {
        $bytes = generate_branded_pdf_report($ctx);
        header('Content-Type: application/pdf');
        header('Content-Disposition: attachment; filename="' . $code . '-report-' . $dateTag . '.pdf"');
        header('Cache-Control: no-store');
        echo $bytes;
        exit;
    }

    if ($path === '/api/reports/excel') {
        $bytes = generate_excel_report($ctx);
        header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        header('Content-Disposition: attachment; filename="' . $code . '-telemetry-' . $dateTag . '.xlsx"');
        header('Cache-Control: no-store');
        echo $bytes;
        exit;
    }

    if ($path === '/api/reports/csv') {
        $csv = generate_csv_report($ctx['history']);
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="' . $code . '-telemetry-' . $dateTag . '.csv"');
        header('Cache-Control: no-store');
        echo $csv;
        exit;
    }

    json_error('Not found', 404);
}
