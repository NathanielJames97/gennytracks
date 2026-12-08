import { describe, expect, test } from 'vitest';
import {
  compactScenarioForShare, expandScenarioFromShare, SCENARIO_SHARE_ENCODING, ELECTION_NIGHT_SHARE_FORMAT,
  CALL_HOLD_SHARE_FORMAT, CALL_HOLD_SHARE_MODEL,
} from './scenario-share';

const releaseId = 'gtr-test-2024';
const releaseHash = 'a'.repeat(64);
const baselineByGeography = {
  GB: { shares: { Labour: 35, Conservative: 25, Green: 10, Other: 30 } },
  UK: { shares: { Labour: 35, Conservative: 25, Green: 10, Other: 30 } },
};
const regionBaselines = {
  England: { shares: { Labour: 36, Conservative: 24, Green: 10, Other: 30 } },
  Scotland: { shares: { Labour: 30, Conservative: 20, Green: 15, Other: 35 } },
};

describe('versioned scenario share inputs', () => {
  test('packs only scenario inputs, pins the data, and restores exact shares and regional overrides', () => {
    const scenario = {
      method: 'uniform-party-delta-v1', geography: 'GB',
      requestedShares: { Labour: 36.25, Conservative: 23.75, Green: 10, Other: 30 },
      regionalShares: {
        England: { Labour: 38.125, Conservative: 21.875, Green: 10, Other: 30 },
        Scotland: { Labour: 30, Conservative: 20, Green: 15, Other: 35 },
      },
      seatOverrides: { E00000001: { method: 'seat-donor-transfer-v1', sourceParty: 'Conservative', destinationParty: 'Labour', points: 1.25 } },
      source: { kind: 'manual', id: 'analyst-input', label: 'Manual inputs', url: 'https://example.test/method' },
      assumptions: ['Declared candidates only', 'Northern Ireland excluded'],
      comparisonRuns: [{
        id: 'run-one', name: 'Named test', savedAt: 'omit timestamp',
        dataReleaseId: releaseId, dataReleaseHash: releaseHash, electionId: '2024',
        geography: 'GB', method: 'uniform-party-delta-v1',
        requestedShares: { Labour: 36.25, Conservative: 23.75, Green: 10, Other: 30 },
        regionalShares: { England: { Labour: 38.125, Conservative: 21.875, Green: 10, Other: 30 } },
        seatOverrides: {}, assumptions: ['Run assumption'],
      }],
      derivedSeats: [{ name: 'must not be serialized' }],
      privateDraft: 'must not be serialized',
    };
    const packed = compactScenarioForShare(scenario, {
      baselineByGeography, regionBaselines, releaseId, releaseHash,
    });
    expect(packed.ok).toBe(true);
    expect(packed.value.shareEncoding).toBe(SCENARIO_SHARE_ENCODING);
    expect(packed.value.dataReleaseId).toBe(releaseId);
    expect(packed.value.dataReleaseHash).toBe(releaseHash);
    expect(packed.value.requestedShareOverrides).toEqual({ Labour: 36.25, Conservative: 23.75 });
    expect(packed.value.regionalShareOverrides).toEqual({ England: { Labour: 38.125, Conservative: 21.875 }, Scotland: {} });
    expect(packed.value.derivedSeats).toBeUndefined();
    expect(packed.value.privateDraft).toBeUndefined();
    expect(packed.value.comparisonRuns[0].savedAt).toBeUndefined();
    const restored = expandScenarioFromShare(packed.value, {
      baselineByGeography, regionBaselines, releaseId, releaseHash, seatIds: ['E00000001'],
    });
    expect(restored.ok).toBe(true);
    expect(restored.value.requestedShares).toEqual(scenario.requestedShares);
    expect(restored.value.regionalShares).toEqual(scenario.regionalShares);
    expect(restored.value.seatOverrides).toEqual(scenario.seatOverrides);
    expect(restored.value.assumptions).toEqual(scenario.assumptions);
    expect(restored.value.comparisonRuns[0].requestedShareOverrides).toEqual({ Labour: 36.25, Conservative: 23.75 });
  });

  test('packs Election Night exercises as inputs and restores stages without result snapshots', () => {
    const electionNight = {
      format: ELECTION_NIGHT_SHARE_FORMAT, modelVersion: 'matched-seat-transfer-v1',
      releaseId, releaseHash, scope: 'GB', hypothetical: true,
      targetParty: 'Labour', counterParty: 'Conservative', gainSeatId: 'E00000001', offsetSeatId: 'E00000002',
      budgetVotes: 440, budgetPool: 500, revealStage: 2,
      callHold: {
        format: CALL_HOLD_SHARE_FORMAT, modelVersion: CALL_HOLD_SHARE_MODEL,
        releaseId, releaseHash, scope: 'GB', hypothetical: true,
        seatId: 'E00000005', round: 3, stage: 2, decision: 'call', heldStages: [1],
      },
      cards: {
        withdrawal: { enabled: true, seatId: 'E00000003', candidateId: 'candidate:2:Example', recipientParty: 'Labour', transferPercent: 37, abstentionPercent: 63 },
        turnout: { enabled: true, seatId: 'E00000004', additionalVotes: 850, partyA: 'Labour', partyB: 'Green', shareA: 60, shareB: 40 },
      },
      beforeTotals: { Labour: 1 }, projectedSeats: [{ id: 'E00000001' }],
    };
    const packed = compactScenarioForShare({ method: 'uniform-party-delta-v1', geography: 'GB', electionNight }, {
      baselineByGeography, regionBaselines, releaseId, releaseHash,
    });
    expect(packed.ok).toBe(true);
    expect(packed.value.electionNight).toEqual({
      format: ELECTION_NIGHT_SHARE_FORMAT, modelVersion: 'matched-seat-transfer-v1',
      releaseId, releaseHash, scope: 'GB', hypothetical: true,
      targetParty: 'Labour', counterParty: 'Conservative', gainSeatId: 'E00000001', offsetSeatId: 'E00000002',
      budgetVotes: 440, budgetPool: 500, revealStage: 2,
      callHold: {
        format: CALL_HOLD_SHARE_FORMAT, modelVersion: CALL_HOLD_SHARE_MODEL,
        releaseId, releaseHash, scope: 'GB', hypothetical: true,
        seatId: 'E00000005', round: 3, stage: 2, decision: 'call', heldStages: [1],
      },
      cards: electionNight.cards,
    });
    expect(packed.value.electionNight.projectedSeats).toBeUndefined();
    expect(expandScenarioFromShare(packed.value, {
      baselineByGeography, regionBaselines, releaseId, releaseHash, seatIds: [],
    }).value.electionNight).toEqual(packed.value.electionNight);
  });

  test('rejects unsupported, unpinned or incomplete Call or Hold replay inputs', () => {
    const base = {
      format: ELECTION_NIGHT_SHARE_FORMAT, modelVersion: 'matched-seat-transfer-v1',
      releaseId, releaseHash, scope: 'GB', hypothetical: true,
      targetParty: 'Labour', counterParty: 'Conservative', gainSeatId: '', offsetSeatId: '',
      budgetVotes: 100, budgetPool: 500, revealStage: 0,
      cards: { withdrawal: { transferPercent: 40, abstentionPercent: 60 }, turnout: { shareA: 50, shareB: 50, additionalVotes: '' } },
      callHold: {
        format: CALL_HOLD_SHARE_FORMAT, modelVersion: CALL_HOLD_SHARE_MODEL,
        releaseId, releaseHash, scope: 'GB', hypothetical: true,
        seatId: 'E00000005', round: 1, stage: 1, decision: null,
      },
    };
    const pack = (callHold) => compactScenarioForShare({ geography: 'GB', electionNight: { ...base, callHold } }, {
      baselineByGeography, regionBaselines, releaseId, releaseHash, seatIds: ['E00000005'],
    });
    expect(pack(base.callHold).ok).toBe(true);
    expect(pack({ ...base.callHold, modelVersion: 'future-model' }).ok).toBe(false);
    expect(pack({ ...base.callHold, releaseId: 'other-release' }).ok).toBe(false);
    expect(pack({ ...base.callHold, stage: 4 }).ok).toBe(false);
    expect(pack({ ...base.callHold, seatId: 'N09000001' }).ok).toBe(false);
    expect(pack({ ...base.callHold, heldStages: [1] }).ok).toBe(false);
  });

  test('keeps existing Election Night replay inputs readable without a Call or Hold card', () => {
    const oldNight = {
      format: ELECTION_NIGHT_SHARE_FORMAT, modelVersion: 'matched-seat-transfer-v1',
      releaseId, releaseHash, scope: 'GB', hypothetical: true,
      targetParty: 'Labour', counterParty: 'Conservative', gainSeatId: 'E00000001', offsetSeatId: 'E00000002',
      budgetVotes: 300, budgetPool: 500, revealStage: 1,
      cards: {
        withdrawal: { enabled: false, seatId: '', candidateId: '', recipientParty: '', transferPercent: 40, abstentionPercent: 60 },
        turnout: { enabled: false, seatId: '', additionalVotes: '', partyA: '', partyB: '', shareA: 50, shareB: 50 },
      },
    };
    const packed = compactScenarioForShare({ geography: 'GB', electionNight: oldNight }, {
      baselineByGeography, regionBaselines, releaseId, releaseHash,
    });
    expect(packed.ok).toBe(true);
    expect(packed.value.electionNight.callHold).toBeUndefined();
    expect(expandScenarioFromShare(packed.value, { baselineByGeography, regionBaselines, releaseId, releaseHash })
      .value.electionNight).toEqual(packed.value.electionNight);
  });

  test('does not truncate invalid IDs or substitute a different pinned release', () => {
    const packed = compactScenarioForShare({
      geography: 'GB', requestedShares: { Labour: 36, Conservative: 24, Green: 10, Other: 30 },
      seatOverrides: { E00000001: { method: 'seat-donor-transfer-v1', points: 1 } },
    }, { baselineByGeography, regionBaselines, releaseId, releaseHash });
    expect(expandScenarioFromShare(packed.value, {
      baselineByGeography, regionBaselines, releaseId: 'newer-release', releaseHash, seatIds: ['E00000001'],
    }).ok).toBe(false);
    expect(expandScenarioFromShare(packed.value, {
      baselineByGeography, regionBaselines, releaseId, releaseHash, seatIds: ['E00000002'],
    })).toMatchObject({ ok: false, reason: expect.stringContaining('constituency IDs') });
  });

  test('keeps legacy full-input links readable', () => {
    const legacy = { geography: 'GB', requestedShares: { Labour: 36, Conservative: 24 } };
    expect(expandScenarioFromShare(legacy, { baselineByGeography, regionBaselines })).toEqual({
      ok: true, value: legacy, compact: false,
    });
  });

  test('refuses incomplete vectors and unknown share formats instead of truncating them', () => {
    expect(compactScenarioForShare({
      geography: 'GB', requestedShares: { Labour: '', Conservative: 25, Green: 10, Other: 30 },
    }, { baselineByGeography, regionBaselines, releaseId, releaseHash })).toMatchObject({
      ok: false, reason: expect.stringContaining('incomplete or invalid'),
    });
    expect(expandScenarioFromShare({ shareEncoding: 'future-format-v2' }, {
      baselineByGeography, regionBaselines, releaseId, releaseHash,
    })).toMatchObject({ ok: false, reason: expect.stringContaining('unsupported') });
  });
});
