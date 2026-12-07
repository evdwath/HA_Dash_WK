<?php
declare(strict_types=1);

/**
 * Zero-dependency pure PHP PDF 1.4 vector report generator for Water Plant Monitor.
 * Uses built-in PDF Helvetica / Helvetica-Bold fonts + optional GD JPEG logo embedding.
 */
class SimplePdf {
    private float $pageW = 595.28; // A4 pt
    private float $pageH = 841.89;
    private array $pages = [];
    private int $curPage = -1;
    private ?array $logoInfo = null; // ['data' => string, 'w' => int, 'h' => int]

    public function __construct() {
        $this->addPage();
    }

    public function addPage(): void {
        $this->pages[] = '';
        $this->curPage = count($this->pages) - 1;
    }

    public function pageCount(): int {
        return count($this->pages);
    }

    public function setPage(int $idx): void {
        $this->curPage = $idx;
    }

    public function pageWidth(): float {
        return $this->pageW;
    }

    public function pageHeight(): float {
        return $this->pageH;
    }

    private function py(float $topY): float {
        return $this->pageH - $topY;
    }

    private function hexRgb(string $hex): array {
        $h = ltrim($hex, '#');
        if (strlen($h) !== 6 || !ctype_xdigit($h)) {
            return [0.01, 0.52, 0.78];
        }
        return [
            round(hexdec(substr($h, 0, 2)) / 255.0, 4),
            round(hexdec(substr($h, 2, 2)) / 255.0, 4),
            round(hexdec(substr($h, 4, 2)) / 255.0, 4),
        ];
    }

    private function esc(string $text): string {
        // Convert common UTF-8 symbols to Latin-1 / ASCII safe equivalents for PDF Helvetica
        $text = str_replace(['—', '–', '·', '³', '°', '→'], ['-', '-', '-', '3', 'deg', '->'], $text);
        $latin = @iconv('UTF-8', 'ISO-8859-1//TRANSLIT//IGNORE', $text);
        if ($latin === false) {
            $latin = preg_replace('/[^\x20-\x7e]/', '?', $text) ?? '';
        }
        return str_replace(['\\', '(', ')', "\r", "\n"], ['\\\\', '\\(', '\\)', ' ', ' '], $latin);
    }

    private function out(string $cmd): void {
        $this->pages[$this->curPage] .= $cmd . "\n";
    }

    public function rectFill(float $x, float $topY, float $w, float $h, string $fillHex): void {
        [$r, $g, $b] = $this->hexRgb($fillHex);
        $y = $this->py($topY + $h);
        $this->out(sprintf('%.4F %.4F %.4F rg %.2F %.2F %.2F %.2F re f', $r, $g, $b, $x, $y, $w, $h));
    }

    public function rectFillStroke(float $x, float $topY, float $w, float $h, string $fillHex, string $strokeHex, float $lw = 0.75): void {
        [$fr, $fg, $fb] = $this->hexRgb($fillHex);
        [$sr, $sg, $sb] = $this->hexRgb($strokeHex);
        $y = $this->py($topY + $h);
        $this->out(sprintf(
            '%.2F w %.4F %.4F %.4F rg %.4F %.4F %.4F RG %.2F %.2F %.2F %.2F re B',
            $lw, $fr, $fg, $fb, $sr, $sg, $sb, $x, $y, $w, $h
        ));
    }

    public function line(float $x1, float $topY1, float $x2, float $topY2, string $hex, float $lw = 0.75): void {
        [$r, $g, $b] = $this->hexRgb($hex);
        $this->out(sprintf(
            '%.2F w %.4F %.4F %.4F RG %.2F %.2F m %.2F %.2F l S',
            $lw, $r, $g, $b, $x1, $this->py($topY1), $x2, $this->py($topY2)
        ));
    }

    public function polyline(array $pts, string $hex, float $lw = 1.4): void {
        if (count($pts) < 2) return;
        [$r, $g, $b] = $this->hexRgb($hex);
        $buf = sprintf('%.2F w %.4F %.4F %.4F RG ', $lw, $r, $g, $b);
        $first = true;
        foreach ($pts as [$px, $topY]) {
            $buf .= sprintf('%.2F %.2F %s ', $px, $this->py($topY), $first ? 'm' : 'l');
            $first = false;
        }
        $this->out($buf . 'S');
    }

    public function text(
        float $x,
        float $topY,
        string $str,
        float $size = 9.0,
        string $hex = '#0f172a',
        bool $bold = false,
        string $align = 'left',
        float $boxWidth = 0.0
    ): void {
        [$r, $g, $b] = $this->hexRgb($hex);
        $font = $bold ? 'F2' : 'F1';
        $safe = $this->esc($str);
        $drawX = $x;
        if ($boxWidth > 0 && ($align === 'right' || $align === 'center')) {
            $approxW = strlen($safe) * ($size * ($bold ? 0.54 : 0.49));
            if ($align === 'right') {
                $drawX = max($x, $x + $boxWidth - $approxW);
            } elseif ($align === 'center') {
                $drawX = $x + max(0.0, ($boxWidth - $approxW) / 2.0);
            }
        }
        $baselineY = $this->py($topY + $size);
        $this->out(sprintf(
            'BT /%s %.2F Tf %.4F %.4F %.4F rg 1 0 0 1 %.2F %.2F Tm (%s) Tj ET',
            $font, $size, $r, $g, $b, $drawX, $baselineY, $safe
        ));
    }

    public function setLogoFromDataUrl(?string $dataUrl): bool {
        if (!$dataUrl || !preg_match('#^data:image/(png|jpeg|jpg);base64,(.+)$#i', $dataUrl, $m)) {
            return false;
        }
        $raw = base64_decode($m[2], true);
        if ($raw === false) return false;
        if (strtolower($m[1]) === 'png') {
            if (!function_exists('imagecreatefromstring') || !function_exists('imagejpeg')) {
                return false;
            }
            $img = @imagecreatefromstring($raw);
            if (!$img) return false;
            $w = imagesx($img);
            $h = imagesy($img);
            $bg = imagecreatetruecolor($w, $h);
            $white = imagecolorallocate($bg, 255, 255, 255);
            imagefill($bg, 0, 0, $white);
            imagecopy($bg, $img, 0, 0, 0, 0, $w, $h);
            ob_start();
            imagejpeg($bg, null, 88);
            $jpg = ob_get_clean();
            imagedestroy($img);
            imagedestroy($bg);
            if (!is_string($jpg) || $jpg === '') return false;
            $this->logoInfo = ['data' => $jpg, 'w' => $w, 'h' => $h];
            return true;
        }
        $info = @getimagesizefromstring($raw);
        if (!$info) return false;
        $this->logoInfo = ['data' => $raw, 'w' => (int)$info[0], 'h' => (int)$info[1]];
        return true;
    }

    public function drawLogo(float $x, float $topY, float $maxW, float $maxH): void {
        if ($this->logoInfo === null) return;
        $iw = max(1, $this->logoInfo['w']);
        $ih = max(1, $this->logoInfo['h']);
        $scale = min($maxW / $iw, $maxH / $ih);
        $dw = $iw * $scale;
        $dh = $ih * $scale;
        $dx = $x + ($maxW - $dw) / 2.0;
        $dy = $this->py($topY + ($maxH + $dh) / 2.0);
        $this->out(sprintf('q %.2F 0 0 %.2F %.2F %.2F cm /Im1 Do Q', $dw, $dh, $dx, $dy));
    }

    public function output(): string {
        $objects = [];
        $addObj = static function (string $body) use (&$objects): int {
            $objects[] = $body;
            return count($objects);
        };

        $fontRegularId = $addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
        $fontBoldId = $addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

        $imgId = null;
        if ($this->logoInfo !== null) {
            $imgData = $this->logoInfo['data'];
            $imgId = $addObj(sprintf(
                "<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length %d >>\nstream\n%s\nendstream",
                $this->logoInfo['w'],
                $this->logoInfo['h'],
                strlen($imgData),
                $imgData
            ));
        }

        $pagesPlaceholderId = $addObj('');
        $pageIds = [];

        $resXobj = $imgId !== null ? " /XObject << /Im1 {$imgId} 0 R >>" : '';
        $resources = "<< /Font << /F1 {$fontRegularId} 0 R /F2 {$fontBoldId} 0 R >>{$resXobj} >>";

        foreach ($this->pages as $stream) {
            $contentId = $addObj("<< /Length " . strlen($stream) . " >>\nstream\n" . $stream . "endstream");
            $pageId = $addObj(sprintf(
                '<< /Type /Page /Parent %d 0 R /MediaBox [0 0 %.2F %.2F] /Resources %s /Contents %d 0 R >>',
                $pagesPlaceholderId,
                $this->pageW,
                $this->pageH,
                $resources,
                $contentId
            ));
            $pageIds[] = $pageId;
        }

        $kidsStr = implode(' ', array_map(static fn(int $id): string => "$id 0 R", $pageIds));
        $objects[$pagesPlaceholderId - 1] = sprintf('<< /Type /Pages /Kids [%s] /Count %d >>', $kidsStr, count($pageIds));
        $catalogId = $addObj(sprintf('<< /Type /Catalog /Pages %d 0 R >>', $pagesPlaceholderId));

        $pdf = "%PDF-1.4\n";
        $offsets = [0];
        foreach ($objects as $idx => $body) {
            $offsets[] = strlen($pdf);
            $objNum = $idx + 1;
            $pdf .= "{$objNum} 0 obj\n{$body}\nendobj\n";
        }
        $xrefPos = strlen($pdf);
        $pdf .= "xref\n0 " . (count($objects) + 1) . "\n0000000000 65535 f \n";
        for ($i = 1; $i <= count($objects); $i++) {
            $pdf .= sprintf("%010d 00000 n \n", $offsets[$i]);
        }
        $pdf .= sprintf("trailer\n<< /Size %d /Root %d 0 R >>\nstartxref\n%d\n%%%%EOF", count($objects) + 1, $catalogId, $xrefPos);
        return $pdf;
    }
}

function pdf_fmt_date(int $ms): string {
    return gmdate('Y-m-d H:i', (int)floor($ms / 1000)) . ' UTC';
}

function pdf_fmt_short(int $ms): string {
    return gmdate('m-d H:i', (int)floor($ms / 1000));
}

function pdf_draw_line_chart(SimplePdf $pdf, array $opts): void {
    $x = $opts['x'];
    $y = $opts['y'];
    $w = $opts['width'];
    $h = $opts['height'];
    $padL = 42.0;
    $padR = 14.0;
    $padT = 26.0;
    $padB = 26.0;
    $plotW = $w - $padL - $padR;
    $plotH = $h - $padT - $padB;

    $pdf->rectFillStroke($x, $y, $w, $h, '#ffffff', '#cbd5e1');
    $pdf->text($x + 12, $y + 8, $opts['title'], 10.0, '#0f172a', true);

    $lx = $x + $w - 14;
    foreach (array_reverse($opts['series']) as $s) {
        $tw = strlen($s['label']) * 4.4;
        $lx -= $tw;
        $pdf->text($lx, $y + 9, $s['label'], 8.0, '#334155');
        $lx -= 12;
        $pdf->rectFill($lx, $y + 11, 8, 5, $s['color']);
        $lx -= 10;
    }

    $allVals = [];
    foreach ($opts['series'] as $s) {
        foreach ($s['points'] as $pt) {
            $allVals[] = (float)$pt['val'];
        }
    }
    if (count($allVals) === 0) {
        $pdf->text($x + $padL, $y + ($h / 2), 'No telemetry samples in selected range.', 9.0, '#64748b');
        return;
    }

    $yMin = $opts['yMinFixed'] ?? min($allVals);
    $yMax = $opts['yMaxFixed'] ?? max($allVals);
    if ($yMax <= $yMin) {
        $yMax = $yMin + 10.0;
    } elseif (!isset($opts['yMaxFixed'])) {
        $yMax *= 1.1;
    }
    $timeSpan = max(1, $opts['to'] - $opts['from']);

    for ($i = 0; $i <= 4; $i++) {
        $frac = $i / 4.0;
        $gy = $y + $padT + $plotH - $frac * $plotH;
        $val = $yMin + $frac * ($yMax - $yMin);
        $lbl = number_format($val, ($yMax - $yMin) >= 10 ? 0 : 1, '.', '') . $opts['unit'];
        $pdf->line($x + $padL, $gy, $x + $padL + $plotW, $gy, '#e2e8f0', 0.5);
        $pdf->text($x + 4, $gy - 4, $lbl, 7.5, '#64748b', false, 'right', $padL - 8);
    }

    for ($i = 0; $i <= 3; $i++) {
        $frac = $i / 3.0;
        $tx = $x + $padL + $frac * $plotW;
        $lbl = pdf_fmt_short((int)($opts['from'] + $frac * $timeSpan));
        $pdf->text($tx - 30, $y + $padT + $plotH + 6, $lbl, 7.0, '#64748b', false, 'center', 60);
    }

    foreach ($opts['series'] as $s) {
        if (count($s['points']) < 2) continue;
        $pts = [];
        foreach ($s['points'] as $pt) {
            $px = $x + $padL + (($pt['ts'] - $opts['from']) / $timeSpan) * $plotW;
            $clamped = max($yMin, min($yMax, (float)$pt['val']));
            $py = $y + $padT + $plotH - (($clamped - $yMin) / ($yMax - $yMin)) * $plotH;
            $pts[] = [$px, $py];
        }
        $pdf->polyline($pts, $s['color'], 1.3);
    }
}

function generate_branded_pdf_report(array $opts): string {
    $branding = $opts['branding'];
    $site = $opts['site'];
    $kpis = $opts['kpis'];
    $history = $opts['history'];
    $alarms = $opts['alarms'];
    $from = (int)$opts['from'];
    $to = (int)$opts['to'];
    $sections = $opts['sections'];

    $accent = preg_match('/^#[0-9a-f]{6}$/i', (string)($branding['accent_color'] ?? ''))
        ? (string)$branding['accent_color']
        : '#0284c7';

    $pdf = new SimplePdf();
    $pageW = $pdf->pageWidth();
    $contentW = $pageW - 80.0;

    // 1. Branded Banner
    $pdf->rectFill(0, 0, $pageW, 92, $accent);
    $hasLogo = $pdf->setLogoFromDataUrl($branding['logo_data_url'] ?? null);
    $textX = 40.0;
    if ($hasLogo) {
        $pdf->rectFill(40, 18, 56, 56, '#ffffff');
        $pdf->drawLogo(44, 22, 48, 48);
        $textX = 110.0;
    }

    $pdf->text($textX, 20, (string)$branding['company_name'], 16.0, '#ffffff', true);
    $pdf->text($textX, 43, (string)($branding['tagline'] ?? ''), 9.5, '#e0f2fe');
    $contact = implode('  |  ', array_filter([$branding['phone'] ?? '', $branding['email'] ?? '', $branding['website'] ?? '']));
    if ($contact !== '') {
        $pdf->text($textX, 62, $contact, 8.0, '#f8fafc');
    }

    $pdf->text($pageW - 220, 22, 'SITE TELEMETRY REPORT', 11.0, '#ffffff', true, 'right', 180);
    $pdf->text($pageW - 220, 42, 'Generated: ' . pdf_fmt_date(now_ms()), 8.5, '#f1f5f9', false, 'right', 180);

    // Site Metadata Box
    $cursorY = 108.0;
    $pdf->rectFillStroke(40, $cursorY, $contentW, 48, '#f8fafc', '#cbd5e1');
    $pdf->text(54, $cursorY + 10, "{$site['name']} ({$site['code']})", 12.0, '#0f172a', true);
    $loc = ($site['location'] ?? '') !== '' ? $site['location'] : 'N/A';
    $pdf->text(54, $cursorY + 28, "Location: {$loc}   |   Window: " . pdf_fmt_date($from) . ' to ' . pdf_fmt_date($to), 8.5, '#475569');
    $cursorY += 64.0;

    // 2. KPI Cards
    if (!empty($sections['kpis'])) {
        $pdf->text(40, $cursorY, 'Executive Performance Summary', 11.0, '#0f172a', true);
        $cursorY += 18.0;

        $cards = [
            ['label' => 'Site Connectivity Uptime', 'value' => $kpis['uptime_pct'] . '%', 'sub' => 'Heartbeat availability'],
            ['label' => 'VSD Pump Runtime', 'value' => $kpis['pump_runtime_hours'] . ' hrs', 'sub' => $kpis['pump_starts'] . ' start cycles'],
            ['label' => 'Pump Energy Used', 'value' => $kpis['energy_kwh'] . ' kWh', 'sub' => 'Metered over period'],
        ];
        if (!empty($kpis['tank_summaries'][0])) {
            $t1 = $kpis['tank_summaries'][0];
            $cards[] = [
                'label' => $t1['label'],
                'value' => ($t1['latest_pct'] ?? '--') . '%',
                'sub' => 'Avg ' . ($t1['avg_pct'] ?? '--') . '% | Min ' . ($t1['min_pct'] ?? '--') . '%',
            ];
        }
        if ($kpis['water_pumped_m3'] !== null) {
            $cards[] = ['label' => 'Water Meter Volume', 'value' => $kpis['water_pumped_m3'] . ' m3', 'sub' => 'Total pumped volume'];
        }
        if ($kpis['avg_pressure_bar'] !== null) {
            $cards[] = ['label' => 'Avg Line Pressure', 'value' => $kpis['avg_pressure_bar'] . ' bar', 'sub' => 'Period mean'];
        }

        $cols = 3;
        $gap = 10.0;
        $cardW = ($contentW - $gap * ($cols - 1)) / $cols;
        $cardH = 54.0;
        foreach ($cards as $idx => $c) {
            $col = $idx % $cols;
            $row = intdiv($idx, $cols);
            $cx = 40.0 + $col * ($cardW + $gap);
            $cy = $cursorY + $row * ($cardH + 10.0);
            $pdf->rectFillStroke($cx, $cy, $cardW, $cardH, '#ffffff', '#cbd5e1');
            $pdf->rectFill($cx, $cy, 4, $cardH, $accent);
            $pdf->text($cx + 10, $cy + 8, $c['label'], 8.0, '#64748b');
            $pdf->text($cx + 10, $cy + 21, $c['value'], 13.0, '#0f172a', true);
            $pdf->text($cx + 10, $cy + 39, $c['sub'], 7.5, '#64748b');
        }
        $rowsUsed = (int)ceil(count($cards) / $cols);
        $cursorY += $rowsUsed * ($cardH + 10.0) + 10.0;
    }

    // 3. Charts
    if (!empty($sections['charts']) && count($history) > 0) {
        $tankSeries = [];
        foreach ($history as $idx => $s) {
            if ($s['category'] === 'water_level') {
                $tankSeries[] = ['label' => $s['label'], 'color' => count($tankSeries) === 0 ? '#0284c7' : '#0d9488', 'points' => $s['points']];
            }
        }
        if (count($tankSeries) > 0) {
            if ($cursorY + 185 > $pdf->pageHeight() - 60) {
                $pdf->addPage();
                $cursorY = 44.0;
            }
            pdf_draw_line_chart($pdf, [
                'x' => 40.0, 'y' => $cursorY, 'width' => $contentW, 'height' => 170.0,
                'title' => 'Ultrasonic Tank Water Levels (%)',
                'series' => $tankSeries, 'from' => $from, 'to' => $to,
                'yMinFixed' => 0.0, 'yMaxFixed' => 100.0, 'unit' => '%',
            ]);
            $cursorY += 184.0;
        }

        $powerSeries = [];
        foreach ($history as $s) {
            if ($s['sensor_key'] === 'pump_power_w') {
                $powerSeries[] = ['label' => $s['label'], 'color' => '#ea580c', 'points' => $s['points']];
            }
        }
        if (count($powerSeries) > 0) {
            if ($cursorY + 175 > $pdf->pageHeight() - 60) {
                $pdf->addPage();
                $cursorY = 44.0;
            }
            pdf_draw_line_chart($pdf, [
                'x' => 40.0, 'y' => $cursorY, 'width' => $contentW, 'height' => 160.0,
                'title' => 'VSD Pump Power Consumption (W)',
                'series' => $powerSeries, 'from' => $from, 'to' => $to,
                'yMinFixed' => 0.0, 'unit' => 'W',
            ]);
            $cursorY += 174.0;
        }
    }

    // 4. Sensor Stats Table
    if (!empty($sections['sensorTable']) && count($kpis['sensor_stats']) > 0) {
        if ($cursorY + 90 > $pdf->pageHeight() - 60) {
            $pdf->addPage();
            $cursorY = 44.0;
        }
        $pdf->text(40, $cursorY, 'Selected Sensor Statistics', 11.0, '#0f172a', true);
        $cursorY += 18.0;

        $drawSensorHdr = static function (float $yPos) use ($pdf, $contentW): float {
            $pdf->rectFill(40, $yPos, $contentW, 22, '#f1f5f9');
            $pdf->text(48, $yPos + 7, 'Sensor', 8.5, '#334155', true);
            $pdf->text(225, $yPos + 7, 'Latest', 8.5, '#334155', true);
            $pdf->text(315, $yPos + 7, 'Min', 8.5, '#334155', true, 'right', 65);
            $pdf->text(385, $yPos + 7, 'Avg', 8.5, '#334155', true, 'right', 65);
            $pdf->text(455, $yPos + 7, 'Max', 8.5, '#334155', true, 'right', 65);
            return $yPos + 22.0;
        };
        $cursorY = $drawSensorHdr($cursorY);

        foreach ($kpis['sensor_stats'] as $s) {
            if ($cursorY + 22 > $pdf->pageHeight() - 55) {
                $pdf->addPage();
                $cursorY = $drawSensorHdr(44.0);
            }
            $pdf->line(40, $cursorY + 20, 40 + $contentW, $cursorY + 20, '#e2e8f0', 0.5);
            $pdf->text(48, $cursorY + 6, substr((string)$s['label'], 0, 34), 8.5, '#0f172a');
            $pdf->text(225, $cursorY + 6, (string)$s['latest_val'], 8.5, '#334155');
            $pdf->text(315, $cursorY + 6, $s['min_val'] !== null ? trim($s['min_val'] . ' ' . $s['unit']) : '-', 8.5, '#334155', false, 'right', 65);
            $pdf->text(385, $cursorY + 6, $s['avg_val'] !== null ? trim($s['avg_val'] . ' ' . $s['unit']) : '-', 8.5, '#334155', false, 'right', 65);
            $pdf->text(455, $cursorY + 6, $s['max_val'] !== null ? trim($s['max_val'] . ' ' . $s['unit']) : '-', 8.5, '#334155', false, 'right', 65);
            $cursorY += 20.0;
        }
        $cursorY += 16.0;
    }

    // 5. Alarm Log
    if (!empty($sections['alarms'])) {
        if ($cursorY + 80 > $pdf->pageHeight() - 60) {
            $pdf->addPage();
            $cursorY = 44.0;
        }
        $pdf->text(40, $cursorY, 'Alarm & Incident Audit Log', 11.0, '#0f172a', true);
        $cursorY += 18.0;

        if (count($alarms) === 0) {
            $pdf->text(40, $cursorY, 'No alarms or offline events occurred during this period.', 9.0, '#64748b');
        } else {
            $drawAlarmHdr = static function (float $yPos) use ($pdf, $contentW): float {
                $pdf->rectFill(40, $yPos, $contentW, 22, '#f1f5f9');
                $pdf->text(48, $yPos + 7, 'Triggered (UTC)', 8.5, '#334155', true);
                $pdf->text(155, $yPos + 7, 'Severity', 8.5, '#334155', true);
                $pdf->text(215, $yPos + 7, 'Status', 8.5, '#334155', true);
                $pdf->text(285, $yPos + 7, 'Description', 8.5, '#334155', true);
                return $yPos + 22.0;
            };
            $cursorY = $drawAlarmHdr($cursorY);

            foreach (array_slice($alarms, 0, 60) as $a) {
                if ($cursorY + 26 > $pdf->pageHeight() - 55) {
                    $pdf->addPage();
                    $cursorY = $drawAlarmHdr(44.0);
                }
                $sevColor = $a['severity'] === 'critical' ? '#dc2626' : ($a['severity'] === 'warning' ? '#d97706' : '#0284c7');
                $pdf->line(40, $cursorY + 22, 40 + $contentW, $cursorY + 22, '#e2e8f0', 0.5);
                $pdf->text(48, $cursorY + 6, substr(pdf_fmt_date((int)$a['triggered_at']), 0, 16), 8.0, '#334155');
                $pdf->text(155, $cursorY + 6, strtoupper((string)$a['severity']), 8.0, $sevColor, true);
                $pdf->text(215, $cursorY + 6, (string)$a['status'], 8.0, '#334155');
                $pdf->text(285, $cursorY + 6, substr((string)$a['message'], 0, 56), 8.0, '#0f172a');
                $cursorY += 22.0;
            }
        }
    }

    // Branded Page Footers
    $totalPages = $pdf->pageCount();
    $footerText = (string)($branding['report_footer'] ?: ($branding['company_name'] . ' - ' . ($branding['address'] ?? '')));
    for ($i = 0; $i < $totalPages; $i++) {
        $pdf->setPage($i);
        $fy = $pdf->pageHeight() - 34.0;
        $pdf->line(40, $fy - 6, $pageW - 40, $fy - 6, '#e2e8f0', 0.5);
        $pdf->text(40, $fy, substr($footerText, 0, 95), 7.5, '#64748b');
        $pdf->text($pageW - 110, $fy, 'Page ' . ($i + 1) . ' of ' . $totalPages, 7.5, '#64748b', false, 'right', 70);
    }

    return $pdf->output();
}
