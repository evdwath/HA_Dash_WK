<?php
declare(strict_types=1);

require_once __DIR__ . '/../kpi.php';
require_once __DIR__ . '/../history.php';

function handle_dashboard_routes(string $method, string $path): never {
    $user = require_auth();

    if ($path === '/api/dashboard/live' && $method === 'GET') {
        $sites = get_permitted_sites_for_user($user);
        $branding = get_branding();
        $sitePayload = [];

        $tankSum = 0.0;
        $tankCount = 0;
        $totalPumpKw = 0.0;
        $totalActiveAlarms = 0;

        foreach ($sites as $site) {
            $allSensors = db_query('SELECT * FROM sensors WHERE site_id = ? AND is_enabled = 1 ORDER BY sort_order ASC', [$site['id']]);
            $hiddenIds = get_hidden_sensor_ids_for_user($user, (string)$site['id']);
            $hiddenMap = array_flip($hiddenIds);
            $visibleSensors = array_values(array_filter($allSensors, static fn(array $s): bool => !isset($hiddenMap[(string)$s['id']])));

            $alarmRow = db_query_one(
                "SELECT COUNT(*) AS active_count,
                        SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) AS critical_count
                 FROM alarm_events WHERE site_id = ? AND status IN ('active', 'acknowledged')",
                [$site['id']]
            );
            $activeAlarms = (int)($alarmRow['active_count'] ?? 0);
            $criticalAlarms = (int)($alarmRow['critical_count'] ?? 0);
            $totalActiveAlarms += $activeAlarms;

            foreach ($visibleSensors as $sensor) {
                if ($sensor['category'] === 'water_level' && $sensor['latest_num'] !== null) {
                    $tankSum += (float)$sensor['latest_num'];
                    $tankCount++;
                }
                if ($sensor['sensor_key'] === 'pump_power_w' && $sensor['latest_num'] !== null) {
                    $totalPumpKw += ((float)$sensor['latest_num']) / 1000.0;
                }
            }

            $sitePayload[] = [
                'id' => $site['id'],
                'client_id' => $site['client_id'],
                'name' => $site['name'],
                'code' => $site['code'],
                'location' => $site['location'],
                'timezone' => $site['timezone'],
                'heartbeat_timeout_sec' => (int)$site['heartbeat_timeout_sec'],
                'status' => $site['status'],
                'last_seen_at' => $site['last_seen_at'] !== null ? (int)$site['last_seen_at'] : null,
                'active_alarms' => $activeAlarms,
                'critical_alarms' => $criticalAlarms,
                'sensors' => $visibleSensors,
            ];
        }

        $onlineSites = count(array_filter($sitePayload, static fn(array $s): bool => $s['status'] !== 'offline'));
        json_response([
            'server_time' => now_ms(),
            'branding' => $branding,
            'fleet' => [
                'total_sites' => count($sitePayload),
                'online_sites' => $onlineSites,
                'active_alarms' => $totalActiveAlarms,
                'avg_tank_pct' => $tankCount > 0 ? round($tankSum / $tankCount, 1) : null,
                'total_pump_kw' => round($totalPumpKw, 2),
            ],
            'sites' => $sitePayload,
        ]);
    }

    if (preg_match('#^/api/sites/([^/]+)/history$#', $path, $m) && $method === 'GET') {
        $siteId = $m[1];
        if (!can_user_access_site($user, $siteId)) {
            json_error('Forbidden', 403);
        }
        $now = now_ms();
        $from = isset($_GET['from']) ? (int)$_GET['from'] : ($now - 24 * 3600000);
        $to = isset($_GET['to']) ? (int)$_GET['to'] : $now;
        $rawInterval = (string)($_GET['interval'] ?? '5m');
        $interval = in_array($rawInterval, ['raw', '5m', '1h', '1d'], true) ? $rawInterval : '5m';
        $sensorIdsParam = (string)($_GET['sensorIds'] ?? '');
        $requestedSet = $sensorIdsParam !== '' ? array_flip(array_filter(explode(',', $sensorIdsParam))) : null;

        $allSensors = db_query('SELECT * FROM sensors WHERE site_id = ? AND is_enabled = 1 ORDER BY sort_order ASC', [$siteId]);
        $hiddenMap = array_flip(get_hidden_sensor_ids_for_user($user, $siteId));
        $permitted = array_values(array_filter(
            $allSensors,
            static fn(array $s): bool => !isset($hiddenMap[(string)$s['id']]) && ($requestedSet === null || isset($requestedSet[(string)$s['id']]))
        ));

        $series = query_sensor_history($siteId, $permitted, $from, $to, $interval);
        json_response([
            'site_id' => $siteId,
            'from' => $from,
            'to' => $to,
            'interval' => $interval,
            'series' => $series,
        ]);
    }

    if (preg_match('#^/api/sites/([^/]+)$#', $path, $m) && $method === 'GET') {
        $siteId = $m[1];
        if (!can_user_access_site($user, $siteId)) {
            json_error('Forbidden', 403);
        }
        $site = db_query_one(
            'SELECT id, client_id, name, code, location, timezone, heartbeat_timeout_sec, status, last_seen_at, is_active, created_at
             FROM sites WHERE id = ? AND is_active = 1',
            [$siteId]
        );
        if ($site === null) {
            json_error('Site not found', 404);
        }

        $allSensors = db_query('SELECT * FROM sensors WHERE site_id = ? AND is_enabled = 1 ORDER BY sort_order ASC', [$siteId]);
        $hiddenMap = array_flip(get_hidden_sensor_ids_for_user($user, $siteId));
        $visibleSensors = array_values(array_filter($allSensors, static fn(array $s): bool => !isset($hiddenMap[(string)$s['id']])));
        $recentAlarms = db_query('SELECT * FROM alarm_events WHERE site_id = ? ORDER BY triggered_at DESC LIMIT 20', [$siteId]);

        $now = now_ms();
        $range = (string)($_GET['range'] ?? '24h');
        $rangeMs = $range === '7d' ? 7 * 86400000 : ($range === '30d' ? 30 * 86400000 : 86400000);
        $from = $now - $rangeMs;
        $to = $now;
        if (isset($_GET['from'], $_GET['to']) && (int)$_GET['to'] > (int)$_GET['from']) {
            $from = (int)$_GET['from'];
            $to = (int)$_GET['to'];
        }
        $kpis = compute_site_kpis($siteId, $visibleSensors, $from, $to);

        json_response([
            'site' => $site,
            'sensors' => $visibleSensors,
            'kpis' => $kpis,
            'recent_alarms' => $recentAlarms,
        ]);
    }

    json_error('Not found', 404);
}
