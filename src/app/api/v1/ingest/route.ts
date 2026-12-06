import zlib from 'node:zlib';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { processIngestBatch } from '@/lib/ingest';

const ingestSchema = z.object({
  sent_at: z.number().optional(),
  readings: z
    .array(
      z.object({
        sensor_key: z.string().min(1).max(96),
        value: z.union([z.number().finite(), z.boolean()]),
        recorded_at: z.number().optional(),
      })
    )
    .min(1)
    .max(2000),
});

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return NextResponse.json({ error: 'Missing Bearer site API key' }, { status: 401 });
    }
    const rawKey = match[1].trim();

    let jsonBody: unknown;
    const encoding = (req.headers.get('content-encoding') || '').toLowerCase();
    if (encoding.includes('gzip')) {
      const buf = Buffer.from(await req.arrayBuffer());
      const decompressed = zlib.gunzipSync(buf);
      jsonBody = JSON.parse(decompressed.toString('utf8'));
    } else {
      jsonBody = await req.json();
    }

    const parsed = ingestSchema.safeParse(jsonBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid telemetry payload', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await processIngestBatch(rawKey, parsed.data.readings);
    if (!result) {
      return NextResponse.json({ error: 'Invalid or inactive site API key' }, { status: 401 });
    }

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error('Ingest error:', err);
    return NextResponse.json({ error: 'Failed to process telemetry batch' }, { status: 500 });
  }
}
