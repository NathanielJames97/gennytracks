import { CALL_HOLD_FORMAT, CALL_HOLD_MODEL_VERSION } from './call-hold-game';

export const SCENARIO_SHARE_ENCODING = 'gtr-scenario-inputs-v1';
export const ELECTION_NIGHT_SHARE_FORMAT = 'election-night-v1';
export const CALL_HOLD_SHARE_FORMAT = CALL_HOLD_FORMAT;
export const CALL_HOLD_SHARE_MODEL = CALL_HOLD_MODEL_VERSION;

const isRecord = (value) => value && typeof value === 'object' && !Array.isArray(value);
const copyRecord = (value) => isRecord(value) ? { ...value } : {};

function sparseAbsoluteOverrides(values, baseline) {
  if (!isRecord(values) || !isRecord(baseline)) return null;
  const parties = Object.keys(baseline);
  if (parties.some((party) => !Object.hasOwn(values, party))
    || Object.keys(values).some((party) => !Object.hasOwn(baseline, party))
    || parties.some((party) => String(values[party]).trim() === '' || !Number.isFinite(Number(values[party])))) return null;
  return Object.fromEntries(Object.entries(values).filter(([party, value]) => (
    Math.abs(Number(value) - Number(baseline[party])) > 1e-10
  )).map(([party, value]) => [party, Number(value)]));
}

function compactRun(run, baselineByGeography, regionBaselines, releaseId, releaseHash, seatIds) {
  if (!isRecord(run) || !run.id || !run.name) return null;
  if (run.dataReleaseId !== releaseId || run.dataReleaseHash !== releaseHash) return null;
  const geography = run.geography || 'GB';
  const baseline = baselineByGeography?.[geography]?.shares;
  if (!baseline) return null;
  if (seatIds?.length && Object.keys(run.seatOverrides || {}).some((id) => !seatIds.includes(String(id)))) return null;
  const result = {
    id: String(run.id), name: String(run.name), dataReleaseId: releaseId, dataReleaseHash: releaseHash,
    electionId: run.electionId || '2024', method: run.method || 'uniform-party-delta-v1', geography,
    source: copyRecord(run.source), assumptions: Array.isArray(run.assumptions) ? run.assumptions.map(String) : [],
    seatOverrides: copyRecord(run.seatOverrides), shareEncoding: 'baseline-delta-v1',
  };
  if (isRecord(run.requestedShares)) {
    result.requestedShareOverrides = sparseAbsoluteOverrides(run.requestedShares, baseline);
    if (!result.requestedShareOverrides) return null;
  } else if (run.shareEncoding === 'baseline-delta-v1' && isRecord(run.requestedShareOverrides)) {
    result.requestedShareOverrides = copyRecord(run.requestedShareOverrides);
    if (Object.keys(result.requestedShareOverrides).some((party) => !Object.hasOwn(baseline, party)
      || String(result.requestedShareOverrides[party]).trim() === ''
      || !Number.isFinite(Number(result.requestedShareOverrides[party])))) return null;
  } else return null;
  const regional = run.regionalShares;
  const compactRegional = {};
  if (isRecord(regional)) {
    for (const [region, shares] of Object.entries(regional)) {
      const regionBaseline = regionBaselines?.[region]?.shares;
      if (!regionBaseline || !isRecord(shares)) return null;
      compactRegional[region] = sparseAbsoluteOverrides(shares, regionBaseline);
      if (!compactRegional[region]) return null;
    }
  } else if (run.shareEncoding === 'baseline-delta-v1' && isRecord(run.regionalShareOverrides)) {
    Object.assign(compactRegional, run.regionalShareOverrides);
  }
  result.regionalShareOverrides = compactRegional;
  return result;
}

function compactElectionNight(value, releaseId, releaseHash, seatIds = []) {
  if (!isRecord(value) || value.format !== ELECTION_NIGHT_SHARE_FORMAT) return null;
  if (value.releaseId !== releaseId || value.releaseHash !== releaseHash) return null;
  const budgetPool = Number(value.budgetPool);
  const budgetVotes = Number(value.budgetVotes);
  const revealStage = Number(value.revealStage);
  if (value.modelVersion !== 'matched-seat-transfer-v1' || value.scope !== 'GB' || value.hypothetical !== true
    || budgetPool !== 500 || !Number.isSafeInteger(budgetVotes) || budgetVotes < 1 || budgetVotes > budgetPool
    || !Number.isInteger(revealStage) || revealStage < 0 || revealStage > 2) return null;
  const cards = isRecord(value.cards) ? value.cards : {};
  const withdrawal = isRecord(cards.withdrawal) ? cards.withdrawal : {};
  const turnout = isRecord(cards.turnout) ? cards.turnout : {};
  const callHold = value.callHold;
  const heldStages = callHold?.heldStages === undefined ? [] : callHold.heldStages;
  const withdrawalTransfer = Number(withdrawal.transferPercent);
  const withdrawalAbstention = Number(withdrawal.abstentionPercent);
  const turnoutShareA = Number(turnout.shareA);
  const turnoutShareB = Number(turnout.shareB);
  const additionalVotes = turnout.additionalVotes === '' ? '' : Number(turnout.additionalVotes);
  if (!Number.isInteger(withdrawalTransfer) || withdrawalTransfer < 0 || withdrawalTransfer > 100
    || withdrawalAbstention !== 100 - withdrawalTransfer
    || !Number.isInteger(turnoutShareA) || turnoutShareA < 0 || turnoutShareA > 100
    || turnoutShareB !== 100 - turnoutShareA
    || (additionalVotes !== '' && (!Number.isSafeInteger(additionalVotes) || additionalVotes < 1 || additionalVotes > 5000))) return null;
  if (callHold !== undefined && callHold !== null && (!isRecord(callHold)
    || callHold.format !== CALL_HOLD_SHARE_FORMAT || callHold.modelVersion !== CALL_HOLD_SHARE_MODEL
    || callHold.releaseId !== releaseId || callHold.releaseHash !== releaseHash
    || callHold.scope !== 'GB' || callHold.hypothetical !== true
    || !Number.isSafeInteger(Number(callHold.round)) || Number(callHold.round) < 1
    || !String(callHold.seatId || '').trim()
    || (seatIds.length > 0 && !seatIds.includes(String(callHold.seatId)))
    || !Number.isInteger(Number(callHold.stage)) || Number(callHold.stage) < 1 || Number(callHold.stage) > 3
    || ![null, 'call', 'hold'].includes(callHold.decision)
    || !Array.isArray(heldStages) || heldStages.length > 2
    || new Set(heldStages).size !== heldStages.length
    || heldStages.some((stage) => !Number.isInteger(stage)
      || stage < 1 || stage >= Number(callHold.stage)))) return null;
  const compact = {
    format: ELECTION_NIGHT_SHARE_FORMAT,
    modelVersion: value.modelVersion || 'matched-seat-transfer-v1',
    releaseId,
    releaseHash,
    scope: 'GB',
    hypothetical: true,
    targetParty: String(value.targetParty || ''),
    counterParty: String(value.counterParty || ''),
    gainSeatId: String(value.gainSeatId || ''),
    offsetSeatId: String(value.offsetSeatId || ''),
    budgetVotes,
    budgetPool,
    revealStage,
    cards: {
      withdrawal: {
        enabled: Boolean(withdrawal.enabled), seatId: String(withdrawal.seatId || ''),
        candidateId: String(withdrawal.candidateId || ''), recipientParty: String(withdrawal.recipientParty || ''),
        transferPercent: withdrawalTransfer, abstentionPercent: withdrawalAbstention,
      },
      turnout: {
        enabled: Boolean(turnout.enabled), seatId: String(turnout.seatId || ''),
        additionalVotes, partyA: String(turnout.partyA || ''),
        partyB: String(turnout.partyB || ''), shareA: turnoutShareA, shareB: turnoutShareB,
      },
    },
  };
  if (callHold !== undefined && callHold !== null) {
    compact.callHold = {
      format: CALL_HOLD_SHARE_FORMAT,
      modelVersion: CALL_HOLD_SHARE_MODEL,
      releaseId,
      releaseHash,
      scope: 'GB',
      hypothetical: true,
      seatId: String(callHold.seatId),
      round: Number(callHold.round),
      stage: Number(callHold.stage),
      decision: callHold.decision,
    };
    if (heldStages.length) compact.callHold.heldStages = heldStages.map(Number);
  }
  return compact;
}

export function compactScenarioForShare(scenario, {
  baselineByGeography = {}, regionBaselines = {}, releaseId = '', releaseHash = '', seatIds = [],
} = {}) {
  if (!scenario) return { ok: true, value: null };
  if (!isRecord(scenario)) return { ok: false, reason: 'Scenario inputs are not an object.' };
  if (scenario.shareEncoding && scenario.shareEncoding !== SCENARIO_SHARE_ENCODING) {
    return { ok: false, reason: 'This scenario uses an unsupported input format.' };
  }
  if (scenario.shareEncoding === SCENARIO_SHARE_ENCODING) {
    const expanded = expandScenarioFromShare(scenario, {
      baselineByGeography, regionBaselines, releaseId, releaseHash, seatIds,
    });
    if (!expanded.ok) return expanded;
    scenario = expanded.value;
  }
  const geography = scenario.geography || 'GB';
  const baseline = baselineByGeography?.[geography]?.shares;
  if (!baseline || !releaseId || !releaseHash) {
    return { ok: false, reason: 'The pinned baseline is not loaded yet.' };
  }
  const compact = {
    shareEncoding: SCENARIO_SHARE_ENCODING,
    dataReleaseId: releaseId,
    dataReleaseHash: releaseHash,
    method: scenario.method || 'uniform-party-delta-v1',
    geography,
  };
  if (isRecord(scenario.requestedShares)) {
    compact.requestedShareOverrides = sparseAbsoluteOverrides(scenario.requestedShares, baseline);
    if (!compact.requestedShareOverrides) return { ok: false, reason: 'An incomplete or invalid national vote-share vector cannot be replayed.' };
  }
  const regional = {};
  for (const [region, values] of Object.entries(isRecord(scenario.regionalShares) ? scenario.regionalShares : {})) {
    const regionBaseline = regionBaselines?.[region]?.shares;
    if (!regionBaseline || !isRecord(values)) {
      return { ok: false, reason: `The ${region} regional inputs cannot be safely compacted.` };
    }
    regional[region] = sparseAbsoluteOverrides(values, regionBaseline);
    if (!regional[region]) return { ok: false, reason: 'The ' + region + ' vote-share vector is incomplete or invalid.' };
  }
  if (Object.keys(regional).length) compact.regionalShareOverrides = regional;
  if (isRecord(scenario.seatOverrides)) {
    if (seatIds?.length && Object.keys(scenario.seatOverrides).some((id) => !seatIds.includes(String(id)))) {
      return { ok: false, reason: 'A local override references a constituency outside the pinned results.' };
    }
    compact.seatOverrides = copyRecord(scenario.seatOverrides);
  }
  if (scenario.party) compact.party = String(scenario.party);
  if (Number.isFinite(Number(scenario.swing))) compact.swing = Number(scenario.swing);
  if (scenario.runName) compact.runName = String(scenario.runName);
  if (scenario.source) compact.source = copyRecord(scenario.source);
  if (Array.isArray(scenario.assumptions)) compact.assumptions = scenario.assumptions.map(String);
  if (scenario.methodVersion) compact.methodVersion = String(scenario.methodVersion);
  if (scenario.eligibilityPolicy) compact.eligibilityPolicy = String(scenario.eligibilityPolicy);
  const runs = Array.isArray(scenario.comparisonRuns) ? scenario.comparisonRuns.slice(-2) : [];
  if (runs.length) {
    const compactRuns = runs.map((run) => compactRun(run, baselineByGeography, regionBaselines, releaseId, releaseHash, seatIds));
    if (compactRuns.some((run) => !run)) {
      return { ok: false, reason: 'A named run is missing its matching release pin or replayable inputs.' };
    }
    compact.comparisonRuns = compactRuns;
  }
  if (scenario.electionNight) {
    const game = compactElectionNight(scenario.electionNight, releaseId, releaseHash, seatIds);
    if (!game) return { ok: false, reason: 'The Election Night inputs do not match this pinned release.' };
    compact.electionNight = game;
  }
  return { ok: true, value: compact };
}

export function expandScenarioFromShare(scenario, {
  baselineByGeography = {}, regionBaselines = {}, releaseId = '', releaseHash = '', seatIds = [],
} = {}) {
  if (!isRecord(scenario)) {
    return { ok: true, value: scenario, compact: false };
  }
  if (scenario.shareEncoding && scenario.shareEncoding !== SCENARIO_SHARE_ENCODING) {
    return { ok: false, reason: 'This scenario uses an unsupported input format.' };
  }
  if (!scenario.shareEncoding) return { ok: true, value: scenario, compact: false };
  if (!releaseId || !releaseHash || scenario.dataReleaseId !== releaseId || scenario.dataReleaseHash !== releaseHash) {
    return { ok: false, reason: 'The pinned scenario baseline is unavailable.' };
  }
  const baseline = baselineByGeography?.[scenario.geography || 'GB']?.shares;
  if (!baseline) return { ok: false, reason: 'The pinned scenario geography is unavailable.' };
  const requestedOverrides = isRecord(scenario.requestedShareOverrides) ? scenario.requestedShareOverrides : {};
  if (Object.keys(requestedOverrides).some((party) => !Object.hasOwn(baseline, party)
    || String(requestedOverrides[party]).trim() === ''
    || !Number.isFinite(Number(requestedOverrides[party])))) {
    return { ok: false, reason: 'The linked national vote-share inputs are invalid for this release.' };
  }
  if (Array.isArray(seatIds) && isRecord(scenario.seatOverrides)) {
    const available = new Set(seatIds.map(String));
    const missing = Object.keys(scenario.seatOverrides).filter((id) => !available.has(String(id)));
    if (missing.length) return { ok: false, reason: 'This replay references constituency IDs absent from its pinned result file.' };
  }
  const regional = {};
  for (const [region, values] of Object.entries(isRecord(scenario.regionalShareOverrides) ? scenario.regionalShareOverrides : {})) {
    const regionBaseline = regionBaselines?.[region]?.shares;
    if (!regionBaseline || !isRecord(values)) return { ok: false, reason: `The pinned ${region} baseline is unavailable.` };
    if (Object.keys(values).some((party) => !Object.hasOwn(regionBaseline, party)
      || String(values[party]).trim() === '' || !Number.isFinite(Number(values[party])))) {
      return { ok: false, reason: 'The linked ' + region + ' vote-share inputs are invalid for this release.' };
    }
    regional[region] = { ...regionBaseline, ...values };
  }
  const expanded = { ...scenario };
  delete expanded.shareEncoding;
  delete expanded.requestedShareOverrides;
  delete expanded.regionalShareOverrides;
  if (isRecord(scenario.requestedShareOverrides)) expanded.requestedShares = { ...baseline, ...scenario.requestedShareOverrides };
  expanded.regionalShares = regional;
  return { ok: true, value: expanded, compact: true };
}
