import { describe, it, expect } from 'vitest';
import { GET } from '../../src/app/api/v1/health/route';
import { POST as encodePost } from '../../src/app/api/v1/plantuml/encode/route';
import { POST as darkPost } from '../../src/app/api/v1/plantuml/dark/route';

/**
 * These tests hit the route handlers directly, so they cover:
 *   - Field validation & error shape
 *   - Pure transforms (encode, dark)
 *   - Health endpoint response shape
 *
 * The generate / render / validate routes talk to external services (LLM, Kroki)
 * and are covered by the integration suite.
 */

function jsonRequest(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('REST API v1 - route handlers', () => {
  describe('GET /api/v1/health', () => {
    it('returns ok status and service metadata', async () => {
      const res = GET();
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.status).toBe('ok');
      expect(body.service).toBe('uml-generator-web');
      expect(body.apiVersion).toBe('v1');
      expect(typeof body.krokiBase).toBe('string');
      expect(typeof body.timestamp).toBe('string');
    });
  });

  describe('POST /api/v1/plantuml/encode', () => {
    it('rejects a request without puml', async () => {
      const res = await encodePost(
        jsonRequest('http://localhost/api/v1/plantuml/encode', {}) as never,
      );
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.code).toBe('invalid_request');
    });

    it('rejects an unsupported format', async () => {
      const res = await encodePost(
        jsonRequest('http://localhost/api/v1/plantuml/encode', {
          puml: '@startuml\nA -> B\n@enduml',
          format: 'gif',
        }) as never,
      );
      expect(res.status).toBe(400);
    });

    it('returns a kroki-compatible url for valid input', async () => {
      const res = await encodePost(
        jsonRequest('http://localhost/api/v1/plantuml/encode', {
          puml: '@startuml\nA -> B\n@enduml',
        }) as never,
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.format).toBe('svg');
      expect(typeof body.encoded).toBe('string');
      expect(body.encoded.length).toBeGreaterThan(0);
      expect(body.url).toContain('/plantuml/svg/');
      expect(body.url.endsWith(body.encoded)).toBe(true);
    });
  });

  describe('POST /api/v1/plantuml/dark', () => {
    const LIGHT_SVG =
      '<svg xmlns="http://www.w3.org/2000/svg" style="background:#FFFFFF;">' +
      '<rect fill="#FFFFFF" stroke="#000000"/></svg>';

    it('accepts JSON body and returns the transformed svg', async () => {
      const res = await darkPost(
        jsonRequest('http://localhost/api/v1/plantuml/dark', {
          lightSvg: LIGHT_SVG,
        }) as never,
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.darkSvg).toContain('#1e1e2e');
      expect(body.darkSvg).not.toContain('stroke="#000000"');
    });

    it('accepts raw SVG body and returns SVG content-type', async () => {
      const req = new Request('http://localhost/api/v1/plantuml/dark', {
        method: 'POST',
        headers: { 'content-type': 'image/svg+xml' },
        body: LIGHT_SVG,
      });
      const res = await darkPost(req as never);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('image/svg+xml');
      const text = await res.text();
      expect(text).toContain('#1e1e2e');
    });

    it('rejects an empty JSON body', async () => {
      const res = await darkPost(
        jsonRequest('http://localhost/api/v1/plantuml/dark', {}) as never,
      );
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.code).toBe('invalid_request');
    });

    it('rejects an empty raw body', async () => {
      const req = new Request('http://localhost/api/v1/plantuml/dark', {
        method: 'POST',
        headers: { 'content-type': 'image/svg+xml' },
        body: '   ',
      });
      const res = await darkPost(req as never);
      expect(res.status).toBe(400);
    });
  });
});
