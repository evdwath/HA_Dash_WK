import { NextRequest, NextResponse } from 'next/server';
import { prepareReportContext } from '@/lib/reports/request';
import { generateExcelReport } from '@/lib/reports/spreadsheet';

export async function POST(req: NextRequest) {
  const ctx = await prepareReportContext(req);
  if ('errorResponse' in ctx) return ctx.errorResponse;

  const buffer = await generateExcelReport({
    branding: ctx.branding,
    site: ctx.site,
    kpis: ctx.kpis,
    history: ctx.history,
    alarms: ctx.alarms,
    from: ctx.from,
    to: ctx.to,
  });

  const filename = `${ctx.site.code.toLowerCase()}-telemetry-${new Date().toISOString().slice(0, 10)}.xlsx`;

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
