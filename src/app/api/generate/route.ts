import { NextRequest, NextResponse } from 'next/server';
import OpenAI from 'openai';
import {
  SYSTEM_PROMPT,
  buildInitialUserPrompt,
  buildRefinementUserPrompt,
  buildSyntaxFixUserPrompt,
} from '@/lib/prompts';
import { tryRenderPlantUml, sanitizePlantUmlSource } from '@/lib/kroki';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

interface GenerateRequest {
  requirement: string;
  previousPuml?: string;
  previousTitle?: string;
  credentials: {
    baseUrl: string;
    modelName: string;
    token: string;
  };
  /**
   * If true (default), when the first LLM output fails to render on Kroki the server
   * automatically re-prompts the LLM with the Kroki error body (up to `maxRefinements`
   * extra attempts). Callers can set this to `false` to keep the legacy single-shot
   * behavior.
   */
  autoLintFix?: boolean;
  /** Max number of extra LLM turns spent on syntax fixing. Default 2, hard cap 3. */
  maxRefinements?: number;
  /**
   * 透明模式：为 true 时，服务端会额外返回每一次 LLM 调用的完整轨迹（trace）
   * 包括：入参 messages、耗时、模型输出的 raw 文本、reasoning（若模型返回）、
   * Kroki 校验结果等。用于前端「模型轨迹」页面做过程分析。
   */
  transparent?: boolean;
}

interface RefinementAttempt {
  turn: number;
  krokiStatus: number;
  krokiErrorHead: string;
}

/** 单次 LLM 调用的完整轨迹条目。 */
interface TraceStep {
  /** 步骤类型：初始生成 / 语法修复；kroki 校验。 */
  step:
    | 'llm_initial'
    | 'llm_refinement'
    | 'kroki_check'
    | 'kroki_recheck';
  /** 第几步（从 1 开始）。 */
  index: number;
  /** ISO 时间戳。 */
  startedAt: string;
  finishedAt: string;
  /** 毫秒。 */
  durationMs: number;
  /** LLM 调用时的入参 messages（system + user）。 */
  messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  /** 使用的模型名称。 */
  model?: string;
  /** LLM 返回的原始文本（未经 JSON 提取）。 */
  raw?: string;
  /** 如果模型返回了 reasoning / thinking 字段，会保留在这里。 */
  reasoning?: string;
  /** finish_reason，用于诊断 truncate。 */
  finishReason?: string;
  /** usage 字段（tokens）。 */
  usage?: Record<string, unknown>;
  /** Kroki 校验结果。 */
  kroki?: {
    ok: boolean;
    status: number;
    errorHead?: string;
  };
  /** 出错信息（LLM 调用失败等）。 */
  error?: string;
}

interface GenerateResponse {
  title: string;
  diagramType: string;
  puml: string;
  notes: string;
  raw: string;
  /**
   * Populated when the server had to spend one or more auto-fix turns. Useful for the
   * frontend to surface a "we fixed 1 syntax error for you" banner.
   */
  refinements?: RefinementAttempt[];
  /** Present when Kroki returned a valid SVG during the lint-fix loop — lets callers
   *  skip a second /api/render call. `undefined` when autoLintFix is disabled. */
  lightSvg?: string;
  /** 透明模式下返回：本轮所有 LLM/Kroki 步骤的完整轨迹。 */
  trace?: TraceStep[];
}

interface ParsedLlmOutput {
  title: string;
  diagramType: string;
  puml: string;
  notes: string;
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
    puml: sanitizePlantUmlSource(String(parsed.puml)),
    notes: String(parsed.notes ?? ''),
  };
}

export async function POST(req: NextRequest) {
  let body: GenerateRequest;
  try {
    body = (await req.json()) as GenerateRequest;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { requirement, previousPuml, previousTitle, credentials } = body;
  if (!requirement || !credentials?.baseUrl || !credentials?.modelName || !credentials?.token) {
    return NextResponse.json(
      { error: 'Missing requirement or credentials (baseUrl, modelName, token)' },
      { status: 400 },
    );
  }

  const autoLintFix = body.autoLintFix !== false;
  const maxRefinements = Math.max(0, Math.min(3, body.maxRefinements ?? 2));
  const transparent = body.transparent === true;

  const client = new OpenAI({
    apiKey: credentials.token,
    baseURL: credentials.baseUrl.replace(/\/+$/, ''),
  });

  const initialUserPrompt =
    previousPuml && previousTitle
      ? buildRefinementUserPrompt(requirement, previousPuml, previousTitle)
      : buildInitialUserPrompt(requirement);

  // 透明模式的轨迹收集器
  const trace: TraceStep[] = [];
  let stepIndex = 0;

  // Reusable single-shot LLM call helper. 现在会把详细信息写入 trace（若开启）。
  const callLlm = async (
    userPrompt: string,
    kind: 'llm_initial' | 'llm_refinement',
  ): Promise<{ raw: string; step: TraceStep } | { error: string; status: number; step: TraceStep }> => {
    stepIndex += 1;
    const startedAt = new Date();
    const messages = [
      { role: 'system' as const, content: SYSTEM_PROMPT },
      { role: 'user' as const, content: userPrompt },
    ];
    try {
      const completion = await client.chat.completions.create({
        model: credentials.modelName,
        messages,
        temperature: 0.2,
      });
      const finishedAt = new Date();
      const choice = completion.choices?.[0];
      const raw = choice?.message?.content ?? '';
      // 部分推理型模型（如 doubao/deepseek-r1 系列）会通过非标准字段返回思维链
      // 这里以 best-effort 方式抓取：reasoning_content / reasoning。
      const msgAny = choice?.message as unknown as Record<string, unknown> | undefined;
      const reasoning =
        (msgAny?.['reasoning_content'] as string | undefined) ??
        (msgAny?.['reasoning'] as string | undefined);
      const step: TraceStep = {
        step: kind,
        index: stepIndex,
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        durationMs: finishedAt.getTime() - startedAt.getTime(),
        model: credentials.modelName,
        raw,
        finishReason: choice?.finish_reason,
        usage: completion.usage as unknown as Record<string, unknown> | undefined,
        ...(reasoning ? { reasoning } : {}),
        ...(transparent ? { messages } : {}),
      };
      if (!raw) {
        return {
          error: 'LLM returned empty content',
          status: 502,
          step: { ...step, error: 'LLM returned empty content' },
        };
      }
      return { raw, step };
    } catch (err: unknown) {
      const finishedAt = new Date();
      const msg = err instanceof Error ? err.message : String(err);
      const step: TraceStep = {
        step: kind,
        index: stepIndex,
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        durationMs: finishedAt.getTime() - startedAt.getTime(),
        model: credentials.modelName,
        ...(transparent ? { messages } : {}),
        error: `LLM call failed: ${msg}`,
      };
      return { error: `LLM call failed: ${msg}`, status: 502, step };
    }
  };

  const firstCall = await callLlm(initialUserPrompt, 'llm_initial');
  trace.push(firstCall.step);
  if ('error' in firstCall) {
    return NextResponse.json(
      { error: firstCall.error, ...(transparent ? { trace } : {}) },
      { status: firstCall.status },
    );
  }

  const firstParsed = parseLlmJson(firstCall.raw);
  if ('error' in firstParsed) {
    return NextResponse.json(
      {
        error: firstParsed.error,
        raw: firstCall.raw,
        ...(transparent ? { trace } : {}),
      },
      { status: 502 },
    );
  }

  // If auto-lint is disabled, keep the legacy single-shot behavior.
  if (!autoLintFix) {
    const response: GenerateResponse = {
      ...firstParsed,
      raw: firstCall.raw,
      ...(transparent ? { trace } : {}),
    };
    return NextResponse.json(response);
  }

  // Lint-fix loop: verify with Kroki; on 4xx, re-prompt LLM with the Kroki error.
  const refinements: RefinementAttempt[] = [];
  let currentParsed: ParsedLlmOutput = firstParsed;
  let currentRaw: string = firstCall.raw;
  let lightSvg: string | undefined;

  const krokiStart = new Date();
  const initialCheck = await tryRenderPlantUml(currentParsed.puml);
  const krokiEnd = new Date();
  stepIndex += 1;
  trace.push({
    step: 'kroki_check',
    index: stepIndex,
    startedAt: krokiStart.toISOString(),
    finishedAt: krokiEnd.toISOString(),
    durationMs: krokiEnd.getTime() - krokiStart.getTime(),
    kroki: initialCheck.ok
      ? { ok: true, status: 200 }
      : {
          ok: false,
          status: initialCheck.status,
          errorHead: initialCheck.error.slice(0, 400),
        },
  });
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
      const nextCall = await callLlm(fixPrompt, 'llm_refinement');
      trace.push(nextCall.step);
      refinements.push({
        turn,
        krokiStatus: lastCheck.status,
        krokiErrorHead: lastCheck.error.slice(0, 200),
      });
      if ('error' in nextCall) {
        break;
      }
      const nextParsed = parseLlmJson(nextCall.raw);
      if ('error' in nextParsed) {
        break;
      }
      currentParsed = nextParsed;
      currentRaw = nextCall.raw;

      const rcStart = new Date();
      const check = await tryRenderPlantUml(currentParsed.puml);
      const rcEnd = new Date();
      stepIndex += 1;
      trace.push({
        step: 'kroki_recheck',
        index: stepIndex,
        startedAt: rcStart.toISOString(),
        finishedAt: rcEnd.toISOString(),
        durationMs: rcEnd.getTime() - rcStart.getTime(),
        kroki: check.ok
          ? { ok: true, status: 200 }
          : {
              ok: false,
              status: check.status,
              errorHead: check.error.slice(0, 400),
            },
      });
      if (check.ok) {
        lightSvg = check.svg;
        break;
      }
      lastCheck = check;
    }
  }

  const response: GenerateResponse = {
    ...currentParsed,
    raw: currentRaw,
    ...(refinements.length > 0 ? { refinements } : {}),
    ...(lightSvg !== undefined ? { lightSvg } : {}),
    ...(transparent ? { trace } : {}),
  };
  return NextResponse.json(response);
}
