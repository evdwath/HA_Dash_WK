<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

function base64url_encode(string $data): string {
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function base64url_decode(string $data): string {
    $pad = strlen($data) % 4;
    if ($pad > 0) {
        $data .= str_repeat('=', 4 - $pad);
    }
    $decoded = base64_decode(strtr($data, '-_', '+/'), true);
    return $decoded === false ? '' : $decoded;
}

function get_vapid_public_key(): ?string {
    $k = env_val('VAPID_PUBLIC_KEY', '');
    return $k !== '' ? $k : null;
}

function build_p256_pkcs8_pem(string $rawPriv32, string $rawPub65): string {
    // SEC1 ECPrivateKey wrapping raw 32-byte private key + 65-byte uncompressed public key for prime256v1
    $oid = "\x06\x08\x2a\x86\x48\xce\x3d\x03\x01\x07"; // 1.2.840.10045.3.1.7 (prime256v1)
    $sec1 = "\x30" . chr(7 + strlen($rawPriv32) + 2 + strlen($oid) + 4 + strlen($rawPub65));
    // Simpler: construct DER with exact length helpers
    $derLen = static function (string $s): string {
        $l = strlen($s);
        if ($l < 128) return chr($l);
        $bytes = ltrim(pack('N', $l), "\x00");
        return chr(0x80 | strlen($bytes)) . $bytes;
    };
    $tlv = static function (string $tag, string $val) use ($derLen): string {
        return $tag . $derLen($val) . $val;
    };
    $ver = "\x02\x01\x01";
    $privOctet = $tlv("\x04", $rawPriv32);
    $params = $tlv("\xa0", $oid);
    $pubBit = $tlv("\xa1", $tlv("\x03", "\x00" . $rawPub65));
    $ecPriv = $tlv("\x30", $ver . $privOctet . $params . $pubBit);
    return "-----BEGIN EC PRIVATE KEY-----\n" . chunk_split(base64_encode($ecPriv), 64, "\n") . "-----END EC PRIVATE KEY-----\n";
}

function der_sig_to_jose(string $der): string {
    $pos = 0;
    if (ord($der[$pos++]) !== 0x30) return '';
    $len = ord($der[$pos++]);
    if ($len & 0x80) $pos += ($len & 0x7f);
    if (ord($der[$pos++]) !== 0x02) return '';
    $rLen = ord($der[$pos++]);
    $r = substr($der, $pos, $rLen);
    $pos += $rLen;
    if (ord($der[$pos++]) !== 0x02) return '';
    $sLen = ord($der[$pos++]);
    $s = substr($der, $pos, $sLen);
    $r = str_pad(ltrim($r, "\x00"), 32, "\x00", STR_PAD_LEFT);
    $s = str_pad(ltrim($s, "\x00"), 32, "\x00", STR_PAD_LEFT);
    return substr($r, -32) . substr($s, -32);
}

function build_p256_spki_pem(string $rawPub65): string {
    $prefix = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200');
    return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($prefix . $rawPub65), 64, "\n") . "-----END PUBLIC KEY-----\n";
}

function send_single_web_push(array $sub, array $payload): int {
    $vapidPub = env_val('VAPID_PUBLIC_KEY', '');
    $vapidPriv = env_val('VAPID_PRIVATE_KEY', '');
    $subject = env_val('VAPID_SUBJECT', 'mailto:alerts@waterplant.local');
    if ($vapidPub === '' || $vapidPriv === '' || !function_exists('curl_init') || !function_exists('openssl_pkey_new')) {
        return 0;
    }

    $parts = parse_url((string)$sub['endpoint']);
    if (!$parts || empty($parts['scheme']) || empty($parts['host'])) {
        return 0;
    }
    $aud = $parts['scheme'] . '://' . $parts['host'] . (isset($parts['port']) ? ':' . $parts['port'] : '');

    $rawVapidPub = base64url_decode($vapidPub);
    $rawVapidPriv = base64url_decode($vapidPriv);
    if (strlen($rawVapidPub) !== 65 || strlen($rawVapidPriv) !== 32) {
        return 0;
    }

    $jwtHeader = base64url_encode(json_encode(['typ' => 'JWT', 'alg' => 'ES256']));
    $jwtClaims = base64url_encode(json_encode(['aud' => $aud, 'exp' => time() + 43200, 'sub' => $subject]));
    $vapidPem = build_p256_pkcs8_pem($rawVapidPriv, $rawVapidPub);
    $privKeyRes = @openssl_pkey_get_private($vapidPem);
    if (!$privKeyRes) {
        return 0;
    }
    $derSig = '';
    if (!@openssl_sign($jwtHeader . '.' . $jwtClaims, $derSig, $privKeyRes, OPENSSL_ALGO_SHA256)) {
        return 0;
    }
    $jwt = $jwtHeader . '.' . $jwtClaims . '.' . base64url_encode(der_sig_to_jose($derSig));

    // Encrypt payload per RFC 8291 (aes128gcm)
    $uaPub = base64url_decode((string)$sub['p256dh']);
    $authSecret = base64url_decode((string)$sub['auth']);
    if (strlen($uaPub) !== 65 || strlen($authSecret) !== 16) {
        return 0;
    }

    $localKey = @openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
    if (!$localKey) {
        return 0;
    }
    $localDetails = openssl_pkey_get_details($localKey);
    $x = str_pad($localDetails['ec']['x'] ?? '', 32, "\x00", STR_PAD_LEFT);
    $y = str_pad($localDetails['ec']['y'] ?? '', 32, "\x00", STR_PAD_LEFT);
    $asPub = "\x04" . $x . $y;

    $peerPubPem = build_p256_spki_pem($uaPub);
    $peerKey = @openssl_pkey_get_public($peerPubPem);
    if (!$peerKey || !function_exists('openssl_pkey_derive')) {
        return 0;
    }
    $sharedSecret = @openssl_pkey_derive($peerKey, $localKey, 32);
    if ($sharedSecret === false) {
        return 0;
    }

    $salt = random_bytes(16);
    $prkKey = hash_hmac('sha256', $sharedSecret, $authSecret, true);
    $keyInfo = "WebPush: info\x00" . $uaPub . $asPub . "\x01";
    $ikm = hash_hmac('sha256', $keyInfo, $prkKey, true);

    $prk = hash_hmac('sha256', $ikm, $salt, true);
    $cek = substr(hash_hmac('sha256', "Content-Encoding: aes128gcm\x00\x01", $prk, true), 0, 16);
    $nonce = substr(hash_hmac('sha256', "Content-Encoding: nonce\x00\x01", $prk, true), 0, 12);

    $plaintext = json_encode($payload) . "\x02";
    $tag = '';
    $ciphertext = openssl_encrypt($plaintext, 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag, '', 16);
    if ($ciphertext === false) {
        return 0;
    }

    $header = $salt . pack('N', 4096) . chr(strlen($asPub)) . $asPub;
    $body = $header . $ciphertext . $tag;

    $ch = curl_init((string)$sub['endpoint']);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/octet-stream',
            'Content-Encoding: aes128gcm',
            'TTL: 86400',
            'Authorization: vapid t=' . $jwt . ', k=' . $vapidPub,
        ],
    ]);
    curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return $status;
}

function dispatch_alarm_push_notifications(array $params): array {
    if (get_vapid_public_key() === null) {
        return ['sent' => 0, 'failed' => 0];
    }

    $rank = ['info' => 1, 'warning' => 2, 'critical' => 3];
    $subs = db_query(
        "SELECT ps.id, ps.user_id, ps.endpoint, ps.p256dh, ps.auth, u.role,
                np.push_enabled, np.min_severity, np.cooldown_sec, np.last_notified_json
         FROM push_subscriptions ps
         JOIN users u ON u.id = ps.user_id
         LEFT JOIN notification_preferences np ON np.user_id = ps.user_id
         WHERE u.is_active = 1
           AND (
             u.role IN ('admin', 'technician')
             OR EXISTS (SELECT 1 FROM user_site_access usa WHERE usa.user_id = u.id AND usa.site_id = ?)
           )",
        [$params['siteId']]
    );

    if (count($subs) === 0) {
        return ['sent' => 0, 'failed' => 0];
    }

    $now = now_ms();
    $cooldownKey = $params['siteId'] . ':' . $params['alarmType'];
    $checkedUsers = [];
    $sent = 0;
    $failed = 0;

    foreach ($subs as $sub) {
        $uid = (string)$sub['user_id'];
        if (!array_key_exists($uid, $checkedUsers)) {
            $enabled = $sub['push_enabled'] === null ? true : (bool)$sub['push_enabled'];
            $minSev = (string)($sub['min_severity'] ?? 'warning');
            $cooldownSec = (int)($sub['cooldown_sec'] ?? 300);
            $lastMap = [];
            if (!empty($sub['last_notified_json'])) {
                $decoded = json_decode((string)$sub['last_notified_json'], true);
                if (is_array($decoded)) $lastMap = $decoded;
            }
            $lastTs = (int)($lastMap[$cooldownKey] ?? 0);
            $passesSeverity = ($rank[$params['severity']] ?? 2) >= ($rank[$minSev] ?? 2);
            $passesCooldown = ($now - $lastTs) >= ($cooldownSec * 1000);
            $allowed = $enabled && $passesSeverity && $passesCooldown;
            $checkedUsers[$uid] = $allowed;

            if ($allowed) {
                $lastMap[$cooldownKey] = $now;
                db_execute(
                    'INSERT INTO notification_preferences (user_id, push_enabled, min_severity, cooldown_sec, last_notified_json)
                     VALUES (?, 1, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE last_notified_json = VALUES(last_notified_json)',
                    [$uid, $minSev, $cooldownSec, json_encode($lastMap)]
                );
            }
        }

        if (!$checkedUsers[$uid]) {
            continue;
        }

        $status = send_single_web_push($sub, [
            'title' => ($params['severity'] === 'critical' ? 'CRITICAL: ' : '') . $params['siteName'],
            'body' => $params['message'],
            'severity' => $params['severity'],
            'url' => '/sites/' . $params['siteId'],
            'tag' => $cooldownKey,
        ]);

        if ($status >= 200 && $status < 300) {
            $sent++;
        } else {
            $failed++;
            if ($status === 404 || $status === 410) {
                db_execute('DELETE FROM push_subscriptions WHERE id = ?', [$sub['id']]);
            }
        }
    }

    return ['sent' => $sent, 'failed' => $failed];
}

function send_test_push_to_user(string $userId): array {
    if (get_vapid_public_key() === null) {
        return ['sent' => 0, 'failed' => 0, 'configured' => false];
    }
    $subs = db_query('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?', [$userId]);
    $sent = 0;
    $failed = 0;
    foreach ($subs as $sub) {
        $status = send_single_web_push($sub, [
            'title' => 'Water Plant Monitor — Test Alert',
            'body' => 'Push notifications are active and working on this device.',
            'severity' => 'info',
            'url' => '/alarms',
            'tag' => 'test-push',
        ]);
        if ($status >= 200 && $status < 300) {
            $sent++;
        } else {
            $failed++;
            if ($status === 404 || $status === 410) {
                db_execute('DELETE FROM push_subscriptions WHERE id = ?', [$sub['id']]);
            }
        }
    }
    return ['sent' => $sent, 'failed' => $failed, 'configured' => true];
}
