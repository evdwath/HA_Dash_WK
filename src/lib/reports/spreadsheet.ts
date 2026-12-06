import ExcelJS from 'exceljs';
import type { AlarmEventRow, BrandingRow, SiteRow } from '../db';
import type { SensorHistorySeries } from '../history';
import type { SiteKpis } from '../kpi';

function iso(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
}

export async function generateExcelReport(params: {
  branding: BrandingRow;
  site: SiteRow;
  kpis: SiteKpis;
  history: SensorHistorySeries[];
  alarms: AlarmEventRow[];
  from: number;
  to: number;
}): Promise<Buffer> {
  const { branding, site, kpis, history, alarms, from, to } = params;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = branding.company_name;
  workbook.created = new Date();

  // Sheet 1: Summary & KPIs
  const summarySheet = workbook.addWorksheet('Summary & KPIs');
  summarySheet.columns = [
    { width: 30 },
    { width: 24 },
    { width: 22 },
    { width: 22 },
    { width: 22 },
  ];

  summarySheet.addRow([branding.company_name, branding.tagline]);
  summarySheet.getRow(1).font = { bold: true, size: 14 };
  summarySheet.addRow(['Site', `${site.name} (${site.code})`, 'Location', site.location || 'N/A']);
  summarySheet.addRow(['Report Window (UTC)', `${iso(from)} to ${iso(to)}`, 'Generated', iso(Date.now())]);
  summarySheet.addRow([]);

  const kpiHeader = summarySheet.addRow(['Metric', 'Value', 'Notes']);
  kpiHeader.font = { bold: true };
  summarySheet.addRow(['Connectivity Uptime', `${kpis.uptime_pct}%`, 'Based on site heartbeat']);
  summarySheet.addRow(['VSD Pump Runtime', `${kpis.pump_runtime_hours} hrs`, `${kpis.pump_starts} start cycles`]);
  summarySheet.addRow(['Pump Energy Consumed', `${kpis.energy_kwh} kWh`, '']);
  if (kpis.water_pumped_m3 !== null) {
    summarySheet.addRow(['Water Meter Volume', `${kpis.water_pumped_m3} m³`, '']);
  }
  if (kpis.avg_pressure_bar !== null) {
    summarySheet.addRow(['Average Line Pressure', `${kpis.avg_pressure_bar} bar`, '']);
  }

  summarySheet.addRow([]);
  const sensorHeader = summarySheet.addRow(['Sensor', 'Latest', 'Min', 'Avg', 'Max']);
  sensorHeader.font = { bold: true };
  for (const s of kpis.sensor_stats) {
    summarySheet.addRow([
      s.label,
      s.latest_val,
      s.min_val !== null ? `${s.min_val} ${s.unit}`.trim() : '-',
      s.avg_val !== null ? `${s.avg_val} ${s.unit}`.trim() : '-',
      s.max_val !== null ? `${s.max_val} ${s.unit}`.trim() : '-',
    ]);
  }

  // Sheet 2: Sensor Telemetry (pivoted by timestamp)
  const dataSheet = workbook.addWorksheet('Sensor Telemetry');
  const tsSet = new Set<number>();
  const lookup = new Map<string, Map<number, number>>();
  for (const s of history) {
    const m = new Map<number, number>();
    for (const pt of s.points) {
      tsSet.add(pt.ts);
      m.set(pt.ts, pt.val);
    }
    lookup.set(s.sensor_id, m);
  }
  const sortedTs = Array.from(tsSet).sort((a, b) => a - b);

  const telemetryColumns = ['Timestamp (UTC)', ...history.map((s) => (s.unit ? `${s.label} (${s.unit})` : s.label))];
  const headerRow = dataSheet.addRow(telemetryColumns);
  headerRow.font = { bold: true };
  dataSheet.columns = telemetryColumns.map((_, i) => ({ width: i === 0 ? 22 : 20 }));

  for (const ts of sortedTs) {
    const rowVals: (string | number | null)[] = [iso(ts)];
    for (const s of history) {
      const val = lookup.get(s.sensor_id)?.get(ts);
      rowVals.push(val !== undefined ? val : null);
    }
    dataSheet.addRow(rowVals);
  }

  // Sheet 3: Alarm Audit Log
  const alarmSheet = workbook.addWorksheet('Alarm Audit Log');
  const alarmHeader = alarmSheet.addRow(['Triggered (UTC)', 'Severity', 'Status', 'Type', 'Message', 'Trigger Value', 'Resolved (UTC)', 'Note']);
  alarmHeader.font = { bold: true };
  alarmSheet.columns = [
    { width: 22 },
    { width: 12 },
    { width: 14 },
    { width: 20 },
    { width: 46 },
    { width: 16 },
    { width: 22 },
    { width: 32 },
  ];
  for (const a of alarms) {
    alarmSheet.addRow([
      iso(Number(a.triggered_at)),
      a.severity,
      a.status,
      a.alarm_type,
      a.message,
      a.trigger_value || '',
      a.resolved_at ? iso(Number(a.resolved_at)) : '',
      a.ack_note || '',
    ]);
  }

  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}

function csvEscape(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateCsvReport(history: SensorHistorySeries[]): string {
  const tsSet = new Set<number>();
  const lookup = new Map<string, Map<number, number>>();
  for (const s of history) {
    const m = new Map<number, number>();
    for (const pt of s.points) {
      tsSet.add(pt.ts);
      m.set(pt.ts, pt.val);
    }
    lookup.set(s.sensor_id, m);
  }
  const sortedTs = Array.from(tsSet).sort((a, b) => a - b);

  const header = ['timestamp_utc', ...history.map((s) => (s.unit ? `${s.sensor_key} (${s.unit})` : s.sensor_key))];
  const lines = [header.map(csvEscape).join(',')];

  for (const ts of sortedTs) {
    const row: (string | number)[] = [iso(ts)];
    for (const s of history) {
      const val = lookup.get(s.sensor_id)?.get(ts);
      row.push(val !== undefined ? val : '');
    }
    lines.push(row.map(csvEscape).join(','));
  }

  return lines.join('\r\n');
}
