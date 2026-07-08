import { describe, it, expect } from 'vitest';
import { encryptString, decryptString } from '../../src/lib/crypto';

describe('crypto - encryptString / decryptString', () => {
  it('round-trips ASCII plaintext with the default passphrase', () => {
    const plain = 'hello-world-1234';
    const cipher = encryptString(plain);
    expect(cipher.startsWith('UMLGEN1::')).toBe(true);
    expect(cipher).not.toContain(plain);
    expect(decryptString(cipher)).toBe(plain);
  });

  it('round-trips UTF-8 (Chinese + emoji) safely', () => {
    const plain = '你好，世界 🌏 — plantuml-skill v1.7.0';
    const cipher = encryptString(plain);
    expect(decryptString(cipher)).toBe(plain);
  });

  it('round-trips a JSON credential payload', () => {
    const payload = JSON.stringify({
      baseUrl: 'https://ark.example.com/api/v3',
      modelName: 'model-xyz',
      token: 'sk-test-token-abc',
    });
    const cipher = encryptString(payload);
    expect(cipher).not.toContain('sk-test-token-abc');
    expect(JSON.parse(decryptString(cipher))).toMatchObject({
      baseUrl: expect.any(String),
      modelName: expect.any(String),
      token: expect.any(String),
    });
  });

  it('produces different cipher with a different passphrase', () => {
    const plain = 'same-plaintext';
    const a = encryptString(plain, 'passphrase-A');
    const b = encryptString(plain, 'passphrase-B');
    expect(a).not.toEqual(b);
    expect(decryptString(a, 'passphrase-A')).toBe(plain);
    expect(decryptString(b, 'passphrase-B')).toBe(plain);
  });

  it('rejects ciphertext without the UMLGEN1 magic prefix', () => {
    expect(() => decryptString('not-a-valid-cipher')).toThrow(
      /Invalid ciphertext format/,
    );
  });

  it('handles empty string', () => {
    const cipher = encryptString('');
    expect(decryptString(cipher)).toBe('');
  });
});
