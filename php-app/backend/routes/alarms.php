<?php
declare(strict_types=1);

function handle_alarm_routes(string $method, string $path): never {
    if ($path === '/api/alarms' && $method === 'GET') {
        $user = require_auth();
        $sites = get_permitted_sites_for_user($user);
        if (count($sites) === 0) {
            json_response(['alarms' => [], 'sites' => []]);
        }

        $allowedIds = array_map(static fn(array $s): string => (string)$s['id'], $sites);
        $siteFilter = (string)($_GET['siteId'] ?? '');
        $statusFilter = (string)($_GET['status'] ?? '');
        $severityFilter = (string)($_GET['severity'] ?? '');
        $limit = min(200, max(10, (int)($_GET['limit'] ?? 100)));

        $targetIds = ($siteFilter !== '' && in_array($siteFilter, $allowedIds, true)) ? [$siteFilter] : $allowedIds;
        $placeholders = implode(',', array_fill(0, count($targetIds), '?'));
        $conds = ["a.site_id IN ($placeholders)"];
        $params = $targetIds;

        if (in_array($statusFilter, ['active', 'acknowledged', 'resolved'], true)) {
            $conds[] = 'a.status = ?';
            $params[] = $statusFilter;
        }
        if (in_array($severityFilter, ['info', 'warning', 'critical'], true)) {
            $conds[] = 'a.severity = ?';
            $params[] = $severityFilter;
        }

        $alarms = db_query(
            'SELECT a.*, s.name AS site_name, s.code AS site_code, u.full_name AS ack_user_name
             FROM alarm_events a
             JOIN sites s ON s.id = a.site_id
             LEFT JOIN users u ON u.id = a.acknowledged_by
             WHERE ' . implode(' AND ', $conds) . '
             ORDER BY a.triggered_at DESC
             LIMIT ' . $limit,
            $params
        );

        $siteSummary = array_map(
            static fn(array $s): array => ['id' => $s['id'], 'name' => $s['name'], 'code' => $s['code']],
            $sites
        );
        json_response(['alarms' => $alarms, 'sites' => $siteSummary]);
    }

    if (preg_match('#^/api/alarms/([^/]+)/ack$#', $path, $m) && $method === 'POST') {
        $user = require_role(['admin', 'technician']);
        $id = $m[1];
        $body = read_json_body();
        $note = trim((string)($body['note'] ?? ''));

        $alarm = db_query_one('SELECT * FROM alarm_events WHERE id = ?', [$id]);
        if ($alarm === null) {
            json_error('Alarm not found', 404);
        }
        if (!can_user_access_site($user, (string)$alarm['site_id'])) {
            json_error('Forbidden', 403);
        }
        if ($alarm['status'] === 'resolved') {
            json_error('Alarm is already resolved', 400);
        }

        db_execute(
            "UPDATE alarm_events
             SET status = 'acknowledged', acknowledged_by = ?, acknowledged_at = ?, ack_note = ?
             WHERE id = ?",
            [$user['id'], now_ms(), $note !== '' ? $note : null, $id]
        );
        json_response(['ok' => true]);
    }

    json_error('Not found', 404);
}
