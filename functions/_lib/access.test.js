// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  getSession, readJson, requireOwner, safeAccessReturnTo, sha256Hex,
} from './access.js';
import { verifyGoogleIdToken } from './identity.js';
import { onRequestGet as listAccounts } from '../api/admin/accounts.js';
import { onRequestPost as updateEntitlement } from '../api/admin/entitlements.js';
import { onRequestGet as getPilotWorkspace } from '../api/pilot/workspace.js';
import { onRequestGet as listPrivateScenarios, onRequestPost as savePrivateScenario } from '../api/private/scenarios.js';
import { onRequestDelete as deletePrivateScenario } from '../api/private/scenarios/[id].js';

class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.args = []; }
  bind(...args) { this.args = args; return this; }
  first() { return Promise.resolve(this.db.first(this.sql, this.args)); }
  all() { return Promise.resolve({ results: this.db.all(this.sql, this.args) }); }
  run() { return Promise.resolve(this.db.run(this.sql, this.args)); }
}

class MemoryD1 {
  constructor() {
    this.accounts = new Map();
    this.sessions = new Map();
    this.grants = [];
    this.privateScenarios = new Map();
    this.audit = [];
    this.adminReads = 0;
    this.nextId = 1;
    this.owner = null;
  }
  prepare(sql) { return new Statement(this, sql); }
  first(sql, args) {
    if (sql.includes('FROM site_owner')) return this.owner ? { subject: this.owner } : null;
    if (sql.includes('FROM sessions s JOIN accounts')) {
      const [hash, now] = args;
      const session = this.sessions.get(hash);
      if (!session || session.revoked_at || session.expires_at <= now) return null;
      const account = this.accounts.get(session.subject);
      return account ? {
        subject: session.subject, expires_at: session.expires_at, auth_method: session.auth_method || 'passkey',
        email: account.email, display_name: account.display_name,
      } : null;
    }
    if (sql.includes('SELECT sub FROM accounts WHERE sub')) {
      return this.accounts.has(args[0]) ? { sub: args[0] } : null;
    }
    if (sql.includes('SELECT COUNT(*) AS count FROM private_scenarios')) {
      return { count: [...this.privateScenarios.values()].filter((row) => row.subject === args[0]).length };
    }
    if (sql.includes('FROM entitlements') && sql.includes('SELECT id')) {
      const [subject, now] = args;
      const grant = this.grants.find((row) => row.subject === subject && row.status === 'active' && row.expires_at > now);
      return grant ? { id: grant.id } : null;
    }
    throw new Error('Unexpected first query: ' + sql);
  }
  all(sql, args) {
    if (sql.includes('FROM accounts a')) {
      this.adminReads += 1;
      const [now, query] = args;
      return [...this.accounts.values()]
        .filter((account) => !query || account.email.toLowerCase().includes(query.toLowerCase())
          || account.display_name.toLowerCase().includes(query.toLowerCase()))
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, 100)
        .map((account) => {
          const grant = this.grants
            .filter((row) => row.subject === account.sub && row.status === 'active' && row.expires_at > now)
            .sort((a, b) => b.expires_at - a.expires_at)[0];
          return {
            subject: account.sub, email: account.email, name: account.display_name,
            accountKind: account.account_kind || 'legacy', passkeyCount: 0,
            createdAt: account.created_at, accessStatus: grant ? 'active' : 'none',
            accessSource: grant?.source || null, expiresAt: grant?.expires_at || null,
          };
        });
    }
    if (sql.includes('FROM private_scenarios')) {
      return [...this.privateScenarios.values()].filter((row) => row.subject === args[0])
        .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 50);
    }
    if (sql.includes('FROM audit_log')) return this.audit.slice(-30).reverse();
    throw new Error('Unexpected all query: ' + sql);
  }
  run(sql, args) {
    if (sql.includes('INSERT INTO private_scenarios')) {
      const [id, subject, name, state_json, releasePin, createdAt] = args;
      this.privateScenarios.set(id, { id, subject, name, state_json, releasePin, createdAt, updatedAt: createdAt });
      return { meta: { changes: 1 } };
    }
    if (sql.includes('DELETE FROM private_scenarios')) {
      const [id, subject] = args;
      const row = this.privateScenarios.get(id);
      if (row?.subject === subject) {
        this.privateScenarios.delete(id);
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    }
    throw new Error('Unexpected run query: ' + sql);
  }  async batch(statements) {
    const results = [];
    let changes = 0;
    for (const statement of statements) {
      const sql = statement.sql;
      const args = statement.args;
      if (sql.includes('INSERT INTO entitlements')) {
        const [subject, grantedBy, grantedAt, expiresAt, reason] = args;
        this.grants.push({
          id: this.nextId++, subject, scope: 'pilot_lab', source: 'manual',
          status: 'active', granted_by: grantedBy, granted_at: grantedAt,
          expires_at: expiresAt, reason, revoked_by: null, revoked_at: null,
        });
        changes = 1;
        results.push({ meta: { changes } });
      } else if (sql.includes('UPDATE entitlements')) {
        const [actor, now, subject] = args;
        changes = 0;
        for (const grant of this.grants) {
          if (grant.subject === subject && grant.scope === 'pilot_lab'
              && grant.status === 'active' && grant.expires_at > now) {
            grant.status = 'revoked';
            grant.revoked_by = actor;
            grant.revoked_at = now;
            changes += 1;
          }
        }
        results.push({ meta: { changes } });
      } else if (sql.includes('INSERT INTO audit_log')) {
        if (sql.includes('SELECT ?1')) {
          if (changes > 0) {
            const [actor, target, details, createdAt] = args;
            this.audit.push({ actor, action: 'manual_revoke', target, details, createdAt });
            results.push({ meta: { changes: 1 } });
          } else results.push({ meta: { changes: 0 } });
        } else {
          const [actor, target, details, createdAt] = args;
          this.audit.push({ actor, action: 'manual_grant', target, details, createdAt });
          results.push({ meta: { changes: 1 } });
        }
      } else throw new Error('Unexpected batch query: ' + sql);
    }
    return results;
  }
}

async function createContext() {
  const db = new MemoryD1();
  const now = Math.floor(Date.now() / 1000);
  db.owner = 'owner-sub';
  db.accounts.set('owner-sub', { sub: 'owner-sub', email: 'owner@example.test', display_name: 'Owner', created_at: now - 10 });
  db.accounts.set('member-sub', { sub: 'member-sub', email: 'member@example.test', display_name: 'Member', created_at: now });
  const tokens = { owner: 'owner-session', member: 'member-session', expired: 'expired-session' };
  db.sessions.set(await sha256Hex(tokens.owner), { subject: 'owner-sub', auth_method: 'passkey', expires_at: now + 3600, revoked_at: null });
  db.sessions.set(await sha256Hex(tokens.member), { subject: 'member-sub', auth_method: 'passkey', expires_at: now + 3600, revoked_at: null });
  db.sessions.set(await sha256Hex(tokens.expired), { subject: 'member-sub', auth_method: 'passkey', expires_at: now - 1, revoked_at: null });
  return { db, now, tokens, env: { DB: db } };
}

function request(path, token, { method = 'GET', body, origin = 'https://site.example' } = {}) {
  const headers = {};
  if (token) headers.Cookie = 'gt_session=' + token;
  if (origin) headers.Origin = origin;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return new Request('https://site.example' + path, {
    method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe('server identity and access controls', () => {
  afterEach(() => vi.restoreAllMocks());

  it('fails closed for anonymous, expired, unconfigured, and non-owner identities', async () => {
    const { db, env, tokens } = await createContext();
    const anonymous = await requireOwner(request('/api/admin/accounts', null), env);
    expect(anonymous.response.status).toBe(401);

    const member = await requireOwner(request('/api/admin/accounts', tokens.member), env);
    expect(member.response.status).toBe(403);

    const expired = await getSession(request('/api/auth/me', tokens.expired), env);
    expect(expired).toBeNull();

    db.owner = null;
    const notBootstrapped = await requireOwner(request('/api/admin/accounts', tokens.owner), { DB: db });
    expect(notBootstrapped.response.status).toBe(503);
    db.owner = 'owner-sub';

    const list = await listAccounts({ request: request('/api/admin/accounts', tokens.member), env });
    expect(list.status).toBe(403);
    expect(db.adminReads).toBe(0);
  });

  it('grants, reports, persists, audits, revokes, and expires pilot access', async () => {
    const { db, env, tokens, now } = await createContext();
    const expiry = new Date((now + 30 * 86400) * 1000).toISOString();
    const grantResponse = await updateEntitlement({
      request: request('/api/admin/entitlements', tokens.owner, {
        method: 'POST',
        body: { action: 'grant', subject: 'member-sub', expiresAt: expiry, reason: 'seminar pilot' },
      }),
      env,
    });
    expect(grantResponse.status).toBe(200);
    expect(db.grants).toHaveLength(1);
    expect(db.grants[0].source).toBe('manual');
    expect(db.audit).toHaveLength(1);
    expect(db.audit[0].action).toBe('manual_grant');

    const memberList = await listAccounts({
      request: request('/api/admin/accounts?q=member', tokens.owner), env,
    });
    const memberData = await memberList.json();
    expect(memberData.accounts[0]).toMatchObject({
      subject: 'member-sub', accessStatus: 'active', accessSource: 'manual',
    });
    expect(memberData.audit[0].action).toBe('manual_grant');

    const allowed = await getPilotWorkspace({ request: request('/api/pilot/workspace', tokens.member), env });
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toMatchObject({ access: 'granted', privateScenarioLibrary: true });

    const revokeResponse = await updateEntitlement({
      request: request('/api/admin/entitlements', tokens.owner, {
        method: 'POST',
        body: { action: 'revoke', subject: 'member-sub', reason: 'pilot ended' },
      }),
      env,
    });
    expect(revokeResponse.status).toBe(200);
    expect(db.grants[0].status).toBe('revoked');
    expect(db.audit).toHaveLength(2);
    expect(db.audit[1].action).toBe('manual_revoke');

    const denied = await getPilotWorkspace({ request: request('/api/pilot/workspace', tokens.member), env });
    expect(denied.status).toBe(403);

    db.grants.push({
      id: db.nextId++, subject: 'member-sub', scope: 'pilot_lab', source: 'manual',
      status: 'active', expires_at: now - 1,
    });
    const expiredGrant = await getPilotWorkspace({ request: request('/api/pilot/workspace', tokens.member), env });
    expect(expiredGrant.status).toBe(403);
  });

  it('keeps saved scenarios private to the entitled account and enforces ownership on delete', async () => {
    const { db, env, tokens, now } = await createContext();
    db.grants.push(
      { id: 1, subject: 'member-sub', scope: 'pilot_lab', source: 'manual', status: 'active', expires_at: now + 3600 },
      { id: 2, subject: 'owner-sub', scope: 'pilot_lab', source: 'manual', status: 'active', expires_at: now + 3600 },
    );
    const state = {
      election: '2024',
      view: 'scenario',
      scenario: { method: 'uniform-party-delta-v1', geography: 'GB', requestedShares: { Labour: 0.35 } },
    };
    const savedResponse = await savePrivateScenario({
      request: request('/api/private/scenarios', tokens.member, {
        method: 'POST', body: { name: 'Hull newsroom case', state },
      }),
      env,
    });
    expect(savedResponse.status).toBe(201);
    const saved = await savedResponse.json();
    expect(db.privateScenarios.get(saved.id).subject).toBe('member-sub');

    const memberList = await listPrivateScenarios({
      request: request('/api/private/scenarios', tokens.member), env,
    });
    expect((await memberList.json()).scenarios).toMatchObject([
      { id: saved.id, name: 'Hull newsroom case', state },
    ]);

    const ownerList = await listPrivateScenarios({
      request: request('/api/private/scenarios', tokens.owner), env,
    });
    expect((await ownerList.json()).scenarios).toEqual([]);

    const deniedDelete = await deletePrivateScenario({
      request: request('/api/private/scenarios/' + saved.id, tokens.owner, { method: 'DELETE' }),
      env, params: { id: saved.id },
    });
    expect(deniedDelete.status).toBe(404);
    expect(db.privateScenarios.has(saved.id)).toBe(true);

    const deleted = await deletePrivateScenario({
      request: request('/api/private/scenarios/' + saved.id, tokens.member, { method: 'DELETE' }),
      env, params: { id: saved.id },
    });
    expect(deleted.status).toBe(200);
    expect(db.privateScenarios.has(saved.id)).toBe(false);

    db.grants[0].expires_at = now - 1;
    const expiredList = await listPrivateScenarios({
      request: request('/api/private/scenarios', tokens.member), env,
    });
    expect(expiredList.status).toBe(403);
  });

  it('rejects cross-origin mutations and unsafe post-login destinations', async () => {
    const { env, tokens } = await createContext();
    const crossOrigin = await updateEntitlement({
      request: request('/api/admin/entitlements', tokens.owner, {
        method: 'POST', origin: 'https://attacker.example',
        body: { action: 'grant', subject: 'member-sub', expiresAt: new Date(Date.now() + 86400000).toISOString() },
      }),
      env,
    });
    expect(crossOrigin.status).toBe(403);
    expect(safeAccessReturnTo('//attacker.example/steal', request('/', null))).toBe('/?view=access');
    expect(safeAccessReturnTo('/?view=admin', request('/', null))).toBe('/?view=admin');
  });

  it('streams and rejects oversized JSON bodies without relying on Content-Length', async () => {
    const payload = JSON.stringify({ name: 'x'.repeat(300) });
    const request = new Request('https://site.example/api/private/scenarios', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
    const parsed = await readJson(request, 100);
    expect(parsed.error.status).toBe(413);
  });

  it('cryptographically validates Google ID-token signature, audience, issuer, nonce, and verified email', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
    const localJwks = createLocalJWKSet({ keys: [jwk] });
    const clientId = 'test-client-id';
    const nonce = 'one-time-nonce';
    const sign = async (claims = {}) => {
      const { aud = clientId, ...additionalClaims } = claims;
      return new SignJWT({
        nonce, email: 'person@example.test', email_verified: true, name: 'Test User', ...additionalClaims,
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
        .setIssuer('https://accounts.google.com')
        .setAudience(aud)
        .setSubject('google-sub-1')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey);
    };

    const verified = await verifyGoogleIdToken(await sign(), clientId, nonce, localJwks);
    expect(verified).toMatchObject({ sub: 'google-sub-1', email: 'person@example.test', name: 'Test User' });
    await expect(verifyGoogleIdToken(await sign({ nonce: 'wrong' }), clientId, nonce, localJwks)).rejects.toThrow();
    await expect(verifyGoogleIdToken(await sign({ email_verified: false }), clientId, nonce, localJwks)).rejects.toThrow();
    await expect(verifyGoogleIdToken(await sign({ azp: 'another-client' }), clientId, nonce, localJwks)).rejects.toThrow('authorized_party_mismatch');
    await expect(verifyGoogleIdToken(await sign({ aud: [clientId, 'another-audience'] }), clientId, nonce, localJwks)).rejects.toThrow('authorized_party_mismatch');
    const authorizedParty = await verifyGoogleIdToken(
      await sign({ aud: [clientId, 'another-audience'], azp: clientId }), clientId, nonce, localJwks,
    );
    expect(authorizedParty.sub).toBe('google-sub-1');
  });
});
