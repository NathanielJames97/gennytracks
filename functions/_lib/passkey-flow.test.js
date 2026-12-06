// @vitest-environment node
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { sha256Hex } from './access.js';
import { onRequestPost as registerOptions } from '../api/auth/register/options.js';
import { onRequestPost as registerVerify } from '../api/auth/register/verify.js';
import { onRequestPost as loginOptions } from '../api/auth/login/options.js';
import { onRequestPost as loginVerify } from '../api/auth/login/verify.js';
import { onRequestPost as claimOwner } from '../api/auth/owner/claim.js';
import { onRequestGet as currentAccount } from '../api/auth/me.js';
import { onRequestGet as listAccounts } from '../api/admin/accounts.js';
import { onRequestPost as adminGrant } from '../api/admin/entitlements.js';
import { onRequestDelete as passkeyRemove } from '../api/account/passkeys/[id].js';

class D1Statement {
  constructor(database, sql) { this.database = database; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  first() { return this.database.prepare(this.sql).get(...this.values) || null; }
  all() { return { results: this.database.prepare(this.sql).all(...this.values) }; }
  run() {
    const result = this.database.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
}

class SQLiteD1 {
  constructor(database) { this.database = database; }
  prepare(sql) { return new D1Statement(this.database, sql); }
  batch(statements) {
    this.database.exec('BEGIN');
    try {
      const results = statements.map((statement) => statement.run());
      this.database.exec('COMMIT');
      return results;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }
}

function cookies(response) {
  return response.headers.getSetCookie?.() || [response.headers.get('Set-Cookie') || ''];
}

function cookieValue(response, name) {
  const line = cookies(response).find((value) => value.startsWith(name + '='));
  return line ? line.split(';')[0].slice(name.length + 1) : '';
}

function makeRequest(path, { cookie = '', method = 'POST', body } = {}) {
  return new Request('https://preview.example' + path, {
    method,
    headers: {
      Origin: 'https://preview.example',
      'CF-Connecting-IP': '198.51.100.101',
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe('first-party passkey auth and owner authorization', () => {
  let database;
  afterEach(() => { database?.close(); database = undefined; });

  it('enrols, single-use claims owner, signs in, and denies an ordinary account admin access', async () => {
    database = new DatabaseSync(':memory:');
    database.exec('PRAGMA foreign_keys=ON');
    for (const migration of ['0001_access.sql', '0002_private_scenarios.sql', '0003_passkeys.sql', '0004_session_auth_method.sql', '0005_invite_password_auth.sql']) {
      database.exec(readFileSync(new URL('../../migrations/' + migration, import.meta.url), 'utf8'));
    }
    const env = {
      DB: new SQLiteD1(database),
      AUTH_RATE_LIMIT_SECRET: 'local-test-only-rate-limit-key-32chars',
      WEBAUTHN_RP_ID: 'preview.example',
      WEBAUTHN_ORIGIN: 'https://preview.example',
      OWNER_SETUP_TOKEN: 'fixture-only-owner-setup-secret-0123456789',
    };
    let nextCredential = 'credential-owner-second';
    const verifyRegistrationResponse = async (input) => {
      expect(input.expectedOrigin).toBe('https://preview.example');
      expect(input.expectedRPID).toBe('preview.example');
      return {
        verified: true,
        registrationInfo: {
          credential: {
            id: nextCredential, publicKey: new Uint8Array([1, 2, 3, 4]), counter: 0,
            transports: ['internal'],
          },
          credentialDeviceType: 'singleDevice', credentialBackedUp: false, userVerified: true,
        },
      };
    };
    const now = Math.floor(Date.now() / 1000);
    const ownerSubject = 'owner-subject-fixture';
    const ownerSession = 'owner-session-fixture';
    const memberSubject = 'member-subject-fixture';
    const memberSession = 'member-session-fixture';
    for (const [subject, email, displayName, credentialId, sessionToken] of [
      [ownerSubject, 'owner@example.test', 'Owner Fixture', 'credential-owner', ownerSession],
      [memberSubject, 'member@example.test', 'Member Fixture', 'credential-member', memberSession],
    ]) {
      database.prepare(`
        INSERT INTO accounts (sub, email, display_name, picture_url, created_at, updated_at, account_kind)
        VALUES (?1, ?2, ?3, NULL, ?4, ?4, 'passkey')
      `).run(subject, email, displayName, now);
      database.prepare(`
        INSERT INTO passkey_credentials
          (id, subject, credential_id, public_key, counter, transports_json, device_type, backed_up, created_at, last_used_at)
        VALUES (?1, ?2, ?3, ?4, 0, '["internal"]', 'singleDevice', 0, ?5, NULL)
      `).run('row-' + credentialId, subject, credentialId, new Uint8Array([1, 2, 3, 4]), now);
      database.prepare(`
        INSERT INTO sessions (token_hash, subject, created_at, expires_at, revoked_at, auth_method)
        VALUES (?1, ?2, ?3, ?4, NULL, 'passkey')
      `).run(await sha256Hex(sessionToken), subject, now, now + 3600);
    }
    const publicRegistration = await registerOptions({
      request: makeRequest('/api/auth/register/options', { body: { displayName: 'Public Fixture' } }), env,
    });
    expect(publicRegistration.status).toBe(403);
    const ownerAccount = await currentAccount({
      request: makeRequest('/api/auth/me', { cookie: 'gt_session=' + ownerSession, method: 'GET' }), env,
    });
    expect(await ownerAccount.json()).toMatchObject({ authenticated: true, isOwner: false, ownerSetupAvailable: true });
    expect(database.prepare('SELECT COUNT(*) AS count FROM site_owner').get().count).toBe(0);
    const invalidClaim = await claimOwner({
      request: makeRequest('/api/auth/owner/claim', { cookie: 'gt_session=' + ownerSession, body: { setupToken: 'wrong-setup-secret' } }), env,
    });
    expect(invalidClaim.status).toBe(403);
    const ownerCredentialRow = database.prepare('SELECT id FROM passkey_credentials WHERE credential_id = ?1').get('credential-owner');
    const lastPasskeyRemoval = await passkeyRemove({
      request: makeRequest('/api/account/passkeys/' + ownerCredentialRow.id, { cookie: 'gt_session=' + ownerSession, method: 'DELETE' }),
      env, params: { id: ownerCredentialRow.id },
    });
    expect(lastPasskeyRemoval.status).toBe(409);
    const addPasskeyOptions = await registerOptions({
      request: makeRequest('/api/auth/register/options', { cookie: 'gt_session=' + ownerSession, body: {} }), env,
    }, { generateRegistrationOptions: async () => ({ challenge: 'fixture-add-passkey-challenge', rp: { id: 'preview.example' } }) });
    expect(addPasskeyOptions.status).toBe(200);
    const registrationState = cookieValue(addPasskeyOptions, 'gt_webauthn_state');
    const addedPasskey = await registerVerify({
      request: makeRequest('/api/auth/register/verify', {
        cookie: 'gt_session=' + ownerSession + '; gt_webauthn_state=' + registrationState,
        body: { credential: { id: 'credential-owner-second', response: {} } },
      }), env,
    }, { verifyRegistrationResponse });
    expect(addedPasskey.status).toBe(200);
    const replayedRegistration = await registerVerify({
      request: makeRequest('/api/auth/register/verify', {
        cookie: 'gt_session=' + ownerSession + '; gt_webauthn_state=' + registrationState,
        body: { credential: { id: 'credential-owner-second', response: {} } },
      }), env,
    }, { verifyRegistrationResponse });
    expect(replayedRegistration.status).toBe(409);

    const ownerClaim = await claimOwner({
      request: makeRequest('/api/auth/owner/claim', { cookie: 'gt_session=' + ownerSession, body: { setupToken: env.OWNER_SETUP_TOKEN } }),
      env,
    });
    expect(ownerClaim.status).toBe(201);
    const recoveryCode = (await ownerClaim.json()).recoveryCode;
    expect(database.prepare('SELECT subject FROM site_owner WHERE singleton_id = 1').get().subject).toBe(ownerSubject);
    expect(recoveryCode).toMatch(/^GT-/);
    const storedRecovery = database.prepare('SELECT code_hash FROM owner_recovery_codes WHERE singleton_id = 1').get();
    expect(storedRecovery.code_hash).toBe(await sha256Hex(recoveryCode));
    expect(storedRecovery.code_hash).not.toBe(recoveryCode);
    const repeatedClaim = await claimOwner({
      request: makeRequest('/api/auth/owner/claim', { cookie: 'gt_session=' + ownerSession, body: { setupToken: env.OWNER_SETUP_TOKEN } }),
      env,
    });
    expect(repeatedClaim.status).toBe(409);

    const memberCredential = 'credential-member';
    const crossAccountPasskeyRemoval = await passkeyRemove({
      request: makeRequest('/api/account/passkeys/' + ownerCredentialRow.id, { cookie: 'gt_session=' + memberSession, method: 'DELETE' }),
      env, params: { id: ownerCredentialRow.id },
    });
    expect(crossAccountPasskeyRemoval.status).toBe(404);

    const memberAdmin = await listAccounts({
      request: makeRequest('/api/admin/accounts', { cookie: 'gt_session=' + memberSession, method: 'GET', body: undefined }), env,
    });
    expect(memberAdmin.status).toBe(403);

    nextCredential = 'unused';
    const loginStart = await loginOptions({ request: makeRequest('/api/auth/login/options'), env }, {
      generateAuthenticationOptions: async () => ({ challenge: 'fixture-login-challenge', rpId: 'preview.example' }),
    });
    const loginState = cookieValue(loginStart, 'gt_webauthn_state');
    const loginResponse = await loginVerify({
      request: makeRequest('/api/auth/login/verify', {
        cookie: 'gt_webauthn_state=' + loginState,
        body: { credential: { id: 'credential-owner', response: {} } },
      }), env,
    }, {
      verifyAuthenticationResponse: async (input) => {
        expect(input.expectedChallenge).toBe('fixture-login-challenge');
        expect(input.expectedOrigin).toBe('https://preview.example');
        expect(input.expectedRPID).toBe('preview.example');
        expect(input.credential.id).toBe('credential-owner');
        return { verified: true, authenticationInfo: {
          credentialID: 'credential-owner', userVerified: true, newCounter: 1,
          credentialDeviceType: 'singleDevice', credentialBackedUp: false,
        } };
      },
    });
    expect(loginResponse.status).toBe(200);
    const newOwnerSession = cookieValue(loginResponse, 'gt_session');
    const ownerAdmin = await listAccounts({
      request: makeRequest('/api/admin/accounts', { cookie: 'gt_session=' + newOwnerSession, method: 'GET', body: undefined }), env,
    });
    expect(ownerAdmin.status).toBe(200);
    expect((await ownerAdmin.json()).accounts).toHaveLength(2);

    const grant = await adminGrant({
      request: makeRequest('/api/admin/entitlements', {
        cookie: 'gt_session=' + newOwnerSession,
        body: { action: 'grant', subject: database.prepare("SELECT sub FROM accounts WHERE display_name = 'Member Fixture'").get().sub,
          expiresAt: new Date(Date.now() + 86400000).toISOString(), reason: 'test grant' },
      }), env,
    });
    expect(grant.status).toBe(200);
    expect(database.prepare('SELECT COUNT(*) AS count FROM entitlements WHERE status = ?1').get('active').count).toBe(1);

    const recoveryStart = await (await import('../api/auth/owner/recover/options.js')).onRequestPost({
      request: makeRequest('/api/auth/owner/recover/options', { body: { recoveryCode } }), env,
    }, { generateRegistrationOptions: async () => ({ challenge: 'fixture-owner-recovery-challenge' }) });
    expect(recoveryStart.status).toBe(200);
    const recoveryState = cookieValue(recoveryStart, 'gt_webauthn_state');
    nextCredential = 'credential-owner-recovered';
    const recoveryFinish = await (await import('../api/auth/owner/recover/verify.js')).onRequestPost({
      request: makeRequest('/api/auth/owner/recover/verify', {
        cookie: 'gt_webauthn_state=' + recoveryState,
        body: { credential: { id: nextCredential, response: {} } },
      }), env,
    }, { verifyRegistrationResponse: async (input) => {
      expect(input.expectedChallenge).toBe('fixture-owner-recovery-challenge');
      expect(input.expectedOrigin).toBe('https://preview.example');
      return { verified: true, registrationInfo: {
        credential: { id: nextCredential, publicKey: new Uint8Array([9, 8, 7]), counter: 0, transports: ['internal'] },
        credentialDeviceType: 'singleDevice', credentialBackedUp: false, userVerified: true,
      } };
    } });
    expect(recoveryFinish.status).toBe(200);
    const recoveryResult = await recoveryFinish.json();
    expect(recoveryResult.recoveryCode).not.toBe(recoveryCode);
    expect(database.prepare('SELECT COUNT(*) AS count FROM passkey_credentials WHERE subject = ?1').get(ownerSubject).count).toBe(1);
    expect(database.prepare('SELECT revoked_at FROM sessions WHERE token_hash = ?1').get(await sha256Hex(ownerSession)).revoked_at).toBeTruthy();
    expect(database.prepare('SELECT revoked_at FROM sessions WHERE token_hash = ?1').get(await sha256Hex(newOwnerSession)).revoked_at).toBeTruthy();
    expect(database.prepare('SELECT revoked_at FROM sessions WHERE token_hash = ?1').get(await sha256Hex(memberSession)).revoked_at).toBeNull();
    const oldCode = await (await import('../api/auth/owner/recover/options.js')).onRequestPost({
      request: makeRequest('/api/auth/owner/recover/options', { body: { recoveryCode } }), env,
    });
    expect(oldCode.status).toBe(401);
    const recoveredOwnerAdmin = await listAccounts({
      request: makeRequest('/api/admin/accounts', {
        cookie: 'gt_session=' + cookieValue(recoveryFinish, 'gt_session'), method: 'GET',
      }), env,
    });
    expect(recoveredOwnerAdmin.status).toBe(200);
  });

  it('rejects RP/origin mismatches and cross-origin account mutations', async () => {
    database = new DatabaseSync(':memory:');
    database.exec(readFileSync(new URL('../../migrations/0001_access.sql', import.meta.url), 'utf8'));
    database.exec(readFileSync(new URL('../../migrations/0002_private_scenarios.sql', import.meta.url), 'utf8'));
    database.exec(readFileSync(new URL('../../migrations/0003_passkeys.sql', import.meta.url), 'utf8'));
    database.exec(readFileSync(new URL('../../migrations/0004_session_auth_method.sql', import.meta.url), 'utf8'));
    const env = { DB: new SQLiteD1(database), WEBAUTHN_RP_ID: 'other.example', WEBAUTHN_ORIGIN: 'https://preview.example' };
    const wrongRp = await registerOptions({ request: makeRequest('/api/auth/register/options', { body: { displayName: 'Fixture' } }), env });
    expect(wrongRp.status).toBe(503);
    const crossOrigin = await registerOptions({
      request: new Request('https://preview.example/api/auth/register/options', {
        method: 'POST', headers: { Origin: 'https://attacker.example', 'Content-Type': 'application/json' }, body: '{}',
      }), env: { ...env, WEBAUTHN_RP_ID: 'preview.example' },
    });
    expect(crossOrigin.status).toBe(403);
  });
});
