import { NextRequest, NextResponse } from 'next/server';
import OpenAI from 'openai';
import {
  SYSTEM_PROMPT,
  buildInitialUserPrompt,
  buildRefinementUserPrompt,
  buildSyntaxFixUserPrompt,
} from '@/lib/prompts';
import { tryRenderPlantUml, toDarkSvg } from '@/lib/kroki';
import { readJsonBody, restError } from '@/lib/rest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * POST /api/v1/plantuml/generate
 *
 * 通过 LLM 把自然语言需求转换为 PlantUML 源码，可选地做 Kroki 语法自愈循环。
 *
 * 认证方式（三选一，按优先级）：
 *   1. 请求体 `credentials: { baseUrl, modelName, token }`（与内部路由兼容）
 *   2. 请求头 `X-LLM-Base-Url` / `X-LLM-Model` / `Authorization: Bearer <token>`
 *
 * 请求体：
 *   {
 *     "requirement": "string, 必填",
 *     "previousPuml": "string, 可选，多轮细化时传入",
 *     "previousTitle": "string, 可选",
 *     "autoLintFix": true,           // 默认 true，Kroki 4xx 时自动让 LLM 重写
 *     "maxRefinements": 2,           // 0-3，默认 2
 *     "includeSvg": false,           // 默认 false；true 时同步返回 light/dark SVG
 *     "credentials": { ... }         // 可选，见上
 *   }
 */

interface GenerateBody {
  requirement?: string;
  previousPuml?: string;
  previousTitle?: string;
  autoLintFix?: boolean;
  maxRefinements?: number;
  includeSvg?: boolean;
  credentials?: {
    baseUrl?: string;
    modelName?: string;
    token?: string;
  };
}

interface ParsedLlmOutput {
  title: string;
  diagramType: string;
  puml: string;
  notes: string;
}

interface RefinementAttempt {
  turn: number;
  krokiStatus: number;
  krokiErrorHead: string;
}

function extractJson(text: string): string {
  const trimmed = text.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) return fenceMatch[1].trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

function parseLlmJson(raw: string): ParsedLlmOutput | { error: string } {
  const jsonText = extractJson(raw);
  let parsed: Partial<ParsedLlmOutput>;
  try {
    parsed = JSON.parse(jsonText) as Partial<ParsedLlmOutput>;
  } catch {
    return { error: 'Failed to parse LLM JSON output' };
  }
  if (!parsed.puml || !parsed.title) {
    return { error: 'LLM response missing puml or title' };
  }
  return {
    title: String(parsed.title).slice(0, 60),
    diagramType: String(parsed.diagramType ?? 'unknown'),
    puml: String(parsed.puml),
    notes: String(parsed.notes ?? ''),
  };
}

function resolveCredentials(
  req: NextRequest,
  body: GenerateBody,
): { baseUrl: string; modelName: string; token: string } | null {
  const bearer = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const baseUrl =
    body.credentials?.baseUrl || req.headers.get('x-llm-base-url') || '';
  const modelName =
    body.credentials?.modelName || req.headers.get('x-llm-model') || '';
  const token = body.credentials?.token || bearer || '';
  if (!baseUrl || !modelName || !token) return null;
  return { baseUrl, modelName, token };
}

export async function POST(req: NextRequest) {
  const parsed = await readJsonBody<GenerateBody>(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  const requirement = body.requirement?.trim();
  if (!requirement) {
    return restError(
      'invalid_request',
      'Field "requirement" is required and must be a non-empty string',
      400,
    );
  }

  const creds = resolveCredentials(req, body);
  if (!creds) {
    return restError(
      'missing_credentials',
      'LLM credentials required. Provide via body.credentials or headers ' +
        '(X-LLM-Base-Url, X-LLM-Model, Authorization: Bearer <token>)',
      401,
    );
  }

  const autoLintFix = body.autoLintFix !== false;
  const maxRefinements = Math.max(0, Math.min(3, body.maxRefinements ?? 2));
  const includeSvg = body.includeSvg === true;

  const client = new OpenAI({
    apiKey: creds.token,
    baseURL: creds.baseUrl.replace(/\/+$/, ''),
  });

  const initialUserPrompt =
    body.previousPuml && body.previousTitle
      ? buildRefinementUserPrompt(requirement, body.previousPuml, body.previousTitle)
      : buildInitialUserPrompt(requirement);

  const callLlm = async (
    userPrompt: string,
  ): Promise<{ raw: string } | { error: string; status: number }> => {
    try {
      const completion = await client.chat.completions.create({
        model: creds.modelName,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.2,
      });
      const raw = completion.choices?.[0]?.message?.content ?? '';
      if (!raw) return { error: 'LLM returned empty content', status: 502 };
      return { raw };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { error: `LLM call failed: ${msg}`, status: 502 };
    }
  };

  const firstCall = await callLlm(initialUserPrompt);
  if ('error' in firstCall) {
    return restError('llm_error', firstCall.error, firstCall.status);
  }

  const firstParsed = parseLlmJson(firstCall.raw);
  if ('error' in firstParsed) {
    return restError('llm_parse_error', firstParsed.error, 502, {
      raw: firstCall.raw,
    });
  }

  const refinements: RefinementAttempt[] = [];
  let currentParsed: ParsedLlmOutput = firstParsed;
  let currentRaw: string = firstCall.raw;
  let lightSvg: string | undefined;

  if (autoLintFix) {
    const initialCheck = await tryRenderPlantUml(currentParsed.puml);
    if (initialCheck.ok) {
      lightSvg = initialCheck.svg;
    } else {
      let lastCheck: typeof initialCheck = initialCheck;
      for (let turn = 1; turn <= maxRefinements; turn++) {
        const fixPrompt = buildSyntaxFixUserPrompt(
          requirement,
          currentParsed.puml,
          lastCheck.error,
        );
        const nextCall = await callLlm(fixPrompt);
        refinements.push({
          turn,
          krokiStatus: lastCheck.status,
          krokiErrorHead: lastCheck.error.slice(0, 200),
        });
        if ('error' in nextCall) break;
        const nextParsed = parseLlmJson(nextCall.raw);
        if ('error' in nextParsed) break;
        currentParsed = nextParsed;
        currentRaw = nextCall.raw;
        const check = await tryRenderPlantUml(currentParsed.puml);
        if (check.ok) {
          lightSvg = check.svg;
          break;
        }
        lastCheck = check;
      }
    }
  } else if (includeSvg) {
    // 未开启自愈但要求返回 SVG：单次尝试渲染，失败也不阻塞返回。
    const check = await tryRenderPlantUml(currentParsed.puml);
    if (check.ok) lightSvg = check.svg;
  }

  const darkSvg = includeSvg && lightSvg ? toDarkSvg(lightSvg) : undefined;

  return NextResponse.json({
    title: currentParsed.title,
    diagramType: currentParsed.diagramType,
    puml: currentParsed.puml,
    notes: currentParsed.notes,
    raw: currentRaw,
    refinements: refinements.length > 0 ? refinements : undefined,
    lightSvg: includeSvg ? lightSvg : undefined,
    darkSvg,
  });
}
