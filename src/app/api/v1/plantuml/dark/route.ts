import { NextRequest, NextResponse } from 'next/server';
import { toDarkSvg } from '@/lib/kroki';
import { readJsonBody, restError } from '@/lib/rest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 10;

/**
 * POST /api/v1/plantuml/dark
 *
 * 把一段浅色 SVG（通常是 Kroki 直出的 monochrome 版）转成深色主题。
 *
 * 支持两种响应形态：
 *   Content-Type: application/json  -> body: { "lightSvg": "..." }，返回 { darkSvg }
 *   Content-Type: image/svg+xml     -> body 为原始 SVG 文本，返回 SVG 文本（便于流式管道）
 */
interface DarkBody {
  lightSvg?: string;
}

export async function POST(req: NextRequest) {
  const contentType = req.headers.get('content-type') ?? '';

  // 直接以 SVG 文本形式提交
  if (contentType.startsWith('image/svg+xml') || contentType.startsWith('text/')) {
    const raw = await req.text();
    if (!raw.trim()) {
      return restError('invalid_request', 'Request body is empty', 400);
    }
    const dark = toDarkSvg(raw);
    return new NextResponse(dark, {
      status: 200,
      headers: { 'Content-Type': 'image/svg+xml; charset=utf-8' },
    });
  }

  const parsed = await readJsonBody<DarkBody>(req);
  if (!parsed.ok) return parsed.response;
  const lightSvg = parsed.data.lightSvg;
  if (!lightSvg || typeof lightSvg !== 'string') {
    return restError('invalid_request', 'Field "lightSvg" is required', 400);
  }
  return NextResponse.json({ darkSvg: toDarkSvg(lightSvg) });
}
