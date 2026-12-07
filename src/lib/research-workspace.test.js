import { describe, expect, test } from 'vitest';
import { addResearchPlace, makeNewsroomPack, newsroomPackToMarkdown, removeResearchPlace, selectResearchPairs } from './research-workspace';

const pair = (id, changed = false, marginValue = null, country = 'England') => ({
  current: { id, gss: `E${id}`, name: `Seat ${id}`, country, partyGroup: 'Labour', majority: marginValue, turnout: .61, winnerVotes: 120, validVotes: 300, winnerShare: .4, candidates: [{ name: 'A. Candidate', partyGroup: 'Labour' }] },
  previous: { id, name: `Seat ${id}`, partyGroup: 'Conservative', majority: 40, turnout: .58, winnerVotes: 140, validVotes: 350, winnerShare: .4 },
  changed,
});

describe('research workspace selection and source pack', () => {
  test('keeps only selected matched places and enforces a five-place cap', () => {
    const pairs = [pair('1'), pair('2'), pair('3')];
    expect(selectResearchPairs(pairs, ['2', 'missing', '1']).map((row) => row.current.id)).toEqual(['1', '2']);
    const five = ['1', '2', '3', '4', '5'];
    expect(addResearchPlace(five, '6')).toBe(five);
    expect(addResearchPlace(five, '2')).toBe(five);
    expect(addResearchPlace(['1', '2'], '3')).toEqual(['1', '2', '3']);
    expect(removeResearchPlace(['1', '2'], '1')).toEqual(['2']);
  });

  test('exports method, licence, boundary, polling dates, missing values, and replay link', () => {
    const election = { id: '2024', label: '2024', boundarySetId: '2024', boundaryLabel: '2024 seats', sourceId: 'commons', sourceLicense: 'Open Parliament Licence v3.0' };
    const comparison = { id: '2019-notional-2024', label: '2019 notional', isNotional: true, boundarySetId: '2024', boundaryLabel: '2024 seats', sourceId: 'commons', caveat: 'Published notional estimate; not declared.' };
    const polls = [{
      pollster: 'Example Polls', label: 'GE poll', type: 'voting-intention', geography: 'GB',
      fieldworkStart: '2024-06-01', fieldworkEnd: '2024-06-03', publishedDate: '2024-06-04',
      sourceUrl: 'https://example.test/poll', backtest: { targetElectionId: '2024' },
    }];
    const pack = makeNewsroomPack({
      headline: 'Where did the constituency result change?',
      angle: 'Compare the north and south seats before using a national explanation.',
      verificationNotes: 'Check both candidate vote rows and confirm the notional boundary set.',
      question: 'What changed?', caption: 'Two seats change hands.', altText: 'Table of two seats.',
      pairs: [pair('1', true, null, 'England'), pair('2', false, 12, 'Northern Ireland')], election, comparison, polls,
      sourceCatalog: [{ id: 'commons', name: 'Commons Library', url: 'https://example.test/results', license: 'OGL', attribution: 'Source attribution.' }],
      pollingProvider: { name: 'BritPolls', sourceUrl: 'https://example.test/polling', license: 'CC BY 4.0', updatedAt: '2024-06-05', coverage: 'Selected GB polls.', averagePolicy: 'Equal weighting.' },
      manifest: { schemaVersion: 1, updatedAt: '2026-10-09' },
      researchRelease: { releaseId: 'gtr-test-release', contentHash: 'a'.repeat(64) },
      replayUrl: 'https://example.test/?view=compare&compareSeats=1,2',
    });
    const markdown = newsroomPackToMarkdown(pack);
    expect(pack.packageVersion).toBe('newsroom-brief-v2');
    expect(markdown).toContain('# Where did the constituency result change?');
    expect(markdown).toContain('Compare the north and south seats');
    expect(markdown).toContain('confirm the notional boundary set');
    expect(markdown).toContain('Key finding to verify');
    expect(markdown).toContain('Published notional estimate');
    expect(markdown).toContain('not declared');
    expect(markdown).toContain('Open Parliament Licence v3.0');
    expect(markdown).toContain('fieldwork 2024-06-01 to 2024-06-03; published 2024-06-04');
    expect(markdown).toContain('Archive: BritPolls; updated 2024-06-05');
    expect(markdown).toContain('Method: Equal weighting.');
    expect(markdown).toContain('Not reported');
    expect(markdown).toContain('A. Candidate');
    expect(markdown).toContain('140 / 350');
    expect(markdown).toContain('votes divided by valid votes');
    expect(markdown).toMatch(/exact/i);
    expect(markdown).toContain('https://example.test/?view=compare&compareSeats=1,2');
    expect(markdown).toContain('data release: gtr-test-release');
    expect(markdown).toContain('content hash: ' + 'a'.repeat(64));
    expect(markdown).toContain('Constituency (nation; code)');
    expect(markdown).toContain('(Northern Ireland; E2)');
    expect(markdown).toContain('selected nations: England, Northern Ireland');
    expect(pack.coverage).toMatchObject({
      selectedNations: ['England', 'Northern Ireland'],
      northernIrelandIncluded: true,
      gbOnlyPollingExcludesNorthernIreland: true,
    });
    expect(pack.pollingNote).toContain('Northern Ireland');
    expect(markdown).toContain('Pinned methods:');
  });

  test('does not convert an unlinked or MRP observation into local polling context', () => {
    const pack = makeNewsroomPack({
      election: { id: '2024', label: '2024' }, comparison: { id: '2019', label: '2019' },
      polls: [
        { type: 'mrp', geography: 'UK', backtest: { targetElectionId: '2024' } },
        { type: 'voting-intention', geography: 'North East', backtest: { targetElectionId: '2024' } },
        { type: 'voting-intention', geography: 'GB', backtest: { targetElectionId: '2019' } },
      ],
    });
    expect(pack.polls).toHaveLength(0);
    expect(pack.pollingNote).toMatch(/not zero/);
    expect(pack.scope).toMatch(/not a constituency estimate/);
  });
});
