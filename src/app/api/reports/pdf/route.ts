import { NextRequest, NextResponse } from 'next/server';
import { generateBrandedPdfReport } from '@/lib/reports/pdf';
import { prepareReportContext } from '@/lib/reports/request';

export async function POST(req: NextRequest) {
  const ctx = await prepareReportContext(req);
  if ('errorResponse' in ctx) return ctx.errorResponse;

  const pdfBuffer = await generateBrandedPdfReport({
    branding: ctx.branding,
    site: ctx.site,
    kpis: ctx.kpis,
    history: ctx.history,
    alarms: ctx.alarms,
    from: ctx.from,
    to: ctx.to,
    sections: ctx.sections,
  });

  const filename = `${ctx.site.code.toLowerCase()}-report-${new Date().toISOString().slice(0, 10)}.pdf`;

  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
