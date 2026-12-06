import { NextRequest, NextResponse } from 'next/server';
import { prepareReportContext } from '@/lib/reports/request';
import { generateCsvReport } from '@/lib/reports/spreadsheet';

export async function POST(req: NextRequest) {
  const ctx = await prepareReportContext(req);
  if ('errorResponse' in ctx) return ctx.errorResponse;

  const csv = generateCsvReport(ctx.history);
  const filename = `${ctx.site.code.toLowerCase()}-telemetry-${new Date().toISOString().slice(0, 10)}.csv`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
