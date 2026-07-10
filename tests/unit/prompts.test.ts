import { describe, it, expect } from 'vitest';
import {
  SYSTEM_PROMPT,
  PLANTUML_CSS_PREAMBLE,
  buildInitialUserPrompt,
  buildRefinementUserPrompt,
  buildSyntaxFixUserPrompt,
} from '../../src/lib/prompts';

describe('prompts - static content', () => {
  it('SYSTEM_PROMPT contains the mandatory monochrome preamble verbatim', () => {
    expect(SYSTEM_PROMPT).toContain(PLANTUML_CSS_PREAMBLE);
  });

  it('SYSTEM_PROMPT enforces JSON-only output schema', () => {
    expect(SYSTEM_PROMPT).toMatch(/"title"/);
    expect(SYSTEM_PROMPT).toMatch(/"diagramType"/);
    expect(SYSTEM_PROMPT).toMatch(/"puml"/);
    expect(SYSTEM_PROMPT).toMatch(/"notes"/);
    expect(SYSTEM_PROMPT).toMatch(/Respond ONLY with a single JSON object/);
  });

  it('SYSTEM_PROMPT lists diagram-specific hard rules', () => {
    expect(SYSTEM_PROMPT).toMatch(/activity/);
    expect(SYSTEM_PROMPT).toMatch(/component/);
    expect(SYSTEM_PROMPT).toMatch(/use case/);
    expect(SYSTEM_PROMPT).toMatch(/class/);
    expect(SYSTEM_PROMPT).toMatch(/sequence/);
    expect(SYSTEM_PROMPT).toMatch(/state/);
  });

  it('PLANTUML_CSS_PREAMBLE uses CSS Padding and explicitly omits `skinparam style strictuml`', () => {
    // The preamble intentionally does NOT emit `skinparam padding N` (that reintroduces
    // the yellow warning banner) — spacing lives inside the CSS root {} block.
    expect(PLANTUML_CSS_PREAMBLE).not.toMatch(/^\s*skinparam\s+padding\b/m);
    expect(PLANTUML_CSS_PREAMBLE).toMatch(/Padding\s+\d/);
    // strictuml MUST NOT appear — it disables stick figures and ellipse-shaped use cases.
    expect(PLANTUML_CSS_PREAMBLE).not.toMatch(/skinparam\s+style\s+strictuml/);
    // The per-element skinparam blocks (actor / usecase / class / component ...) are what
    // guarantee visible black borders + white fills for every diagram type.
    expect(PLANTUML_CSS_PREAMBLE).toMatch(/skinparam\s+actor\s*\{/);
    expect(PLANTUML_CSS_PREAMBLE).toMatch(/skinparam\s+usecase\s*\{/);
    expect(PLANTUML_CSS_PREAMBLE).toMatch(/skinparam\s+class\s*\{/);
  });

  it('PLANTUML_CSS_PREAMBLE emits `hide circle` to force text-only stereotypes', () => {
    // Per https://plantuml.com/en/class-diagram "Hide attributes, methods…":
    // `hide circle` (or the equivalent `hide class circle`) is the only reliable way to
    // strip the Ⓒ/Ⓘ/Ⓐ/Ⓔ letter-in-a-circle badge from every class box. Without it,
    // «interface» / «abstract» would render as a colored circle icon instead of the
    // uml-diagrams.org text stereotype notation.
    expect(PLANTUML_CSS_PREAMBLE).toMatch(/^\s*hide\s+(?:class\s+)?circle\b/m);
    // classAttributeIconSize is still required — it kills the ●/◐/○ visibility dots on
    // attributes, which is orthogonal to the class-level stereotype badge.
    expect(PLANTUML_CSS_PREAMBLE).toMatch(/skinparam\s+classAttributeIconSize\s+0/);
  });

  it('SYSTEM_PROMPT documents the hide-circle rule for class diagrams', () => {
    // Rule #7 and the ### class section both mention hide circle so the LLM does not
    // regress by re-introducing `show circle` or by only setting stereotypeCBackgroundColor.
    expect(SYSTEM_PROMPT).toMatch(/hide circle/);
    expect(SYSTEM_PROMPT).toMatch(/Ⓒ\/Ⓘ\/Ⓐ\/Ⓔ/);
  });

  it('SYSTEM_PROMPT explicitly forbids `skinparam style strictuml`', () => {
    // strictuml is the primary culprit for missing stick figures / ellipses reported by users.
    expect(SYSTEM_PROMPT).toMatch(/strictuml/);
    expect(SYSTEM_PROMPT).toMatch(/stick figures/);
  });
});

describe('prompts - buildInitialUserPrompt', () => {
  it('embeds the raw requirement verbatim', () => {
    const req = 'A user logs in with password.';
    const out = buildInitialUserPrompt(req);
    expect(out).toContain(req);
    expect(out).toMatch(/first turn/);
    expect(out).toMatch(/Return JSON only/);
  });
});

describe('prompts - buildRefinementUserPrompt', () => {
  it('includes previous puml + title + new requirement', () => {
    const req = 'Add a step for MFA verification.';
    const puml = '@startuml\ntitle Login\n@enduml';
    const title = 'Login';
    const out = buildRefinementUserPrompt(req, puml, title);
    expect(out).toContain(req);
    expect(out).toContain(puml);
    expect(out).toContain(`Existing diagram title: ${title}`);
    expect(out).toMatch(/preserving everything the user has NOT asked to change/);
  });
});

describe('prompts - buildSyntaxFixUserPrompt', () => {
  it('includes original requirement, broken puml and kroki error body', () => {
    const req = 'Draw a sequence diagram of login.';
    const broken = '@startuml\nback to :Step;\n@enduml';
    const err = 'Syntax Error? line 2';
    const out = buildSyntaxFixUserPrompt(req, broken, err);
    expect(out).toContain(req);
    expect(out).toContain(broken);
    expect(out).toContain(err);
    expect(out).toMatch(/failed to render on Kroki/);
    expect(out).toMatch(/Return JSON only/);
  });
});
