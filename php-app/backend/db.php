<?php
declare(strict_types=1);

require_once __DIR__ . '/env.php';

function get_pdo(): PDO {
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $host = env_val('DB_HOST', '127.0.0.1');
    $port = env_val('DB_PORT', '3306');
    $name = env_val('DB_NAME', 'waterplant_monitor');
    $user = env_val('DB_USER', 'root');
    $pass = env_val('DB_PASSWORD', '');

    $dsn = "mysql:host={$host};port={$port};dbname={$name};charset=utf8mb4";
    $pdo = new PDO($dsn, $user, $pass, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_STRINGIFY_FETCHES => false,
    ]);
    return $pdo;
}

function db_query(string $sql, array $params = []): array {
    $stmt = get_pdo()->prepare($sql);
    $stmt->execute(normalize_sql_params($params));
    return $stmt->fetchAll();
}

function db_query_one(string $sql, array $params = []): ?array {
    $stmt = get_pdo()->prepare($sql);
    $stmt->execute(normalize_sql_params($params));
    $row = $stmt->fetch();
    return $row === false ? null : $row;
}

function db_execute(string $sql, array $params = []): int {
    $stmt = get_pdo()->prepare($sql);
    $stmt->execute(normalize_sql_params($params));
    return $stmt->rowCount();
}

function normalize_sql_params(array $params): array {
    $out = [];
    foreach ($params as $p) {
        if (is_bool($p)) {
            $out[] = $p ? 1 : 0;
        } else {
            $out[] = $p;
        }
    }
    return $out;
}

function db_upsert_rollup_hour(
    string $siteId,
    string $sensorId,
    int $bucketMs,
    float $val,
    int $activeSecondsDelta
): void {
    db_execute(
        'INSERT INTO sensor_rollups_hourly
           (site_id, sensor_id, bucket_ms, min_val, max_val, avg_val, sum_val, sample_count, active_seconds)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
         ON DUPLICATE KEY UPDATE
           min_val = LEAST(COALESCE(min_val, VALUES(min_val)), VALUES(min_val)),
           max_val = GREATEST(COALESCE(max_val, VALUES(max_val)), VALUES(max_val)),
           sum_val = sum_val + VALUES(sum_val),
           sample_count = sample_count + 1,
           avg_val = (sum_val + VALUES(sum_val)) / (sample_count + 1),
           active_seconds = active_seconds + VALUES(active_seconds)',
        [$siteId, $sensorId, $bucketMs, $val, $val, $val, $val, $activeSecondsDelta]
    );
}

function uuid_v4(): string {
    $data = random_bytes(16);
    $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
    $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
}

function now_ms(): int {
    return (int)round(microtime(true) * 1000);
}
