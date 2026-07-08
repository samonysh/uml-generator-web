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

  it('PLANTUML_CSS_PREAMBLE prefers CSS style over styling skinparams', () => {
    expect(PLANTUML_CSS_PREAMBLE).not.toMatch(/^\s*skinparam\s+padding/m);
    expect(PLANTUML_CSS_PREAMBLE).toMatch(/Padding\s+\d/);
    expect(PLANTUML_CSS_PREAMBLE).toMatch(/skinparam\s+style\s+strictuml/);
  });

  it('SYSTEM_PROMPT forbids styling skinparams to avoid the yellow warning banner', () => {
    expect(SYSTEM_PROMPT).toMatch(/CSS style/);
    expect(SYSTEM_PROMPT).toMatch(/Please use CSS style/);
    expect(SYSTEM_PROMPT).toMatch(/MUST NOT emit any `skinparam/);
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
