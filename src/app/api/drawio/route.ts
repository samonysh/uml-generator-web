import { NextRequest, NextResponse } from 'next/server';
import OpenAI from 'openai';
import {
  DRAWIO_SYSTEM_PROMPT,
  buildDrawioUserPrompt,
  extractDrawioXml,
  stripPlantUmlStyles,
} from '@/lib/drawioPrompts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

interface DrawioRequest {
  puml: string;
  diagramType?: string;
  title?: string;
  credentials: {
    baseUrl: string;
    modelName: string;
    token: string;
  };
}

export async function POST(req: NextRequest) {
  let body: DrawioRequest;
  try {
    body = (await req.json()) as DrawioRequest;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { puml, diagramType, title, credentials } = body;
  if (!puml || !puml.trim()) {
    return NextResponse.json({ error: 'Missing puml source' }, { status: 400 });
  }
  if (!credentials?.baseUrl || !credentials?.modelName || !credentials?.token) {
    return NextResponse.json(
      { error: 'Missing credentials (baseUrl, modelName, token)' },
      { status: 400 },
    );
  }

  const stripped = stripPlantUmlStyles(puml);

  const client = new OpenAI({
    apiKey: credentials.token,
    baseURL: credentials.baseUrl.replace(/\/+$/, ''),
  });

  const userPrompt = buildDrawioUserPrompt(stripped, diagramType ?? 'unknown', title ?? '');

  let raw = '';
  try {
    const completion = await client.chat.completions.create({
      model: credentials.modelName,
      messages: [
        { role: 'system', content: DRAWIO_SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.2,
    });
    raw = completion.choices?.[0]?.message?.content ?? '';
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `LLM call failed: ${msg}` }, { status: 502 });
  }

  if (!raw.trim()) {
    return NextResponse.json({ error: 'LLM returned empty content' }, { status: 502 });
  }

  const drawioXml = extractDrawioXml(raw);
  if (!drawioXml || !drawioXml.startsWith('<mxfile')) {
    return NextResponse.json(
      {
        error: 'LLM output did not contain a valid <mxfile> document',
        raw,
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    drawio: drawioXml,
    strippedPuml: stripped,
    raw,
  });
}
