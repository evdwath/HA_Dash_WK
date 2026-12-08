<?php
declare(strict_types=1);

function handle_auth_routes(string $method, string $path): never {
    if ($path === '/api/health' && $method === 'GET') {
        try {
            db_query_one('SELECT 1 AS ok');
            db_query_one('SELECT COUNT(*) AS cnt FROM users');
            json_response([
                'ok' => true,
                'driver' => 'php-mariadb',
                'timestamp' => now_ms(),
            ]);
        } catch (Throwable $e) {
            error_log('Healthcheck failed: ' . $e->getMessage());
            json_response([
                'ok' => false,
                'driver' => 'php-mariadb',
                'code' => (string)$e->getCode(),
                'error' => 'Database check failed',
            ], 500);
        }
    }

    if ($path === '/api/auth/me' && $method === 'GET') {
        $user = wp_get_current_user();
        $branding = get_branding();
        $needsSetup = $user === null ? is_setup_needed() : false;
        json_response([
            'user' => $user,
            'branding' => $branding,
            'needs_setup' => $needsSetup,
        ]);
    }

    if ($path === '/api/auth/setup' && $method === 'POST') {
        if (!is_setup_needed()) {
            json_error('System is already initialized. Please sign in.', 403);
        }
        $body = read_json_body();
        $email = strtolower(trim((string)($body['email'] ?? '')));
        $password = (string)($body['password'] ?? '');
        $fullName = trim((string)($body['full_name'] ?? 'System Administrator'));
        $companyName = trim((string)($body['company_name'] ?? 'Water Plant Telemetry'));
        $siteName = trim((string)($body['site_name'] ?? 'Backup Water Plant — Main Site'));
        $siteCode = strtoupper(trim((string)($body['site_code'] ?? 'SITE-01')));

        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($password) < 6 || $fullName === '') {
            json_error('Valid email, full name, and password (min 6 chars) are required.', 400);
        }

        $now = now_ms();
        update_branding(['company_name' => $companyName]);

        $userId = uuid_v4();
        db_execute(
            "INSERT INTO users (id, email, password_hash, full_name, role, client_id, is_active, created_at)
             VALUES (?, ?, ?, ?, 'admin', NULL, 1, ?)",
            [$userId, $email, hash_password($password), $fullName, $now]
        );

        $siteId = uuid_v4();
        $rawApiKey = 'wp_' . bin2hex(random_bytes(24));
        db_execute(
            "INSERT INTO sites (id, client_id, name, code, location, timezone, api_key_hash, api_key_prefix, heartbeat_timeout_sec, status, is_active, created_at)
             VALUES (?, NULL, ?, ?, 'Plant Room', 'Africa/Johannesburg', ?, ?, 180, 'offline', 1, ?)",
            [$siteId, $siteName, $siteCode, hash_token($rawApiKey), substr($rawApiKey, 0, 14), $now]
        );
        seed_site_default_sensors($siteId, $now);

        $sess = create_session($userId);
        attach_session_cookie($sess['rawToken'], $sess['expiresAt']);
        record_login_event([
            'user_id' => $userId,
            'email' => $email,
            'full_name' => $fullName,
            'role' => 'admin',
            'event_type' => 'login_success',
            'reason' => 'Initial admin setup',
        ]);

        json_response([
            'ok' => true,
            'api_key' => $rawApiKey,
            'user' => [
                'id' => $userId,
                'email' => $email,
                'full_name' => $fullName,
                'role' => 'admin',
                'client_id' => null,
            ],
        ], 201);
    }

    if ($path === '/api/auth/login' && $method === 'POST') {
        $body = read_json_body();
        $email = strtolower(trim((string)($body['email'] ?? '')));
        $password = (string)($body['password'] ?? '');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $password === '') {
            json_error('Valid email and password are required.', 400);
        }

        $ip = get_client_ip();
        $rateKey = $ip . ':' . $email;
        if (!check_login_rate_limit($rateKey)) {
            record_login_event([
                'user_id' => null,
                'email' => $email,
                'event_type' => 'login_failed',
                'reason' => 'Rate limit exceeded',
            ]);
            json_error('Too many login attempts. Please try again in 15 minutes.', 429);
        }

        $user = db_query_one('SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1', [$email]);
        if ($user === null || !(int)$user['is_active'] || !verify_password($password, (string)$user['password_hash'])) {
            $failReason = $user === null
                ? 'Unknown email'
                : (!(int)$user['is_active'] ? 'Account disabled' : 'Invalid password');
            record_login_event([
                'user_id' => $user['id'] ?? null,
                'email' => $email,
                'full_name' => $user['full_name'] ?? '',
                'role' => $user['role'] ?? '',
                'event_type' => 'login_failed',
                'reason' => $failReason,
            ]);
            json_error('Invalid email or password.', 401);
        }

        clear_login_rate_limit($rateKey);
        $sess = create_session((string)$user['id']);
        attach_session_cookie($sess['rawToken'], $sess['expiresAt']);
        record_login_event([
            'user_id' => (string)$user['id'],
            'email' => (string)$user['email'],
            'full_name' => (string)$user['full_name'],
            'role' => (string)$user['role'],
            'event_type' => 'login_success',
        ]);

        json_response([
            'user' => [
                'id' => $user['id'],
                'email' => $user['email'],
                'full_name' => $user['full_name'],
                'role' => $user['role'],
                'client_id' => $user['client_id'],
            ],
        ]);
    }

    if ($path === '/api/auth/logout' && $method === 'POST') {
        $curUser = wp_get_current_user();
        if ($curUser !== null) {
            record_login_event([
                'user_id' => $curUser['id'],
                'email' => $curUser['email'],
                'full_name' => $curUser['full_name'],
                'role' => $curUser['role'],
                'event_type' => 'logout',
            ]);
        }
        $rawToken = (string)($_COOKIE[SESSION_COOKIE_NAME] ?? '');
        if ($rawToken !== '') {
            delete_session_by_token($rawToken);
        }
        clear_session_cookie();
        json_response(['ok' => true]);
    }

    json_error('Not found', 404);
}
