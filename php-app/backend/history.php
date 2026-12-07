<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

function query_sensor_history(string $siteId, array $sensors, int $from, int $to, string $interval): array {
    if (count($sensors) === 0) {
        return [];
    }
    $sensorIds = array_map(static fn(array $s): string => (string)$s['id'], $sensors);
    $placeholders = implode(',', array_fill(0, count($sensorIds), '?'));
    $seriesMap = [];
    foreach ($sensorIds as $sid) {
        $seriesMap[$sid] = [];
    }

    if ($interval === '1h' || $interval === '1d') {
        $startBucket = (int)(floor($from / 3600000) * 3600000);
        $rows = db_query(
            "SELECT sensor_id, bucket_ms, avg_val, sum_val, sample_count
             FROM sensor_rollups_hourly
             WHERE site_id = ? AND sensor_id IN ($placeholders) AND bucket_ms >= ? AND bucket_ms <= ?
             ORDER BY bucket_ms ASC",
            array_merge([$siteId], $sensorIds, [$startBucket, $to])
        );
        if ($interval === '1h') {
            foreach ($rows as $r) {
                $val = $r['avg_val'] !== null ? (float)$r['avg_val'] : 0.0;
                $seriesMap[(string)$r['sensor_id']][] = [
                    'ts' => (int)$r['bucket_ms'],
                    'val' => round($val, 3),
                ];
            }
        } else {
            $dayAgg = [];
            foreach ($rows as $r) {
                $dayMs = (int)(floor((int)$r['bucket_ms'] / 86400000) * 86400000);
                $k = $r['sensor_id'] . ':' . $dayMs;
                if (!isset($dayAgg[$k])) {
                    $dayAgg[$k] = ['sum' => 0.0, 'count' => 0, 'ts' => $dayMs, 'sid' => (string)$r['sensor_id']];
                }
                $dayAgg[$k]['sum'] += (float)$r['sum_val'];
                $dayAgg[$k]['count'] += (int)$r['sample_count'];
            }
            foreach ($dayAgg as $d) {
                if ($d['count'] > 0) {
                    $seriesMap[$d['sid']][] = [
                        'ts' => $d['ts'],
                        'val' => round($d['sum'] / $d['count'], 3),
                    ];
                }
            }
        }
    } else {
        $rows = db_query(
            "SELECT sensor_id, recorded_at, value_num, value_bool
             FROM sensor_readings
             WHERE site_id = ? AND sensor_id IN ($placeholders) AND recorded_at >= ? AND recorded_at <= ?
             ORDER BY recorded_at ASC
             LIMIT 25000",
            array_merge([$siteId], $sensorIds, [$from, $to])
        );
        if ($interval === 'raw') {
            foreach ($rows as $r) {
                $val = $r['value_num'] !== null ? (float)$r['value_num'] : (float)($r['value_bool'] ?? 0);
                $seriesMap[(string)$r['sensor_id']][] = [
                    'ts' => (int)$r['recorded_at'],
                    'val' => round($val, 3),
                ];
            }
        } else {
            $bucketSize = 5 * 60 * 1000;
            $bucketMap = [];
            foreach ($rows as $r) {
                $b = (int)(floor((int)$r['recorded_at'] / $bucketSize) * $bucketSize);
                $val = $r['value_num'] !== null ? (float)$r['value_num'] : (float)($r['value_bool'] ?? 0);
                $k = $r['sensor_id'] . ':' . $b;
                if (!isset($bucketMap[$k])) {
                    $bucketMap[$k] = ['sum' => 0.0, 'count' => 0, 'ts' => $b, 'sid' => (string)$r['sensor_id']];
                }
                $bucketMap[$k]['sum'] += $val;
                $bucketMap[$k]['count'] += 1;
            }
            foreach ($bucketMap as $b) {
                $seriesMap[$b['sid']][] = [
                    'ts' => $b['ts'],
                    'val' => round($b['sum'] / $b['count'], 3),
                ];
            }
        }
    }

    $out = [];
    foreach ($sensors as $s) {
        $pts = $seriesMap[(string)$s['id']] ?? [];
        usort($pts, static fn(array $a, array $b): int => $a['ts'] <=> $b['ts']);
        $out[] = [
            'sensor_id' => $s['id'],
            'sensor_key' => $s['sensor_key'],
            'label' => $s['label'],
            'category' => $s['category'],
            'data_type' => $s['data_type'],
            'unit' => $s['unit'],
            'points' => $pts,
        ];
    }
    return $out;
}
