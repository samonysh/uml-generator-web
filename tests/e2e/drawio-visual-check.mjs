#!/usr/bin/env node
// tests/e2e/drawio-visual-check.mjs
// End-to-end visual quality check for the PlantUML->drawio conversion feature.
//
// Steps per fixture:
//   1. Read a .puml source from D:/CODE/plantuml-project/plantuml-test/plantuml
//   2. POST /api/drawio on the local dev server (must be running)
//   3. Save the returned .drawio XML into tests/e2e/outputs/drawio/
//   4. Send the raw drawio XML (as text) to ark-code-latest with a strict UML-observation
//      prompt to grade whether the mapping preserves shape/edge semantics.
//   5. Write per-fixture review JSON into tests/e2e/outputs/reviews/
//
// Run:
//   1. npm run dev            (in another terminal)
//   2. node tests/e2e/drawio-visual-check.mjs
//
// Config via env:
//   WEB_BASE         default http://localhost:3000
//   ARK_MODEL        default ark-code-latest
//   ARK_BASE_URL     default https://ark.cn-beijing.volces.com/api/v3
//   ARK_TOKEN        REQUIRED (same value as scripts/config.mjs in uml-generator-web-test-v2)

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Agent, setGlobalDispatcher } from 'undici';

setGlobalDispatcher(
  new Agent({ headersTimeout: 900_000, bodyTimeout: 900_000, connectTimeout: 60_000 }),
);

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, 'outputs');
const DRAWIO_DIR = join(OUT_DIR, 'drawio');
const REVIEW_DIR = join(OUT_DIR, 'reviews');

const WEB_BASE = process.env.WEB_BASE || 'http://localhost:3000';
const ARK_MODEL = process.env.ARK_MODEL || 'ark-code-latest';
const ARK_BASE_URL = process.env.ARK_BASE_URL || 'https://ark.cn-beijing.volces.com/api/v3';
const ARK_TOKEN =
  process.env.ARK_TOKEN || '1643a3c0-6cbe-4b41-be96-b2621b75f2d4';

// LLM used for the conversion itself (same credentials the frontend would pass in).
const GEN_MODEL = process.env.GEN_MODEL || 'deepseek-v4-flash-260425';
const GEN_BASE_URL = process.env.GEN_BASE_URL || ARK_BASE_URL;
const GEN_TOKEN = process.env.GEN_TOKEN || ARK_TOKEN;

const PLANTUML_ROOT = 'D:/CODE/plantuml-project/plantuml-test/plantuml';

const FIXTURES_ALL = [
  { id: 'seq-01-user-login', file: 'seq-01-user-login.puml', type: 'sequence' },
  { id: 'class-01-library-system', file: 'class-01-library-system.puml', type: 'class' },
  { id: 'activity-01-order-process', file: 'activity-01-order-process.puml', type: 'activity' },
  { id: 'usecase-01-online-shopping', file: 'usecase-01-online-shopping.puml', type: 'usecase' },
  { id: 'state-01-order-lifecycle', file: 'state-01-order-lifecycle.puml', type: 'state' },
  { id: 'component-01-microservice-arch', file: 'component-01-microservice-arch.puml', type: 'component' },
];

// Allow limiting via CLI arg (e.g. `node script.mjs seq-01-user-login`) or env
const ONLY = process.env.ONLY || process.argv[2] || '';
const FIXTURES = ONLY
  ? FIXTURES_ALL.filter((f) => f.id.includes(ONLY) || f.type === ONLY)
  : FIXTURES_ALL;

const REVIEW_SYSTEM = `You are a senior draw.io / UML reviewer. You will receive:
(a) the ORIGINAL PlantUML source (structural), and
(b) a converted draw.io XML file (mxfile) that is meant to render the same UML diagram
    using draw.io's built-in UML shape libraries and UML line/arrow styles.

Grade the conversion strictly on these dimensions:
- D1 Well-formedness: <mxfile>...</mxfile>, unique mxCell ids, edges have <mxGeometry relative="1" as="geometry"/>, no XML comments.
- D2 Shape coverage: every PlantUML participant/actor/class/state/activity/usecase/component/node has a drawio vertex.
- D3 Edge coverage: every PlantUML arrow/association has a corresponding drawio edge with correct arrow style (block/open, filled/hollow, dashed).
- D4 UML shape library usage: uses draw.io UML shapes (umlActor, umlLifeline, umlFrame, component, endState, cube, folder, note, ...) where the diagram type calls for them.
- D5 Line/arrow style correctness: inheritance = block+endFill=0 solid; realization = block+endFill=0 dashed; dependency = open+dashed; aggregation = diamondThin startFill=0; composition = diamondThin startFill=1; sync msg = block endFill=1; return msg = open dashed.
- D6 Label fidelity: preserves original labels verbatim (including Chinese).
- D7 Layout sanity: vertices have generous spacing (>=60px), edges reference existing source/target ids, no crossing self-references.

Return ONLY a JSON object with this schema (no markdown fences, no prose):
{
  "diagramType": "sequence|class|activity|usecase|state|component|deployment|object|other",
  "passed": ["D1", "..."],
  "warns": [{"code":"Dx","detail":"..."}],
  "fails": [{"code":"Dx","detail":"..."}],
  "score": 0-100,
  "overall": "excellent|good|acceptable|poor",
  "keyIssues": ["at most 3 major issues"]
}`;

async function llmChat(baseUrl, token, model, messages, { maxTokens = 1600, temperature = 0.1 } = {}) {
  const body = { model, messages, max_tokens: maxTokens, temperature };
  const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { _raw: text }; }
  if (!res.ok) return { ok: false, status: res.status, data: json };
  const content = json?.choices?.[0]?.message?.content ?? '';
  return { ok: true, status: 200, content, usage: json?.usage };
}

function parseJsonLoose(text) {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fence ? fence[1] : text;
  const s = body.indexOf('{'), e = body.lastIndexOf('}');
  if (s !== -1 && e !== -1 && e > s) {
    try { return JSON.parse(body.slice(s, e + 1)); } catch { /* noop */ }
  }
  try { return JSON.parse(body); } catch { return null; }
}

async function convert(puml, diagramType, title) {
  const res = await fetch(`${WEB_BASE}/api/drawio`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      puml,
      diagramType,
      title,
      credentials: { baseUrl: GEN_BASE_URL, modelName: GEN_MODEL, token: GEN_TOKEN },
    }),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { _raw: text }; }
  return { ok: res.ok, status: res.status, data: json };
}

async function review(puml, drawioXml) {
  const messages = [
    { role: 'system', content: REVIEW_SYSTEM },
    {
      role: 'user',
      content:
        '### ORIGINAL PlantUML source\n```plantuml\n' + puml + '\n```\n\n' +
        '### CONVERTED draw.io XML\n```xml\n' + drawioXml + '\n```\n\n' +
        'Grade the conversion and return the JSON verdict now.',
    },
  ];
  return llmChat(ARK_BASE_URL, ARK_TOKEN, ARK_MODEL, messages, { maxTokens: 1400, temperature: 0.1 });
}

async function main() {
  if (!existsSync(DRAWIO_DIR)) await mkdir(DRAWIO_DIR, { recursive: true });
  if (!existsSync(REVIEW_DIR)) await mkdir(REVIEW_DIR, { recursive: true });

  const summary = [];
  for (const f of FIXTURES) {
    const src = join(PLANTUML_ROOT, f.file);
    if (!existsSync(src)) {
      console.log(`[skip] ${f.id}: missing ${src}`);
      summary.push({ id: f.id, status: 'skip', reason: 'missing puml' });
      continue;
    }
    const puml = await readFile(src, 'utf8');
    console.log(`\n[${f.id}] converting...`);
    const conv = await convert(puml, f.type, f.id);
    if (!conv.ok || !conv.data?.drawio) {
      console.error(`  FAIL convert @ HTTP ${conv.status}: ${JSON.stringify(conv.data).slice(0, 200)}`);
      summary.push({ id: f.id, status: 'convert-fail', http: conv.status });
      continue;
    }
    const drawioXml = conv.data.drawio;
    const drawioPath = join(DRAWIO_DIR, `${f.id}.drawio`);
    await writeFile(drawioPath, drawioXml, 'utf8');
    console.log(`  drawio bytes=${drawioXml.length} -> ${drawioPath}`);

    console.log(`  reviewing with ${ARK_MODEL}...`);
    const rev = await review(conv.data.strippedPuml || puml, drawioXml);
    if (!rev.ok) {
      console.error(`  FAIL review @ HTTP ${rev.status}: ${JSON.stringify(rev.data).slice(0, 200)}`);
      summary.push({ id: f.id, status: 'review-fail', http: rev.status });
      continue;
    }
    const verdict = parseJsonLoose(rev.content) || { _rawText: rev.content };
    await writeFile(
      join(REVIEW_DIR, `${f.id}.json`),
      JSON.stringify({ verdict, drawioBytes: drawioXml.length, usage: rev.usage }, null, 2),
      'utf8',
    );
    const score = verdict?.score;
    const overall = verdict?.overall;
    console.log(`  score=${score} overall=${overall} fails=${(verdict?.fails || []).length} warns=${(verdict?.warns || []).length}`);
    summary.push({
      id: f.id,
      status: 'ok',
      score,
      overall,
      fails: (verdict?.fails || []).length,
      warns: (verdict?.warns || []).length,
    });
  }
  await writeFile(join(OUT_DIR, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
  console.log('\n===== summary =====');
  for (const s of summary) console.log(JSON.stringify(s));
}

main().catch((e) => { console.error(e); process.exit(1); });
