// @vitest-environment node
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { sha256Base64Url, sha256Hex } from './access.js';
import { verifyGoogleIdToken } from './identity.js';
import { onRequestGet as getPrivateScenarios, onRequestPost as savePrivateScenario } from '../api/private/scenarios.js';
import { onRequestDelete as deletePrivateScenario } from '../api/private/scenarios/[id].js';
import { onRequestPost as changeEntitlement } from '../api/admin/entitlements.js';
import { onRequestGet as beginGoogleLogin } from '../api/auth/google.js';
import { onRequestGet as finishGoogleLogin } from '../api/auth/callback.js';
import { onRequestGet as getCurrentAccount } from '../api/auth/me.js';
import { onRequestPost as logout } from '../api/auth/logout.js';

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

function makeRequest(path, token, method = 'GET', body) {
  const headers = { Origin: 'https://preview.example' };
  if (token) headers.Cookie = 'gt_session=' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return new Request('https://preview.example' + path, {
    method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe('D1 schema and persisted access routes', () => {
  let database;
  afterEach(() => { database?.close(); database = undefined; });

  it('completes Google state/PKCE login, creates a hashed session, and rejects callback replay', async () => {
    database = new DatabaseSync(':memory:');
    database.exec('PRAGMA foreign_keys=ON');
    database.exec(readFileSync(new URL('../../migrations/0001_access.sql', import.meta.url), 'utf8'));
    database.exec(readFileSync(new URL('../../migrations/0002_private_scenarios.sql', import.meta.url), 'utf8'));
    database.exec(readFileSync(new URL('../../migrations/0003_passkeys.sql', import.meta.url), 'utf8'));
    database.exec(readFileSync(new URL('../../migrations/0004_session_auth_method.sql', import.meta.url), 'utf8'));
    const db = new SQLiteD1(database);
    const env = { DB: db, GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'test-client-secret' };

    const start = await beginGoogleLogin({
      request: makeRequest('/api/auth/google?returnTo=/?view=admin', null),
      env,
    });
    expect(start.status).toBe(302);
    const authorization = new URL(start.headers.get('Location'));
    const state = authorization.searchParams.get('state');
    const stateCookie = start.headers.get('Set-Cookie').split(';')[0].split('=')[1];
    expect(state).toBeTruthy();
    expect(stateCookie).toBe(state);
    expect(authorization.searchParams.get('code_challenge_method')).toBe('S256');
    const attempt = database.prepare('SELECT nonce, code_verifier, return_to FROM oauth_attempts WHERE state_hash = ?1')
      .get(await sha256Hex(state));
    expect(attempt.return_to).toBe('/?view=admin');
    expect(authorization.searchParams.get('code_challenge')).toBe(await sha256Base64Url(attempt.code_verifier));

    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'google-test-key', alg: 'RS256', use: 'sig' };
    const jwks = createLocalJWKSet({ keys: [jwk] });
    const idToken = await new SignJWT({
      nonce: attempt.nonce,
      email: 'nate@example.test',
      email_verified: true,
      name: 'Nate',
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'google-test-key' })
      .setIssuer('https://accounts.google.com')
      .setAudience(env.GOOGLE_CLIENT_ID)
      .setSubject('verified-google-subject')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);

    let exchangedCode = null;
    const finish = await finishGoogleLogin({
      request: new Request('https://preview.example/api/auth/callback?code=google-code&state=' + encodeURIComponent(state), {
        headers: { Cookie: 'gt_oauth_state=' + state },
      }),
      env,
    }, {
      fetch: async (url, options) => {
        expect(url).toBe('https://oauth2.googleapis.com/token');
        const form = new URLSearchParams(options.body);
        exchangedCode = form.get('code');
        expect(form.get('code_verifier')).toBe(attempt.code_verifier);
        return new Response(JSON.stringify({ id_token: idToken }), {
          status: 200, headers: { 'Content-Type': 'application/json' },
        });
      },
      verifyGoogleIdToken: (token, clientId, nonce) => verifyGoogleIdToken(token, clientId, nonce, jwks),
    });
    expect(exchangedCode).toBe('google-code');
    expect(finish.status).toBe(302);
    expect(finish.headers.get('Location')).toBe('https://preview.example/?view=admin');
    const cookies = finish.headers.getSetCookie?.() || [finish.headers.get('Set-Cookie') || ''];
    const sessionCookie = cookies.find((value) => value.startsWith('gt_session='));
    const sessionToken = sessionCookie.split(';')[0].split('=')[1];
    const session = database.prepare('SELECT subject, token_hash FROM sessions').get();
    expect(session.subject).toBe('verified-google-subject');
    expect(session.token_hash).toBe(await sha256Hex(sessionToken));
    expect(session.token_hash).not.toBe(sessionToken);

    const accountResponse = await getCurrentAccount({
      request: makeRequest('/api/auth/me', sessionToken),
      env,
    });
    expect(await accountResponse.json()).toMatchObject({
      authenticated: true,
      isOwner: false,
      account: { subject: 'verified-google-subject', email: 'nate@example.test' },
    });

    const replay = await finishGoogleLogin({
      request: new Request('https://preview.example/api/auth/callback?code=google-code&state=' + encodeURIComponent(state), {
        headers: { Cookie: 'gt_oauth_state=' + state },
      }),
      env,
      verifyGoogleIdToken: () => { throw new Error('callback replay must not re-verify'); },
    });
    expect(replay.headers.get('Location')).toBe('https://preview.example/?view=access&signin=failed');
    expect(database.prepare('SELECT COUNT(*) AS count FROM sessions').get().count).toBe(1);

    const signedOut = await logout({
      request: new Request('https://preview.example/api/auth/logout', {
        method: 'POST',
        headers: {
          Cookie: 'gt_session=' + sessionToken,
          Origin: 'https://preview.example',
          'Content-Type': 'application/json',
          'Content-Length': '2',
        },
        body: '{}',
      }),
      env,
    });
    expect(signedOut.status).toBe(200);
    expect(database.prepare('SELECT revoked_at FROM sessions').get().revoked_at).toBeTruthy();
  });

  it('applies both migrations and persists only each entitled user’s private saves', async () => {
    database = new DatabaseSync(':memory:');
    database.exec('PRAGMA foreign_keys=ON');
    database.exec(readFileSync(new URL('../../migrations/0001_access.sql', import.meta.url), 'utf8'));
    database.exec(readFileSync(new URL('../../migrations/0002_private_scenarios.sql', import.meta.url), 'utf8'));
    database.exec(readFileSync(new URL('../../migrations/0003_passkeys.sql', import.meta.url), 'utf8'));
    database.exec(readFileSync(new URL('../../migrations/0004_session_auth_method.sql', import.meta.url), 'utf8'));

    const db = new SQLiteD1(database);
    const now = Math.floor(Date.now() / 1000);
    const identities = [
      { sub: 'owner-sub', token: 'owner-session', email: 'owner@example.test' },
      { sub: 'member-sub', token: 'member-session', email: 'member@example.test' },
    ];
    for (const identity of identities) {
      database.prepare('INSERT INTO accounts (sub, email, display_name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)')
        .run(identity.sub, identity.email, identity.sub, now);
      database.prepare('INSERT INTO sessions (token_hash, subject, created_at, expires_at, auth_method) VALUES (?1, ?2, ?3, ?4, \'passkey\')')
        .run(await sha256Hex(identity.token), identity.sub, now, now + 3600);
      database.prepare(`
        INSERT INTO entitlements (subject, scope, source, status, granted_by, granted_at, expires_at)
        VALUES (?1, 'pilot_lab', 'manual', 'active', 'owner-sub', ?2, ?3)
      `).run(identity.sub, now, now + 3600);
    }
    database.prepare('INSERT INTO site_owner (singleton_id, subject, established_at) VALUES (1, ?1, ?2)')
      .run('owner-sub', now);
    const env = { DB: db };

    const saved = await savePrivateScenario({
      request: makeRequest('/api/private/scenarios', 'member-session', 'POST', {
        name: 'Hull newsroom case',
        state: {
          election: '2024',
          view: 'scenario',
          scenario: { method: 'uniform-party-delta-v1', geography: 'GB', requestedShares: { Labour: 0.4 } },
        },
      }),
      env,
    });
    expect(saved.status).toBe(201);
    const { id } = await saved.json();

    const memberRows = await getPrivateScenarios({
      request: makeRequest('/api/private/scenarios', 'member-session'),
      env,
    });
    expect((await memberRows.json()).scenarios).toHaveLength(1);

    const ownerRows = await getPrivateScenarios({
      request: makeRequest('/api/private/scenarios', 'owner-session'),
      env,
    });
    expect((await ownerRows.json()).scenarios).toEqual([]);

    const crossAccountDelete = await deletePrivateScenario({
      request: makeRequest('/api/private/scenarios/' + id, 'owner-session', 'DELETE'),
      env,
      params: { id },
    });
    expect(crossAccountDelete.status).toBe(404);
    expect(database.prepare('SELECT COUNT(*) AS count FROM private_scenarios WHERE subject = ?1').get('member-sub').count).toBe(1);

    const revoked = await changeEntitlement({
      request: makeRequest('/api/admin/entitlements', 'owner-session', 'POST', {
        action: 'revoke', subject: 'member-sub', reason: 'pilot ended',
      }),
      env,
    });
    expect(revoked.status).toBe(200);
    expect(database.prepare('SELECT status FROM entitlements WHERE subject = ?1').get('member-sub').status).toBe('revoked');
    expect(database.prepare('SELECT action FROM audit_log ORDER BY id DESC LIMIT 1').get().action).toBe('manual_revoke');

    const afterRevoke = await getPrivateScenarios({
      request: makeRequest('/api/private/scenarios', 'member-session'),
      env,
    });
    expect(afterRevoke.status).toBe(403);
  });
});
