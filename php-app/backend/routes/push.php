<?php
declare(strict_types=1);

require_once __DIR__ . '/../push.php';

function handle_push_routes(string $method, string $path): never {
    $user = require_auth();

    if ($path === '/api/push/vapid-key' && $method === 'GET') {
        $pub = get_vapid_public_key();
        json_response(['configured' => $pub !== null, 'publicKey' => $pub]);
    }

    if ($path === '/api/push/subscribe' && $method === 'POST') {
        $body = read_json_body();
        $endpoint = (string)($body['endpoint'] ?? '');
        $keys = $body['keys'] ?? [];
        $p256dh = (string)($keys['p256dh'] ?? '');
        $auth = (string)($keys['auth'] ?? '');
        if (!filter_var($endpoint, FILTER_VALIDATE_URL) || $p256dh === '' || $auth === '') {
            json_error('Invalid push subscription', 400);
        }
        $ua = substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 250);
        $existing = db_query_one('SELECT id FROM push_subscriptions WHERE endpoint = ?', [$endpoint]);
        if ($existing !== null) {
            db_execute(
                'UPDATE push_subscriptions SET user_id = ?, p256dh = ?, auth = ?, user_agent = ? WHERE id = ?',
                [$user['id'], $p256dh, $auth, $ua, $existing['id']]
            );
        } else {
            db_execute(
                'INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)',
                [uuid_v4(), $user['id'], $endpoint, $p256dh, $auth, $ua, now_ms()]
            );
        }
        json_response(['ok' => true]);
    }

    if ($path === '/api/push/subscribe' && $method === 'DELETE') {
        $body = read_json_body();
        $endpoint = (string)($body['endpoint'] ?? '');
        if ($endpoint !== '') {
            db_execute('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?', [$user['id'], $endpoint]);
        } else {
            db_execute('DELETE FROM push_subscriptions WHERE user_id = ?', [$user['id']]);
        }
        json_response(['ok' => true]);
    }

    if ($path === '/api/push/preferences' && $method === 'GET') {
        $pref = db_query_one('SELECT push_enabled, min_severity, cooldown_sec FROM notification_preferences WHERE user_id = ?', [$user['id']]);
        $cnt = db_query_one('SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE user_id = ?', [$user['id']]);
        json_response([
            'preferences' => [
                'push_enabled' => $pref !== null ? (bool)$pref['push_enabled'] : true,
                'min_severity' => $pref['min_severity'] ?? 'warning',
                'cooldown_sec' => (int)($pref['cooldown_sec'] ?? 300),
            ],
            'subscription_count' => (int)($cnt['cnt'] ?? 0),
        ]);
    }

    if ($path === '/api/push/preferences' && $method === 'PUT') {
        $body = read_json_body();
        $enabledInt = !empty($body['push_enabled']) ? 1 : 0;
        $minSev = in_array($body['min_severity'] ?? '', ['info', 'warning', 'critical'], true)
            ? (string)$body['min_severity']
            : 'warning';
        $cooldown = max(30, min(86400, (int)($body['cooldown_sec'] ?? 300)));

        db_execute(
            "INSERT INTO notification_preferences (user_id, push_enabled, min_severity, cooldown_sec, last_notified_json)
             VALUES (?, ?, ?, ?, '{}')
             ON DUPLICATE KEY UPDATE
               push_enabled = VALUES(push_enabled),
               min_severity = VALUES(min_severity),
               cooldown_sec = VALUES(cooldown_sec)",
            [$user['id'], $enabledInt, $minSev, $cooldown]
        );
        json_response(['ok' => true]);
    }

    if ($path === '/api/push/test' && $method === 'POST') {
        json_response(send_test_push_to_user($user['id']));
    }

    json_error('Not found', 404);
}
