// @vitest-environment node
import { expect,it } from 'vitest';
import { createPasswordRecord,verifyPassword } from './passwords.js';
import { scryptSync } from 'node:crypto';
it('uses a versioned OWASP-alternative scrypt verifier and rejects wrong credentials',async()=>{
  const password='fixture secure passphrase only',record=await createPasswordRecord(password);
  expect(record.passwordHash).toMatch(/^scrypt-v1\$[A-Za-z0-9_-]{43}$/);
  const expected=scryptSync(password,Buffer.from(record.salt,'base64url'),32,{N:16384,r:8,p:5,maxmem:32*1024*1024});
  expect(record.passwordHash).toBe('scrypt-v1$'+expected.toString('base64url'));
  expect(await verifyPassword(password,{salt:record.salt,password_hash:record.passwordHash,iterations:record.iterations})).toBe(true);
  expect(await verifyPassword('incorrect passphrase',{salt:record.salt,password_hash:record.passwordHash,iterations:record.iterations})).toBe(false);
});
