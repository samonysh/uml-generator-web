const PASSPHRASE = 'uml-generator-web::v1::local-cred-key';

function xorBytes(data: Uint8Array, key: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    out[i] = data[i] ^ key[i % key.length];
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function deriveKey(passphrase: string): Uint8Array {
  const enc = new TextEncoder();
  const raw = enc.encode(passphrase);
  const out = new Uint8Array(32);
  let acc = 0x9e3779b9;
  for (let i = 0; i < 32; i++) {
    acc = (acc ^ raw[i % raw.length] * 0x01000193) >>> 0;
    out[i] = acc & 0xff;
  }
  return out;
}

export function encryptString(plaintext: string, passphrase: string = PASSPHRASE): string {
  const key = deriveKey(passphrase);
  const enc = new TextEncoder();
  const data = enc.encode(plaintext);
  const cipher = xorBytes(data, key);
  return 'UMLGEN1::' + toBase64(cipher);
}

export function decryptString(ciphertext: string, passphrase: string = PASSPHRASE): string {
  if (!ciphertext.startsWith('UMLGEN1::')) {
    throw new Error('Invalid ciphertext format');
  }
  const key = deriveKey(passphrase);
  const bytes = fromBase64(ciphertext.slice('UMLGEN1::'.length));
  const plain = xorBytes(bytes, key);
  const dec = new TextDecoder();
  return dec.decode(plain);
}
