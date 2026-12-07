<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

function compute_site_kpis(string $siteId, array $sensors, int $from, int $to): array {
    $enabled = array_values(array_filter($sensors, static fn(array $s): bool => (int)$s['is_enabled'] === 1));
    $sensorIds = array_map(static fn(array $s): string => (string)$s['id'], $enabled);
    $statsMap = [];

    if (count($sensorIds) > 0) {
        $placeholders = implode(',', array_fill(0, count($sensorIds), '?'));
        $startBucket = (int)(floor($from / 3600000) * 3600000);
        $rows = db_query(
            "SELECT sensor_id,
                    MIN(min_val) AS min_v,
                    MAX(max_val) AS max_v,
                    SUM(sum_val) AS sum_v,
                    SUM(sample_count) AS cnt,
                    SUM(active_seconds) AS active_sec
             FROM sensor_rollups_hourly
             WHERE site_id = ? AND sensor_id IN ($placeholders) AND bucket_ms >= ? AND bucket_ms <= ?
             GROUP BY sensor_id",
            array_merge([$siteId], $sensorIds, [$startBucket, $to])
        );
        foreach ($rows as $r) {
            $cnt = (int)($r['cnt'] ?? 0);
            $statsMap[(string)$r['sensor_id']] = [
                'min' => $r['min_v'] !== null ? (float)$r['min_v'] : null,
                'max' => $r['max_v'] !== null ? (float)$r['max_v'] : null,
                'avg' => $cnt > 0 ? ((float)$r['sum_v'] / $cnt) : null,
                'activeSec' => (int)($r['active_sec'] ?? 0),
            ];
        }
    }

    $findByKey = static function (string $key) use ($enabled): ?array {
        foreach ($enabled as $s) {
            if ($s['sensor_key'] === $key) return $s;
        }
        return null;
    };

    $pumpState = $findByKey('pump_state');
    $pumpStarts = 0;
    $pumpRuntimeHours = 0.0;
    if ($pumpState !== null) {
        $st = $statsMap[(string)$pumpState['id']] ?? null;
        if ($st !== null) {
            $pumpRuntimeHours = round($st['activeSec'] / 3600.0, 2);
        }
        $boolRows = db_query(
            'SELECT value_bool FROM sensor_readings
             WHERE site_id = ? AND sensor_id = ? AND recorded_at >= ? AND recorded_at <= ?
             ORDER BY recorded_at ASC',
            [$siteId, $pumpState['id'], $from, $to]
        );
        $prev = 0;
        foreach ($boolRows as $br) {
            $cur = (int)($br['value_bool'] ?? 0);
            if ($prev === 0 && $cur === 1) {
                $pumpStarts++;
            }
            $prev = $cur;
        }
    } else {
        $pumpPower = $findByKey('pump_power_w');
        if ($pumpPower !== null) {
            $st = $statsMap[(string)$pumpPower['id']] ?? null;
            if ($st !== null) {
                $pumpRuntimeHours = round($st['activeSec'] / 3600.0, 2);
            }
        }
    }

    $energyKwh = 0.0;
    $energySensor = $findByKey('pump_energy_kwh');
    if ($energySensor !== null) {
        $st = $statsMap[(string)$energySensor['id']] ?? null;
        if ($st !== null && $st['min'] !== null && $st['max'] !== null) {
            $energyKwh = round(max(0.0, $st['max'] - $st['min']), 2);
        }
    } else {
        $powerSensor = $findByKey('pump_power_w');
        if ($powerSensor !== null) {
            $st = $statsMap[(string)$powerSensor['id']] ?? null;
            if ($st !== null && $st['avg'] !== null) {
                $energyKwh = round(($st['avg'] / 1000.0) * $pumpRuntimeHours, 2);
            }
        }
    }

    $waterPumpedM3 = null;
    $waterTotal = $findByKey('water_total_m3');
    if ($waterTotal !== null) {
        $st = $statsMap[(string)$waterTotal['id']] ?? null;
        if ($st !== null && $st['min'] !== null && $st['max'] !== null) {
            $waterPumpedM3 = round(max(0.0, $st['max'] - $st['min']), 2);
        }
    }

    $avgPressureBar = null;
    $pressure = $findByKey('pressure_bar');
    if ($pressure !== null) {
        $st = $statsMap[(string)$pressure['id']] ?? null;
        if ($st !== null && $st['avg'] !== null) {
            $avgPressureBar = round($st['avg'], 2);
        }
    }

    $totalWindowMs = max(1, $to - $from);
    $offlineAlarms = db_query(
        "SELECT triggered_at, resolved_at FROM alarm_events
         WHERE site_id = ? AND alarm_type = 'site_offline'
           AND triggered_at <= ? AND (resolved_at IS NULL OR resolved_at >= ?)",
        [$siteId, $to, $from]
    );
    $offlineMs = 0;
    foreach ($offlineAlarms as $a) {
        $start = max($from, (int)$a['triggered_at']);
        $end = min($to, $a['resolved_at'] !== null ? (int)$a['resolved_at'] : $to);
        if ($end > $start) {
            $offlineMs += ($end - $start);
        }
    }
    $uptimePct = round(max(0.0, min(100.0, (($totalWindowMs - $offlineMs) / $totalWindowMs) * 100.0)), 2);

    $tankSummaries = [];
    $sensorStats = [];
    foreach ($enabled as $s) {
        $sid = (string)$s['id'];
        $st = $statsMap[$sid] ?? null;

        if ($s['category'] === 'water_level') {
            $latestPct = $s['latest_num'] !== null ? round((float)$s['latest_num'], 1) : null;
            $cap = $s['tank_capacity_l'] !== null ? (float)$s['tank_capacity_l'] : null;
            $latestLitres = ($latestPct !== null && $cap !== null) ? (int)round(($latestPct / 100.0) * $cap) : null;
            $tankSummaries[] = [
                'sensor_id' => $sid,
                'sensor_key' => $s['sensor_key'],
                'label' => $s['label'],
                'capacity_l' => $cap,
                'latest_pct' => $latestPct,
                'latest_litres' => $latestLitres,
                'min_pct' => ($st && $st['min'] !== null) ? round($st['min'], 1) : null,
                'avg_pct' => ($st && $st['avg'] !== null) ? round($st['avg'], 1) : null,
                'max_pct' => ($st && $st['max'] !== null) ? round($st['max'], 1) : null,
            ];
        }

        if ($s['data_type'] === 'boolean') {
            $latestVal = $s['latest_bool'] === null ? 'N/A' : ((int)$s['latest_bool'] === 1 ? 'Active / Open' : 'Clear / Closed');
        } else {
            $latestVal = $s['latest_num'] !== null ? trim(round((float)$s['latest_num'], 2) . ' ' . $s['unit']) : 'N/A';
        }

        $sensorStats[] = [
            'sensor_id' => $sid,
            'sensor_key' => $s['sensor_key'],
            'label' => $s['label'],
            'category' => $s['category'],
            'unit' => $s['unit'],
            'data_type' => $s['data_type'],
            'min_val' => ($st && $st['min'] !== null) ? round($st['min'], 2) : null,
            'avg_val' => ($st && $st['avg'] !== null) ? round($st['avg'], 2) : null,
            'max_val' => ($st && $st['max'] !== null) ? round($st['max'], 2) : null,
            'latest_val' => $latestVal,
        ];
    }

    return [
        'from' => $from,
        'to' => $to,
        'uptime_pct' => $uptimePct,
        'pump_runtime_hours' => $pumpRuntimeHours,
        'pump_starts' => $pumpStarts,
        'energy_kwh' => $energyKwh,
        'water_pumped_m3' => $waterPumpedM3,
        'avg_pressure_bar' => $avgPressureBar,
        'tank_summaries' => $tankSummaries,
        'sensor_stats' => $sensorStats,
    ];
}
