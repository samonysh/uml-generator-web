import { NextRequest, NextResponse } from 'next/server';
import pako from 'pako';
import { renderPlantUmlToSvg, toDarkSvg } from '@/lib/kroki';
import { readJsonBody, restError } from '@/lib/rest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * PlantUML -> SVG 渲染端点。
 *
 * POST /api/v1/plantuml/render
 *   body: { "puml": "...", "theme": "light" | "dark" | "both" }
 *   200:  { svg?, lightSvg?, darkSvg?, theme }
 *
 * GET /api/v1/plantuml/render?encoded=<krokiEncoded>&theme=light|dark
 *   直接返回 image/svg+xml 内容体，便于把渲染 URL 嵌入 <img src="..."/>
 *   （类似 Kroki 的 `/plantuml/svg/<encoded>` 但会走本服务的深色转换 / 缓存策略）。
 */

interface RenderBody {
  puml?: string;
  theme?: 'light' | 'dark' | 'both';
}

export async function POST(req: NextRequest) {
  const parsed = await readJsonBody<RenderBody>(req);
  if (!parsed.ok) return parsed.response;
  const { puml, theme = 'light' } = parsed.data;

  if (!puml || typeof puml !== 'string') {
    return restError('invalid_request', 'Field "puml" is required', 400);
  }
  if (theme !== 'light' && theme !== 'dark' && theme !== 'both') {
    return restError(
      'invalid_request',
      'Field "theme" must be one of: light, dark, both',
      400,
    );
  }

  let lightSvg: string;
  try {
    lightSvg = await renderPlantUmlToSvg(puml);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return restError('kroki_error', msg, 502);
  }

  if (theme === 'light') {
    return NextResponse.json({ theme, svg: lightSvg });
  }
  if (theme === 'dark') {
    return NextResponse.json({ theme, svg: toDarkSvg(lightSvg) });
  }
  return NextResponse.json({ theme, lightSvg, darkSvg: toDarkSvg(lightSvg) });
}

/**
 * GET 支持两种参数：
 *   ?puml=<原始 PlantUML>            — 服务端自己 deflate + base64url 编码
 *   ?encoded=<krokiEncoded>          — 已经是 Kroki 编码的字符串
 *
 * 均可搭配 `theme=light|dark`（默认 light）。
 * 直接返回 `image/svg+xml`，便于外部页面通过 <img> / <object> 内嵌使用。
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const theme = (searchParams.get('theme') ?? 'light') as 'light' | 'dark';
  if (theme !== 'light' && theme !== 'dark') {
    return restError('invalid_request', 'Query "theme" must be light or dark', 400);
  }

  const puml = searchParams.get('puml');
  const encoded = searchParams.get('encoded');
  if (!puml && !encoded) {
    return restError(
      'invalid_request',
      'Provide either "puml" or "encoded" query parameter',
      400,
    );
  }

  let source: string;
  if (puml) {
    source = puml;
  } else {
    // 已编码字符串 -> 反解出源码交给 renderPlantUmlToSvg 走统一流程。
    try {
      const b64 = encoded!.replace(/-/g, '+').replace(/_/g, '/');
      const bin =
        typeof atob === 'function'
          ? atob(b64)
          : Buffer.from(b64, 'base64').toString('binary');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      source = new TextDecoder().decode(pako.inflate(bytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return restError('invalid_encoded', `Failed to decode "encoded": ${msg}`, 400);
    }
  }

  let lightSvg: string;
  try {
    lightSvg = await renderPlantUmlToSvg(source);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return restError('kroki_error', msg, 502);
  }

  const finalSvg = theme === 'dark' ? toDarkSvg(lightSvg) : lightSvg;
  return new NextResponse(finalSvg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      // 允许外部页面把渲染结果作为图片资源引用。
      'Access-Control-Allow-Origin': '*',
    },
  });
}
