// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  saveCredentials,
  loadCredentials,
  clearCredentials,
  exportCredentialsFile,
  importCredentialsFile,
} from '../../src/lib/credentials';

const SAMPLE = {
  baseUrl: 'https://ark.example.com/api/v3',
  modelName: 'model-xyz',
  token: 'sk-test-token-abc-123',
};

// jsdom's Blob prototype is missing `.text()` in this vitest environment and
// the global Response adapter can't consume it either. Use FileReader (which
// jsdom does implement) for a portable read.
function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsText(blob);
  });
}

describe('credentials - save / load / clear', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('save + load round-trips the credentials struct', () => {
    saveCredentials(SAMPLE);
    const restored = loadCredentials();
    expect(restored).toEqual(SAMPLE);
  });

  it('does NOT write plaintext token to localStorage', () => {
    saveCredentials(SAMPLE);
    // Scan every localStorage value for the raw token string.
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const value = window.localStorage.getItem(key) ?? '';
      expect(value).not.toContain(SAMPLE.token);
    }
  });

  it('load returns null when nothing was stored', () => {
    expect(loadCredentials()).toBeNull();
  });

  it('load returns null when stored blob is corrupted', () => {
    window.localStorage.setItem('uml-gen-llm-credentials-v1', 'not-a-cipher');
    expect(loadCredentials()).toBeNull();
  });

  it('clear removes the stored credential', () => {
    saveCredentials(SAMPLE);
    clearCredentials();
    expect(loadCredentials()).toBeNull();
  });
});

describe('credentials - export / import file', () => {
  it('export produces a blob that import can re-read', async () => {
    const blob = exportCredentialsFile(SAMPLE);
    expect(blob.type).toBe('application/json');
    const text = await readBlob(blob);
    // Envelope structure sanity checks.
    const parsed = JSON.parse(text);
    expect(parsed.kind).toBe('uml-generator-web-credentials');
    expect(parsed.version).toBe(1);
    expect(typeof parsed.cipher).toBe('string');
    // Envelope MUST NOT leak the token in plaintext.
    expect(text).not.toContain(SAMPLE.token);

    // Round-trip through importCredentialsFile.
    const fakeFile = { text: async () => text } as unknown as File;
    const restored = await importCredentialsFile(fakeFile);
    expect(restored).toEqual(SAMPLE);
  });

  it('import rejects files with wrong kind', async () => {
    const bogus = JSON.stringify({ kind: 'something-else', cipher: 'x' });
    const fakeFile = { text: async () => bogus } as unknown as File;
    await expect(importCredentialsFile(fakeFile)).rejects.toThrow(
      /Invalid credential file/,
    );
  });

  it('import rejects files missing required fields', async () => {
    // A credential JSON missing modelName + token, correctly enveloped.
    const partialBlob = exportCredentialsFile({
      baseUrl: 'x',
      modelName: '',
      token: '',
    });
    const text = await readBlob(partialBlob);
    const fakeFile = { text: async () => text } as unknown as File;
    await expect(importCredentialsFile(fakeFile)).rejects.toThrow(
      /missing required fields/,
    );
  });
});
