import { describe, it, expect } from 'vitest';
import { toDarkSvg, sanitizePlantUmlSource } from '../../src/lib/kroki';

// Note: the exported network-dependent helpers (renderPlantUmlToSvg / tryRenderPlantUml)
// are covered by the integration suite below at tests/integration/kroki-network.test.ts
// (gated on network availability). This file covers the pure transformer only.

describe('kroki - toDarkSvg (pure transform)', () => {
  const LIGHT_SVG = [
    '<?xml version="1.0"?>',
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" style="background:#FFFFFF;">',
    '  <rect x="0" y="0" width="200" height="100" fill="#FFFFFF" stroke="#000000"/>',
    '  <text x="10" y="20" fill="#000000" font-weight="bold">Title</text>',
    '  <text x="10" y="40" fill="#000000">Body</text>',
    '</svg>',
  ].join('\n');

  it('rewrites the root <svg> background to the dark palette', () => {
    const out = toDarkSvg(LIGHT_SVG);
    expect(out).toMatch(/background:#1e1e2e/);
    expect(out).not.toMatch(/background:#FFFFFF/i);
  });

  it('rewrites inline black strokes to the dark fg color', () => {
    const out = toDarkSvg(LIGHT_SVG);
    expect(out).toContain('stroke="#c9d1d9"');
    expect(out).not.toContain('stroke="#000000"');
  });

  it('rewrites #FFFFFF fills to the dark bg', () => {
    const out = toDarkSvg(LIGHT_SVG);
    expect(out).toContain('fill="#1e1e2e"');
  });

  it('promotes bold text fill to the strong fg color', () => {
    const out = toDarkSvg(LIGHT_SVG);
    // Bold text -> #f0f6fc, normal text -> #c9d1d9. Attribute order in the
    // transformed SVG is not guaranteed (transform rewrites `fill=`, not the
    // whole tag), so match on presence-per-line instead of a strict order.
    const boldLine = out.split('\n').find((l) => l.includes('font-weight="bold"'));
    expect(boldLine).toBeDefined();
    expect(boldLine!).toContain('fill="#f0f6fc"');

    const bodyLine = out.split('\n').find((l) => l.includes('>Body<'));
    expect(bodyLine).toBeDefined();
    expect(bodyLine!).toContain('fill="#c9d1d9"');
  });

  it('injects a background style when the root svg has none', () => {
    const noBg = '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
    const out = toDarkSvg(noBg);
    expect(out).toMatch(/<svg[^>]*style="background:#1e1e2e;"/);
  });

  it('handles CSS-form fills (fill:#FFFFFF, fill:white)', () => {
    const svg =
      '<svg><rect style="fill:#FFFFFF;stroke:#000000"/><path style="fill: white"/></svg>';
    const out = toDarkSvg(svg);
    expect(out).toContain('fill:#1e1e2e');
    expect(out).toContain('stroke:#c9d1d9');
    expect(out).not.toMatch(/fill:\s*white/);
  });

  it('is a no-op for empty / non-string input', () => {
    // @ts-expect-error - explicitly testing runtime guard
    expect(toDarkSvg(null)).toBeNull();
    expect(toDarkSvg('')).toBe('');
  });
});

describe('kroki - sanitizePlantUmlSource', () => {
  it('strips `skinparam style strictuml` (which disables stick figures/ellipses)', () => {
    const src = [
      '@startuml',
      '<style>',
      'root { FontSize 12 }',
      '</style>',
      'skinparam padding 4',
      'skinparam nodesep 60',
      'skinparam ranksep 40',
      'skinparam style strictuml',
      'skinparam classAttributeIconSize 0',
      'title Demo',
      '@enduml',
    ].join('\n');
    const out = sanitizePlantUmlSource(src);
    // strictuml MUST be removed
    expect(out).not.toMatch(/skinparam\s+style\s+strictuml/);
    // other skinparams (including the monochrome BackgroundColor/BorderColor/FontColor blocks
    // in the preamble) MUST be preserved so actor/use-case/class shapes still get styled.
    expect(out).toMatch(/skinparam\s+padding/);
    expect(out).toMatch(/skinparam\s+nodesep/);
    expect(out).toMatch(/skinparam\s+ranksep/);
    expect(out).toMatch(/skinparam\s+classAttributeIconSize/);
    expect(out).toContain('title Demo');
  });

  it('preserves source when no strictuml line is present', () => {
    const src = '@startuml\nskinparam padding 4\ntitle X\n@enduml';
    expect(sanitizePlantUmlSource(src)).toBe(src);
  });

  it('injects `hide circle` for class diagrams that use <<stereotype>> but forgot it', () => {
    // Reproduces the scenario from the "迭代器模式类图" trajectory: the LLM emits a class
    // diagram with `class X <<interface>>` but no `hide circle`, which makes Kroki render
    // the Ⓒ/Ⓘ badge on every class box. The sanitizer must patch that on the fly so the
    // downstream SVG matches uml-diagrams.org text-only stereotypes.
    const src = [
      '@startuml',
      'title Iterator Pattern',
      'class Iterator <<interface>> {',
      '  +first(): void',
      '}',
      'class ConcreteIterator {',
      '  +first(): void',
      '}',
      'ConcreteIterator ..|> Iterator',
      '@enduml',
    ].join('\n');
    const out = sanitizePlantUmlSource(src);
    expect(out).toMatch(/^\s*hide\s+circle\b/m);
    // Must be placed right after @startuml so subsequent skinparam / class blocks see it.
    const lines = out.split('\n');
    const startumlIdx = lines.findIndex((l) => /^@startuml\b/.test(l));
    const hideIdx = lines.findIndex((l) => /^hide\s+circle\b/.test(l));
    expect(hideIdx).toBeGreaterThan(startumlIdx);
    expect(hideIdx).toBeLessThan(startumlIdx + 3);
    // Everything else must be preserved verbatim.
    expect(out).toContain('title Iterator Pattern');
    expect(out).toContain('class Iterator <<interface>>');
    expect(out).toContain('ConcreteIterator ..|> Iterator');
  });

  it('does NOT inject a duplicate `hide circle` when one already exists', () => {
    const src = [
      '@startuml',
      'hide circle',
      'class Foo <<interface>> {',
      '  +bar(): void',
      '}',
      '@enduml',
    ].join('\n');
    const out = sanitizePlantUmlSource(src);
    const matches = out.match(/^\s*hide\s+circle\b/gim) ?? [];
    expect(matches).toHaveLength(1);
  });

  it('also respects the `hide class circle` alias so it is not duplicated', () => {
    const src = [
      '@startuml',
      'hide class circle',
      'class Foo <<interface>> { +bar(): void }',
      '@enduml',
    ].join('\n');
    const out = sanitizePlantUmlSource(src);
    // Should NOT add another `hide circle`, since `hide class circle` is the same thing.
    const matches = out.match(/^\s*hide\s+(?:class\s+)?circle\b/gim) ?? [];
    expect(matches).toHaveLength(1);
    expect(out).toContain('hide class circle');
  });

  it('respects an explicit `show circle` opt-out — does not silently override user intent', () => {
    const src = [
      '@startuml',
      'show circle',
      'class Foo <<interface>> { +bar(): void }',
      '@enduml',
    ].join('\n');
    const out = sanitizePlantUmlSource(src);
    expect(out).not.toMatch(/^\s*hide\s+circle\b/m);
    expect(out).toContain('show circle');
  });

  it('leaves non-class diagrams alone (sequence / usecase / activity / etc.)', () => {
    const src = [
      '@startuml',
      'title Login',
      'actor User',
      'participant App',
      'User -> App : login()',
      '@enduml',
    ].join('\n');
    const out = sanitizePlantUmlSource(src);
    // No `class ... <<...>>` → no reason to touch the source.
    expect(out).not.toMatch(/^\s*hide\s+circle\b/m);
    expect(out).toBe(src);
  });

  it('is a no-op for empty / non-string input', () => {
    // @ts-expect-error - explicitly testing runtime guard
    expect(sanitizePlantUmlSource(null)).toBeNull();
    expect(sanitizePlantUmlSource('')).toBe('');
  });
});
