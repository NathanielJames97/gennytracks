// @vitest-environment node
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { sha256Hex } from './access.js';
import { onRequestGet as currentAccount } from '../api/auth/me.js';
import { onRequestPost as createMemberInvite } from '../api/admin/invites.js';
import { onRequestGet as listAccounts } from '../api/admin/accounts.js';
import { onRequestPost as acceptInvite } from '../api/auth/invites/accept.js';
import { onRequestPost as logout } from '../api/auth/logout.js';
import { onRequestPost as passwordLogin } from '../api/auth/password/login.js';
import { onRequestPost as ownerInvite } from '../api/auth/owner/invite.js';
import { onRequestPost as registerOptions } from '../api/auth/register/options.js';
import { onRequestPost as recoveryOptions } from '../api/auth/owner/recover/options.js';

class D1Statement {
  constructor(database, sql) { this.database = database; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  first() { return this.database.prepare(this.sql).get(...this.values) || null; }
  all() { return { results: this.database.prepare(this.sql).all(...this.values) }; }
  run() { return { meta: { changes: Number(this.database.prepare(this.sql).run(...this.values).changes) } }; }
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

function cookieValue(response) {
  const lines = response.headers.getSetCookie?.() || [response.headers.get('Set-Cookie') || ''];
  const line = lines.find((value) => value.startsWith('gt_session='));
  return line ? line.split(';')[0].slice('gt_session='.length) : '';
}

function request(path, { cookie = '', body, method = 'POST', ip = '198.51.100.77', contentType = 'application/json' } = {}) {
  return new Request('https://preview.example' + path, {
    method,
    headers: {
      Origin: 'https://preview.example',
      'CF-Connecting-IP': ip,
      ...(cookie ? { Cookie: 'gt_session=' + cookie } : {}),
      ...(contentType ? { 'Content-Type': contentType } : {}),
    },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

describe('closed-pilot password invitations and authorization', () => {
  let database;
  afterEach(() => { database?.close(); database = undefined; });

  it('creates one owner from a one-time email-bound invite, then supports password login/admin and denies a member', async () => {
    database = new DatabaseSync(':memory:');
    database.exec('PRAGMA foreign_keys=ON');
    for (const migration of [
      '0001_access.sql', '0002_private_scenarios.sql', '0003_passkeys.sql',
      '0004_session_auth_method.sql', '0005_invite_password_auth.sql',
    ]) database.exec(readFileSync(new URL('../../migrations/' + migration, import.meta.url), 'utf8'));

    const env = {
      DB: new SQLiteD1(database),
      AUTH_RATE_LIMIT_SECRET: 'local-test-only-rate-limit-key-32chars',
      OWNER_SETUP_TOKEN: 'local-test-only-owner-setup-token-32chars',
      WEBAUTHN_RP_ID: 'preview.example',
      WEBAUTHN_ORIGIN: 'https://preview.example',
    };
    const ownerPassword = 'a-long-disposable-owner-passphrase';
    database.prepare(`
      INSERT INTO accounts (sub, email, display_name, picture_url, created_at, updated_at, account_kind)
      VALUES ('existing-subject', 'existing@example.test', 'Existing Fixture', NULL, 1, 1, 'legacy')
    `).run();
    const existingAccountInvite = await ownerInvite({ request: request('/api/auth/owner/invite', {
      body: { email: 'existing@example.test', setupToken: env.OWNER_SETUP_TOKEN },
    }), env });
    expect(existingAccountInvite.status).toBe(409);
    const setup = await ownerInvite({ request: request('/api/auth/owner/invite', {
      body: { email: 'Owner.Fixture@example.test', setupToken: env.OWNER_SETUP_TOKEN },
    }), env });
    expect(setup.status).toBe(201);
    const setupBody = await setup.json();
    expect(setupBody.email).toBe('owner.fixture@example.test');
    expect(database.prepare('SELECT token_hash FROM owner_invite_setup WHERE singleton_id=1').get().token_hash)
      .toBe(await sha256Hex(setupBody.inviteCode));

    const ownerSignup = await acceptInvite({ request: request('/api/auth/invites/accept', {
      body: { inviteCode: setupBody.inviteCode, email: 'OWNER.FIXTURE@example.test', displayName: 'Owner Fixture', password: ownerPassword },
    }), env });
    expect(ownerSignup.status).toBe(201);
    const ownerSession = cookieValue(ownerSignup);
    expect(ownerSession).toBeTruthy();
    expect(database.prepare('SELECT auth_method FROM sessions WHERE token_hash = ?1').get(await sha256Hex(ownerSession)).auth_method)
      .toBe('password');
    const passwordRow = database.prepare('SELECT password_hash, salt, iterations FROM account_passwords').get();
    expect(passwordRow.password_hash).not.toBe(ownerPassword);
    expect(passwordRow.salt).not.toBe(ownerPassword);
    expect(passwordRow.iterations).toBe(600000);
    expect(database.prepare('SELECT subject FROM site_owner WHERE singleton_id=1').get()).toBeTruthy();

    const ownerMe = await currentAccount({ request: request('/api/auth/me', { method: 'GET', cookie: ownerSession, body: undefined }), env });
    expect(await ownerMe.json()).toMatchObject({ authenticated: true, isOwner: true, accountKind: 'password' });
    const ownerList = await listAccounts({ request: request('/api/admin/accounts', { method: 'GET', cookie: ownerSession, body: undefined }), env });
    expect(ownerList.status).toBe(200);

    const signedOut = await logout({ request: request('/api/auth/logout', { cookie: ownerSession }), env });
    expect(signedOut.status).toBe(200);
    const afterSignOut = await currentAccount({ request: request('/api/auth/me', { method: 'GET', cookie: ownerSession, body: undefined }), env });
    expect(await afterSignOut.json()).toMatchObject({ authenticated: false });

    const ownerLogin = await passwordLogin({ request: request('/api/auth/password/login', {
      body: { email: 'owner.fixture@example.test', password: ownerPassword },
    }), env });
    expect(ownerLogin.status).toBe(200);
    const ownerLoginSession = cookieValue(ownerLogin);
    expect(ownerLoginSession).toBeTruthy();
    expect((await listAccounts({ request: request('/api/admin/accounts', { method: 'GET', cookie: ownerLoginSession, body: undefined }), env })).status)
      .toBe(200);
    const wrongPassword = await passwordLogin({ request: request('/api/auth/password/login', {
      body: { email: 'owner.fixture@example.test', password: 'not the fixture passphrase' },
    }), env });
    const unknownEmail = await passwordLogin({ request: request('/api/auth/password/login', {
      body: { email: 'nobody@example.test', password: 'not the fixture passphrase' },
    }), env });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(await wrongPassword.json()).toEqual(await unknownEmail.json());
    const oversizedPassword = await passwordLogin({ request: request('/api/auth/password/login', {
      body: { email: 'owner.fixture@example.test', password: 'x'.repeat(129) },
    }), env });
    expect(oversizedPassword.status).toBe(401);
    expect(await oversizedPassword.json()).toEqual(await unknownEmail.json());

    const memberInvite = await createMemberInvite({ request: request('/api/admin/invites', {
      cookie: ownerLoginSession, body: { email: 'member.fixture@example.test' },
    }), env });
    expect(memberInvite.status).toBe(201);
    const memberInviteBody = await memberInvite.json();
    expect(database.prepare('SELECT token_hash FROM account_invites WHERE role = ?1').get('member').token_hash)
      .toBe(await sha256Hex(memberInviteBody.inviteCode));
    const memberSignup = await acceptInvite({ request: request('/api/auth/invites/accept', {
      body: { inviteCode: memberInviteBody.inviteCode, email: 'member.fixture@example.test', displayName: 'Member Fixture', password: 'a-long-disposable-member-passphrase' },
    }), env });
    expect(memberSignup.status).toBe(201);
    const memberSession = cookieValue(memberSignup);
    expect((await currentAccount({ request: request('/api/auth/me', { method: 'GET', cookie: memberSession, body: undefined }), env })).status)
      .toBe(200);
    expect((await listAccounts({ request: request('/api/admin/accounts', { method: 'GET', cookie: memberSession, body: undefined }), env })).status)
      .toBe(403);

    const reusedOwnerInvite = await acceptInvite({ request: request('/api/auth/invites/accept', {
      body: { inviteCode: setupBody.inviteCode, email: 'owner.fixture@example.test', displayName: 'Again', password: ownerPassword },
    }), env });
    const reusedMemberInvite = await acceptInvite({ request: request('/api/auth/invites/accept', {
      body: { inviteCode: memberInviteBody.inviteCode, email: 'member.fixture@example.test', displayName: 'Again', password: 'a-long-disposable-member-passphrase' },
    }), env });
    expect(reusedOwnerInvite.status).toBe(400);
    expect(reusedMemberInvite.status).toBe(400);
    const secondOwnerSetup = await ownerInvite({ request: request('/api/auth/owner/invite', {
      body: { email: 'another@example.test', setupToken: env.OWNER_SETUP_TOKEN },
    }), env });
    expect(secondOwnerSetup.status).toBe(409);

    const publicPasskeyRegistration = await registerOptions({
      request: request('/api/auth/register/options', { body: {} }), env,
    });
    expect(publicPasskeyRegistration.status).toBe(403);
  }, 45000);

  it('rate-limits password attempts and passkey-owner recovery by IP', async () => {
    database = new DatabaseSync(':memory:');
    database.exec('PRAGMA foreign_keys=ON');
    for (const migration of [
      '0001_access.sql', '0002_private_scenarios.sql', '0003_passkeys.sql',
      '0004_session_auth_method.sql', '0005_invite_password_auth.sql',
    ]) database.exec(readFileSync(new URL('../../migrations/' + migration, import.meta.url), 'utf8'));
    const env = {
      DB: new SQLiteD1(database), AUTH_RATE_LIMIT_SECRET: 'local-test-only-rate-limit-key-32chars',
      WEBAUTHN_RP_ID: 'preview.example', WEBAUTHN_ORIGIN: 'https://preview.example',
    };

    let response;
    for (let attempt = 1; attempt <= 30; attempt += 1) {
      response = await passwordLogin({ request: request('/api/auth/password/login', {
        body: undefined, contentType: '', ip: '203.0.113.45',
      }), env });
      expect(response.status).toBe(415);
    }
    response = await passwordLogin({ request: request('/api/auth/password/login', {
      body: undefined, contentType: '', ip: '203.0.113.45',
    }), env });
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBeTruthy();

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      response = await recoveryOptions({ request: request('/api/auth/owner/recover/options', {
        body: { recoveryCode: 'too-short' }, ip: '203.0.113.46',
      }), env });
      expect(response.status).toBe(401);
    }
    response = await recoveryOptions({ request: request('/api/auth/owner/recover/options', {
      body: { recoveryCode: 'too-short' }, ip: '203.0.113.46',
    }), env });
    expect(response.status).toBe(429);
  });
});
