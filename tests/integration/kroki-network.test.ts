import { describe, it, expect } from 'vitest';
import { tryRenderPlantUml } from '../../src/lib/kroki';

// This suite hits the public Kroki service. Skip it when TRAE_TESTS_ONLINE != "1"
// so CI / offline runs stay green. Enable with:
//   TRAE_TESTS_ONLINE=1 npm test
const online = process.env.TRAE_TESTS_ONLINE === '1';
const d = online ? describe : describe.skip;

d('kroki - network round-trip (integration)', () => {
  it('renders a minimal valid PlantUML source to SVG', async () => {
    const puml = '@startuml\nAlice -> Bob : Hi\n@enduml';
    const res = await tryRenderPlantUml(puml);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.svg).toMatch(/<svg[\s\S]*<\/svg>/);
    }
  });

  it('reports a 4xx error body for illegal syntax', async () => {
    const puml = '@startuml\nback to :nowhere;\n@enduml';
    const res = await tryRenderPlantUml(puml);
    // Kroki returns 400 for unparseable PUML; we assert non-ok + a readable
    // status/error rather than the exact text (Kroki formatting can change).
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.error.length).toBeGreaterThan(0);
    }
  });
});
