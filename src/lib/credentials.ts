import { encryptString, decryptString } from './crypto';

export interface LLMCredentials {
  baseUrl: string;
  modelName: string;
  token: string;
}

const STORAGE_KEY = 'uml-gen-llm-credentials-v1';

export function saveCredentials(cred: LLMCredentials): void {
  if (typeof window === 'undefined') return;
  const json = JSON.stringify(cred);
  const cipher = encryptString(json);
  window.localStorage.setItem(STORAGE_KEY, cipher);
}

export function loadCredentials(): LLMCredentials | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const json = decryptString(raw);
    return JSON.parse(json) as LLMCredentials;
  } catch {
    return null;
  }
}

export function clearCredentials(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(STORAGE_KEY);
}

export function exportCredentialsFile(cred: LLMCredentials): Blob {
  const payload = {
    kind: 'uml-generator-web-credentials',
    version: 1,
    exported_at: new Date().toISOString(),
    cipher: encryptString(JSON.stringify(cred)),
  };
  return new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
}

export async function importCredentialsFile(file: File): Promise<LLMCredentials> {
  const text = await file.text();
  const parsed = JSON.parse(text) as { kind?: string; cipher?: string };
  if (parsed.kind !== 'uml-generator-web-credentials' || !parsed.cipher) {
    throw new Error('Invalid credential file');
  }
  const json = decryptString(parsed.cipher);
  const cred = JSON.parse(json) as LLMCredentials;
  if (!cred.baseUrl || !cred.modelName || !cred.token) {
    throw new Error('Credential file missing required fields');
  }
  return cred;
}
