import { describe, it, expect } from 'vitest';
import OpenAI from 'openai';
import { SYSTEM_PROMPT, buildInitialUserPrompt } from '../../src/lib/prompts';

// ---------------------------------------------------------------------------
// LLM smoke tests. Reads credentials ONLY from environment variables, so the
// real token never appears in source. Gate the suite on TRAE_TESTS_ONLINE=1
// AND all three env vars being present — otherwise skip cleanly.
//
// Required env (put them in `.env.test.local`, which is git-ignored):
//   LLM_BASE_URL       e.g. https://ark.cn-beijing.volces.com/api/v3
//   LLM_MODEL_NAME     e.g. deepseek-v4-flash-260425
//   LLM_TOKEN          the Bearer token
// ---------------------------------------------------------------------------

const online = process.env.TRAE_TESTS_ONLINE === '1';
const baseUrl = process.env.LLM_BASE_URL;
const modelName = process.env.LLM_MODEL_NAME;
const token = process.env.LLM_TOKEN;

const canRun = online && !!baseUrl && !!modelName && !!token;
const d = canRun ? describe : describe.skip;

d('LLM integration - basic chat completion', () => {
  it('reaches the chat/completions endpoint and returns non-empty content', async () => {
    const client = new OpenAI({
      apiKey: token!,
      baseURL: baseUrl!.replace(/\/+$/, ''),
    });
    const completion = await client.chat.completions.create({
      model: modelName!,
      messages: [
        { role: 'system', content: '你是人工智能助手.' },
        { role: 'user', content: '你好' },
      ],
      temperature: 0,
    });
    const content = completion.choices?.[0]?.message?.content ?? '';
    expect(typeof content).toBe('string');
    expect(content.length).toBeGreaterThan(0);
  });

  it('produces JSON-shaped PlantUML output for the initial prompt', async () => {
    const client = new OpenAI({
      apiKey: token!,
      baseURL: baseUrl!.replace(/\/+$/, ''),
    });
    const userPrompt = buildInitialUserPrompt(
      'A user submits a login request and the system responds with success or failure.',
    );
    const completion = await client.chat.completions.create({
      model: modelName!,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.2,
    });
    const raw = completion.choices?.[0]?.message?.content ?? '';
    expect(raw.length).toBeGreaterThan(0);

    // The API-route helper extracts JSON from fenced or bare form; replicate
    // its lightweight parse here so we don't couple the test to the route.
    const trimmed = raw.trim();
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const jsonText = fenceMatch
      ? fenceMatch[1].trim()
      : trimmed.slice(trimmed.indexOf('{'), trimmed.lastIndexOf('}') + 1);

    const parsed = JSON.parse(jsonText);
    expect(parsed).toMatchObject({
      title: expect.any(String),
      puml: expect.any(String),
    });
    expect(parsed.puml).toMatch(/@start(uml|mindmap)/);
    expect(parsed.puml).toMatch(/@end(uml|mindmap)/);
  }, 60_000);
});
