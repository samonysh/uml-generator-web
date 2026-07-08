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
}

interface RefinementAttempt {
  turn: number;
  krokiStatus: number;
  krokiErrorHead: string;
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

  const client = new OpenAI({
    apiKey: credentials.token,
    baseURL: credentials.baseUrl.replace(/\/+$/, ''),
  });

  const initialUserPrompt =
    previousPuml && previousTitle
      ? buildRefinementUserPrompt(requirement, previousPuml, previousTitle)
      : buildInitialUserPrompt(requirement);

  // Reusable single-shot LLM call helper.
  const callLlm = async (
    userPrompt: string,
  ): Promise<{ raw: string } | { error: string; status: number }> => {
    try {
      const completion = await client.chat.completions.create({
        model: credentials.modelName,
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
    return NextResponse.json({ error: firstCall.error }, { status: firstCall.status });
  }

  const firstParsed = parseLlmJson(firstCall.raw);
  if ('error' in firstParsed) {
    return NextResponse.json(
      { error: firstParsed.error, raw: firstCall.raw },
      { status: 502 },
    );
  }

  // If auto-lint is disabled, keep the legacy single-shot behavior.
  if (!autoLintFix) {
    const response: GenerateResponse = {
      ...firstParsed,
      raw: firstCall.raw,
    };
    return NextResponse.json(response);
  }

  // Lint-fix loop: verify with Kroki; on 4xx, re-prompt LLM with the Kroki error.
  const refinements: RefinementAttempt[] = [];
  let currentParsed: ParsedLlmOutput = firstParsed;
  let currentRaw: string = firstCall.raw;
  let lightSvg: string | undefined;

  const initialCheck = await tryRenderPlantUml(currentParsed.puml);
  if (initialCheck.ok) {
    lightSvg = initialCheck.svg;
  } else {
    // We only trigger a refinement loop on 4xx-style Kroki errors, not on network 5xx —
    // the frontend can still retry those manually via /api/render.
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
      if ('error' in nextCall) {
        // Give up on the loop, but still return the last valid parsed output so the
        // caller has SOMETHING to display.
        break;
      }
      const nextParsed = parseLlmJson(nextCall.raw);
      if ('error' in nextParsed) {
        break;
      }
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

  const response: GenerateResponse = {
    ...currentParsed,
    raw: currentRaw,
    ...(refinements.length > 0 ? { refinements } : {}),
    ...(lightSvg !== undefined ? { lightSvg } : {}),
  };
  return NextResponse.json(response);
}
