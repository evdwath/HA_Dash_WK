<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

const SESSION_COOKIE_NAME = 'wp_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function hash_token(string $raw): string {
    return hash('sha256', $raw);
}

function hash_password(string $password): string {
    return password_hash($password, PASSWORD_BCRYPT, ['cost' => 10]);
}

function verify_password(string $password, string $hash): bool {
    return password_verify($password, $hash);
}

function check_login_rate_limit(string $key): bool {
    $file = sys_get_temp_dir() . '/wp_ratelimit_' . hash('sha256', $key) . '.json';
    $now = time();
    $window = 900; // 15 min
    $timestamps = [];
    if (is_file($file)) {
        $raw = @file_get_contents($file);
        $decoded = $raw !== false ? json_decode($raw, true) : null;
        if (is_array($decoded)) {
            foreach ($decoded as $ts) {
                if (is_int($ts) && ($now - $ts) < $window) {
                    $timestamps[] = $ts;
                }
            }
        }
    }
    if (count($timestamps) >= 20) {
        return false;
    }
    $timestamps[] = $now;
    @file_put_contents($file, json_encode($timestamps));
    return true;
}

function clear_login_rate_limit(string $key): void {
    $file = sys_get_temp_dir() . '/wp_ratelimit_' . hash('sha256', $key) . '.json';
    if (is_file($file)) {
        @unlink($file);
    }
}

function create_session(string $userId): array {
    $rawToken = bin2hex(random_bytes(32));
    $tokenHash = hash_token($rawToken);
    $now = now_ms();
    $expiresAt = $now + SESSION_TTL_MS;

    db_execute(
        'INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
        [uuid_v4(), $userId, $tokenHash, $expiresAt, $now]
    );
    db_execute('UPDATE users SET last_login_at = ? WHERE id = ?', [$now, $userId]);

    return ['rawToken' => $rawToken, 'expiresAt' => $expiresAt];
}

function delete_session_by_token(string $rawToken): void {
    db_execute('DELETE FROM sessions WHERE token_hash = ?', [hash_token($rawToken)]);
}

function attach_session_cookie(string $rawToken, int $expiresAtMs): void {
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || str_starts_with(env_val('APP_URL'), 'https://');
    setcookie(SESSION_COOKIE_NAME, $rawToken, [
        'expires' => (int)floor($expiresAtMs / 1000),
        'path' => '/',
        'secure' => $isHttps,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function clear_session_cookie(): void {
    setcookie(SESSION_COOKIE_NAME, '', [
        'expires' => time() - 3600,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function wp_get_current_user(): ?array {
    $rawToken = $_COOKIE[SESSION_COOKIE_NAME] ?? '';
    if (!is_string($rawToken) || $rawToken === '') {
        return null;
    }
    try {
        $row = db_query_one(
            'SELECT u.id, u.email, u.full_name, u.role, u.client_id, u.is_active, s.expires_at AS session_expires_at
             FROM sessions s
             JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = ?',
            [hash_token($rawToken)]
        );
        if (!$row || !(int)$row['is_active'] || (int)$row['session_expires_at'] < now_ms()) {
            return null;
        }
        return [
            'id' => (string)$row['id'],
            'email' => (string)$row['email'],
            'full_name' => (string)$row['full_name'],
            'role' => (string)$row['role'],
            'client_id' => $row['client_id'] !== null ? (string)$row['client_id'] : null,
        ];
    } catch (Throwable $e) {
        return null;
    }
}

function is_setup_needed(): bool {
    try {
        $row = db_query_one('SELECT COUNT(*) AS cnt FROM users');
        return ((int)($row['cnt'] ?? 0)) === 0;
    } catch (Throwable $e) {
        return false;
    }
}

function require_auth(): array {
    $user = wp_get_current_user();
    if ($user === null) {
        json_error('Unauthorized', 401);
    }
    return $user;
}

function require_role(array $allowedRoles): array {
    $user = require_auth();
    if (!in_array($user['role'], $allowedRoles, true)) {
        json_error('Forbidden', 403);
    }
    return $user;
}

function get_permitted_sites_for_user(array $user): array {
    if ($user['role'] === 'admin' || $user['role'] === 'technician') {
        return db_query('SELECT * FROM sites WHERE is_active = 1 ORDER BY code ASC, name ASC');
    }
    return db_query(
        'SELECT s.*
         FROM sites s
         JOIN user_site_access usa ON usa.site_id = s.id
         WHERE s.is_active = 1 AND usa.user_id = ?
         ORDER BY s.code ASC, s.name ASC',
        [$user['id']]
    );
}

function can_user_access_site(array $user, string $siteId): bool {
    if ($user['role'] === 'admin' || $user['role'] === 'technician') {
        return true;
    }
    $row = db_query_one(
        'SELECT usa.site_id
         FROM user_site_access usa
         JOIN sites s ON s.id = usa.site_id
         WHERE usa.user_id = ? AND usa.site_id = ? AND s.is_active = 1',
        [$user['id'], $siteId]
    );
    return $row !== null;
}

function get_hidden_sensor_ids_for_user(array $user, string $siteId): array {
    if ($user['role'] === 'admin' || $user['role'] === 'technician') {
        return [];
    }
    $row = db_query_one(
        'SELECT hidden_sensor_ids_json FROM user_site_access WHERE user_id = ? AND site_id = ?',
        [$user['id'], $siteId]
    );
    if (!$row || empty($row['hidden_sensor_ids_json'])) {
        return [];
    }
    $parsed = json_decode((string)$row['hidden_sensor_ids_json'], true);
    if (!is_array($parsed)) {
        return [];
    }
    return array_values(array_filter($parsed, 'is_string'));
}
