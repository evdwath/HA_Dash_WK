<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/push.php';

function run_watchdog_tick(): array {
    $now = now_ms();
    $sites = db_query('SELECT * FROM sites WHERE is_active = 1');
    $newlyOffline = 0;

    foreach ($sites as $site) {
        $timeoutSec = (int)($site['heartbeat_timeout_sec'] ?? 180);
        $timeoutMs = $timeoutSec * 1000;
        $lastSeen = $site['last_seen_at'] !== null ? (int)$site['last_seen_at'] : 0;
        $isStale = $lastSeen === 0 || ($now - $lastSeen) > $timeoutMs;

        if ($isStale) {
            if ($site['status'] !== 'offline') {
                db_execute("UPDATE sites SET status = 'offline' WHERE id = ?", [$site['id']]);
                $newlyOffline++;
            }

            $existing = db_query_one(
                "SELECT id FROM alarm_events
                 WHERE site_id = ? AND alarm_type = 'site_offline' AND status IN ('active', 'acknowledged')
                 LIMIT 1",
                [$site['id']]
            );
            if ($existing === null) {
                $msg = "Site {$site['name']} ({$site['code']}) has not reported for over {$timeoutSec}s.";
                db_execute(
                    "INSERT INTO alarm_events (id, site_id, sensor_id, alarm_type, severity, status, message, trigger_value, triggered_at)
                     VALUES (?, ?, NULL, 'site_offline', 'critical', 'active', ?, ?, ?)",
                    [uuid_v4(), $site['id'], $msg, "{$timeoutSec}s timeout", $now]
                );
                dispatch_alarm_push_notifications([
                    'siteId' => $site['id'],
                    'siteName' => $site['name'],
                    'alarmType' => 'site_offline',
                    'severity' => 'critical',
                    'message' => $msg,
                ]);
            }
        }
    }

    $pruned = db_execute('DELETE FROM sessions WHERE expires_at < ?', [$now]);

    return [
        'checked_sites' => count($sites),
        'newly_offline' => $newlyOffline,
        'expired_sessions_pruned' => $pruned,
        'ran_at' => $now,
    ];
}
