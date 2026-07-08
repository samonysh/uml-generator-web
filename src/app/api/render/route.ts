import { NextRequest, NextResponse } from 'next/server';
import { renderPlantUmlToSvg } from '@/lib/kroki';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  let body: { puml?: string };
  try {
    body = (await req.json()) as { puml?: string };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (!body.puml) {
    return NextResponse.json({ error: 'Missing puml field' }, { status: 400 });
  }
  try {
    const svg = await renderPlantUmlToSvg(body.puml);
    return NextResponse.json({ svg });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
