import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import SeatPanel from './components/SeatPanel';
import Overview from './components/Overview';
import { CensusOverview } from './components/CensusPanel';
import { resultRows, useDataFile, useDataFiles, useDataset, useResearchReplay } from './hooks/useData';
import { readShareState, writeShareState, downloadCsv, publicResearchUrl } from './lib/share';
import { calculateBaselineShares, PARTY_SCENARIO_METHOD, simulatePartyShareScenario, isCompleteShareVector } from './lib/multi-party-scenario';
import { canonicalPartyName } from './lib/parties.mjs';
import { redactPrivateScenarioFromShare } from './lib/private-scenario';
import { censusSeries, pairedSeries, resultMeasures } from './lib/census';
import { compactScenarioForShare, expandScenarioFromShare, SCENARIO_SHARE_ENCODING } from './lib/scenario-share';
import { ELECTION_LAB_MODEL_VERSION, ELECTION_LAB_RELEASE_ID } from './lib/election-lab.mjs';
import { buildComparison, filterComparisonPairs, DEFAULT_COMPARISON_FILTERS, COMPARISON_SORTS, comparisonAreas, downloadComparisonCsv } from './lib/comparison';
import { filterComparisonChoices, resolveComparisonChoice } from './lib/comparison-compatibility';
import { addResearchPlace } from './lib/research-workspace';

import { ELECTION_LAB_SENSITIVITY_VERSION } from './lib/election-lab-sensitivity.mjs';
import { Dialog, Header, Actions, TITLES, Toast } from './components/Workspace';
import { PARTY_TOTALS_STATE, RESEARCH_METHODS } from './lib/research-methods.mjs';
import TeamsPage from './components/TeamsPage';
import { ResearchSession } from './lib/research-session';
import { ArrowLeft, Download, LockKeyhole } from 'lucide-react';
import AtlasMap, { mapModes } from './components/AtlasMap';
import ExplorerFilters, { activeRanges } from './components/ExplorerFilters';
import { readExplorerFilters, searchSeats, seatSearchIndex, selectSeats, summariseSeats } from './lib/explorer';
import '@fontsource-variable/public-sans';
import './App.css';
import './tools.css';
import './components/ProductPage.css';

const SeatList = lazy(() => import('./components/SeatList'));
const ComparisonMaps = lazy(() => import('./components/ComparisonMaps'));
const ElectionLab = lazy(() => import('./components/ElectionLab'));
const ScenarioLab = lazy(() => import('./components/ScenarioLab'));
const PollingPanel = lazy(() => import('./components/PollingPanel'));
const BacktestPanel = lazy(() => import('./components/BacktestPanel'));
const DiscoveryPanel = lazy(() => import('./components/DiscoveryPanel'));
const ComparePanel = lazy(() => import('./components/ComparePanel'));
const Correlate = lazy(() => import('./components/Correlate'));
const AccessPortal = lazy(() => import('./components/AccessPortal'));
const PricingPage = lazy(() => import('./components/PricingPage'));
const ProductPage = lazy(() => import('./components/ProductPage'));
const AdminPortal = lazy(() => import('./components/AdminPortal'));
const PrivateScenarioLibrary = lazy(() => import('./components/PrivateScenarioLibrary'));
const HistoryPanel = lazy(() => import('./components/HistoryPanel'));
const Sources = lazy(() => import('./components/Sources'));
const SavedResearch = lazy(() => import('./components/SavedResearch'));

const EXPLORER_VIEWS = ['overview', 'list', 'seat', 'history'];
const YEAR_2024 = ['discovery', 'lab', 'census', 'correlate', 'scenario', 'polling', 'backtest'];
const EMPTY = [];

function Pending({ message = 'Loading results…' }) {
  return <div role="status" className="pending"><span className="loader" />{message}</div>;
}

const currentPath = () => window.location.pathname + window.location.search;

export default function App() {
  // Opening another study starts with its own state, including on Back.
  // Private notes and projections must never follow a public navigation.
  const [session, setSession] = useState({ version: 0 });
  const start = (row, view) => setSession((prev) => ({ version: prev.version + 1, row, view }));
  return <Workspace key={session.version} initialItem={session.row} initialView={session.view} start={start} />;
}

function Workspace({ initialItem, initialView, start }) {
  const [item, setItem] = useState(initialItem?.id ? initialItem : null);
  const [routeState] = useState(() => initialItem?.state || (initialView ? { view: initialView } : readShareState()));
  const lastRoute = useRef(null);
  const address = useRef(currentPath());
  useEffect(() => {
    // Following an in-page anchor (including Skip to content) must not
    // restart a private study or throw away unsaved changes.
    const restore = () => { if (address.current !== currentPath()) start(); };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [start]);
  const [lesson, setLesson] = useState(() => routeState.classMethod || routeState.classSessionMethod ? 'assignment'
    : ['studio', 'trail'].includes(routeState.lesson) ? routeState.lesson : 'round');
  const [discoveryDate, setDiscoveryDate] = useState(routeState.discoveryDate || new Date().toISOString().slice(0, 10));
  const [pinnedDataReleaseId, setPinnedDataReleaseId] = useState(routeState.dataRelease || null);
  const [pinnedDataReleaseHash, setPinnedDataReleaseHash] = useState(routeState.dataHash || null);
  const [storyDraft, setStoryDraft] = useState(routeState.researchDraft || { question: '', caption: '', altText: '' });
  const [filters, setFilters] = useState(() => readExplorerFilters(routeState.filters || routeState));
  const [highlight, setHighlight] = useState('');
  const [page, setPage] = useState(0);
  const [saveOpen, setSaveOpen] = useState(false);
  const [backView, setBackView] = useState(initialItem ? 'saved' : 'overview');
  const [requestedElectionId, setRequestedElectionId] = useState(routeState.election || '2024');
  const [mode, setMode] = useState(routeState.mode || 'winner');
  const [partyFilter, setPartyFilter] = useState(routeState.party || null);
  const [regionFilter, setRegionFilter] = useState(routeState.region || null);
  const [selectedId, setSelectedId] = useState(routeState.seat || null);
  const [query, setQuery] = useState(routeState.q || '');
  const [tab, setTab] = useState(Object.hasOwn(TITLES, routeState.view) ? routeState.view : routeState.seat ? 'seat' : 'overview');
  const isCensus = ['census', 'correlate'].includes(tab);
  const [analysisState, setAnalysisState] = useState(() => Object.fromEntries(
    ['pollArea', 'pollDays', 'pollster', 'pollParty', 'testYear', 'testInput', 'testMethod', 'scenarioView']
      .map((key) => [key, routeState[key]])));
  const updateAnalysis = (next) => setAnalysisState((prev) => ({ ...prev, ...next }));
  const [pollDate, setPollDate] = useState(routeState.pollDate);
  const [resultMeasure, setResultMeasure] = useState(routeState.resultMeasure || 'turnout');
  const isExplorer = EXPLORER_VIEWS.includes(tab);
  const isSeat = ['seat', 'history'].includes(tab);
  const accountTab = tab === 'access' || tab === 'admin' || tab === 'pricing' || tab === 'teams' || tab === 'product';
  const [compareId, setCompareId] = useState(routeState.compare || (requestedElectionId === '2024' ? '2019-notional-2024' : ''));
  const [compareMeasure, setCompareMeasure] = useState(routeState.compareMeasure === 'votes' ? 'votes' : 'seats');
  const [comparisonView, setComparisonView] = useState(() =>
    ['overview', 'seats', 'brief'].includes(routeState.compareView) ? routeState.compareView
      : routeState.compareSeats?.length ? 'brief' : 'overview');
  const [returnElectionId, setReturnElectionId] = useState(null);
  const activeDataset = useDataset(requestedElectionId);
  const activeReleasePointer = useDataFile('research-release.json');
  const activeDataReleaseId = activeReleasePointer.data?.releaseId || null;
  const activeDataReleaseHash = activeReleasePointer.data?.contentHash || null;
  const pinnedReleaseMismatch = Boolean((pinnedDataReleaseId && activeDataReleaseId && pinnedDataReleaseId !== activeDataReleaseId)
    || (pinnedDataReleaseHash && activeDataReleaseHash && pinnedDataReleaseHash !== activeDataReleaseHash));
  const replayEnabled = ['compare', 'discovery'].includes(tab) || ((isExplorer || isCensus) && pinnedReleaseMismatch);
  const replayReleaseId = pinnedDataReleaseId || activeDataReleaseId;
  const replayReleaseHash = pinnedDataReleaseId && pinnedDataReleaseId !== activeDataReleaseId
    ? pinnedDataReleaseHash : pinnedDataReleaseHash || activeDataReleaseHash;
  const researchReplay = useResearchReplay(
    replayEnabled, replayReleaseId, replayReleaseHash,
    tab === 'discovery' ? '2024' : requestedElectionId,
    tab === 'discovery' ? '2019-notional-2024' : tab === 'compare' ? compareId : null,
  );
  const replayData = researchReplay.status === 'ready' ? researchReplay.data : null;
  const dossierReplayRequest = useResearchReplay(
    tab === 'seat' && Boolean(replayReleaseId), replayReleaseId, replayReleaseHash,
    '2024', '2019-notional-2024',
  );
  const dossierReplay = tab === 'seat' && !replayReleaseId
    ? { status: activeReleasePointer.status === 'loading' ? 'loading' : 'archive-unavailable',
      message: 'No verified research release is currently available for this seat dossier.' }
    : dossierReplayRequest;
  const effectiveDataReleaseId = replayData?.release.releaseId || pinnedDataReleaseId || activeDataReleaseId;
  const effectiveDataReleaseHash = replayData?.release.contentHash || replayReleaseHash;
  const replayDataset = replayData ? {
    manifest: replayData.manifest, election: replayData.election, electionId: replayData.election.id,
    seats: resultRows(replayData.seats), summary: replayData.summary, boundaries: replayData.boundaries,
    status: 'ready', error: null,
  } : null;
  const activeViewDataset = replayDataset || activeDataset;
  const { manifest, election, electionId, seats, summary, boundaries, status, error } = activeViewDataset;
  const shareElectionId = tab === 'discovery' ? '2024' : replayEnabled ? (replayData?.election.id || requestedElectionId) : (electionId || requestedElectionId);
  const discoverySeats = replayData ? resultRows(replayData.seats) || [] : [];
  const discoveryCurrentResults = replayData?.seats || null;
  const discoveryNotionalResults = replayData?.comparisonSeats || null;
  const discoveryStatus = tab !== 'discovery' ? 'idle'
    : researchReplay.status === 'ready' ? 'ready'
      : ['archive-unavailable', 'invalid-release', 'invalid-data'].includes(researchReplay.status) ? 'error' : 'loading';
  const releaseSensitiveTab = ['compare', 'discovery', 'lab', 'scenario', 'polling', 'backtest'].includes(tab);
  const [labState, setLabState] = useState(() => routeState.lab || {
    releaseId: ELECTION_LAB_RELEASE_ID,
    modelVersion: ELECTION_LAB_MODEL_VERSION,
    assumptionSetId: ELECTION_LAB_MODEL_VERSION,
    region: 'UK',
  });
  const [privateMode, setPrivateMode] = useState(Boolean(initialItem && !initialItem.local));
  const labFileRequests = tab === 'lab' ? [
    { id: 'manifest', path: 'lab-releases/v1/manifest.json' },
    { id: 'declared', path: 'lab-releases/v1/2024.json' },
    { id: 'notional', path: 'lab-releases/v1/2019-notional-2024.json' },
    { id: 'geometry', path: 'lab-releases/v1/2024-boundaries.geojson' },
  ] : [];
  const labFiles = useDataFiles(labFileRequests);
  const [compareSelectedIds, setCompareSelectedIds] = useState(() => routeState.compareSeats || []);
  const [compatibleComparisonsOnly, setCompatibleComparisonsOnly] = useState(routeState.compareCompatible === '1');
  const [comparisonFilters, setComparisonFilters] = useState({
    ...DEFAULT_COMPARISON_FILTERS, area: routeState.compareArea || '',
    changesOnly: routeState.view === 'compare' && routeState.compareChanges !== '0', query: routeState.compareQuery || '',
    sort: COMPARISON_SORTS[routeState.compareSort] ? routeState.compareSort : 'name',
  });
  const [scenario, setScenario] = useState(() => routeState.scenario || {
    method: 'uniform-party-delta-v1',
    geography: 'GB',
    requestedShares: null,
    source: { kind: 'manual', id: 'manual', label: 'Manual scenario' },
    assumptions: [
      'National share changes are applied as equal percentage-point deltas wherever each party stood.',
      'Local shares are clipped at zero and rescaled across declared candidates; no candidate entrants, tactical shifts, turnout changes or local evidence are modelled.',
      'Northern Ireland is held at baseline and excluded from this GB scenario.',
    ],
    ...((routeState.swing !== undefined || routeState.swingParty) ? {
      party: routeState.swingParty || 'Labour',
      swing: Math.max(-15, Math.min(15, Number(routeState.swing) || 0)),
    } : {}),
  });
  const unsupportedScenarioEncoding = Boolean(routeState.scenario?.shareEncoding
    && routeState.scenario.shareEncoding !== SCENARIO_SHARE_ENCODING);
  const [scenarioReplayReady, setScenarioReplayReady] = useState(
    !routeState.scenario?.shareEncoding || unsupportedScenarioEncoding,
  );
  const [scenarioReplayError, setScenarioReplayError] = useState(
    unsupportedScenarioEncoding ? 'This scenario link uses an unsupported input format.' : '',
  );
  const scenarioReplayRestoreAttempted = useRef(false);
  const legacyScenarioConverted = useRef(Boolean(routeState.scenario?.requestedShares));
  const [projection, setProjection] = useState(routeState.projection === '1');
  const [manualCopy, setManualCopy] = useState('');
  const [shareStatus, setShareStatus] = useState('');
  const [scenarioShareError, setScenarioShareError] = useState('');
  const scenarioDescriptor = manifest?.elections?.find((item) => item.id === '2024') || null;
  const scenarioFile = useDataFile((['scenario', 'polling'].includes(tab) && electionId !== '2024') ? scenarioDescriptor?.resultsFile : null);
  const scenarioBaseSeats = projection || tab === 'scenario' || tab === 'polling' || routeState.scenario || routeState.swing
    ? electionId === '2024' ? seats : resultRows(scenarioFile.data) : null;
  const scenarioBaselineSet = useMemo(() => {
    const seatsForScenario = scenarioBaseSeats || [];
    const byGeography = Object.fromEntries(['GB', 'UK', 'NI'].map((geography) => [
      geography, calculateBaselineShares(seatsForScenario, { geography }),
    ]));
    const regional = Object.fromEntries(['England', 'Scotland', 'Wales'].map((region) => {
      const result = calculateBaselineShares(seatsForScenario, { geography: 'GB', region });
      return [region, {
        ...result,
        shares: Object.fromEntries(Object.keys(byGeography.GB.shares).map((party) => [party, result.shares[party] || 0])),
      }];
    }));
    return { byGeography, regional };
  }, [scenarioBaseSeats]);
  useEffect(() => {
    if (scenarioReplayRestoreAttempted.current || routeState.scenario?.shareEncoding !== SCENARIO_SHARE_ENCODING) return;
    if (!scenarioBaseSeats?.length || !activeDataReleaseId || !activeDataReleaseHash) return;
    scenarioReplayRestoreAttempted.current = true;
    if (routeState.dataRelease !== activeDataReleaseId || routeState.dataHash !== activeDataReleaseHash) {
      setScenarioReplayError('This scenario is pinned to a different data release. Its original inputs are not available here, so newer results have not been substituted.');
      setScenarioReplayReady(true);
      return;
    }
    const restored = expandScenarioFromShare(routeState.scenario, {
      baselineByGeography: scenarioBaselineSet.byGeography,
      regionBaselines: scenarioBaselineSet.regional,
      releaseId: activeDataReleaseId,
      releaseHash: activeDataReleaseHash,
      seatIds: scenarioBaseSeats.map((seat) => seat.id),
    });
    if (!restored.ok) {
      setScenarioReplayError(restored.reason || 'The linked scenario inputs could not be replayed.');
      setScenarioReplayReady(true);
      return;
    }
    setScenario(restored.value);
    setScenarioReplayReady(true);
  }, [routeState.scenario, routeState.dataRelease, routeState.dataHash, scenarioBaseSeats, scenarioBaselineSet, activeDataReleaseId, activeDataReleaseHash]);
  const scenarioGeography = scenario.geography || 'GB';
  const scenarioBaseline = scenarioBaselineSet.byGeography[scenarioGeography] || scenarioBaselineSet.byGeography.GB;
  const pollsFile = useDataFile(['polling', 'backtest', 'lab', 'compare'].includes(tab) ? 'polls.json' : null);
  const snapshotDate = pollDate || pollsFile.data?.updatedAt;
  const analysisProps = { options: analysisState, update: updateAnalysis };
  const backtestIds = ['2010', '2015', '2017', '2019', '2019-notional-2024', '2024'];
  const backtestRequests = tab === 'backtest' ? backtestIds.map((id) => {
    const item = manifest?.elections?.find((row) => row.id === id);
    return item ? { id, path: item.resultsFile } : null;
  }).filter(Boolean) : [];
  const backtestFiles = useDataFiles(backtestRequests);
  const scenarioShares = scenario.requestedShares || scenarioBaseline.shares;
  const scenarioParties = Object.keys(scenarioBaseline.shares);
  const scenarioComplete = isCompleteShareVector(scenarioShares, scenarioParties)
    && Object.values(scenario.regionalShares || {}).every((shares) => isCompleteShareVector(shares, scenarioParties));
  const scenarioProjection = useMemo(() => {
    if (!projection && tab !== 'scenario') return { seats: EMPTY, error: '' };
    if (!scenarioReplayReady) return { seats: [], error: 'Waiting for the pinned scenario inputs to load.' };
    if (scenarioReplayError) return { seats: [], error: scenarioReplayError };
    if (!scenarioComplete) return { seats: [], error: 'Enter complete party shares totalling 100% before applying this scenario.' };
    try {
      return {
        seats: simulatePartyShareScenario(scenarioBaseSeats || [], {
          requestedShares: scenarioShares,
          baselineShares: scenarioBaseline,
          geography: scenarioGeography,
          regionalShares: scenario.regionalShares || {},
          regionalBaselineShares: scenarioBaselineSet.regional,
          seatOverrides: scenario.seatOverrides || {},
          method: scenario.method || PARTY_SCENARIO_METHOD,
        }),
        error: '',
      };
    } catch (error) {
      return { seats: [], error: error.message || 'The selected allocation method could not fit these inputs.' };
    }
  }, [projection, tab, scenarioComplete, scenarioReplayReady, scenarioReplayError, scenarioBaseSeats, scenarioShares, scenarioBaseline, scenarioGeography, scenario.regionalShares, scenario.seatOverrides, scenario.method, scenarioBaselineSet.regional]);
  const scenarioSeats = scenarioProjection.seats;
  const scenarioError = scenarioProjection.error;
  const projectionAvailable = projection && !scenarioError && electionId === '2024' && Boolean(scenarioSeats.length);

  useEffect(() => {
    if (legacyScenarioConverted.current || !Object.keys(scenarioBaseline.shares || {}).length) return;
    legacyScenarioConverted.current = true;
    if (routeState.scenario || !Number(scenario.swing) || !scenario.party) return;
    const party = canonicalPartyName(scenario.party);
    const baselineShare = Number(scenarioBaseline.shares[party]);
    if (!Number.isFinite(baselineShare)) return;
    const targetShare = Math.max(0, Math.min(100, baselineShare + Number(scenario.swing)));
    const otherTotal = 100 - baselineShare;
    const remaining = 100 - targetShare;
    const requestedShares = Object.fromEntries(Object.entries(scenarioBaseline.shares).map(([name, value]) => [
      name, name === party ? targetShare : otherTotal > 0 ? value * remaining / otherTotal : value,
    ]));
    setScenario({
      method: 'uniform-party-delta-v1', geography: 'GB', requestedShares,
      source: { kind: 'legacy-link', id: 'uniform-swing', label: 'Converted legacy swing link' },
      assumptions: ['Legacy one-party swing link converted to a complete national share vector; other parties are rescaled proportionally.'],
    });
  }, [scenarioBaseline, routeState.scenario, scenario.swing, scenario.party]);

  const historyRequests = tab === 'history'
    ? (manifest?.elections || [])
      .filter((item) => item.boundarySetId === election?.boundarySetId && item.id !== electionId)
      .map((item) => ({ id: item.id, path: item.resultsFile }))
    : [];
  const historyFiles = useDataFiles(historyRequests);
  const crosswalkCatalog = manifest?.crosswalks || (manifest?.boundaryCrosswalkFile ? [{
    id: 'legacy-boundary-crosswalk', file: manifest.boundaryCrosswalkFile,
  }] : []);
  const historyCrosswalkDescriptors = tab === 'history'
    ? crosswalkCatalog.filter((item) => (
      (!item.fromBoundarySetId && !item.toBoundarySetId)
      || item.fromBoundarySetId === election?.boundarySetId
      || item.toBoundarySetId === election?.boundarySetId
    ))
    : [];
  const historyCrosswalkFiles = useDataFiles(historyCrosswalkDescriptors.map(({ id, file }) => ({ id, path: file })));
  const comparisonDescriptor = manifest?.elections?.find((item) => item.id === compareId) || null;

  const comparisonBoundaries = replayData?.comparisonBoundaries;
  const comparisonSeats = resultRows(replayData?.comparisonSeats);
  const comparisonError = researchReplay.status === 'ready' ? null : researchReplay.message;
  const comparisonModel = useMemo(() => buildComparison(seats, comparisonSeats, election, comparisonDescriptor, comparisonFilters.area),
    [seats, comparisonSeats, election, comparisonDescriptor, comparisonFilters.area]);
  const comparisonPairs = useMemo(() => filterComparisonPairs(comparisonModel.pairs, comparisonFilters), [comparisonModel, comparisonFilters]);
  const comparisonSection = comparisonModel.sameBoundaries ? comparisonView : 'overview';
  // A report may include seats from more than one area. Scope the maps and
  // list by the current area without losing existing briefing selections.
  const allPairs = useMemo(() => comparisonFilters.area && comparisonModel.sameBoundaries
    ? buildComparison(seats, comparisonSeats, election, comparisonDescriptor).pairs : comparisonModel.pairs,
    [seats, comparisonSeats, election, comparisonDescriptor, comparisonModel, comparisonFilters.area]);
  const briefPairs = useMemo(() => compareSelectedIds.map((id) => allPairs.find(({ current }) => current.id === id)).filter(Boolean),
    [allPairs, compareSelectedIds]);
  useEffect(() => {
    if (comparisonSeats && comparisonFilters.area && !comparisonAreas(seats, comparisonSeats).includes(comparisonFilters.area)) {
      setComparisonFilters((value) => ({ ...value, area: '' }));
    }
  }, [seats, comparisonSeats, comparisonFilters.area]);


  const projectedSeats = useMemo(() => scenarioSeats.map((s) => ({
    ...s,
    resultType: s.scenarioWinnerChanged ? 'gain' : 'hold',
    gainedFrom: s.scenarioWinnerChanged ? s.scenarioBaselineParty : null,
    result: s.scenarioWinnerChanged ? 'Gain from ' + s.scenarioBaselineParty : 'Hold',
  })), [scenarioSeats]);
  const displaySeats = projectionAvailable ? projectedSeats : seats || EMPTY;
  const metrics = summary?.census?.metrics || EMPTY;
  const modes = useMemo(() => mapModes(election || {}, metrics), [election, metrics]);
  const seatsById = useMemo(() => new Map((seats || EMPTY).map((s) => [s.id, s])), [seats]);
  const selected = isSeat ? seatsById.get(selectedId) : null;
  const scenarioSeat = projectionAvailable ? displaySeats.find((s) => s.id === selectedId) : null;
  const index = useMemo(() => seatSearchIndex(displaySeats), [displaySeats]);
  const search = useMemo(() => searchSeats(index, query, filters.searchIn), [index, query, filters.searchIn]);
  const measure = metrics.find((item) => item.seatKey === filters.measure);
  const unfiltered = useMemo(() => summariseSeats(displaySeats, summary, projectionAvailable), [displaySeats, summary, projectionAvailable]);
  const scoped = Boolean(partyFilter || regionFilter || search.ids || activeRanges(filters, measure).some(Boolean));
  const listSeats = useMemo(() => selectSeats(displaySeats, {
    party: partyFilter, region: regionFilter, filters, search, mode, metric: measure,
  }), [displaySeats, partyFilter, regionFilter, filters, search, mode, measure]);
  const results = useMemo(() => scoped ? summariseSeats(listSeats, summary, projectionAvailable) : unfiltered,
    [scoped, listSeats, summary, projectionAvailable, unfiltered]);
  const censusMetric = metrics.find((m) => mode === 'census:' + m.seatKey) || measure || metrics[0];
  const outcomes = resultMeasures(isCensus ? unfiltered.parties : []);
  const outcome = tab === 'correlate' ? outcomes.find((item) => item.key === resultMeasure) || outcomes[0] : null;
  const points = isCensus ? pairedSeries(censusSeries(censusMetric, listSeats), outcome) : [];
  const state = { mode, party: partyFilter, region: regionFilter, filters, query };

  useEffect(() => {
    if (status !== 'ready' || (replayEnabled && !replayData)) return;
    if (electionId && electionId !== requestedElectionId) setRequestedElectionId(electionId);
    if (isSeat && !selected) { setSelectedId(null); setTab('overview'); }
    if (partyFilter && !displaySeats.some((s) => s.partyGroup === partyFilter)) setPartyFilter(null);
    if (regionFilter && !displaySeats.some((s) => s.region === regionFilter || s.country === regionFilter)) setRegionFilter(null);
    if (!modes.some((item) => item.id === mode)) setMode('winner');
    if (filters.measure && !measure) setFilters((old) => readExplorerFilters({ ...old, measure: '' }));
    const next = resolveComparisonChoice(manifest?.elections || [], election, compareId, compatibleComparisonsOnly);
    if (tab === 'compare' && compareId !== next) setCompareId(next);
  }, [electionId, requestedElectionId, status, isSeat, selected, displaySeats, partyFilter, regionFilter, modes, mode,
    tab, compareId, manifest, election, compatibleComparisonsOnly, filters, measure, replayData, replayEnabled]);

  useEffect(() => {
    if (YEAR_2024.includes(tab) && requestedElectionId !== '2024') {
      setRequestedElectionId('2024');
      setSelectedId(null);
      setProjection(false);
    }
    setHighlight('');
    setSaveOpen(false);
    document.getElementById('content')?.scrollTo?.(0, 0);
  }, [tab, requestedElectionId]);

  useEffect(() => {
    document.title = privateMode ? 'Private session | GennyTracks'
      : (selected?.name || TITLES[tab]) + (isExplorer && election ? ' · ' + election.label : '') + ' | GennyTracks';
  }, [tab, selected, election, isExplorer, privateMode]);

  useEffect(() => {
    if (!shareStatus) return undefined;
    const timer = setTimeout(() => setShareStatus(''), 3200);
    return () => clearTimeout(timer);
  }, [shareStatus]);
  useEffect(() => {
    if (!pinnedDataReleaseId && activeDataReleaseId) setPinnedDataReleaseId(activeDataReleaseId);
    if (!pinnedDataReleaseHash && activeDataReleaseHash
      && (!pinnedDataReleaseId || pinnedDataReleaseId === activeDataReleaseId)) setPinnedDataReleaseHash(activeDataReleaseHash);
  }, [pinnedDataReleaseId, activeDataReleaseId, pinnedDataReleaseHash, activeDataReleaseHash]);

  useEffect(() => {
    if (privateMode) {
      writeShareState(redactPrivateScenarioFromShare({ view: tab }, true));
      lastRoute.current = null;
      address.current = currentPath();
      return;
    }
    const includeScenario = tab === 'scenario' || projection;
    if (includeScenario && (!scenarioReplayReady || scenarioReplayError)) {
      setScenarioShareError(scenarioReplayError || 'The pinned scenario is still loading; try sharing again when it is ready.');
      return;
    }
    if (includeScenario && !scenarioComplete) {
      setScenarioShareError('Complete the party shares before copying this scenario.');
      return;
    }
    const compactScenario = includeScenario ? compactScenarioForShare(scenario, {
      baselineByGeography: scenarioBaselineSet.byGeography,
      regionBaselines: scenarioBaselineSet.regional,
      releaseId: effectiveDataReleaseId,
      releaseHash: effectiveDataReleaseHash,
      seatIds: (scenarioBaseSeats || []).map((seat) => seat.id),
    }) : { ok: true, value: null };
    if (!compactScenario.ok) {
      setScenarioShareError(compactScenario.reason || 'This scenario cannot be represented in a replay link.');
      return;
    }
    setScenarioShareError('');
    const includeFilters = isExplorer || isCensus;
    const shareState = {
      ...analysisState, pollDate: snapshotDate,
      resultMeasure: outcome?.key,
      election: shareElectionId, seat: isSeat ? selectedId : null,
      ...(includeFilters ? { mode, party: partyFilter, region: regionFilter, filters, query } : {}),
      view: tab, compare: tab === 'compare' ? compareId : null,
      compareSeats: ['compare', 'list'].includes(tab) ? compareSelectedIds : null,
      compareCompatible: tab === 'compare' && compatibleComparisonsOnly,
      compareView: comparisonView, compareMeasure,
      swingParty: tab === 'scenario' || projection ? scenario.party : null,
      swing: tab === 'scenario' || projection ? scenario.swing : null,
      scenario: includeScenario ? compactScenario.value : null,
      lab: tab === 'lab' ? labState : null,
      dataReleaseId: effectiveDataReleaseId,
      dataReleaseHash: effectiveDataReleaseHash,
      lesson, assignment: routeState,
      discoveryDate: tab === 'discovery' ? discoveryDate : null,
      projection: projectionAvailable, comparisonFilters: tab === 'compare' ? comparisonFilters : null,
    };
    // Back/Forward navigates pages and constituencies without replaying every keystroke.
    const subpage = { discovery: lesson, compare: comparisonView,
      lab: labState.section || (labState.journey ? 'guide' : 'systems'),
      scenario: analysisState.scenarioView || (scenario.electionNight ? 'night' : 'shares') }[tab];
    const route = [tab, subpage, isSeat ? selectedId : ''].join('/');
    writeShareState(shareState, Boolean(lastRoute.current && lastRoute.current !== route));
    lastRoute.current = route;
    address.current = currentPath();
  }, [routeState, lesson, analysisState, snapshotDate, filters, isExplorer, isSeat, isCensus, outcome?.key, shareElectionId, requestedElectionId, mode, partyFilter, regionFilter, selectedId, tab, compareId, query, scenario, scenarioComplete, projection, projectionAvailable, comparisonFilters, comparisonView, compareMeasure, compatibleComparisonsOnly, compareSelectedIds, labState, privateMode, effectiveDataReleaseId, effectiveDataReleaseHash, discoveryDate, scenarioBaselineSet, scenarioBaseSeats, scenarioReplayReady, scenarioReplayError]);


  const openCurrent = () => {
    setPinnedDataReleaseId(activeDataReleaseId);
    setPinnedDataReleaseHash(activeDataReleaseHash);
  };
  const resetFilters = () => {
    setFilters({});
    setPartyFilter(null);
    setRegionFilter(null);
    setQuery('');
    setPage(0);
    setHighlight('');
  };
  const changeElection = (id) => {
    if (id === requestedElectionId) return;
    resetFilters();
    setSelectedId(null);
    setCompareSelectedIds([]);
    setComparisonView('overview');
    setMode('winner');
    setProjection(false);
    setRequestedElectionId(id);
    const target = manifest?.elections.find((item) => item.id === id);
    setCompareId(resolveComparisonChoice(manifest?.elections || [], target, '', compatibleComparisonsOnly));
    if (isSeat) setTab('overview');
  };
  const navigate = (next) => {
    if (YEAR_2024.includes(next) && electionId !== '2024') changeElection('2024');
    if (!EXPLORER_VIEWS.includes(next) && next !== 'scenario') setProjection(false);
    if (next === 'overview' && tab === 'overview') { resetFilters(); setMode('winner'); }
    setTab(next);
  };
  const update = (next) => {
    if ('party' in next) setPartyFilter(next.party);
    if ('region' in next) setRegionFilter(next.region);
    if ('query' in next) setQuery(next.query);
    if ('mode' in next) setMode(next.mode);
    if (next.filters) setFilters(readExplorerFilters(next.filters));
    setPage(0);
    setHighlight('');
    if (isSeat) setTab('overview');
  };
  const select = (seat, year = electionId) => {
    if (!seat) return;
    if (!isSeat) { setBackView(tab); setReturnElectionId(electionId); }
    if (year !== electionId || (!isExplorer && !isCensus)) {
      setRequestedElectionId(year);
      resetFilters();
      setProjection(false);
    }
    setSelectedId(seat.id);
    setTab('seat');
  };
  const compareCohort = (ids) => {
    const preferred = resolveComparisonChoice(manifest.elections, election, '', false);
    setProjection(false);
    setCompatibleComparisonsOnly(false);
    setCompareId(preferred);
    setComparisonFilters({ ...DEFAULT_COMPARISON_FILTERS, changesOnly: false });
    setCompareSelectedIds([...new Set(ids)].slice(0, 5));
    setComparisonView('brief');
    setTab('compare');
  };
  const historyElections = manifest?.elections || [];
  const comparisonChoices = filterComparisonChoices(historyElections, election, compatibleComparisonsOnly);
  const canMatchSeats = !projectionAvailable && comparisonChoices.some((item) => item.boundaryCompatible);
  const historyResultSets = historyElections.map((item) => (
    item.id === electionId ? seats : resultRows(historyFiles.data[item.id]) || []
  ));
  const historyCrosswalks = historyCrosswalkDescriptors.map((item) => {
    const data = historyCrosswalkFiles.data[item.id];
    return data ? { ...item, ...data } : null;
  }).filter(Boolean);
  const handleCopyLink = async () => {
    if (scenarioShareError) {
      setShareStatus('Link unavailable: ' + scenarioShareError);
      return;
    }
    try {
      await navigator.clipboard.writeText(publicResearchUrl());
      setShareStatus('Link copied');
    } catch (copyError) {
      setManualCopy(publicResearchUrl());
    }
  };

  const handleShareLink = async () => {
    if (scenarioShareError) {
      setShareStatus('Link unavailable: ' + scenarioShareError);
      return;
    }
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'GennyTracks',
          text: `Explore the ${election?.label || election?.year} UK general election by place.`,
          url: publicResearchUrl(),
        });
        return;
      } catch (shareError) {
        if (shareError?.name === 'AbortError') return;
      }
    }
    await handleCopyLink();
  };

  const openDiscovery = () => {
    setRequestedElectionId('2024');
    setProjection(false);
    navigate('discovery');
  };
  const openDiscoverySeat = (id) => {
    resetFilters();
    if (!isSeat) setBackView(tab);
    setRequestedElectionId('2024');
    setSelectedId(id);
    setPartyFilter(null);
    setRegionFilter(null);
    setProjection(false);
    setTab('seat');
  };
  const openDiscoveryCompare = (ids) => {
    setRequestedElectionId('2024');
    setCompareId('2019-notional-2024');
    setComparisonFilters({ ...DEFAULT_COMPARISON_FILTERS, changesOnly: false });
    setCompareSelectedIds([...new Set(ids)].slice(0, 5));
    setComparisonView('brief');
    setTab('compare');
  };
  const openDiscoveryLab = () => {
    setRequestedElectionId('2024');
    setProjection(false);
    setTab('lab');
  };
  const openPrivateSave = (row) => {
    if (row?.state && Object.hasOwn(TITLES, row.state.view)) start(row);
  };
  const researchSession = {
    item, privateMode, navigate,
    startPrivate: () => start({ state: { view: 'overview' } }),
    onSaved: (row) => {
      setItem(row);
      if (!row.local) setPrivateMode(true);
    },
    onDeleted: (id) => { if (id === item?.id) setItem(null); },
  };

  const censusProps = {
    seats: listSeats,
    onChange: (key) => setMode('census:' + key),
    onView: (next) => {
      if (censusMetric) setMode('census:' + censusMetric.seatKey);
      if (next === 'list') { setFilters({ ...filters, order: 'metric', desc: '1' }); setPage(0); }
      navigate(next);
    },
  };
  const censusPanel = <CensusOverview {...censusProps} current={censusMetric?.seatKey} summary={summary} onSelectSeat={select} />;
  const correlatePanel = <Correlate {...censusProps} points={points} metrics={metrics} metric={censusMetric}
    outcomes={outcomes} outcome={outcome} onOutcome={setResultMeasure} onSelect={select} />;
  const historyPanel = <HistoryPanel
    seat={selected}
    election={election}
    elections={historyElections}
    boundarySets={manifest?.boundarySets || []}
    resultSets={historyResultSets}
    crosswalks={historyCrosswalks}
    onSelectElection={(id) => { resetFilters(); setProjection(false); setMode('winner'); setRequestedElectionId(id); setTab('seat'); }}
    onSelectPlace={(id, boundarySetId) => {
      const linkedElection = historyElections
        .filter((item) => item.boundarySetId === boundarySetId)
        .sort((a, b) => b.year - a.year || Number(a.isNotional) - Number(b.isNotional))[0];
      if (!linkedElection) return;
      resetFilters();
      setMode('winner');
      setProjection(false);
      setSelectedId(id);
      setRequestedElectionId(linkedElection.id);
      setTab('history');
    }}
  />;
  const scenarioPanel = <ScenarioLab {...analysisProps}
    election={scenarioDescriptor}
    seats={scenarioBaseSeats || []}
    baseline={scenarioBaseline}
    regionBaselines={scenarioBaselineSet.regional}
    baselineByGeography={scenarioBaselineSet.byGeography}
    dataReleaseId={effectiveDataReleaseId}
    dataReleaseHash={effectiveDataReleaseHash}
    scenario={scenario}
    scenarioSeats={scenarioSeats}
    onChange={setScenario}
    onApply={(enabled) => { setProjection(enabled); if (enabled) { setMode('winner'); resetFilters(); setTab('overview'); } }}
    applied={projectionAvailable}
    canApplyMap={electionId === '2024'}
    scenarioError={scenarioError}
    onSelectSeat={(seat) => { resetFilters(); setBackView('scenario'); setSelectedId(seat?.id || null); setProjection(true); setMode('winner'); setTab('seat'); }}
  />;
  const pollingPanel = <PollingPanel
    {...analysisProps} data={pollsFile.data}
    scenarioBaseline={scenarioBaselineSet.byGeography.GB}
    onUseScenario={(nextScenario) => { setScenario(nextScenario); updateAnalysis({ scenarioView: 'shares' }); setProjection(false); setTab('scenario'); }}
  />;
  const backtestPanel = <BacktestPanel {...analysisProps} elections={historyElections} files={backtestFiles.data}
    polls={pollsFile.data} dataRelease={effectiveDataReleaseId} onSeat={(id, year) => {
      resetFilters();
      setRequestedElectionId(year);
      setSelectedId(id);
      setProjection(false);
      setBackView('backtest');
      setTab('seat');
    }} />;
  const labPanel = <>
    <ElectionLab
      data={labFiles.data}
      researchReleaseId={effectiveDataReleaseId} researchReleaseHash={effectiveDataReleaseHash}
      status={labFiles.status}
      error={labFiles.error}
      pollsData={pollsFile.data}
      pollsStatus={pollsFile.status}
      pollsError={pollsFile.error}
      state={labState}
      onStateChange={setLabState}
      onAddToCompare={(id) => {
        setRequestedElectionId('2024');
        setCompareId('2019-notional-2024');
        setComparisonFilters(DEFAULT_COMPARISON_FILTERS);
        setComparisonView('brief');
        setCompareSelectedIds((current) => addResearchPlace(current, id));
        setTab('compare');
      }}
    />
    <PrivateScenarioLibrary
      currentState={{ view: 'lab', lab: labState, dataRelease: effectiveDataReleaseId, dataHash: effectiveDataReleaseHash }}
    />
  </>;
  const discoveryPanel = discoveryStatus === 'loading'
    ? <p className="hint" role="status">Loading the pinned 2024 declared result and the published 2019 notional comparison.</p>
    : discoveryStatus === 'error'
      ? <p className="boundary-warning" role="alert">The released result files for Discovery could not be loaded. Reload to retry; missing values are not filled with zero.</p>
      : <DiscoveryPanel
        lesson={lesson} changeLesson={setLesson} assignment={routeState} privateMode={privateMode}
        boundaries={boundaries} seats={discoverySeats}
        currentResults={discoveryCurrentResults}
        notionalResults={discoveryNotionalResults}
        releaseId={effectiveDataReleaseId}
        releaseHash={effectiveDataReleaseHash || ''}
        date={discoveryDate}
        source={manifest?.sources?.find((item) => item.id === 'commons-library-2024')}
        onDateChange={(date, releaseId) => { setDiscoveryDate(date); if (releaseId) setPinnedDataReleaseId(releaseId); }}
        onOpenSeat={openDiscoverySeat}
        onCompare={openDiscoveryCompare}
        onOpenLab={openDiscoveryLab}
      />;
  const labSection = labState.section || (labState.journey ? 'guide' : 'systems');
  const labExportData = {
    manifest: labFiles.data.manifest,
    declared: labFiles.data.declared,
    notional: labFiles.data.notional,
    state: labState,
  };
  const labPinIsCurrent = labState.releaseId === labFiles.data.manifest?.releaseId
    && labState.modelVersion === labFiles.data.manifest?.modelVersion
    && labState.assumptionSetId === labFiles.data.manifest?.method?.id
    && (!labState.sensitivity || (labState.sensitivity.releaseId === labFiles.data.manifest?.releaseId
      && labState.sensitivity.baseModelVersion === labFiles.data.manifest?.modelVersion
      && labState.sensitivity.modelVersion === ELECTION_LAB_SENSITIVITY_VERSION));
  const handleExport = () => {
    if (isCensus) return downloadCsv(points.map((p) => p.seat), election, false, null, {
      metrics: [censusMetric], mode: 'census:' + censusMetric.seatKey, outcome, support: filters.support,
      search, releaseId: effectiveDataReleaseId, hash: effectiveDataReleaseHash,
    });
    if (tab === 'lab') return import('./lib/election-lab-export.mjs').then((m) => m.downloadElectionLabCsv(labExportData));
    if (tab === 'compare') {
      const brief = comparisonSection === 'brief';
      const rows = brief ? briefPairs : comparisonPairs;
      const options = comparisonSection === 'seats' ? comparisonFilters : {
        area: brief ? '' : comparisonFilters.area, totals: !brief, changesOnly: false, query: '', sort: brief ? 'selection' : '',
      };
      return downloadComparisonCsv(comparisonModel, rows, election, comparisonDescriptor,
        { ...options, releaseId: effectiveDataReleaseId, hash: effectiveDataReleaseHash });
    }
    const simulated = projectionAvailable || tab === 'scenario';
    const exportRows = tab === 'scenario' ? projectedSeats : isSeat && selected ? [scenarioSeat || selected] : listSeats;
    return downloadCsv(exportRows, tab === 'scenario' ? scenarioDescriptor : election, simulated, simulated ? { ...scenario, requestedShares: scenarioShares } : null,
      { metrics: isExplorer ? metrics : [], support: isExplorer && filters.support, search: isExplorer && search, mode, releaseId: effectiveDataReleaseId, hash: effectiveDataReleaseHash });
  };
  const handleLabPngExport = async () => {
    try {
      const { downloadElectionLabPng } = await import('./lib/election-lab-export.mjs');
      await downloadElectionLabPng(labExportData);
      setShareStatus('Election Lab PNG exported.');
    } catch (exportError) {
      setShareStatus(`Election Lab PNG could not be exported: ${exportError.message}`);
    }
  };
  const exportDisabled = isCensus ? !points.length : tab === 'lab' ? labFiles.status !== 'ready' || !labPinIsCurrent
    : (isExplorer && !isSeat && listSeats.length === 0) || (tab === 'compare' && (!comparisonSeats || !comparisonDescriptor || Boolean(comparisonError)
        || (comparisonSection === 'brief' && !briefPairs.length) || (comparisonSection === 'seats' && !comparisonPairs.length)))
      || (tab === 'scenario' && (!scenarioComplete || Boolean(scenarioError)));
  const exportLabel = isCensus ? 'Export ' + points.length + ' seats' : tab === 'compare' ? ({ overview: 'Party totals CSV', brief: 'Selected seats CSV', seats: 'Matched seats CSV' })[comparisonSection] : tab === 'lab' ? 'Export Lab CSV' : tab === 'scenario' ? 'Scenario CSV' : 'Export CSV';

  const replayUnavailable = replayEnabled && !replayReleaseId && activeReleasePointer.status !== 'loading';
  const replayPending = replayEnabled && !replayUnavailable && ['idle', 'loading'].includes(researchReplay.status);
  const failure = status === 'error' || (status === 'ready' && !seats);
  const mismatch = pinnedReleaseMismatch && releaseSensitiveTab && !replayEnabled;
  const blocked = failure || replayUnavailable || (replayEnabled && !replayData) || mismatch || status !== 'ready';
  const openSave = () => setSaveOpen(true);
  const openSources = () => navigate('sources');
  const setView = (view) => { setSelectedId(null); setTab(view); };
  const browse = { state, update, select, search, setView, clear: resetFilters, matches: listSeats };
  const picker = { election, elections: historyElections, onElection: changeElection };
  const onShare = privateMode ? undefined : handleShareLink;
  const shareActions = { onExport: tab === 'scenario' && analysisState.scenarioView === 'night' ? undefined : handleExport, exportDisabled, exportLabel, onShare };
  const onBack = () => {
    setSelectedId(null);
    if (backView === 'backtest') setRequestedElectionId('2024');
    if (backView === 'compare' && returnElectionId) setRequestedElectionId(returnElectionId);
    setTab(backView);
  };
  const study = { election: electionId, view: tab, dataRelease: effectiveDataReleaseId, dataHash: effectiveDataReleaseHash };
  const briefing = comparisonSection === 'brief';
  const saveState = tab === 'compare' ? {
    ...study, compare: comparisonDescriptor?.id, compareView: comparisonSection, compareMeasure,
    compareArea: comparisonFilters.area, compareChanges: comparisonFilters.changesOnly ? '1' : '0',
    compareQuery: comparisonFilters.query, compareSort: comparisonFilters.sort,
    compareCompatible: compatibleComparisonsOnly ? '1' : '0',
    compareSeats: briefPairs.map(({ current }) => current.id),
    methodVersion: comparisonModel.sameBoundaries ? RESEARCH_METHODS.comparison : PARTY_TOTALS_STATE,
    ...(briefing ? { researchDraft: storyDraft, newsroomMethodVersion: RESEARCH_METHODS.newsroomPack } : {}),
  } : {
    ...study, mode: isCensus && censusMetric ? 'census:' + censusMetric.seatKey : mode,
    party: partyFilter, region: regionFilter, filters: readExplorerFilters(filters),
    seat: selected?.id || null, q: query, compareSeats: compareSelectedIds,
    ...(outcome ? { resultMeasure: outcome.key } : {}),
  };
  const canSaveTool = (isCensus && censusMetric && !projectionAvailable)
    || (tab === 'compare' && comparisonSeats && comparisonDescriptor && !comparisonError && (!briefing || briefPairs.length >= 2));

  function problem() {
    if (replayPending) return <Pending message="Verifying the research archive…" />;
    if (replayUnavailable || (replayEnabled && !replayData) || mismatch) return <div className="notice-page" role="alert">
      <h1>{replayUnavailable || researchReplay.status === 'archive-unavailable' ? 'This research archive is unavailable'
        : mismatch ? 'This link uses a different data release' : 'This archived research data failed verification'}</h1>
      <p>{researchReplay.message || 'The selected data release could not be verified.'} Newer current data has not been substituted.</p>
      {activeDataReleaseId && pinnedReleaseMismatch && <button className="btn primary" onClick={openCurrent}>Open with the active data release</button>}
      <button className="btn" onClick={() => window.location.reload()}>Try again</button>
      <button className="btn" onClick={() => { openCurrent(); resetFilters(); setRequestedElectionId('2024');
        setCompareId('2019-notional-2024'); setCompareSelectedIds([]); setView('overview'); }}>Explore current results</button>
      <button className="link" onClick={() => navigate('sources')}>See data sources</button>
    </div>;
    if (failure) return <div className="notice-page" role="alert">
      <h1>Election results could not load</h1><p>Check your connection and try again.</p>
      {error?.message && <p className="hint">{error.message}</p>}
      <button className="btn primary" onClick={() => window.location.reload()}>Try again</button>
    </div>;
    return <Pending />;
  }

  function explorer() {
    return <>
      <ExplorerFilters {...browse} seats={displaySeats} index={index} election={election} results={unfiltered}
        metrics={metrics} metric={measure}>
        <Actions {...shareActions} onSave={!projectionAvailable ? openSave : undefined} />
      </ExplorerFilters>
      {projectionAvailable && <div className="scenario-banner">
        <strong>2024 scenario · {scenarioGeography}</strong><span>Illustrative results</span>
        <button className="link" onClick={() => setTab('scenario')}>Edit scenario</button>
        <button className="link" onClick={() => { setProjection(false); resetFilters(); }}>Return to declared results</button>
      </div>}
      {scenarioReplayError && projection && <p className="boundary-warning" role="alert">{scenarioReplayError} Showing declared results.</p>}
      {tab === 'list' ? <SeatList {...picker} {...browse} modes={modes} seats={displaySeats} projected={projectionAvailable}
        selectedIds={compareSelectedIds} onSelection={setCompareSelectedIds} page={page} setPage={setPage} onCompare={canMatchSeats ? compareCohort : undefined} />
        : <div className={'atlas-layout' + (isSeat ? ' has-seat' : '')}>
          <aside className="results-pane" key={selected?.id || electionId} aria-label={isSeat ? 'Seat details' : 'Election results'}>
            {selected ? <SeatPanel seat={selected} election={election} onOpenDiscovery={openDiscovery} onClose={onBack}
              backLabel={TITLES[backView]} scenarioSeat={scenarioSeat} dossierReplay={dossierReplay}
              onOpenCurrentSeat={openDiscoverySeat} onOpenCompareDossier={() => openDiscoveryCompare([selected.id])}
              onCompare={canMatchSeats ? () => compareCohort([selected.id]) : undefined} onSave={!projectionAvailable ? openSave : undefined}
              onSources={openSources} query={query} historyPanel={historyPanel} onView={setTab} view={tab}
              releaseId={effectiveDataReleaseId} releaseHash={effectiveDataReleaseHash} />
              : <Overview {...picker} {...browse} results={results} seats={listSeats} highlight={highlight} scoped={scoped}
                projected={projectionAvailable} onHighlight={setHighlight} onSources={openSources} />}
          </aside>
          <AtlasMap {...{ election, boundaries, modes, mode, results, selected, select, highlight, setView }}
            seats={displaySeats} matches={listSeats} filtered={scoped} projected={projectionAvailable} onMode={setMode} />
        </div>}
    </>;
  }

  function comparison() {
    return <>
      <div className="comparison-controls">
        <label>Election<select aria-label="Election" value={electionId} onChange={(event) => changeElection(event.target.value)}>
          {[...historyElections].reverse().map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        <label>Compare with<select aria-label="Compare with" value={compareId} onChange={(event) => setCompareId(event.target.value)}>
          {!comparisonChoices.length && <option value="">No matching elections</option>}
          {[...comparisonChoices].reverse().map((item) => <option key={item.id} value={item.id}>{item.isNotional ? item.year + ' notional' : item.year || item.label} · {item.boundaryCompatible ? 'Same boundaries' : 'Different boundaries'}</option>)}
        </select></label>
        {comparisonSection !== 'brief' && <label>Area
          <select aria-label="Area" value={comparisonFilters.area} onChange={(event) => setComparisonFilters({ ...comparisonFilters, area: event.target.value })}>
            <option value="">United Kingdom</option>
            {comparisonAreas(seats, comparisonSeats).map((area) => <option key={area}>{area}</option>)}
          </select>
        </label>}
        <label className="comparison-check">
          <input type="checkbox" checked={compatibleComparisonsOnly} onChange={(event) => setCompatibleComparisonsOnly(event.target.checked)} />
          Same boundaries only
        </label>
      </div>
      {!comparisonChoices.length ? <p className="boundary-warning">No other election uses this boundary set. Switch off “Same boundaries only” to compare party totals.</p>
        : <ComparePanel
          election={election} seats={seats} comparison={comparisonDescriptor} comparisonSeats={comparisonSeats}
          measure={compareMeasure} onMeasure={setCompareMeasure}
          section={comparisonSection} onSection={setComparisonView} allPairs={allPairs} privateMode={privateMode}
          model={comparisonModel} pairs={comparisonPairs} filters={comparisonFilters} onFilters={setComparisonFilters}
          boundaries={boundaries} comparisonBoundaries={comparisonBoundaries}
          boundarySets={manifest?.boundarySets || []} sources={manifest?.sources || []}
          selectedPlaceIds={compareSelectedIds} onSelectedPlaceIdsChange={setCompareSelectedIds}
          polls={pollsFile.data?.polls || []} pollingData={pollsFile.data} manifest={manifest} researchRelease={replayData?.release}
          storyDraft={storyDraft} onStoryDraftChange={setStoryDraft} onSaveBrief={openSave}
          error={comparisonError} onSelectSeat={select}
          maps={<ComparisonMaps election={election} comparison={comparisonDescriptor} boundaries={boundaries}
            comparisonBoundaries={comparisonBoundaries} seats={seats} comparisonSeats={comparisonSeats}
            area={comparisonFilters.area} error={comparisonError} onSelectSeat={select} />}
        />}
    </>;
  }

  function tool() {
    if (tab === 'teams') return <TeamsPage onOpen={openPrivateSave} onNavigate={navigate}/>;
    if (tab === 'pricing') return <PricingPage onNavigate={navigate} />;
    if (tab === 'product') return <ProductPage />;
    if (tab === 'access') return <AccessPortal onNavigate={navigate} onSignedOut={() => start(null, 'access')} />;
    if (tab === 'admin') return <AdminPortal onNavigate={navigate} />;
    if (tab === 'compare') return comparison();
    if (tab === 'sources') return <Sources {...{ election, manifest, summary }} release={activeReleasePointer.data}
      openElection={(id) => { openCurrent(); changeElection(id); setView('overview'); }} />;
    if (tab === 'saved') return <SavedResearch onOpen={openPrivateSave} onNavigate={navigate} />;
    if (tab === 'discovery') return discoveryPanel;
    if (tab === 'lab') return labPanel;
    if (tab === 'scenario') return <>
      {scenarioPanel}
      <PrivateScenarioLibrary currentState={{ view: 'scenario', election: '2024', scenario, dataRelease: effectiveDataReleaseId, dataHash: effectiveDataReleaseHash }}
        />
    </>;
    if (tab === 'polling' || tab === 'backtest') {
      const needsPolls = tab === 'polling' || analysisState.testInput === 'poll';
      if (needsPolls && pollsFile.status === 'error') return <div role="alert" className="boundary-warning">
        The polling snapshot could not load. Try reloading this page.</div>;
      if (needsPolls && !pollsFile.data) return <Pending message="Loading polls…" />;
      if (needsPolls && pollDate && pollDate !== pollsFile.data.updatedAt) return <div role="alert" className="paper">
        <h2>The polling snapshot has changed</h2>
        <p>This link used {pollDate}. The available snapshot is dated {pollsFile.data.updatedAt}.</p>
        <button className="btn" onClick={() => setPollDate(pollsFile.data.updatedAt)}>Use available polls</button>
      </div>;
      if (tab === 'polling') return pollingPanel;
      if (backtestFiles.status === 'error') return <div role="alert" className="boundary-warning">
        Results for the historical checks could not load. Try reloading this page.</div>;
      return backtestFiles.status !== 'ready' ? <Pending /> : backtestPanel;
    }
    return <>{scoped && <div className="active-filters">
      <strong>Using {listSeats.length} filtered seats</strong><button onClick={resetFilters}>Clear all</button>
      <button onClick={() => setView('overview')}>Edit filters</button></div>}
      {tab === 'census' ? censusPanel : correlatePanel}</>;
  }

  const title = { compare: 'Compare elections', discovery: lesson === 'assignment' ? 'Student assignment' : 'Teaching and discovery', sources: 'Sources and coverage',
    census: 'Census profiles', correlate: 'Compare measures', scenario: 'Scenario builder', lab: 'Election Lab',
    backtest: 'Election backtests', polling: 'Polling', saved: 'Saved research' }[tab];
  return <ResearchSession.Provider value={researchSession}><div className={'app view-' + tab}>
    <Header tab={tab} navigate={navigate} />
    {privateMode && <div className="private-bar">
      <LockKeyhole size={15} /><strong>Private session</strong><span>{item?.name}</span>
      <span>Links and device saves off · Save before leaving</span>
      <button className="link" onClick={() => start(null, 'saved')}>Leave private session</button>
    </div>}
    <main id="content" tabIndex="-1" className={isExplorer ? 'explore-page' : 'tool-page'}>
      <Suspense fallback={<Pending />}>
        {blocked && !accountTab && tab !== 'saved' ? problem() : isExplorer ? explorer() :
          <article className={'tool-shell tool-' + tab}>
            {!accountTab && <div className="tool-heading">
              <div><button type="button" className="link back" onClick={() => navigate('overview')}><ArrowLeft /> Explore</button>
                <h1>{title}</h1></div>
              <div className="tool-actions">
                {tab === 'lab' && ['systems', 'bridge', 'swing'].includes(labSection) &&
                  <button className="btn" disabled={exportDisabled || (labSection === 'swing' && !labState.sensitivity)} onClick={handleLabPngExport}><Download />Export PNG</button>}
                {isCensus || ['compare', 'scenario'].includes(tab) || (tab === 'lab' && labSection !== 'replay') ? <Actions {...shareActions} onSave={canSaveTool ? openSave : undefined} /> :
                  tab !== 'saved' && !(tab === 'discovery' && lesson === 'studio') && <Actions onShare={onShare} />}
              </div>
            </div>}
            {tool()}
          </article>}
      </Suspense>
    </main>
    {saveOpen && <Suspense fallback={<Pending />}><SavedResearch currentState={saveState} selected={selected}
      election={election} comparison={comparisonDescriptor} metric={censusMetric} outcome={outcome}
      matches={listSeats} onOpen={openPrivateSave} onNavigate={navigate} close={() => setSaveOpen(false)} /></Suspense>}
    {manualCopy && <Dialog title="Share this research" onClose={() => setManualCopy('')}>
      <p>Your browser blocked clipboard access. Select and copy this link.</p>
      <textarea data-autofocus rows="4" readOnly aria-label="Research link" value={manualCopy} onFocus={(e) => e.target.select()} />
    </Dialog>}
    {shareStatus && <Toast onDismiss={() => setShareStatus('')}>{shareStatus}</Toast>}
  </div></ResearchSession.Provider>;
}
