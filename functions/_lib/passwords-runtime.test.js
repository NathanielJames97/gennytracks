// @vitest-environment node
import { expect,it } from 'vitest';
import { createPasswordRecord,verifyPassword,PASSWORD_ITERATIONS } from './passwords.js';
it('native PBKDF2 preserves the exact WebCrypto 600k SHA-256 password record',async()=>{
  const password='fixture secure passphrase only',record=await createPasswordRecord(password);
  expect(record.iterations).toBe(PASSWORD_ITERATIONS);
  const salt=Buffer.from(record.salt,'base64url');
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
  const expected=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},key,256);
  expect(record.passwordHash).toBe(Buffer.from(expected).toString('base64url'));
  expect(await verifyPassword(password,{salt:record.salt,password_hash:record.passwordHash,iterations:record.iterations})).toBe(true);
  expect(await verifyPassword('incorrect passphrase',{salt:record.salt,password_hash:record.passwordHash,iterations:record.iterations})).toBe(false);
});
