import { describe, expect, test } from 'vitest';
import { csvRowsToText, readShareState, seatsToCsv, writeShareState } from './share';

describe('scenario sharing and exports', () => {
  test('round-trips regional overview filters without changing comparison-area state', () => {
    window.history.replaceState({}, '', '/gennytracks/?unrelated=1');
    writeShareState({ election: '2024', view: 'overview', region: 'Scotland', compareCompatible: true, comparisonFilters: { area: 'North East' } });
    expect(readShareState()).toMatchObject({ election: '2024', region: 'Scotland', compareCompatible: '1' });
    expect(new URLSearchParams(window.location.search).get('compareArea')).toBe('North East');
    expect(new URLSearchParams(window.location.search).get('unrelated')).toBe('1');
  });

  test('round-trips the complete structured scenario object in project URLs', () => {
    window.history.replaceState({}, '', '/gennytracks/?unrelated=1');
    const scenario = {
      method: 'national-rake-v1',
      geography: 'GB',
      requestedShares: { Labour: 35.2, Conservative: 23.8 },
      source: { kind: 'manual', id: 'entry-1', label: 'Manual inputs', url: 'https://example.test/method' },
      assumptions: ['Declared candidate slate only', 'NI remains at baseline'],
    };
    writeShareState({ election: '2024', view: 'scenario', scenario });
    expect(readShareState().scenario).toEqual(scenario);
    expect(window.location.pathname).toBe('/gennytracks/');
    expect(new URLSearchParams(window.location.search).get('unrelated')).toBe('1');
  });

  test('round-trips a pinned Election Lab release, model, assumption set, and region', () => {
    window.history.replaceState({}, '', '/gennytracks/?unrelated=1');
    const lab = {
      releaseId: 'gennytracks-election-lab-v1',
      modelVersion: 'regional-dhondt-fixed-votes-v1',
      assumptionSetId: 'regional-dhondt-fixed-votes-v1',
      region: 'Northern Ireland',
    };
    writeShareState({ election: '2024', view: 'lab', lab });
    expect(readShareState()).toMatchObject({ election: '2024', view: 'lab', lab });
    expect(new URLSearchParams(window.location.search).get('unrelated')).toBe('1');
  });

  test('shortens large Lab links without losing source pins and rejects a truncated replay', () => {
    window.history.replaceState({}, '', '/gennytracks/');
    const lab = { releaseId: 'gennytracks-election-lab-v1', region: 'Northern Ireland',
      historicalReplay: { asOf: '2024-07-04', poll: { values: { 'Sinn Féin': 23.7 } } },
      sensitivity: { runs: Array(22).fill({ label: 'Regional swing', party: 'Plaid Cymru' }) } };
    writeShareState({ election: '2024', view: 'lab', lab });
    expect(window.location.href.length).toBeLessThan(900);
    expect(readShareState().lab).toEqual(lab);
    window.history.replaceState({}, '', window.location.href.slice(0, -8));
    expect(readShareState().lab).toEqual({ invalid: true });
  });

  test('round-trips at most five selected compare places in a replay URL', () => {
    window.history.replaceState({}, '', '/gennytracks/?unrelated=1');
    writeShareState({ election: '2024', view: 'compare', compare: '2019-notional-2024', compareSeats: ['E0001', 'E0002', 'E0002', 'E0003', 'E0004', 'E0005', 'E0006'] });
    expect(readShareState().compareSeats).toEqual(['E0001', 'E0002', 'E0003', 'E0004', 'E0005']);
    expect(readShareState()).toMatchObject({ election: '2024', view: 'compare', compare: '2019-notional-2024' });
    expect(new URLSearchParams(window.location.search).get('unrelated')).toBe('1');
  });

  test('pins compare replays to the release hash without serializing private reporting text', () => {
    window.history.replaceState({}, '', '/gennytracks/');
    const privateQuestion = 'Unpublished reporting lead';
    writeShareState({
      election: '2024', view: 'compare', compare: '2019-notional-2024',
      compareSeats: ['E0001', 'S14000001'], dataReleaseId: 'gtr-example', dataReleaseHash: 'a'.repeat(64),
      researchDraft: { question: privateQuestion, caption: 'Private caption' },
    });
    expect(readShareState()).toMatchObject({
      election: '2024', view: 'compare', compare: '2019-notional-2024',
      dataRelease: 'gtr-example', dataHash: 'a'.repeat(64), compareSeats: ['E0001', 'S14000001'],
    });
    expect(window.location.href).not.toContain(privateQuestion);
    expect(window.location.href).not.toContain('Private caption');
  });

  test('pins the active data release and UTC Discovery round date in the replay URL', () => {
    window.history.replaceState({}, '', '/gennytracks/?unrelated=1');
    writeShareState({ election: '2024', view: 'discovery', dataReleaseId: 'gtr-abc123', discoveryDate: '2024-07-04' });
    expect(readShareState()).toMatchObject({
      election: '2024', view: 'discovery', dataRelease: 'gtr-abc123', discoveryDate: '2024-07-04',
    });
    expect(new URLSearchParams(window.location.search).get('unrelated')).toBe('1');
  });

  test('round-trips legacy single-party swing and method/eligibility fields', () => {
    window.history.replaceState({}, '', '/gennytracks/?unrelated=1');
    writeShareState({
      election: '2024',
      view: 'scenario',
      scenario: {
        party: 'Labour', swing: 0,
        methodVersion: 'uniform-party-share-shift-v1',
        eligibilityPolicy: 'declared-slate',
      },
    });
    expect(readShareState()).toMatchObject({
      swingParty: 'Labour',
      scenarioMethod: 'uniform-party-share-shift-v1',
      scenarioEligibility: 'declared-slate',
    });
    expect(readShareState().scenario).toMatchObject({ party: 'Labour', swing: 0 });
    expect(readShareState().swing).toBeUndefined();
    expect(new URLSearchParams(window.location.search).get('unrelated')).toBe('1');
  });

  test('exports scenario inputs, baseline, geography, boundaries, exclusions, and source links', () => {
    const election = {
      id: '2024',
      label: '2024',
      boundarySetId: '2024',
      boundaryLabel: '2024 constituency boundaries',
      sourceUrl: 'https://example.test/source',
    };
    const seats = [{
      id: 'A', name: 'Example', gss: 'E00000001', country: 'England', region: 'East',
      member: 'Example MP', partyGroup: 'Labour', winnerVotes: 60, winnerShare: 0.6,
      majority: 20, validVotes: 100, electorate: 120, turnout: 0.83,
      simulated: true, simulatedTargetParty: 'Labour',
      scenarioTargetEligible: false, scenarioExclusion: 'Labour absent from declared candidate slate',
      scenarioMethodVersion: 'uniform-party-share-shift-v1',
      scenarioEligibilityPolicy: 'declared-slate',
    }];
    const scenario = {
      method: 'national-rake-v1', geography: 'GB',
      requestedShares: { Labour: 35.2, Conservative: 23.8 },
      assumptions: ['Declared slate only'],
      source: { kind: 'manual', id: 'manual-input', label: 'Manual inputs', url: 'https://example.test/method' },
    };
    const csv = seatsToCsv(seats, election, true, scenario);
    for (const heading of [
      'baseline_election_id', 'baseline_election', 'geography', 'boundary_set',
      'method_version', 'input_party', 'input_change_pp', 'requested_shares',
      'eligibility_policy', 'scenario_exclusions', 'scenario_assumptions',
      'scenario_source_kind', 'scenario_source_id', 'scenario_source_label',
      'scenario_source_url', 'scenario_json', 'source_links',
    ]) expect(csv).toContain('"' + heading + '"');
    expect(csv).toContain('"2024","2024","GB","2024 constituency boundaries"');
    expect(csv).toContain('"national-rake-v1"');
    expect(csv).toContain('"manual","manual-input","Manual inputs","https://example.test/method"');
    expect(csv).toContain('"Labour absent from declared candidate slate"');
    expect(csv).toContain('https://example.test/source');
  });

  test('keeps pinned exports consistent and separates retained results from scenario projections', () => {
    const held = { name: 'Belfast East', scenarioHeldAtBaseline: true, scenarioWinnerChanged: false };
    const inputs = { method: 'uniform', geography: 'GB', requestedShares: { Labour: 30, Conservative: 40 } };
    const exportFile = (scenario) => seatsToCsv([held], { id: '2024', label: '2024' }, true, scenario,
      { releaseId: 'release-1', hash: 'a'.repeat(64) });
    const first = exportFile({ ...inputs, baselineElection: { id: '2024', label: '2024 general election' } });
    const replayed = exportFile({ ...inputs, requestedShares: { Conservative: 40, Labour: 30 },
      regionalShares: {}, runName: 'Private title', comparisonRuns: [{ name: 'Private run' }] });
    expect(first).toEqual(replayed);
    expect(replayed).toContain('Outside GB scope. Declared result retained.');
    expect(replayed).toContain('2024 general election');
    expect(replayed).not.toContain('Private');
    expect(csvRowsToText(['delta', 'text'], [[-5, '-4+1']])).toContain(`"-5","'-4+1"`);
  });

  test('ignores malformed scenario JSON without losing legacy URL state', () => {
    window.history.replaceState({}, '', '/?election=2024&scenario=%7Bbroken&swingParty=Labour');
    expect(readShareState()).toMatchObject({ election: '2024', swingParty: 'Labour' });
    expect(readShareState().scenario).toBeUndefined();
  });

  test('CSV quoting escapes quotes and protects spreadsheet formulas', () => {
    const csv = seatsToCsv([{
      id: 'A', name: '=HYPERLINK("https://example.test")', partyGroup: 'Labour',
    }], { id: '2024', sourceUrl: 'https://example.test' });
    expect(csv).toContain("'=HYPERLINK(");
    expect(csv).toContain('""https://example.test""');
  });

  test('CSV exports protect cells that spreadsheet software could treat as formulas', () => {
    expect(csvRowsToText(['party'], [['=SUM(A1:A2)'], ['@command']]))
      .toBe('"party"\r\n"\'=SUM(A1:A2)"\r\n"\'@command"');
  });
});
