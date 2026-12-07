<?php
declare(strict_types=1);

ini_set('display_errors', '0');
error_reporting(E_ALL & ~E_DEPRECATED);

require_once __DIR__ . '/backend/env.php';
require_once __DIR__ . '/backend/db.php';
require_once __DIR__ . '/backend/auth.php';
require_once __DIR__ . '/backend/branding.php';
require_once __DIR__ . '/backend/sensor_templates.php';
require_once __DIR__ . '/backend/ingest.php';
require_once __DIR__ . '/backend/watchdog.php';

function json_response(mixed $data, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_SLASHES);
    exit;
}

function json_error(string $message, int $status = 400, mixed $details = null): never {
    $payload = ['error' => $message];
    if ($details !== null) {
        $payload['details'] = $details;
    }
    json_response($payload, $status);
}

function get_authorization_header(): string {
    if (!empty($_SERVER['HTTP_AUTHORIZATION'])) {
        return (string)$_SERVER['HTTP_AUTHORIZATION'];
    }
    if (!empty($_SERVER['REDIRECT_HTTP_AUTHORIZATION'])) {
        return (string)$_SERVER['REDIRECT_HTTP_AUTHORIZATION'];
    }
    if (function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                if (strcasecmp((string)$k, 'Authorization') === 0) {
                    return (string)$v;
                }
            }
        }
    }
    return '';
}

function read_json_body(): array {
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') {
        return [];
    }
    $enc = strtolower((string)($_SERVER['HTTP_CONTENT_ENCODING'] ?? ''));
    if (str_contains($enc, 'gzip') && function_exists('gzdecode')) {
        $decoded = @gzdecode($raw);
        if ($decoded !== false) {
            $raw = $decoded;
        }
    }
    $parsed = json_decode($raw, true);
    return is_array($parsed) ? $parsed : [];
}

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$uriPath = parse_url((string)($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?: '/';
$path = '/' . trim($uriPath, '/');

try {
    // 1. Telemetry Ingest (Home Assistant Green)
    if ($path === '/api/v1/ingest' && $method === 'POST') {
        $authHeader = get_authorization_header();
        if (!preg_match('/^Bearer\s+(.+)$/i', $authHeader, $m)) {
            json_error('Missing Bearer site API key', 401);
        }
        $body = read_json_body();
        $readings = $body['readings'] ?? null;
        if (!is_array($readings) || count($readings) < 1 || count($readings) > 2000) {
            json_error('Invalid telemetry payload: readings array required (1-2000)', 400);
        }
        $validReadings = [];
        foreach ($readings as $r) {
            if (!is_array($r) || empty($r['sensor_key']) || !array_key_exists('value', $r)) {
                json_error('Invalid reading entry', 400);
            }
            if (!is_bool($r['value']) && !is_numeric($r['value'])) {
                json_error('Reading value must be number or boolean', 400);
            }
            $validReadings[] = $r;
        }
        $result = process_ingest_batch(trim($m[1]), $validReadings);
        if ($result === null) {
            json_error('Invalid or inactive site API key', 401);
        }
        json_response(array_merge(['ok' => true], $result));
    }

    // 2. Cron Watchdog Tick
    if ($path === '/api/cron/tick' && ($method === 'GET' || $method === 'POST')) {
        $expectedSecret = env_val('CRON_SECRET', '');
        $authHeader = get_authorization_header();
        $bearer = str_starts_with($authHeader, 'Bearer ') ? trim(substr($authHeader, 7)) : '';
        $querySecret = (string)($_GET['secret'] ?? '');

        $authorized = ($expectedSecret !== '' && ($bearer === $expectedSecret || $querySecret === $expectedSecret));
        if (!$authorized) {
            $u = wp_get_current_user();
            if ($u !== null && $u['role'] === 'admin') {
                $authorized = true;
            }
        }
        if (!$authorized) {
            json_error('Unauthorized cron call', 401);
        }
        json_response(array_merge(['ok' => true], run_watchdog_tick()));
    }

    // 3. Auth & Health
    if ($path === '/api/health' || str_starts_with($path, '/api/auth/')) {
        require_once __DIR__ . '/backend/routes/auth.php';
        handle_auth_routes($method, $path);
    }

    // 4. Dashboard & Site Details/History
    if ($path === '/api/dashboard/live' || str_starts_with($path, '/api/sites/')) {
        require_once __DIR__ . '/backend/routes/dashboard.php';
        handle_dashboard_routes($method, $path);
    }

    // 5. User View Presets
    if ($path === '/api/presets' || str_starts_with($path, '/api/presets/')) {
        require_once __DIR__ . '/backend/routes/presets.php';
        handle_preset_routes($method, $path);
    }

    // 6. Alarms
    if ($path === '/api/alarms' || str_starts_with($path, '/api/alarms/')) {
        require_once __DIR__ . '/backend/routes/alarms.php';
        handle_alarm_routes($method, $path);
    }

    // 7. Web Push
    if (str_starts_with($path, '/api/push/')) {
        require_once __DIR__ . '/backend/routes/push.php';
        handle_push_routes($method, $path);
    }

    // 8. Reports (PDF, Excel, CSV)
    if (str_starts_with($path, '/api/reports/')) {
        require_once __DIR__ . '/backend/routes/reports.php';
        handle_report_routes($method, $path);
    }

    // 9. Admin API
    if (str_starts_with($path, '/api/admin/')) {
        require_once __DIR__ . '/backend/routes/admin.php';
        handle_admin_routes($method, $path);
    }

    json_error('API endpoint not found', 404);
} catch (Throwable $e) {
    error_log('[api.php] Unhandled error: ' . $e->getMessage());
    json_error('Internal server error', 500);
}
