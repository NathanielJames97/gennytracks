import { pbkdf2 } from 'node:crypto';
export const PASSWORD_ITERATIONS = 600_000;
export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 128;
const PASSWORD_SALT_BYTES = 16;
const PASSWORD_HASH_BYTES = 32;
const DUMMY_SALT = new Uint8Array(PASSWORD_SALT_BYTES);
const DUMMY_HASH = new Uint8Array(PASSWORD_HASH_BYTES);

function encodeBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeBase64Url(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const standard = value.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(standard + '='.repeat((4 - standard.length % 4) % 4));
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

function equalBytes(left, right) {
  if (left.length !== right.length) return false;
  if (typeof crypto.subtle.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(left, right);
  }
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) mismatch |= left[index] ^ right[index];
  return mismatch === 0;
}

// Native node:crypto is supported by the configured Workers compatibility
// date. Keep the same 600,000-iteration PBKDF2-SHA256 record, avoiding runtime
// WebCrypto iteration restrictions without weakening existing hashes.
async function derive(password, salt, iterations) {
  const bytes=new TextEncoder().encode(password);
  const result=await new Promise((resolve,reject)=>pbkdf2(bytes,salt,iterations,PASSWORD_HASH_BYTES,'sha256',(error,key)=>error?reject(error):resolve(key)));
  return new Uint8Array(result);
}

export function normalizeEmail(value) {
  if (typeof value !== 'string') return '';
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '';
  return email;
}

export function validNewPassword(value) {
  return typeof value === 'string'
    && value.length >= PASSWORD_MIN_LENGTH
    && value.length <= PASSWORD_MAX_LENGTH
    && !/[\u0000-\u001f\u007f]/.test(value);
}

export async function createPasswordRecord(password) {
  if (!validNewPassword(password)) throw new Error('password_policy_failed');
  const salt = crypto.getRandomValues(new Uint8Array(PASSWORD_SALT_BYTES));
  const hash = await derive(password, salt, PASSWORD_ITERATIONS);
  return {
    salt: encodeBase64Url(salt),
    passwordHash: encodeBase64Url(hash),
    iterations: PASSWORD_ITERATIONS,
  };
}

export async function verifyPassword(password, record) {
  const salt = decodeBase64Url(record?.salt);
  const expected = decodeBase64Url(record?.password_hash);
  const iterations = Number(record?.iterations);
  if (!salt || salt.length !== PASSWORD_SALT_BYTES || !expected || expected.length !== PASSWORD_HASH_BYTES
      || !Number.isInteger(iterations) || iterations < 100_000 || iterations > 1_000_000) {
    return false;
  }
  const actual = await derive(password, salt, iterations);
  return equalBytes(actual, expected);
}

export async function burnPasswordVerification(password) {
  const actual = await derive(String(password || '').slice(0, PASSWORD_MAX_LENGTH), DUMMY_SALT, PASSWORD_ITERATIONS);
  return equalBytes(actual, DUMMY_HASH);
}
