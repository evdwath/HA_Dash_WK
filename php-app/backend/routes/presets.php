<?php
declare(strict_types=1);

function handle_preset_routes(string $method, string $path): never {
    $user = require_auth();

    if ($path === '/api/presets' && $method === 'GET') {
        $rows = db_query('SELECT * FROM user_view_presets WHERE user_id = ? ORDER BY created_at ASC', [$user['id']]);
        $presets = [];
        foreach ($rows as $r) {
            $cfg = ['hiddenSiteIds' => [], 'hiddenCategories' => [], 'hiddenSensorKeys' => [], 'hideSummaryStrip' => false];
            $decoded = json_decode((string)$r['config_json'], true);
            if (is_array($decoded)) {
                $cfg = array_merge($cfg, $decoded);
            }
            $presets[] = [
                'id' => $r['id'],
                'name' => $r['name'],
                'is_default' => (bool)$r['is_default'],
                'config' => $cfg,
                'created_at' => (int)$r['created_at'],
                'updated_at' => (int)$r['updated_at'],
            ];
        }
        json_response(['presets' => $presets]);
    }

    if ($path === '/api/presets' && $method === 'POST') {
        $body = read_json_body();
        $name = trim((string)($body['name'] ?? ''));
        $config = $body['config'] ?? null;
        if ($name === '' || !is_array($config)) {
            json_error('Invalid preset payload', 400);
        }
        $isDefault = !empty($body['is_default']) ? 1 : 0;
        if ($isDefault) {
            db_execute('UPDATE user_view_presets SET is_default = 0 WHERE user_id = ?', [$user['id']]);
        }
        $id = uuid_v4();
        $now = now_ms();
        db_execute(
            'INSERT INTO user_view_presets (id, user_id, name, is_default, config_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$id, $user['id'], $name, $isDefault, json_encode($config), $now, $now]
        );
        json_response([
            'preset' => [
                'id' => $id,
                'name' => $name,
                'is_default' => (bool)$isDefault,
                'config' => $config,
                'created_at' => $now,
                'updated_at' => $now,
            ],
        ], 201);
    }

    if (preg_match('#^/api/presets/([^/]+)$#', $path, $m)) {
        $id = $m[1];
        if ($method === 'PUT') {
            $body = read_json_body();
            $existing = db_query_one('SELECT * FROM user_view_presets WHERE id = ? AND user_id = ?', [$id, $user['id']]);
            if ($existing === null) {
                json_error('Preset not found', 404);
            }
            $isDefault = array_key_exists('is_default', $body) ? ($body['is_default'] ? 1 : 0) : (int)$existing['is_default'];
            if ($isDefault) {
                db_execute('UPDATE user_view_presets SET is_default = 0 WHERE user_id = ?', [$user['id']]);
            }
            $nextName = !empty($body['name']) ? trim((string)$body['name']) : (string)$existing['name'];
            $nextCfg = isset($body['config']) && is_array($body['config']) ? json_encode($body['config']) : (string)$existing['config_json'];
            db_execute(
                'UPDATE user_view_presets SET name = ?, is_default = ?, config_json = ?, updated_at = ? WHERE id = ? AND user_id = ?',
                [$nextName, $isDefault, $nextCfg, now_ms(), $id, $user['id']]
            );
            json_response(['ok' => true]);
        }
        if ($method === 'DELETE') {
            $changes = db_execute('DELETE FROM user_view_presets WHERE id = ? AND user_id = ?', [$id, $user['id']]);
            if ($changes === 0) json_error('Preset not found', 404);
            json_response(['ok' => true]);
        }
    }

    json_error('Not found', 404);
}
