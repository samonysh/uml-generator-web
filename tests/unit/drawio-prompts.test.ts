import { describe, it, expect } from 'vitest';
import {
  DRAWIO_SYSTEM_PROMPT,
  buildDrawioUserPrompt,
  extractDrawioXml,
  stripPlantUmlStyles,
  stripXmlComments,
} from '../../src/lib/drawioPrompts';

describe('drawioPrompts.stripPlantUmlStyles', () => {
  it('removes <style> preamble blocks', () => {
    const src = [
      '@startuml',
      '<style>',
      'root { FontName Helvetica }',
      'note { BackGroundColor #FFFFFF }',
      '</style>',
      'Alice -> Bob : hi',
      '@enduml',
    ].join('\n');
    const out = stripPlantUmlStyles(src);
    expect(out).not.toMatch(/<style>/i);
    expect(out).not.toMatch(/root \{/);
    expect(out).toMatch(/Alice -> Bob : hi/);
  });

  it('removes single-line skinparam directives', () => {
    const src = [
      '@startuml',
      'skinparam backgroundColor #FFFFFF',
      'skinparam ArrowColor #000000',
      'Alice -> Bob',
      '@enduml',
    ].join('\n');
    const out = stripPlantUmlStyles(src);
    expect(out).not.toMatch(/skinparam/i);
    expect(out).toMatch(/Alice -> Bob/);
  });

  it('removes skinparam { ... } blocks', () => {
    const src = [
      '@startuml',
      'skinparam actor {',
      '  BackgroundColor #FFFFFF',
      '  BorderColor #000000',
      '}',
      'actor A',
      '@enduml',
    ].join('\n');
    const out = stripPlantUmlStyles(src);
    expect(out).not.toMatch(/skinparam actor/i);
    expect(out).not.toMatch(/BorderColor/);
    expect(out).toMatch(/actor A/);
  });

  it('removes hide circle / show circle / hide empty members / hide footbox', () => {
    const src = [
      '@startuml',
      'hide circle',
      'hide empty members',
      'hide footbox',
      'class Foo <<interface>>',
      '@enduml',
    ].join('\n');
    const out = stripPlantUmlStyles(src);
    expect(out).not.toMatch(/hide circle/);
    expect(out).not.toMatch(/hide empty members/);
    expect(out).not.toMatch(/hide footbox/);
    expect(out).toMatch(/class Foo/);
  });

  it('preserves title / participants / edges verbatim', () => {
    const src = [
      '@startuml',
      'skinparam backgroundColor #FFFFFF',
      'title 用户下单支付活动图',
      'actor 用户',
      '用户 -> 系统 : 下单',
      '@enduml',
    ].join('\n');
    const out = stripPlantUmlStyles(src);
    expect(out).toMatch(/title 用户下单支付活动图/);
    expect(out).toMatch(/actor 用户/);
    expect(out).toMatch(/用户 -> 系统 : 下单/);
  });

  it('is a no-op on empty / non-string input', () => {
    expect(stripPlantUmlStyles('')).toBe('');
    // @ts-expect-error - deliberate wrong type
    expect(stripPlantUmlStyles(null)).toBe(null);
  });
});

describe('drawioPrompts.DRAWIO_SYSTEM_PROMPT', () => {
  it('mandates mxfile output with well-formed XML', () => {
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/<mxfile/);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/<\/mxfile>/);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/well-formed XML/i);
  });

  it('lists arrow styles for the six standard UML diagram types', () => {
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/sequence diagram/i);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/class diagram/i);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/activity diagram/i);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/use case diagram/i);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/state diagram/i);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/component diagram/i);
  });

  it('documents the canonical drawio UML arrow style keys', () => {
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/umlActor/);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/umlLifeline/);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/umlFrame/);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/endArrow=block/);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/diamondThin/);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/endArrow=open/);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/dashed=1/);
  });

  it('forbids XML comments and re-styling', () => {
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/Do NOT emit .*XML comments/i);
    expect(DRAWIO_SYSTEM_PROMPT).toMatch(/Do NOT add fillColor/i);
  });
});

describe('drawioPrompts.buildDrawioUserPrompt', () => {
  it('embeds the stripped puml, diagram type, and title', () => {
    const p = buildDrawioUserPrompt('@startuml\nAlice -> Bob\n@enduml', 'sequence', 'Login Flow');
    expect(p).toMatch(/```plantuml/);
    expect(p).toMatch(/Alice -> Bob/);
    expect(p).toMatch(/Diagram type hint: sequence/);
    expect(p).toMatch(/Diagram title: Login Flow/);
  });
});

describe('drawioPrompts.extractDrawioXml', () => {
  const drawio = '<mxfile host="app.diagrams.net"><diagram id="d"/></mxfile>';

  it('extracts XML from a raw mxfile body', () => {
    expect(extractDrawioXml(drawio)).toBe(drawio);
  });

  it('unwraps an ```xml fenced block', () => {
    const raw = '```xml\n' + drawio + '\n```';
    expect(extractDrawioXml(raw)).toBe(drawio);
  });

  it('unwraps an unlabeled fenced block', () => {
    const raw = '```\n' + drawio + '\n```';
    expect(extractDrawioXml(raw)).toBe(drawio);
  });

  it('strips leading prose before <mxfile ...>', () => {
    const raw = 'Here you go:\n' + drawio;
    expect(extractDrawioXml(raw)).toBe(drawio);
  });

  it('returns empty string when input is falsy', () => {
    expect(extractDrawioXml('')).toBe('');
  });

  it('strips <!-- ... --> comments even with -> inside the body', () => {
    const raw =
      '<mxfile><diagram><mxGraphModel><root>' +
      '<!-- Edge: A --> B (label) -->' +
      '<mxCell id="e1" edge="1"><mxGeometry relative="1" as="geometry"/></mxCell>' +
      '</root></mxGraphModel></diagram></mxfile>';
    const out = extractDrawioXml(raw);
    expect(out).not.toMatch(/<!--/);
    expect(out).not.toMatch(/-->/);
    expect(out).toMatch(/<mxCell id="e1"/);
  });
});

describe('drawioPrompts.stripXmlComments', () => {
  it('removes a simple XML comment', () => {
    expect(stripXmlComments('<a/><!-- hi -->')).toBe('<a/>');
  });

  it('removes a malformed comment with --> inside the body', () => {
    const src = '<root><!-- Edge: A --> B --><mxCell id="x"/></root>';
    const out = stripXmlComments(src);
    expect(out).toBe('<root><mxCell id="x"/></root>');
  });

  it('leaves regular content untouched', () => {
    const src = '<root><mxCell id="a" value="A --> B"/></root>';
    expect(stripXmlComments(src)).toBe(src);
  });
});
