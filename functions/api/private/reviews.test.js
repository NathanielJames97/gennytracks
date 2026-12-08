import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../_lib/access.js', () => ({
  isSameOriginWrite: () => true,
  json: (value, status = 200) => new Response(JSON.stringify(value), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' },
  }),
  randomToken: (bytes) => bytes === 18 ? 'R'.repeat(24) : 'T'.repeat(43),
  readJson: async (request) => ({ body: await request.json() }),
  requirePilotAccess: async (request) => request.headers.get('X-Pilot-Subject')
    ? { session: { subject: request.headers.get('X-Pilot-Subject') } }
    : { response: new Response(JSON.stringify({ error: 'authentication_required' }), { status: 401 }) },
  sha256Hex: async (value) => `hashed:${value}`,
}));

import { onRequestDelete, onRequestPost } from './reviews.js';

const validState = () => ({
  view: 'compare', election: '2024', compare: '2019-notional-2024', compareSeats: ['E0001', 'S14000001'],
  dataRelease: 'gtr-release-v1', dataHash: 'a'.repeat(64), methodVersion: 'same-boundary-comparison-v1',
  newsroomMethodVersion: 'sourced-newsroom-pack-v2', researchDraft: {
    headline: 'A working headline', question: 'What changed?', angle: 'Check the local pattern.',
    verificationNotes: 'Confirm source rows.', caption: 'Comparison', altText: 'Two places compared.',
  },
});

function fixtureDb({ scenarioSubject = 'owner' } = {}) {
  const saved = { id: 'scenario-1', subject: scenarioSubject, name: 'Cross-nation study', state_json: JSON.stringify(validState()) };
  const reviews = [];
  const db = {
    reviews,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (sql.includes('FROM private_scenarios')) {
                return saved.id === values[0] && saved.subject === values[1] ? saved : null;
              }
              if (sql.includes('COUNT(*) AS count')) return { count: reviews.filter((r) => r.revoked_at === null && r.expires_at > values[2]).length };
              return null;
            },
            async run() {
              if (sql.includes('INSERT INTO private_newsroom_reviews')) {
                reviews.push({ id: values[0], scenario_id: values[1], owner_subject: values[2], review_title: values[3],
                  review_state_json: values[4], token_hash: values[5], includes_editorial_draft: values[6],
                  created_at: values[7], expires_at: values[8], revoked_at: null });
                return { meta: { changes: 1 } };
              }
              if (sql.includes('UPDATE private_newsroom_reviews')) {
                const row = reviews.find((r) => r.id === values[1] && r.scenario_id === values[2] && r.owner_subject === values[3] && r.revoked_at === null);
                if (!row) return { meta: { changes: 0 } };
                row.revoked_at = values[0];
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            },
          };
        },
      };
    },
  };
  return db;
}

function request(method, subject, body = null) {
  return new Request('https://gennytracks.example/api/private/reviews', {
    method,
    headers: {
      Origin: 'https://gennytracks.example',
      ...(subject ? { 'X-Pilot-Subject': subject } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

describe('private newsroom review sharing', () => {
  beforeEach(() => vi.clearAllMocks());

  it('requires a signed-in pilot and verifies investigation ownership before creating a link', async () => {
    const DB = fixtureDb();
    const signedOut = await onRequestPost({ request: request('POST', null, { scenarioId: 'scenario-1' }), env: { DB } });
    expect(signedOut.status).toBe(401);
    const otherAccount = await onRequestPost({ request: request('POST', 'attacker', { scenarioId: 'scenario-1' }), env: { DB } });
    expect(otherAccount.status).toBe(404);
    expect(DB.reviews).toHaveLength(0);
  });

  it('creates an expiring evidence-only snapshot by default and revokes it only for its owner', async () => {
    const DB = fixtureDb();
    const created = await onRequestPost({ request: request('POST', 'owner', { scenarioId: 'scenario-1' }), env: { DB } });
    expect(created.status).toBe(201);
    const body = await created.json();
    expect(body.link).toContain('#' + 'T'.repeat(43));
    expect(body.link).toContain('view=review');
    expect(DB.reviews[0].token_hash).toBe('hashed:' + 'T'.repeat(43));
    expect(DB.reviews[0].token_hash).not.toContain('R'.repeat(24));
    expect(JSON.parse(DB.reviews[0].review_state_json).researchDraft).toEqual({});

    const wrongOwner = new Request('https://gennytracks.example/api/private/reviews?scenarioId=scenario-1&reviewId=' + DB.reviews[0].id, {
      method: 'DELETE', headers: { Origin: 'https://gennytracks.example', 'X-Pilot-Subject': 'attacker' },
    });
    expect((await onRequestDelete({ request: wrongOwner, env: { DB } })).status).toBe(404);
    expect(DB.reviews[0].revoked_at).toBeNull();

    const ownerDelete = new Request(wrongOwner.url, {
      method: 'DELETE', headers: { Origin: 'https://gennytracks.example', 'X-Pilot-Subject': 'owner' },
    });
    expect((await onRequestDelete({ request: ownerDelete, env: { DB } })).status).toBe(200);
    expect(DB.reviews[0].revoked_at).not.toBeNull();
  });
});
