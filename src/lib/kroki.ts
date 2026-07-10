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
 * 防御性清洗：
 *
 * 1. 移除 `skinparam style strictuml`。
 *    该开关会：
 *      - 让 use case 从椭圆退化成矩形
 *      - 让 actor 从小人退化成纯文字
 *      - 让类框失去清晰的三段式分隔
 *    严重偏离 uml-diagrams.org 的官方 UML 2.x 视觉规范，也是用户反馈里"看不到小人/椭圆"的
 *    主要原因。因此不论 LLM 是否遵循 prompt，都在送到 Kroki 之前强制删除这一行。
 *
 * 2. 类图 stereotype 圆圈图标去除：如果源码里出现了 `class ... <<xxx>>` 但缺少
 *    `hide circle` 指令，就在 `@startuml` 之后自动补上。
 *    背景：PlantUML 默认会在每个类框左上角画一个带字母（Ⓒ/Ⓘ/Ⓐ/Ⓔ）的小圆圈，与
 *    uml-diagrams.org 的 UML 2.x 纯文本 «interface» / «abstract» 呈现方式冲突。
 *    参见：
 *      - https://plantuml.com/en/class-diagram   "Hide attributes, methods…" 一节
 *      - https://plantuml.com/en/style-evolution 目前 <style> 块无对应 CSS 语法可替代
 *    误区：`skinparam classAttributeIconSize 0` 只关掉属性行的 ●/◐/○ 可见性圆点；
 *          `skinparam stereotypeCBackgroundColor transparent` 只是把圆圈背景变透明，
 *          圆圈边框和里面的字母（C/I/A/E）仍会渲染。唯一可靠的做法是 `hide circle`。
 *
 * 其它 skinparam（BackgroundColor / BorderColor / FontColor 等）保留原样，它们与预置的
 * `<style>` 块协同工作、共同确保黑边白底、字体一致。
 */
export function sanitizePlantUmlSource(source: string): string {
  if (!source || typeof source !== 'string') return source;

  // 1. 移除 strictuml
  const STRICT = /^\s*skinparam\s+style\s+strictuml\b.*$/gim;
  let out = source.replace(STRICT, '');

  // 2. 若是类图（出现 class 关键字 + <<stereotype>>）且未显式声明 hide circle，则补上
  const hasClassStereotype = /^\s*(?:abstract\s+)?class\s+\S[^{]*<<[^>]+>>/im.test(out);
  const alreadyHidesCircle = /^\s*hide\s+(?:class\s+)?circle\b/im.test(out);
  const alreadyShowsCircle = /^\s*show\s+(?:class\s+)?circle\b/im.test(out);
  if (hasClassStereotype && !alreadyHidesCircle && !alreadyShowsCircle) {
    // 插入到 @startuml 行之后（若无 @startuml 则插到最前面）。使用 `hide circle` 而不是
    // `hide class circle`，二者语义相同但前者是官方文档最常见写法。
    if (/^@startuml\b/im.test(out)) {
      out = out.replace(/^@startuml\b.*$/im, (m) => `${m}\nhide circle`);
    } else {
      out = `hide circle\n${out}`;
    }
  }

  return out;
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
