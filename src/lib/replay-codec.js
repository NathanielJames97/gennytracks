import { unzlibSync, zlibSync } from 'fflate';

// Links carry the complete model and source snapshots, including Unicode
// names. No short-link service ever receives the researcher's inputs.
const PREFIX = 'z1.';
const MAX_BYTES = 64 * 1024;

export function encodeReplay(value) {
  const json = JSON.stringify(value);
  if (json.length < 800) return json;
  const bytes = new TextEncoder().encode(json);
  if (bytes.length > MAX_BYTES) return json;
  const data = zlibSync(bytes, { level: 6 });
  if (data.length >= MAX_BYTES) return json;
  const base64 = btoa(String.fromCharCode(...data));
  return PREFIX + base64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decompress(value) {
  // A shared URL is untrusted. Bound both the input and the output buffer.
  if (value.length > MAX_BYTES * 1.4) throw new Error('Replay too large');
  const base64 = value.slice(PREFIX.length).replaceAll('-', '+').replaceAll('_', '/');
  const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
  const out = unzlibSync(bytes, { out: new Uint8Array(MAX_BYTES + 1) });
  if (out.length > MAX_BYTES) throw new Error('Replay too large');
  // fflate skips the zlib Adler-32 trailer. Reject truncated or corrupted
  // links rather than opening a different, superficially valid model.
  let a = 1;
  let b = 0;
  for (const byte of out) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  if (new DataView(bytes.buffer).getUint32(bytes.length - 4) !== b * 65536 + a) {
    throw new Error('Incomplete replay');
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(out);
}

export function decodeReplay(value) {
  try {
    const json = value.startsWith(PREFIX) ? decompress(value) : value;
    const decoded = JSON.parse(json);
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) return decoded;
  } catch {
    // Leave callers to present their existing invalid input state.
  }
  return null;
}
