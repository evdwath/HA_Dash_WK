<?php
declare(strict_types=1);

require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/push.php';

function calc_median(array $values): float {
    sort($values, SORT_NUMERIC);
    $count = count($values);
    $mid = intdiv($count, 2);
    if ($count % 2 === 0) {
        return ($values[$mid - 1] + $values[$mid]) / 2.0;
    }
    return (float)$values[$mid];
}

function open_or_keep_alarm(array $params): bool {
    $existing = db_query_one(
        "SELECT id FROM alarm_events
         WHERE site_id = ? AND alarm_type = ? AND (sensor_id = ? OR (sensor_id IS NULL AND ? IS NULL))
           AND status IN ('active', 'acknowledged')
         LIMIT 1",
        [$params['siteId'], $params['alarmType'], $params['sensorId'], $params['sensorId']]
    );
    if ($existing !== null) {
        return false;
    }

    db_execute(
        "INSERT INTO alarm_events (id, site_id, sensor_id, alarm_type, severity, status, message, trigger_value, triggered_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)",
        [
            uuid_v4(),
            $params['siteId'],
            $params['sensorId'],
            $params['alarmType'],
            $params['severity'],
            $params['message'],
            $params['triggerValue'],
            $params['triggeredAt'],
        ]
    );

    dispatch_alarm_push_notifications([
        'siteId' => $params['siteId'],
        'siteName' => $params['siteName'],
        'alarmType' => $params['alarmType'],
        'severity' => $params['severity'],
        'message' => $params['message'],
    ]);

    return true;
}

function resolve_alarms_by_type(string $siteId, ?string $sensorId, array $alarmTypes, int $resolvedAt): int {
    if (count($alarmTypes) === 0) {
        return 0;
    }
    $placeholders = implode(',', array_fill(0, count($alarmTypes), '?'));
    return db_execute(
        "UPDATE alarm_events
         SET status = 'resolved', resolved_at = ?
         WHERE site_id = ?
           AND (sensor_id = ? OR (sensor_id IS NULL AND ? IS NULL))
           AND alarm_type IN ($placeholders)
           AND status IN ('active', 'acknowledged')",
        array_merge([$resolvedAt, $siteId, $sensorId, $sensorId], $alarmTypes)
    );
}

function recompute_site_status(string $siteId): string {
    $counts = db_query_one(
        "SELECT
           SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) AS crit_cnt,
           SUM(CASE WHEN severity = 'warning' THEN 1 ELSE 0 END) AS warn_cnt
         FROM alarm_events
         WHERE site_id = ? AND status IN ('active', 'acknowledged')",
        [$siteId]
    );
    $crit = (int)($counts['crit_cnt'] ?? 0);
    $warn = (int)($counts['warn_cnt'] ?? 0);
    $next = $crit > 0 ? 'alarm' : ($warn > 0 ? 'warning' : 'online');
    db_execute('UPDATE sites SET status = ? WHERE id = ?', [$next, $siteId]);
    return $next;
}

function process_ingest_batch(string $rawApiKey, array $readings): ?array {
    $site = db_query_one('SELECT * FROM sites WHERE api_key_hash = ? AND is_active = 1', [hash_token($rawApiKey)]);
    if ($site === null) {
        return null;
    }

    $sensors = db_query('SELECT * FROM sensors WHERE site_id = ?', [$site['id']]);
    $sensorByKey = [];
    foreach ($sensors as $s) {
        $sensorByKey[$s['sensor_key']] = $s;
    }

    $now = now_ms();
    $normalized = [];
    foreach ($readings as $r) {
        $ts = isset($r['recorded_at']) && (int)$r['recorded_at'] > 1000000000000 ? (int)$r['recorded_at'] : $now;
        $r['recorded_at'] = $ts;
        $normalized[] = $r;
    }
    usort($normalized, static fn(array $a, array $b): int => $a['recorded_at'] <=> $b['recorded_at']);

    $accepted = 0;
    $spikesFiltered = 0;
    $alarmsOpened = 0;
    $alarmsResolved = 0;
    $ignored = [];
    $latestBySensor = [];
    $recentCache = [];

    foreach ($normalized as $item) {
        $key = (string)$item['sensor_key'];
        if (!isset($sensorByKey[$key])) {
            $ignored[$key] = true;
            continue;
        }
        $sensor = $sensorByKey[$key];
        $val = $item['value'];
        $rawNum = is_bool($val) ? ($val ? 1.0 : 0.0) : (float)$val;
        $valBool = $sensor['data_type'] === 'boolean'
            ? (is_bool($val) ? ($val ? 1 : 0) : ($rawNum > 0 ? 1 : 0))
            : null;
        $filteredNum = $rawNum;

        if ($sensor['data_type'] === 'number' && (int)$sensor['spike_filter_enabled'] === 1) {
            $sid = (string)$sensor['id'];
            if (!isset($recentCache[$sid])) {
                $rows = db_query(
                    'SELECT value_num, raw_value_num FROM sensor_readings
                     WHERE site_id = ? AND sensor_id = ? AND value_num IS NOT NULL
                     ORDER BY recorded_at DESC LIMIT 5',
                    [$site['id'], $sid]
                );
                $recentCache[$sid] = [
                    'vals' => array_map(static fn(array $r): float => (float)$r['value_num'], $rows),
                    'prev_raw' => count($rows) > 0 && $rows[0]['raw_value_num'] !== null ? (float)$rows[0]['raw_value_num'] : null,
                ];
            }
            $vals = $recentCache[$sid]['vals'];
            $prevRaw = $recentCache[$sid]['prev_raw'];
            if (count($vals) >= 3) {
                $med = calc_median($vals);
                $isSingleSpike = $prevRaw === null || abs($rawNum - $prevRaw) > 10.0;
                if (abs($rawNum - $med) > 25.0 && $isSingleSpike) {
                    $filteredNum = round($med, 2);
                    $spikesFiltered++;
                }
            }
            $recentCache[$sid]['prev_raw'] = $rawNum;
            array_unshift($recentCache[$sid]['vals'], $filteredNum);
            if (count($recentCache[$sid]['vals']) > 5) {
                array_pop($recentCache[$sid]['vals']);
            }
        }

        db_execute(
            'INSERT INTO sensor_readings (site_id, sensor_id, recorded_at, value_num, value_bool, raw_value_num)
             VALUES (?, ?, ?, ?, ?, ?)',
            [$site['id'], $sensor['id'], $item['recorded_at'], $filteredNum, $valBool, $rawNum]
        );

        $sid = (string)$sensor['id'];
        $prevLatest = $latestBySensor[$sid] ?? null;
        $prevTs = $prevLatest !== null ? $prevLatest['ts'] : (int)($sensor['latest_at'] ?? 0);
        $elapsedSec = ($prevTs > 0 && $item['recorded_at'] > $prevTs)
            ? min(3600, (int)round(($item['recorded_at'] - $prevTs) / 1000))
            : 60;
        $isActiveSample = ($sensor['data_type'] === 'boolean' && $valBool === 1)
            || ($sensor['sensor_key'] === 'pump_power_w' && $filteredNum > 50);

        $bucketMs = (int)(floor($item['recorded_at'] / 3600000) * 3600000);
        db_upsert_rollup_hour((string)$site['id'], $sid, $bucketMs, $filteredNum, $isActiveSample ? $elapsedSec : 0);

        if ($prevLatest === null || $item['recorded_at'] >= $prevLatest['ts']) {
            $latestBySensor[$sid] = [
                'sensor' => $sensor,
                'num' => $filteredNum,
                'bool' => $valBool,
                'ts' => $item['recorded_at'],
            ];
        }
        $accepted++;
    }

    foreach ($latestBySensor as $entry) {
        $sensor = $entry['sensor'];
        $num = $entry['num'];
        $bool = $entry['bool'];
        $ts = $entry['ts'];
        $sid = (string)$sensor['id'];

        if (empty($sensor['latest_at']) || $ts >= (int)$sensor['latest_at']) {
            db_execute('UPDATE sensors SET latest_num = ?, latest_bool = ?, latest_at = ? WHERE id = ?', [$num, $bool, $ts, $sid]);
        }

        if ((int)$sensor['is_enabled'] !== 1) {
            continue;
        }

        if ($sensor['category'] === 'flood') {
            if ($bool === 1) {
                if (open_or_keep_alarm([
                    'siteId' => $site['id'],
                    'siteName' => $site['name'],
                    'sensorId' => $sid,
                    'alarmType' => 'flood_detected',
                    'severity' => 'critical',
                    'message' => $sensor['label'] . ' triggered! Water detected in plant room.',
                    'triggerValue' => 'FLOOD',
                    'triggeredAt' => $ts,
                ])) $alarmsOpened++;
            } else {
                $alarmsResolved += resolve_alarms_by_type((string)$site['id'], $sid, ['flood_detected'], $ts);
            }
        }

        if ($sensor['category'] === 'siren') {
            if ($bool === 1) {
                if (open_or_keep_alarm([
                    'siteId' => $site['id'],
                    'siteName' => $site['name'],
                    'sensorId' => $sid,
                    'alarmType' => 'siren_active',
                    'severity' => 'critical',
                    'message' => $sensor['label'] . ' is sounding on site.',
                    'triggerValue' => 'ACTIVE',
                    'triggeredAt' => $ts,
                ])) $alarmsOpened++;
            } else {
                $alarmsResolved += resolve_alarms_by_type((string)$site['id'], $sid, ['siren_active'], $ts);
            }
        }

        if ($sensor['data_type'] === 'number') {
            $unit = (string)$sensor['unit'];
            if ($sensor['min_crit'] !== null && $num <= (float)$sensor['min_crit']) {
                resolve_alarms_by_type((string)$site['id'], $sid, ['threshold_low_warn'], $ts);
                if (open_or_keep_alarm([
                    'siteId' => $site['id'],
                    'siteName' => $site['name'],
                    'sensorId' => $sid,
                    'alarmType' => 'threshold_low_crit',
                    'severity' => 'critical',
                    'message' => "{$sensor['label']} critically low ({$num}{$unit} <= {$sensor['min_crit']}{$unit})",
                    'triggerValue' => "{$num}{$unit}",
                    'triggeredAt' => $ts,
                ])) $alarmsOpened++;
            } elseif ($sensor['min_warn'] !== null && $num <= (float)$sensor['min_warn']) {
                resolve_alarms_by_type((string)$site['id'], $sid, ['threshold_low_crit'], $ts);
                if (open_or_keep_alarm([
                    'siteId' => $site['id'],
                    'siteName' => $site['name'],
                    'sensorId' => $sid,
                    'alarmType' => 'threshold_low_warn',
                    'severity' => 'warning',
                    'message' => "{$sensor['label']} below warning level ({$num}{$unit} <= {$sensor['min_warn']}{$unit})",
                    'triggerValue' => "{$num}{$unit}",
                    'triggeredAt' => $ts,
                ])) $alarmsOpened++;
            } else {
                $alarmsResolved += resolve_alarms_by_type((string)$site['id'], $sid, ['threshold_low_crit', 'threshold_low_warn'], $ts);
            }

            if ($sensor['max_crit'] !== null && $num >= (float)$sensor['max_crit']) {
                resolve_alarms_by_type((string)$site['id'], $sid, ['threshold_high_warn'], $ts);
                if (open_or_keep_alarm([
                    'siteId' => $site['id'],
                    'siteName' => $site['name'],
                    'sensorId' => $sid,
                    'alarmType' => 'threshold_high_crit',
                    'severity' => 'critical',
                    'message' => "{$sensor['label']} critically high ({$num}{$unit} >= {$sensor['max_crit']}{$unit})",
                    'triggerValue' => "{$num}{$unit}",
                    'triggeredAt' => $ts,
                ])) $alarmsOpened++;
            } elseif ($sensor['max_warn'] !== null && $num >= (float)$sensor['max_warn']) {
                resolve_alarms_by_type((string)$site['id'], $sid, ['threshold_high_crit'], $ts);
                if (open_or_keep_alarm([
                    'siteId' => $site['id'],
                    'siteName' => $site['name'],
                    'sensorId' => $sid,
                    'alarmType' => 'threshold_high_warn',
                    'severity' => 'warning',
                    'message' => "{$sensor['label']} above warning limit ({$num}{$unit} >= {$sensor['max_warn']}{$unit})",
                    'triggerValue' => "{$num}{$unit}",
                    'triggeredAt' => $ts,
                ])) $alarmsOpened++;
            } else {
                $alarmsResolved += resolve_alarms_by_type((string)$site['id'], $sid, ['threshold_high_crit', 'threshold_high_warn'], $ts);
            }
        }
    }

    db_execute('UPDATE sites SET last_seen_at = ? WHERE id = ?', [$now, $site['id']]);
    $alarmsResolved += resolve_alarms_by_type((string)$site['id'], null, ['site_offline'], $now);
    recompute_site_status((string)$site['id']);

    return [
        'siteId' => $site['id'],
        'accepted' => $accepted,
        'ignoredUnknownSensors' => array_keys($ignored),
        'spikesFiltered' => $spikesFiltered,
        'alarmsOpened' => $alarmsOpened,
        'alarmsResolved' => $alarmsResolved,
    ];
}
