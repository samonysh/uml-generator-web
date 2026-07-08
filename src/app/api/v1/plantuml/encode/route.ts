import { NextRequest, NextResponse } from 'next/server';
import { encodeForKroki, KROKI_BASE } from '@/lib/kroki';
import { readJsonBody, restError } from '@/lib/rest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 10;

/**
 * POST /api/v1/plantuml/encode
 *
 * 把 PlantUML 源码按 Kroki 规范做 deflate + base64url 编码，返回可直接拼接到
 * Kroki URL 的字符串，以及一个即用的 SVG / PNG URL。适合调用方想自己缓存渲染
 * URL 或嵌入 Markdown 的场景。
 *
 * 请求体：
 *   { "puml": "...", "format": "svg" | "png" }   // format 默认 "svg"
 * 响应体：
 *   { encoded, format, krokiBase, url }
 */
interface EncodeBody {
  puml?: string;
  format?: 'svg' | 'png';
}

export async function POST(req: NextRequest) {
  const parsed = await readJsonBody<EncodeBody>(req);
  if (!parsed.ok) return parsed.response;
  const { puml, format = 'svg' } = parsed.data;

  if (!puml || typeof puml !== 'string') {
    return restError('invalid_request', 'Field "puml" is required', 400);
  }
  if (format !== 'svg' && format !== 'png') {
    return restError('invalid_request', 'Field "format" must be "svg" or "png"', 400);
  }

  const encoded = encodeForKroki(puml);
  const url = `${KROKI_BASE}/plantuml/${format}/${encoded}`;
  return NextResponse.json({ encoded, format, krokiBase: KROKI_BASE, url });
}
