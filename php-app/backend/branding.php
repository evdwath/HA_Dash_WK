<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

function default_branding(): array {
    return [
        'id' => 'default',
        'company_name' => 'AquaGuard Water Systems',
        'tagline' => 'Backup Water Plant Telemetry & Automated Reporting',
        'logo_data_url' => null,
        'accent_color' => '#0284c7',
        'phone' => '',
        'email' => '',
        'website' => '',
        'address' => '',
        'report_footer' => 'Generated automatically from verified site telemetry.',
        'updated_at' => now_ms(),
    ];
}

function get_branding(): array {
    try {
        $row = db_query_one('SELECT * FROM branding_settings LIMIT 1');
        if ($row !== null) {
            return $row;
        }
    } catch (Throwable $e) {
        error_log('[get_branding] Falling back to default branding: ' . $e->getMessage());
    }
    return default_branding();
}

function update_branding(array $patch): array {
    $existing = db_query_one('SELECT * FROM branding_settings LIMIT 1');
    $def = default_branding();
    $now = now_ms();

    $merged = [
        'company_name' => (string)($patch['company_name'] ?? $existing['company_name'] ?? $def['company_name']),
        'tagline' => (string)($patch['tagline'] ?? $existing['tagline'] ?? $def['tagline']),
        'logo_data_url' => array_key_exists('logo_data_url', $patch)
            ? $patch['logo_data_url']
            : ($existing['logo_data_url'] ?? null),
        'accent_color' => (string)($patch['accent_color'] ?? $existing['accent_color'] ?? $def['accent_color']),
        'phone' => (string)($patch['phone'] ?? $existing['phone'] ?? ''),
        'email' => (string)($patch['email'] ?? $existing['email'] ?? ''),
        'website' => (string)($patch['website'] ?? $existing['website'] ?? ''),
        'address' => (string)($patch['address'] ?? $existing['address'] ?? ''),
        'report_footer' => array_key_exists('report_footer', $patch)
            ? $patch['report_footer']
            : ($existing['report_footer'] ?? $def['report_footer']),
    ];

    if ($existing !== null) {
        db_execute(
            'UPDATE branding_settings
             SET company_name = ?, tagline = ?, logo_data_url = ?, accent_color = ?,
                 phone = ?, email = ?, website = ?, address = ?, report_footer = ?, updated_at = ?
             WHERE id = ?',
            [
                $merged['company_name'],
                $merged['tagline'],
                $merged['logo_data_url'],
                $merged['accent_color'],
                $merged['phone'],
                $merged['email'],
                $merged['website'],
                $merged['address'],
                $merged['report_footer'],
                $now,
                $existing['id'],
            ]
        );
        return array_merge(['id' => $existing['id']], $merged, ['updated_at' => $now]);
    }

    $newId = uuid_v4();
    db_execute(
        'INSERT INTO branding_settings
         (id, company_name, tagline, logo_data_url, accent_color, phone, email, website, address, report_footer, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
            $newId,
            $merged['company_name'],
            $merged['tagline'],
            $merged['logo_data_url'],
            $merged['accent_color'],
            $merged['phone'],
            $merged['email'],
            $merged['website'],
            $merged['address'],
            $merged['report_footer'],
            $now,
        ]
    );
    return array_merge(['id' => $newId], $merged, ['updated_at' => $now]);
}
