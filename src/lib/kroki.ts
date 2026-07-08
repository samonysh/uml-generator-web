import pako from 'pako';

export const KROKI_BASE = (
  (typeof process !== 'undefined' && process.env?.KROKI_BASE_URL) || 'https://kroki.io'
).replace(/\/+$/, '');

export function encodeForKroki(source: string): string {
  const data = new TextEncoder().encode(source);
  const compressed = pako.deflate(data, { level: 9 });
  let bin = '';
  for (let i = 0; i < compressed.length; i++) bin += String.fromCharCode(compressed[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * 防御性清洗：当 puml 中既包含 `<style>` 块又包含 styling 类 `skinparam`（例如
 * `skinparam padding 4`、`skinparam nodesep 60` 等）时，PlantUML 会在图顶生成
 * "Please use CSS style instead of skinparam ..." 的黄色警告条。
 *
 * 系统 prompt 已经强制约束 LLM 只使用 CSS style，但 refinement 轮次或用户手工输入
 * 仍可能残留这些 skinparam。这里在送到 Kroki 之前统一移除它们，保留仅有的两个
 * 结构性开关 (`skinparam style strictuml` 与 `skinparam classAttributeIconSize`)。
 */
export function sanitizePlantUmlSource(source: string): string {
  if (!source || typeof source !== 'string') return source;
  if (!/<style\b/i.test(source)) return source;
  const ALLOW = /^\s*skinparam\s+(style\s+strictuml|classAttributeIconSize)\b/i;
  const STYLING_SKINPARAM = /^\s*skinparam\s+/i;
  return source
    .split('\n')
    .filter((line) => {
      if (!STYLING_SKINPARAM.test(line)) return true;
      return ALLOW.test(line);
    })
    .join('\n');
}

export async function renderPlantUmlToSvg(source: string): Promise<string> {
  const cleaned = sanitizePlantUmlSource(source);
  const encoded = encodeForKroki(cleaned);
  const url = `${KROKI_BASE}/plantuml/svg/${encoded}`;
  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Kroki render failed (${res.status}): ${errText.slice(0, 500)}`);
  }
  return await res.text();
}

/**
 * Attempt a lightweight Kroki round-trip to check whether a PlantUML source is renderable.
 * Returns { ok: true } on 2xx, otherwise the Kroki 4xx error body (truncated).
 * Used by /api/generate to auto-refine LLM output when it emits illegal syntax.
 */
export async function tryRenderPlantUml(
  source: string,
): Promise<{ ok: true; svg: string } | { ok: false; status: number; error: string }> {
  try {
    const cleaned = sanitizePlantUmlSource(source);
    const encoded = encodeForKroki(cleaned);
    const url = `${KROKI_BASE}/plantuml/svg/${encoded}`;
    const res = await fetch(url, { method: 'GET' });
    if (res.ok) {
      const svg = await res.text();
      return { ok: true, svg };
    }
    const errText = await res.text().catch(() => '');
    return { ok: false, status: res.status, error: errText.slice(0, 800) };
  } catch (err) {
    return { ok: false, status: 0, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Dark-mode SVG transformer.
 *
 * Design rationale (see uml-generator-web-test/reports/final-report.md P1):
 * Kroki-produced SVG embeds inline `style="stroke:#000000"` / `fill="#FFFFFF"` on every
 * shape. CSS variables + selector overrides can NOT beat inline style specificity in
 * common SVG rasterizers (sharp / librsvg / resvg), so a `<style>` block is unreliable.
 * We instead do a byte-level attribute rewrite so the resulting SVG is dark by construction
 * in every renderer (browser, sharp, VS Code preview, embedded WebView, GitHub raw preview).
 *
 * Palette (matches plantuml-skill v1.7.0 dark theme):
 *   bg          #1e1e2e   (panel background)
 *   fg          #c9d1d9   (default text / lines)
 *   fg-strong   #f0f6fc   (title / bold)
 *   accent      #58a6ff   (kept for future stereotype highlighting)
 */
const DARK_BG = '#1e1e2e';
const DARK_FG = '#c9d1d9';
const DARK_FG_STRONG = '#f0f6fc';

export function toDarkSvg(lightSvg: string): string {
  if (!lightSvg || typeof lightSvg !== 'string') return lightSvg;

  let out = lightSvg;

  // 1. Root <svg ...> tag: replace inline `background:#FFFFFF` with dark bg; if the root
  //    tag has no background at all, inject one so the raster PNG has a proper dark canvas.
  out = out.replace(
    /<svg\b([^>]*)>/i,
    (_m, attrs: string) => {
      let a = attrs;
      const bgPatterns = [
        /background:\s*#FFFFFF/gi,
        /background:\s*#ffffff/gi,
        /background:\s*white/gi,
      ];
      let bgReplaced = false;
      for (const p of bgPatterns) {
        if (p.test(a)) {
          a = a.replace(p, `background:${DARK_BG}`);
          bgReplaced = true;
        }
      }
      if (!bgReplaced) {
        if (/style="[^"]*"/i.test(a)) {
          a = a.replace(/style="([^"]*)"/i, (_mm, s: string) => {
            const sep = s.trim().length === 0 || s.trim().endsWith(';') ? '' : ';';
            return `style="${s}${sep}background:${DARK_BG};"`;
          });
        } else {
          a = `${a} style="background:${DARK_BG};"`;
        }
      }
      return `<svg${a}>`;
    },
  );

  // 2. Inline stroke black -> fg. Handles both attribute and CSS forms.
  out = out.replace(/stroke="#000000"/gi, `stroke="${DARK_FG}"`);
  out = out.replace(/stroke:\s*#000000/gi, `stroke:${DARK_FG}`);

  // 3. White fills -> dark bg (so shape interiors don't stay white/gray on dark canvas).
  //    Do this BEFORE the black-fill pass to avoid clobbering by ordering.
  out = out.replace(/fill="#FFFFFF"/gi, `fill="${DARK_BG}"`);
  out = out.replace(/fill="#ffffff"/gi, `fill="${DARK_BG}"`);
  out = out.replace(/fill="white"/gi, `fill="${DARK_BG}"`);
  out = out.replace(/fill:\s*#FFFFFF/gi, `fill:${DARK_BG}`);
  out = out.replace(/fill:\s*#ffffff/gi, `fill:${DARK_BG}`);
  out = out.replace(/fill:\s*white(?![-\w])/gi, `fill:${DARK_BG}`);

  // 4. Black fills (text, filled arrowheads, filled diamonds) -> fg.
  out = out.replace(/fill="#000000"/gi, `fill="${DARK_FG}"`);
  out = out.replace(/fill:\s*#000000/gi, `fill:${DARK_FG}`);

  // 5. Promote bold-weight text (titles / class names) to a slightly brighter fg,
  //    without disturbing normal-weight body text. Match `<text ... font-weight=... fill="c9d1d9" ...>`
  //    tag combos so both attribute orderings are handled.
  out = out.replace(
    /<text\b([^>]*)fill="#c9d1d9"([^>]*)>/gi,
    (m: string, before: string, after: string) => {
      const attrs = `${before} ${after}`;
      if (/font-weight="(bold|700)"/i.test(attrs)) {
        return `<text${before}fill="${DARK_FG_STRONG}"${after}>`;
      }
      return m;
    },
  );

  return out;
}
