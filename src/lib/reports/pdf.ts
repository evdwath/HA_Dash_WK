import PDFDocument from 'pdfkit';
import type { AlarmEventRow, BrandingRow, SiteRow } from '../db';
import type { SensorHistorySeries } from '../history';
import type { SiteKpis } from '../kpi';

export interface PdfReportOptions {
  branding: BrandingRow;
  site: SiteRow;
  kpis: SiteKpis;
  history: SensorHistorySeries[];
  alarms: AlarmEventRow[];
  from: number;
  to: number;
  sections: {
    kpis: boolean;
    charts: boolean;
    sensorTable: boolean;
    alarms: boolean;
  };
}

function fmtDate(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function fmtShortDate(ms: number): string {
  return new Date(ms).toISOString().slice(5, 16).replace('T', ' ');
}

function parseDataUrlBuffer(dataUrl: string | null): Buffer | null {
  if (!dataUrl) return null;
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
  if (!match) return null;
  try {
    return Buffer.from(match[2], 'base64');
  } catch {
    return null;
  }
}

function drawVectorLineChart(
  doc: PDFKit.PDFDocument,
  options: {
    x: number;
    y: number;
    width: number;
    height: number;
    title: string;
    series: Array<{ label: string; color: string; points: Array<{ ts: number; val: number }> }>;
    from: number;
    to: number;
    yMinFixed?: number;
    yMaxFixed?: number;
    unit: string;
  }
) {
  const { x, y, width, height, title, series, from, to, unit } = options;
  const padLeft = 42;
  const padRight = 14;
  const padTop = 26;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  // Card background
  doc.save();
  doc.roundedRect(x, y, width, height, 6).fillAndStroke('#ffffff', '#e2e8f0');

  // Title
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(10).text(title, x + 12, y + 8);

  // Legend
  let lx = x + width - 12;
  doc.font('Helvetica').fontSize(8);
  for (let i = series.length - 1; i >= 0; i--) {
    const s = series[i];
    const tw = doc.widthOfString(s.label);
    lx -= tw;
    doc.fillColor('#334155').text(s.label, lx, y + 9);
    lx -= 12;
    doc.rect(lx, y + 11, 8, 5).fill(s.color);
    lx -= 10;
  }

  const allVals = series.flatMap((s) => s.points.map((p) => p.val));
  if (allVals.length === 0) {
    doc.fillColor('#64748b').fontSize(9).text('No telemetry samples in selected range.', x + padLeft, y + height / 2);
    doc.restore();
    return;
  }

  let yMin = options.yMinFixed !== undefined ? options.yMinFixed : Math.min(...allVals);
  let yMax = options.yMaxFixed !== undefined ? options.yMaxFixed : Math.max(...allVals);
  if (yMax <= yMin) {
    yMax = yMin + 10;
  } else if (options.yMaxFixed === undefined) {
    yMax = yMax * 1.1;
  }
  const timeSpan = Math.max(1, to - from);

  // Horizontal gridlines & Y ticks
  const steps = 4;
  doc.lineWidth(0.5);
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const gy = y + padTop + plotH - frac * plotH;
    const valLabel = (yMin + frac * (yMax - yMin)).toFixed(yMax - yMin >= 10 ? 0 : 1);
    doc.strokeColor('#e2e8f0').moveTo(x + padLeft, gy).lineTo(x + padLeft + plotW, gy).stroke();
    doc.fillColor('#64748b').font('Helvetica').fontSize(7.5).text(`${valLabel}${unit}`, x + 4, gy - 4, {
      width: padLeft - 8,
      align: 'right',
    });
  }

  // X ticks
  for (let i = 0; i <= 3; i++) {
    const frac = i / 3;
    const tx = x + padLeft + frac * plotW;
    const tsLabel = fmtShortDate(from + frac * timeSpan);
    doc.fillColor('#64748b').fontSize(7).text(tsLabel, tx - 28, y + padTop + plotH + 6, {
      width: 64,
      align: 'center',
    });
  }

  // Plot lines
  for (const s of series) {
    if (s.points.length === 0) continue;
    doc.save();
    doc.strokeColor(s.color).lineWidth(1.4);
    let started = false;
    for (const pt of s.points) {
      const px = x + padLeft + ((pt.ts - from) / timeSpan) * plotW;
      const clampedY = Math.max(yMin, Math.min(yMax, pt.val));
      const py = y + padTop + plotH - ((clampedY - yMin) / (yMax - yMin)) * plotH;
      if (!started) {
        doc.moveTo(px, py);
        started = true;
      } else {
        doc.lineTo(px, py);
      }
    }
    doc.stroke();
    doc.restore();
  }

  doc.restore();
}

export async function generateBrandedPdfReport(options: PdfReportOptions): Promise<Buffer> {
  const { branding, site, kpis, history, alarms, from, to, sections } = options;
  const accent = /^#[0-9a-f]{6}$/i.test(branding.accent_color || '') ? branding.accent_color : '#0284c7';

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      bufferPages: true,
      info: {
        Title: `${site.name} - Plant Telemetry Report`,
        Author: branding.company_name,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));

    const pageW = doc.page.width;
    const contentW = pageW - 80;

    // 1. Branded Header Banner
    doc.rect(0, 0, pageW, 92).fill(accent);
    const logoBuf = parseDataUrlBuffer(branding.logo_data_url);
    let textStartX = 40;
    if (logoBuf) {
      try {
        doc.roundedRect(40, 18, 56, 56, 6).fill('#ffffff');
        doc.image(logoBuf, 44, 22, { fit: [48, 48], align: 'center', valign: 'center' });
        textStartX = 110;
      } catch {
        textStartX = 40;
      }
    }

    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(17).text(branding.company_name, textStartX, 20, {
      width: 310,
    });
    doc.font('Helvetica').fontSize(9.5).fillColor('#e0f2fe').text(branding.tagline || '', textStartX, 43, {
      width: 310,
    });
    const contactLine = [branding.phone, branding.email, branding.website].filter(Boolean).join('  |  ');
    if (contactLine) {
      doc.fontSize(8).fillColor('#f8fafc').text(contactLine, textStartX, 62, { width: 320 });
    }

    doc.font('Helvetica-Bold').fontSize(11).fillColor('#ffffff').text('SITE TELEMETRY REPORT', pageW - 220, 22, {
      width: 180,
      align: 'right',
    });
    doc.font('Helvetica').fontSize(8.5).fillColor('#f1f5f9').text(`Generated: ${fmtDate(Date.now())}`, pageW - 220, 42, {
      width: 180,
      align: 'right',
    });

    // Site Metadata Box
    let cursorY = 108;
    doc.roundedRect(40, cursorY, contentW, 48, 6).fillAndStroke('#f8fafc', '#e2e8f0');
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(12).text(`${site.name} (${site.code})`, 54, cursorY + 10);
    doc.fillColor('#475569').font('Helvetica').fontSize(9).text(
      `Location: ${site.location || 'N/A'}   |   Report Window: ${fmtDate(from)} to ${fmtDate(to)}`,
      54,
      cursorY + 28
    );
    cursorY += 64;

    // 2. KPI Summary Cards
    if (sections.kpis) {
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(11).text('Executive Performance Summary', 40, cursorY);
      cursorY += 18;

      const cards: Array<{ label: string; value: string; sub: string }> = [
        { label: 'Site Connectivity Uptime', value: `${kpis.uptime_pct}%`, sub: 'Heartbeat availability' },
        { label: 'VSD Pump Runtime', value: `${kpis.pump_runtime_hours} hrs`, sub: `${kpis.pump_starts} start cycles` },
        { label: 'Pump Energy Used', value: `${kpis.energy_kwh} kWh`, sub: 'Metered over period' },
      ];
      if (kpis.tank_summaries[0]) {
        const t1 = kpis.tank_summaries[0];
        cards.push({
          label: t1.label,
          value: `${t1.latest_pct ?? '--'}%`,
          sub: `Avg ${t1.avg_pct ?? '--'}% | Min ${t1.min_pct ?? '--'}%`,
        });
      }
      if (kpis.water_pumped_m3 !== null) {
        cards.push({ label: 'Water Meter Volume', value: `${kpis.water_pumped_m3} m³`, sub: 'Total pumped volume' });
      }
      if (kpis.avg_pressure_bar !== null) {
        cards.push({ label: 'Avg Line Pressure', value: `${kpis.avg_pressure_bar} bar`, sub: 'Period mean' });
      }

      const cols = 3;
      const gap = 10;
      const cardW = (contentW - gap * (cols - 1)) / cols;
      const cardH = 54;

      cards.forEach((c, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const cx = 40 + col * (cardW + gap);
        const cy = cursorY + row * (cardH + 10);
        doc.roundedRect(cx, cy, cardW, cardH, 5).fillAndStroke('#ffffff', '#cbd5e1');
        doc.rect(cx, cy, 4, cardH).fill(accent);
        doc.fillColor('#64748b').font('Helvetica').fontSize(8).text(c.label, cx + 10, cy + 8, { width: cardW - 14 });
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(14).text(c.value, cx + 10, cy + 21, { width: cardW - 14 });
        doc.fillColor('#64748b').font('Helvetica').fontSize(7.5).text(c.sub, cx + 10, cy + 39, { width: cardW - 14 });
      });

      const rowsUsed = Math.ceil(cards.length / cols);
      cursorY += rowsUsed * (cardH + 10) + 10;
    }

    // 3. Vector Trend Charts
    if (sections.charts && history.length > 0) {
      const tankSeries = history
        .filter((s) => s.category === 'water_level')
        .map((s, idx) => ({
          label: s.label,
          color: idx === 0 ? '#0284c7' : '#0d9488',
          points: s.points,
        }));

      if (tankSeries.length > 0) {
        if (cursorY + 185 > doc.page.height - 60) {
          doc.addPage();
          cursorY = 44;
        }
        drawVectorLineChart(doc, {
          x: 40,
          y: cursorY,
          width: contentW,
          height: 170,
          title: 'Ultrasonic Tank Water Levels (%)',
          series: tankSeries,
          from,
          to,
          yMinFixed: 0,
          yMaxFixed: 100,
          unit: '%',
        });
        cursorY += 184;
      }

      const powerSeries = history
        .filter((s) => s.sensor_key === 'pump_power_w')
        .map((s) => ({ label: s.label, color: '#ea580c', points: s.points }));

      if (powerSeries.length > 0) {
        if (cursorY + 175 > doc.page.height - 60) {
          doc.addPage();
          cursorY = 44;
        }
        drawVectorLineChart(doc, {
          x: 40,
          y: cursorY,
          width: contentW,
          height: 160,
          title: 'VSD Pump Power Consumption (W)',
          series: powerSeries,
          from,
          to,
          yMinFixed: 0,
          unit: 'W',
        });
        cursorY += 174;
      }
    }

    // 4. Sensor Summary Table
    if (sections.sensorTable && kpis.sensor_stats.length > 0) {
      if (cursorY + 90 > doc.page.height - 60) {
        doc.addPage();
        cursorY = 44;
      }
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(11).text('Selected Sensor Statistics', 40, cursorY);
      cursorY += 18;

      const drawTableHeader = (yPos: number) => {
        doc.rect(40, yPos, contentW, 22).fill('#f1f5f9');
        doc.fillColor('#334155').font('Helvetica-Bold').fontSize(8.5);
        doc.text('Sensor', 48, yPos + 7, { width: 170 });
        doc.text('Latest', 225, yPos + 7, { width: 85 });
        doc.text('Min', 315, yPos + 7, { width: 65, align: 'right' });
        doc.text('Avg', 385, yPos + 7, { width: 65, align: 'right' });
        doc.text('Max', 455, yPos + 7, { width: 65, align: 'right' });
        return yPos + 22;
      };

      cursorY = drawTableHeader(cursorY);

      for (const s of kpis.sensor_stats) {
        if (cursorY + 22 > doc.page.height - 55) {
          doc.addPage();
          cursorY = drawTableHeader(44);
        }
        doc.strokeColor('#e2e8f0').lineWidth(0.5).moveTo(40, cursorY + 20).lineTo(40 + contentW, cursorY + 20).stroke();
        doc.fillColor('#0f172a').font('Helvetica').fontSize(8.5).text(s.label, 48, cursorY + 6, { width: 170 });
        doc.fillColor('#334155').text(s.latest_val, 225, cursorY + 6, { width: 85 });
        doc.text(s.min_val !== null ? `${s.min_val} ${s.unit}`.trim() : '-', 315, cursorY + 6, { width: 65, align: 'right' });
        doc.text(s.avg_val !== null ? `${s.avg_val} ${s.unit}`.trim() : '-', 385, cursorY + 6, { width: 65, align: 'right' });
        doc.text(s.max_val !== null ? `${s.max_val} ${s.unit}`.trim() : '-', 455, cursorY + 6, { width: 65, align: 'right' });
        cursorY += 20;
      }
      cursorY += 16;
    }

    // 5. Alarm & Incident Audit Log
    if (sections.alarms) {
      if (cursorY + 80 > doc.page.height - 60) {
        doc.addPage();
        cursorY = 44;
      }
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(11).text('Alarm & Incident Audit Log', 40, cursorY);
      cursorY += 18;

      if (alarms.length === 0) {
        doc.fillColor('#64748b').font('Helvetica').fontSize(9).text('No alarms or offline events occurred during this period.', 40, cursorY);
        cursorY += 20;
      } else {
        const drawAlarmHeader = (yPos: number) => {
          doc.rect(40, yPos, contentW, 22).fill('#f1f5f9');
          doc.fillColor('#334155').font('Helvetica-Bold').fontSize(8.5);
          doc.text('Triggered (UTC)', 48, yPos + 7, { width: 105 });
          doc.text('Severity', 155, yPos + 7, { width: 55 });
          doc.text('Status', 215, yPos + 7, { width: 65 });
          doc.text('Description', 285, yPos + 7, { width: 260 });
          return yPos + 22;
        };
        cursorY = drawAlarmHeader(cursorY);

        for (const a of alarms.slice(0, 60)) {
          if (cursorY + 28 > doc.page.height - 55) {
            doc.addPage();
            cursorY = drawAlarmHeader(44);
          }
          const sevColor = a.severity === 'critical' ? '#dc2626' : a.severity === 'warning' ? '#d97706' : '#0284c7';
          doc.strokeColor('#e2e8f0').lineWidth(0.5).moveTo(40, cursorY + 26).lineTo(40 + contentW, cursorY + 26).stroke();
          doc.fillColor('#334155').font('Helvetica').fontSize(8).text(fmtDate(Number(a.triggered_at)).slice(0, 16), 48, cursorY + 6, { width: 105 });
          doc.fillColor(sevColor).font('Helvetica-Bold').text(a.severity.toUpperCase(), 155, cursorY + 6, { width: 55 });
          doc.fillColor('#334155').font('Helvetica').text(a.status, 215, cursorY + 6, { width: 65 });
          doc.fillColor('#0f172a').text(a.message, 285, cursorY + 5, { width: 260, height: 20 });
          cursorY += 26;
        }
      }
    }

    // Branded Page Footers
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const footerY = doc.page.height - 34;
      doc.strokeColor('#e2e8f0').lineWidth(0.5).moveTo(40, footerY - 6).lineTo(pageW - 40, footerY - 6).stroke();
      doc.fillColor('#64748b').font('Helvetica').fontSize(7.5).text(
        branding.report_footer || `${branding.company_name} — ${branding.address || ''}`,
        40,
        footerY,
        { width: contentW - 70 }
      );
      doc.text(`Page ${i + 1} of ${range.count}`, pageW - 110, footerY, { width: 70, align: 'right' });
    }

    doc.end();
  });
}
