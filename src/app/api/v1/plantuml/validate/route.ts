import { NextRequest, NextResponse } from 'next/server';
import { tryRenderPlantUml } from '@/lib/kroki';
import { readJsonBody, restError } from '@/lib/rest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * POST /api/v1/plantuml/validate
 *
 * 通过 Kroki 校验一段 PlantUML 源码是否可以正确渲染。这里刻意不返回 SVG——
 * 如果调用方需要 SVG，应直接使用 /api/v1/plantuml/render。
 *
 * 请求体：{ "puml": "..." }
 * 响应体：
 *   ok=true  -> { ok: true }
 *   ok=false -> { ok: false, status, error } （HTTP 状态仍为 200，语义为"校验完成但源码不合法"）
 */
interface ValidateBody {
  puml?: string;
}

export async function POST(req: NextRequest) {
  const parsed = await readJsonBody<ValidateBody>(req);
  if (!parsed.ok) return parsed.response;
  const puml = parsed.data.puml;

  if (!puml || typeof puml !== 'string') {
    return restError('invalid_request', 'Field "puml" is required', 400);
  }

  const result = await tryRenderPlantUml(puml);
  if (result.ok) {
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({
    ok: false,
    status: result.status,
    error: result.error,
  });
}
