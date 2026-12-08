<?php
declare(strict_types=1);

function handle_admin_routes(string $method, string $path): never {
    $admin = require_role(['admin']);

    // Login Audit Logs
    if ($path === '/api/admin/login-logs' && $method === 'GET') {
        ensure_login_audit_table();
        $eventFilter = (string)($_GET['event'] ?? '');
        $search = trim((string)($_GET['search'] ?? ''));
        $limit = min(1000, max(20, (int)($_GET['limit'] ?? 200)));
        $format = (string)($_GET['format'] ?? 'json');

        $conds = ['1 = 1'];
        $params = [];
        if (in_array($eventFilter, ['login_success', 'login_failed', 'logout'], true)) {
            $conds[] = 'event_type = ?';
            $params[] = $eventFilter;
        }
        if ($search !== '') {
            $like = '%' . strtolower($search) . '%';
            $conds[] = '(LOWER(email) LIKE ? OR LOWER(full_name) LIKE ? OR LOWER(ip_address) LIKE ?)';
            $params[] = $like;
            $params[] = $like;
            $params[] = $like;
        }

        $logs = db_query(
            'SELECT id, user_id, email, full_name, role, event_type, ip_address, user_agent, reason, logged_at
             FROM login_audit_logs
             WHERE ' . implode(' AND ', $conds) . '
             ORDER BY logged_at DESC
             LIMIT ' . $limit,
            $params
        );

        if ($format === 'csv') {
            $fp = fopen('php://temp', 'r+');
            fputcsv($fp, ['timestamp_utc', 'email', 'full_name', 'role', 'event_type', 'ip_address', 'reason', 'user_agent'], ',', '"', '');
            foreach ($logs as $row) {
                $utc = gmdate('Y-m-d H:i:s', (int)floor(((int)$row['logged_at']) / 1000));
                fputcsv($fp, [
                    $utc,
                    $row['email'],
                    $row['full_name'],
                    $row['role'],
                    $row['event_type'],
                    $row['ip_address'],
                    $row['reason'] ?? '',
                    $row['user_agent'],
                ], ',', '"', '');
            }
            rewind($fp);
            $csv = stream_get_contents($fp);
            fclose($fp);
            header('Content-Type: text/csv; charset=utf-8');
            header('Content-Disposition: attachment; filename="login-audit-log-' . gmdate('Y-m-d') . '.csv"');
            header('Cache-Control: no-store');
            echo $csv === false ? '' : $csv;
            exit;
        }

        json_response(['logs' => $logs]);
    }

    // Branding
    if ($path === '/api/admin/branding') {
        if ($method === 'GET') {
            json_response(['branding' => get_branding()]);
        }
        if ($method === 'PUT') {
            $body = read_json_body();
            if (empty($body['company_name'])) {
                json_error('Company name is required', 400);
            }
            $branding = update_branding($body);
            json_response(['branding' => $branding]);
        }
    }

    // Clients
    if ($path === '/api/admin/clients') {
        if ($method === 'GET') {
            $clients = db_query('SELECT * FROM clients ORDER BY name ASC');
            json_response(['clients' => $clients]);
        }
        if ($method === 'POST') {
            $body = read_json_body();
            $name = trim((string)($body['name'] ?? ''));
            if ($name === '') json_error('Client name is required', 400);
            $id = uuid_v4();
            db_execute(
                'INSERT INTO clients (id, name, contact_name, contact_email, contact_phone, notes, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)',
                [
                    $id,
                    $name,
                    trim((string)($body['contact_name'] ?? '')),
                    trim((string)($body['contact_email'] ?? '')),
                    trim((string)($body['contact_phone'] ?? '')),
                    $body['notes'] ?? null,
                    now_ms(),
                ]
            );
            json_response(['client' => db_query_one('SELECT * FROM clients WHERE id = ?', [$id])], 201);
        }
    }

    if (preg_match('#^/api/admin/clients/([^/]+)$#', $path, $m)) {
        $id = $m[1];
        if ($method === 'PUT') {
            $body = read_json_body();
            $name = trim((string)($body['name'] ?? ''));
            if ($name === '') json_error('Client name is required', 400);
            $changes = db_execute(
                'UPDATE clients SET name = ?, contact_name = ?, contact_email = ?, contact_phone = ?, notes = ? WHERE id = ?',
                [
                    $name,
                    trim((string)($body['contact_name'] ?? '')),
                    trim((string)($body['contact_email'] ?? '')),
                    trim((string)($body['contact_phone'] ?? '')),
                    $body['notes'] ?? null,
                    $id,
                ]
            );
            if ($changes === 0) json_error('Client not found', 404);
            json_response(['ok' => true]);
        }
        if ($method === 'DELETE') {
            $changes = db_execute('DELETE FROM clients WHERE id = ?', [$id]);
            if ($changes === 0) json_error('Client not found', 404);
            json_response(['ok' => true]);
        }
    }

    // Users
    if ($path === '/api/admin/users') {
        if ($method === 'GET') {
            $users = db_query('SELECT id, email, full_name, role, client_id, is_active, last_login_at, created_at FROM users ORDER BY created_at ASC');
            $accessRows = db_query('SELECT user_id, site_id, hidden_sensor_ids_json FROM user_site_access');
            $byUser = [];
            foreach ($accessRows as $r) {
                $hidden = json_decode((string)$r['hidden_sensor_ids_json'], true);
                $byUser[(string)$r['user_id']][] = [
                    'site_id' => $r['site_id'],
                    'hidden_sensor_ids' => is_array($hidden) ? $hidden : [],
                ];
            }
            $out = array_map(static function (array $u) use ($byUser): array {
                $u['is_active'] = (bool)$u['is_active'];
                $u['site_access'] = $byUser[(string)$u['id']] ?? [];
                return $u;
            }, $users);
            json_response(['users' => $out]);
        }
        if ($method === 'POST') {
            $body = read_json_body();
            $email = strtolower(trim((string)($body['email'] ?? '')));
            $password = (string)($body['password'] ?? '');
            $fullName = trim((string)($body['full_name'] ?? ''));
            $role = in_array($body['role'] ?? '', ['admin', 'technician', 'client'], true) ? (string)$body['role'] : 'client';
            if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($password) < 6 || $fullName === '') {
                json_error('Valid email, full name, and password (min 6 chars) are required', 400);
            }
            if (db_query_one('SELECT id FROM users WHERE LOWER(email) = ?', [$email]) !== null) {
                json_error('A user with this email already exists.', 409);
            }
            $userId = uuid_v4();
            db_execute(
                'INSERT INTO users (id, email, password_hash, full_name, role, client_id, is_active, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    $userId,
                    $email,
                    hash_password($password),
                    $fullName,
                    $role,
                    !empty($body['client_id']) ? (string)$body['client_id'] : null,
                    array_key_exists('is_active', $body) ? ($body['is_active'] ? 1 : 0) : 1,
                    now_ms(),
                ]
            );
            foreach (($body['site_access'] ?? []) as $access) {
                if (!empty($access['site_id'])) {
                    db_execute(
                        'INSERT INTO user_site_access (user_id, site_id, hidden_sensor_ids_json) VALUES (?, ?, ?)',
                        [$userId, (string)$access['site_id'], json_encode($access['hidden_sensor_ids'] ?? [])]
                    );
                }
            }
            json_response(['id' => $userId], 201);
        }
    }

    if (preg_match('#^/api/admin/users/([^/]+)$#', $path, $m)) {
        $id = $m[1];
        if ($method === 'PUT') {
            $existing = db_query_one('SELECT id, full_name, role, client_id, is_active FROM users WHERE id = ?', [$id]);
            if ($existing === null) json_error('User not found', 404);
            $body = read_json_body();
            $nextRole = in_array($body['role'] ?? '', ['admin', 'technician', 'client'], true) ? (string)$body['role'] : (string)$existing['role'];
            db_execute(
                'UPDATE users SET full_name = ?, role = ?, client_id = ?, is_active = ? WHERE id = ?',
                [
                    !empty($body['full_name']) ? trim((string)$body['full_name']) : $existing['full_name'],
                    $nextRole,
                    array_key_exists('client_id', $body) ? ($body['client_id'] ?: null) : $existing['client_id'],
                    array_key_exists('is_active', $body) ? ($body['is_active'] ? 1 : 0) : (int)$existing['is_active'],
                    $id,
                ]
            );
            if (!empty($body['password']) && strlen((string)$body['password']) >= 6) {
                db_execute('UPDATE users SET password_hash = ? WHERE id = ?', [hash_password((string)$body['password']), $id]);
            }
            if (array_key_exists('site_access', $body) && is_array($body['site_access'])) {
                db_execute('DELETE FROM user_site_access WHERE user_id = ?', [$id]);
                foreach ($body['site_access'] as $access) {
                    if (!empty($access['site_id'])) {
                        db_execute(
                            'INSERT INTO user_site_access (user_id, site_id, hidden_sensor_ids_json) VALUES (?, ?, ?)',
                            [$id, (string)$access['site_id'], json_encode($access['hidden_sensor_ids'] ?? [])]
                        );
                    }
                }
            }
            json_response(['ok' => true]);
        }
        if ($method === 'DELETE') {
            if ($id === $admin['id']) {
                json_error('Cannot delete your own admin account.', 400);
            }
            $changes = db_execute('DELETE FROM users WHERE id = ?', [$id]);
            if ($changes === 0) json_error('User not found', 404);
            json_response(['ok' => true]);
        }
    }

    // Sites
    if ($path === '/api/admin/sites') {
        if ($method === 'GET') {
            $sites = db_query(
                'SELECT id, client_id, name, code, location, timezone, api_key_prefix, heartbeat_timeout_sec, status, last_seen_at, is_active, created_at
                 FROM sites ORDER BY code ASC, name ASC'
            );
            $sensors = db_query('SELECT * FROM sensors ORDER BY sort_order ASC');
            $bySite = [];
            foreach ($sensors as $s) {
                $bySite[(string)$s['site_id']][] = $s;
            }
            $out = array_map(static function (array $site) use ($bySite): array {
                $site['is_active'] = (bool)$site['is_active'];
                $site['sensors'] = $bySite[(string)$site['id']] ?? [];
                return $site;
            }, $sites);
            json_response(['sites' => $out]);
        }
        if ($method === 'POST') {
            $body = read_json_body();
            $name = trim((string)($body['name'] ?? ''));
            $code = strtoupper(trim((string)($body['code'] ?? '')));
            if ($name === '' || strlen($code) < 2) {
                json_error('Site name and code are required', 400);
            }
            if (db_query_one('SELECT id FROM sites WHERE code = ?', [$code]) !== null) {
                json_error("Site code {$code} already exists.", 409);
            }
            $siteId = uuid_v4();
            $rawApiKey = 'wp_' . bin2hex(random_bytes(24));
            $now = now_ms();
            db_execute(
                "INSERT INTO sites (id, client_id, name, code, location, timezone, api_key_hash, api_key_prefix, heartbeat_timeout_sec, status, is_active, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'offline', 1, ?)",
                [
                    $siteId,
                    !empty($body['client_id']) ? (string)$body['client_id'] : null,
                    $name,
                    $code,
                    trim((string)($body['location'] ?? '')),
                    trim((string)($body['timezone'] ?? 'Africa/Johannesburg')),
                    hash_token($rawApiKey),
                    substr($rawApiKey, 0, 14),
                    max(30, min(3600, (int)($body['heartbeat_timeout_sec'] ?? 180))),
                    $now,
                ]
            );
            if (!array_key_exists('seed_template_sensors', $body) || $body['seed_template_sensors']) {
                seed_site_default_sensors($siteId, $now);
            }
            $site = db_query_one(
                'SELECT id, client_id, name, code, location, timezone, api_key_prefix, heartbeat_timeout_sec, status, last_seen_at, is_active, created_at
                 FROM sites WHERE id = ?',
                [$siteId]
            );
            json_response(['site' => $site, 'api_key' => $rawApiKey], 201);
        }
    }

    if (preg_match('#^/api/admin/sites/([^/]+)/rotate-key$#', $path, $m) && $method === 'POST') {
        $rawApiKey = 'wp_' . bin2hex(random_bytes(24));
        $changes = db_execute(
            'UPDATE sites SET api_key_hash = ?, api_key_prefix = ? WHERE id = ?',
            [hash_token($rawApiKey), substr($rawApiKey, 0, 14), $m[1]]
        );
        if ($changes === 0) json_error('Site not found', 404);
        json_response(['api_key' => $rawApiKey, 'api_key_prefix' => substr($rawApiKey, 0, 14)]);
    }

    if (preg_match('#^/api/admin/sites/([^/]+)/sensors/([^/]+)$#', $path, $m)) {
        $siteId = $m[1];
        $sensorId = $m[2];
        if ($method === 'PUT') {
            $existing = db_query_one('SELECT * FROM sensors WHERE id = ? AND site_id = ?', [$sensorId, $siteId]);
            if ($existing === null) json_error('Sensor not found', 404);
            $body = read_json_body();
            db_execute(
                'UPDATE sensors
                 SET label = ?, unit = ?, tank_capacity_l = ?, min_warn = ?, min_crit = ?, max_warn = ?, max_crit = ?,
                     spike_filter_enabled = ?, is_enabled = ?, sort_order = ?
                 WHERE id = ? AND site_id = ?',
                [
                    array_key_exists('label', $body) ? trim((string)$body['label']) : $existing['label'],
                    array_key_exists('unit', $body) ? trim((string)$body['unit']) : $existing['unit'],
                    array_key_exists('tank_capacity_l', $body) ? $body['tank_capacity_l'] : $existing['tank_capacity_l'],
                    array_key_exists('min_warn', $body) ? $body['min_warn'] : $existing['min_warn'],
                    array_key_exists('min_crit', $body) ? $body['min_crit'] : $existing['min_crit'],
                    array_key_exists('max_warn', $body) ? $body['max_warn'] : $existing['max_warn'],
                    array_key_exists('max_crit', $body) ? $body['max_crit'] : $existing['max_crit'],
                    array_key_exists('spike_filter_enabled', $body) ? ($body['spike_filter_enabled'] ? 1 : 0) : (int)$existing['spike_filter_enabled'],
                    array_key_exists('is_enabled', $body) ? ($body['is_enabled'] ? 1 : 0) : (int)$existing['is_enabled'],
                    array_key_exists('sort_order', $body) ? (int)$body['sort_order'] : (int)$existing['sort_order'],
                    $sensorId,
                    $siteId,
                ]
            );
            json_response(['ok' => true]);
        }
        if ($method === 'DELETE') {
            $changes = db_execute('DELETE FROM sensors WHERE id = ? AND site_id = ?', [$sensorId, $siteId]);
            if ($changes === 0) json_error('Sensor not found', 404);
            json_response(['ok' => true]);
        }
    }

    if (preg_match('#^/api/admin/sites/([^/]+)/sensors$#', $path, $m)) {
        $siteId = $m[1];
        if ($method === 'GET') {
            json_response(['sensors' => db_query('SELECT * FROM sensors WHERE site_id = ? ORDER BY sort_order ASC', [$siteId])]);
        }
        if ($method === 'POST') {
            $body = read_json_body();
            $key = (string)($body['sensor_key'] ?? '');
            $label = trim((string)($body['label'] ?? ''));
            if (!preg_match('/^[a-z0-9_]+$/', $key) || $label === '') {
                json_error('Valid sensor_key and label required', 400);
            }
            if (db_query_one('SELECT id FROM sensors WHERE site_id = ? AND sensor_key = ?', [$siteId, $key]) !== null) {
                json_error('Sensor key already exists for this site.', 409);
            }
            $sensorId = uuid_v4();
            db_execute(
                'INSERT INTO sensors (id, site_id, sensor_key, label, category, data_type, unit, tank_capacity_l, min_warn, min_crit, max_warn, max_crit, spike_filter_enabled, sort_order, is_enabled, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    $sensorId,
                    $siteId,
                    $key,
                    $label,
                    (string)($body['category'] ?? 'system'),
                    (string)($body['data_type'] ?? 'number'),
                    trim((string)($body['unit'] ?? '')),
                    $body['tank_capacity_l'] ?? null,
                    $body['min_warn'] ?? null,
                    $body['min_crit'] ?? null,
                    $body['max_warn'] ?? null,
                    $body['max_crit'] ?? null,
                    !empty($body['spike_filter_enabled']) ? 1 : 0,
                    (int)($body['sort_order'] ?? 150),
                    array_key_exists('is_enabled', $body) ? ($body['is_enabled'] ? 1 : 0) : 1,
                    now_ms(),
                ]
            );
            json_response(['sensor' => db_query_one('SELECT * FROM sensors WHERE id = ?', [$sensorId])], 201);
        }
    }

    if (preg_match('#^/api/admin/sites/([^/]+)$#', $path, $m)) {
        $id = $m[1];
        if ($method === 'PUT') {
            $existing = db_query_one('SELECT * FROM sites WHERE id = ?', [$id]);
            if ($existing === null) json_error('Site not found', 404);
            $body = read_json_body();
            db_execute(
                'UPDATE sites SET name = ?, location = ?, timezone = ?, client_id = ?, heartbeat_timeout_sec = ?, is_active = ? WHERE id = ?',
                [
                    !empty($body['name']) ? trim((string)$body['name']) : $existing['name'],
                    array_key_exists('location', $body) ? trim((string)$body['location']) : $existing['location'],
                    !empty($body['timezone']) ? trim((string)$body['timezone']) : $existing['timezone'],
                    array_key_exists('client_id', $body) ? ($body['client_id'] ?: null) : $existing['client_id'],
                    array_key_exists('heartbeat_timeout_sec', $body) ? (int)$body['heartbeat_timeout_sec'] : (int)$existing['heartbeat_timeout_sec'],
                    array_key_exists('is_active', $body) ? ($body['is_active'] ? 1 : 0) : (int)$existing['is_active'],
                    $id,
                ]
            );
            json_response(['ok' => true]);
        }
        if ($method === 'DELETE') {
            $changes = db_execute('DELETE FROM sites WHERE id = ?', [$id]);
            if ($changes === 0) json_error('Site not found', 404);
            json_response(['ok' => true]);
        }
    }

    json_error('Not found', 404);
}
