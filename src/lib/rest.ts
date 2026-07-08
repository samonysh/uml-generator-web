import { NextResponse } from 'next/server';

/**
 * 统一的 REST API 错误响应工厂。
 *
 * 所有 /api/v1/* 路由都通过它返回错误，以便调用方拿到稳定的字段结构：
 *   { error: { code, message, details? } }
 *
 * `code` 是稳定的机器可读字符串（例如 `invalid_request`、`kroki_error`），
 * `message` 是给人看的短说明。`details` 只在有额外调试信息时出现。
 */
export interface RestErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export function restError(
  code: string,
  message: string,
  status: number,
  details?: unknown,
): NextResponse<RestErrorBody> {
  const body: RestErrorBody = { error: { code, message } };
  if (details !== undefined) body.error.details = details;
  return NextResponse.json(body, { status });
}

/** 安全解析 JSON body，失败时返回统一的 `invalid_json` 错误。 */
export async function readJsonBody<T>(req: Request): Promise<
  { ok: true; data: T } | { ok: false; response: NextResponse<RestErrorBody> }
> {
  try {
    const data = (await req.json()) as T;
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: restError('invalid_json', 'Request body must be valid JSON', 400),
    };
  }
}
