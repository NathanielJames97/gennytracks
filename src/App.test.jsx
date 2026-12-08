import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import App from './App';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// Stub the map to keep these tests focused on data loading, the party filter,
// and the seat panel. Real Leaflet rendering is checked against a production
// build in a browser.
vi.mock('react-leaflet', async () => {
  const React = await import('react');
  return {
    __esModule: true,
    MapContainer: ({ children }) => React.createElement('div', null, children),
    TileLayer: () => null,
    GeoJSON: ({ data, onEachFeature }) => React.createElement('div', { 'data-testid': 'geojson' },
      (data?.features || []).map((feature) => {
        let click;
        const layer = {
          setStyle: () => {},
          bindTooltip: () => {},
          bringToFront: () => {},
          on: (events) => { click = events.click; },
        };
        onEachFeature?.(feature, layer);
        return React.createElement('div', {
          key: feature.properties.id,
          'data-testid': `map-seat-${feature.properties.id}`,
          onClick: () => click?.(),
        });
      })),
    useMap: () => ({ fitBounds: () => {}, flyTo: () => {}, getZoom: () => 6, on: () => {}, off: () => {}, setView: () => {}, getCenter: () => ({ lat: 55, lng: -3 }) }),
  };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));

const SEAT = {
  id: 'boston and skegness',
  name: 'Boston and Skegness',
  region: 'East Midlands',
  country: 'England',
  type: 'borough',
  gss: 'E14001063',
  electorate: 75806,
  member: 'Richard Tice',
  memberGender: 'Male',
  memberWiki: 'https://en.wikipedia.org/wiki/Richard_Tice',
  party: 'Reform UK',
  partyGroup: 'Reform UK',
  colour: '#12B6CF',
  result: 'RUK gain from Con',
  resultType: 'gain',
  firstParty: 'Reform UK',
  secondParty: 'Conservative',
  gainedFrom: 'Conservative',
  majority: 2010,
  majorityShare: 0.041,
  validVotes: 48738,
  invalidVotes: 210,
  turnout: 0.643,
  winnerVotes: 15520,
  winnerShare: 0.384,
  photo: null,
  notes: 'Defeated incumbent Matt Warman',
  candidates: [
    { name: 'Richard Tice', party: 'Reform UK', abbrev: 'RUK', gender: 'Male', votes: 15520, share: 0.384, change: 0, sittingMp: false, formerMp: false },
    { name: 'Matt Warman', party: 'Conservative', abbrev: 'Con', gender: 'Male', votes: 13510, share: 0.334, change: -0.430321, sittingMp: true, formerMp: true },
  ],
};

const SUMMARY = {
  total: 650,
  totals: { electorate: 48224212, validVotes: 28809340, invalidVotes: 116253, candidates: 4515, turnout: 0.597 },
  parties: [
    { party: 'Reform UK', seats: 5, gains: 5, holds: 0, colour: '#12B6CF' },
    { party: 'Labour', seats: 411, gains: 218, holds: 193, colour: '#E4003B' },
  ],
  voteShare: [
    { abbrev: 'Lab', party: 'Labour', votes: 9708716, share: 0.337, seats: 411, colour: '#E4003B' },
    { abbrev: 'RUK', party: 'Reform UK', votes: 4117610, share: 0.143, seats: 5, colour: '#12B6CF' },
  ],
  regions: [{ region: 'East Midlands', seats: 47, country: 'England', electorate: 100, validVotes: 60, turnout: 0.6, parties: {} }],
  swings: [{ from: 'Conservative', to: 'Reform UK', count: 5 }],
  marginals: [{ id: 'hendon', name: 'Hendon', region: 'London', majority: 15, majorityShare: 0.0001, party: 'Labour', colour: '#E4003B', member: 'Rachel Maskell' }],
  majorityBands: [
    { label: '0-1k', min: 0, max: 1000, seats: 51 },
    { label: '1-2k', min: 1000, max: 2000, seats: 49 },
  ],
  memberStats: { reelected: 347, newMPs: 335, byGender: { Female: 263, Male: 387 } },
};

const BOUNDARIES = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    properties: { id: SEAT.id, name: SEAT.name },
    geometry: { type: 'Polygon', coordinates: [[[-0.1, 52.9], [-0.1, 53.0], [0.0, 53.0], [-0.1, 52.9]]] },
  }],
};

const MANIFEST = {
  defaultElection: '2024',
  elections: [{
    id: '2024', year: 2024, label: '2024', boundarySetId: '2024', candidateDataGranularity: 'candidate',
    resultsFile: 'elections/2024.json', summaryFile: 'elections/2024-summary.json',
    boundariesFile: 'boundaries/2024.geojson',
  }],
};

const LAB_RELEASE_DIR = join(process.cwd(), 'public', 'data', 'lab-releases', 'v1');
const LAB_MANIFEST = JSON.parse(readFileSync(join(LAB_RELEASE_DIR, 'manifest.json'), 'utf8'));
const LAB_DECLARED = JSON.parse(readFileSync(join(LAB_RELEASE_DIR, '2024.json'), 'utf8'));
const LAB_NOTIONAL = JSON.parse(readFileSync(join(LAB_RELEASE_DIR, '2019-notional-2024.json'), 'utf8'));
const LAB_GEOMETRY = JSON.parse(readFileSync(join(LAB_RELEASE_DIR, '2024-boundaries.geojson'), 'utf8'));
const POLL_ARCHIVE = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'polls.json'), 'utf8'));
const RESEARCH_RELEASE_POINTER = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'research-release.json'), 'utf8'));
const RESEARCH_RELEASE_MANIFEST = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', RESEARCH_RELEASE_POINTER.manifestPath), 'utf8'));

function mockFetch({ seats = [SEAT] } = {}) {
  global.fetch = vi.fn((url) => {
    const body = url.includes('lab-releases/v1/manifest.json') ? LAB_MANIFEST
      : url.includes('lab-releases/v1/2024.json') ? LAB_DECLARED
        : url.includes('lab-releases/v1/2019-notional-2024.json') ? LAB_NOTIONAL
          : url.includes('lab-releases/v1/2024-boundaries.geojson') ? LAB_GEOMETRY
            : url.includes('polls.json') ? POLL_ARCHIVE
            : url.includes('research-release.json') ? RESEARCH_RELEASE_POINTER
              : url.includes(RESEARCH_RELEASE_POINTER.manifestPath) ? RESEARCH_RELEASE_MANIFEST
            : url.includes('manifest.json') ? MANIFEST
      : url.includes('2024-summary.json') ? SUMMARY
        : url.includes('2024.geojson') ? BOUNDARIES
          : seats;
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
  });
}

function mockPublicDataFiles() {
  global.fetch = vi.fn((url) => {
    const value = String(url);
    const marker = value.indexOf('/data/');
    const relative = marker >= 0 ? decodeURIComponent(value.slice(marker + 6)) : '';
    try {
      const body = relative === 'polls.json' ? POLL_ARCHIVE
        : JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', relative), 'utf8'));
      return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
    } catch {
      return Promise.resolve({ ok: false, status: 404, statusText: 'Not Found' });
    }
  });
}

function readBlobAsText(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Blob could not be read'));
    reader.readAsText(blob);
  });
}

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  window.localStorage.setItem('gennytracks-experience', 'advanced');
});

afterEach(() => {
  delete global.fetch;
  vi.resetAllMocks();
});

test('loads and shows national totals', async () => {
  mockFetch();
  render(<App />);

  // The header counts the seats actually loaded, so this fixture reports 1.
  await waitFor(() => expect(screen.getByText(/1 constituencies/)).toBeInTheDocument());
  expect(screen.getByText('28,809,340')).toBeInTheDocument();
  expect(screen.getByText('votes cast')).toBeInTheDocument();
  expect(screen.getByText('4,515')).toBeInTheDocument();
});

test('starts with a focused simple app and supports the election-to-seat journey', async () => {
  window.localStorage.removeItem('gennytracks-experience');
  mockFetch();
  render(<App />);

  await screen.findByRole('heading', { name: '2024 general election' });
  expect(screen.getByRole('button', { name: 'Simple' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('Colour map by')).toBeInTheDocument();
  fireEvent.click(screen.getByText(/More tools/));
  expect(screen.getByRole('tab', { name: 'Scenario' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Scenario' }));
  expect(screen.getByRole('heading', { name: 'Scenario builder' })).toBeInTheDocument();
  fireEvent.click(screen.getByText('Show scenario builder controls and results'));
  expect(screen.getByRole('heading', { name: 'Multi-party support and seats' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Simple' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('tab', { name: 'Map' }));

  fireEvent.click(screen.getByRole('button', { name: 'Find a seat' }));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search seats, MPs, parties or regions' }), { target: { value: 'Boston' } });
  fireEvent.click(await screen.findByRole('row', { name: /Boston and Skegness/ }));

  expect(screen.getByRole('heading', { name: 'Boston and Skegness' })).toBeInTheDocument();
  expect(screen.getAllByText('Richard Tice').length).toBeGreaterThan(0);
  const fullDetails = screen.getByText('Full result, sources and context').closest('details');
  expect(fullDetails).not.toHaveAttribute('open');
  fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));
  expect(screen.getByRole('tab', { name: 'Scenario' })).toBeInTheDocument();
  expect(window.localStorage.getItem('gennytracks-experience')).toBe('advanced');
});

test('opens shared analysis views in Simple when Simple was remembered', async () => {
  window.localStorage.setItem('gennytracks-experience', 'simple');
  window.history.replaceState({}, '', '/?election=2024&view=scenario');
  mockFetch();
  render(<App />);

  await screen.findByRole('heading', { name: 'Scenario builder' });
  expect(screen.getByRole('button', { name: 'Simple' })).toHaveAttribute('aria-pressed', 'true');
  expect(window.localStorage.getItem('gennytracks-experience')).toBe('simple');
});

test('opens a release-pinned real-data Discovery round, shares and replays it, then compares its seats', async () => {
  window.localStorage.removeItem('gennytracks-experience');
  mockPublicDataFiles();
  const first = render(<App />);
  await screen.findByRole('button', { name: 'Discover election data' });
  fireEvent.click(screen.getByRole('button', { name: 'Discover election data' }));
  await screen.findByRole('heading', { name: 'Explore election evidence' });
  const challenge = within(screen.getByRole('region', { name: 'A real 2024 result' }));
  const firstQuestion = await screen.findByText(/Which constituency had the (smallest reported winning majority|highest reported turnout) in 2024\?/);
  const originalOptions = challenge.getAllByRole('radio').map((input) => input.value);
  expect(originalOptions).toHaveLength(3);
  await waitFor(() => {
    const params = new URLSearchParams(window.location.search);
    expect(params.get('dataRelease')).toBe(RESEARCH_RELEASE_POINTER.releaseId);
    expect(params.get('discoveryDate')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  const replayUrl = window.location.pathname + window.location.search;
  first.unmount();
  window.history.replaceState({}, '', replayUrl);
  mockPublicDataFiles();
  render(<App />);
  await screen.findByRole('heading', { name: 'Explore election evidence' });
  await screen.findByText(firstQuestion.textContent);
  const replayChallenge = within(screen.getByRole('region', { name: 'A real 2024 result' }));
  expect(replayChallenge.getAllByRole('radio').map((input) => input.value)).toEqual(originalOptions);
  fireEvent.click(replayChallenge.getAllByRole('radio')[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Reveal the source result' }));
  expect(await screen.findByText(/The published answer|Your answer is right/)).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /Published 2024 values for all three choices/ })).toBeInTheDocument();
  const selectedSeatName = replayChallenge.getAllByRole('radio')[0].closest('label').querySelector('strong').textContent;
  fireEvent.click(replayChallenge.getByRole('button', { name: `Open ${selectedSeatName}` }));
  await screen.findByRole('heading', { name: selectedSeatName });
  fireEvent.click(screen.getByRole('button', { name: 'Explore this seat in Discovery' }));
  await screen.findByRole('heading', { name: 'Explore election evidence' });
  fireEvent.click(screen.getByText(/More tools/));
  fireEvent.click(screen.getByRole('tab', { name: 'Discover data' }));
  await screen.findByRole('heading', { name: 'Explore election evidence' });
  fireEvent.click(screen.getByText(/Replay a past round on this device/));
  const savedRound = screen.getByRole('button', { name: /Which constituency had the .* in 2024\?/ });
  fireEvent.click(savedRound);
  fireEvent.click(screen.getByRole('button', { name: 'Compare these three seats' }));
  await screen.findByRole('heading', { name: /2024.*versus.*2019 notional/i });
  expect(new URLSearchParams(window.location.search).get('view')).toBe('compare');
  expect(new URLSearchParams(window.location.search).get('dataRelease')).toBe(RESEARCH_RELEASE_POINTER.releaseId);
  expect(new URLSearchParams(window.location.search).get('compareSeats').split(',')).toHaveLength(3);
  const storyExport = await screen.findByRole('button', { name: 'Download sourced story pack' });
  expect(storyExport).toBeEnabled();
  const previousCreateObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  const previousRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  let capturedDownload = null;
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn((blob) => { capturedDownload = blob; return 'blob:gennytracks-test'; }) });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  const linkClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  fireEvent.click(storyExport);
  const storyMarkdown = await readBlobAsText(capturedDownload);
  expect(storyMarkdown).toContain(`data release: ${RESEARCH_RELEASE_POINTER.releaseId}`);
  expect(storyMarkdown).toContain('Open Parliament Licence v3.0');
  expect(storyMarkdown).toContain('replay URL');
  fireEvent.click(screen.getByText('More tools'));
  fireEvent.click(screen.getByRole('tab', { name: 'Discover data' }));
  await screen.findByRole('heading', { name: 'Explore election evidence' });
  const trail = within(screen.getByRole('region', { name: /Trace one result across a boundary-matched comparison/ }));
  const hullStep = within(trail.getByRole('group', { name: /Step 1.*Predict/ }));
  fireEvent.click(hullStep.getByRole('radio', { name: /Kingston upon Hull West and Haltemprice/ }));
  fireEvent.click(trail.getByRole('button', { name: 'Check the 2019-to-2024 evidence' }));
  expect(trail.getByText(/Kingston upon Hull West and Haltemprice changed winner party: Conservative.*Labour/)).toBeInTheDocument();
  fireEvent.click(trail.getByRole('button', { name: 'Kingston upon Hull West and Haltemprice' }));
  await screen.findByRole('heading', { name: 'Kingston upon Hull West and Haltemprice' });
  fireEvent.click(screen.getByRole('button', { name: 'Explore this seat in Discovery' }));
  await screen.findByRole('heading', { name: 'Explore election evidence' });
  const resumedTrail = within(screen.getByRole('region', { name: /Trace one result across a boundary-matched comparison/ }));
  const regionalStep = within(resumedTrail.getByRole('group', { name: /Step 2.*Look beyond East Yorkshire/ }));
  fireEvent.click(regionalStep.getAllByRole('radio')[0]);
  fireEvent.click(resumedTrail.getByRole('button', { name: 'Reveal the published margins' }));
  expect(resumedTrail.getByRole('table', { name: /Real 2024 declared margins/ })).toBeInTheDocument();
  fireEvent.click(resumedTrail.getByRole('button', { name: 'Export sourced trail findings CSV' }));
  const findingsCsv = await readBlobAsText(capturedDownload);
  expect(findingsCsv).toContain(RESEARCH_RELEASE_POINTER.releaseId);
  expect(findingsCsv).toContain('Open Parliament Licence v3.0');
  linkClick.mockRestore();
  if (previousCreateObjectURL) Object.defineProperty(URL, 'createObjectURL', previousCreateObjectURL); else delete URL.createObjectURL;
  if (previousRevokeObjectURL) Object.defineProperty(URL, 'revokeObjectURL', previousRevokeObjectURL); else delete URL.revokeObjectURL;
  fireEvent.click(resumedTrail.getByRole('button', { name: 'Compare the Hull change with your other area' }));
  await screen.findByRole('heading', { name: /2024.*versus.*2019 notional/i });
  expect(new URLSearchParams(window.location.search).get('compareSeats').split(',')).toHaveLength(2);
  fireEvent.click(screen.getByRole('tab', { name: 'Election Lab' }));
  expect(await screen.findByRole('heading', { name: /2024 FPTP and a regional list counterfactual/ })).toBeInTheDocument();
}, 30000);

test('shows Election Lab, compares the frozen 2024 results, and pins its reproducible share state', async () => {
  mockFetch();
  const { unmount } = render(<App />);

  const entry = await screen.findByRole('tab', { name: 'Election Lab' });
  fireEvent.click(entry);
  expect(await screen.findByRole('heading', { name: '2024 FPTP and a regional list counterfactual' })).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /National party seat totals/ })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'The same-boundary 2019 to 2024 bridge' })).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Export Lab CSV' })).toBeEnabled();

  fireEvent.click(screen.getByRole('button', { name: /Teach a class/ }));
  expect(screen.getByText('Start with the observed result')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
  expect(screen.getByText('Read the national table')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
  expect(screen.getByText('Calculate five seats by hand')).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /allocate five seats across these three lists/ })).toBeInTheDocument();
  fireEvent.click(screen.getByText('Lecturer note / answer'));
  expect(screen.getByRole('table', { name: /Five-seat worked allocation/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
  expect(screen.getByText('Inspect Yorkshire and The Humber')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox', { name: 'Inspect region' }), { target: { value: 'Yorkshire and The Humber' } });
  expect(screen.getByRole('table', { name: /Yorkshire and The Humber: each list/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
  expect(screen.getByText('Compare Hull and East Yorkshire')).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /Named constituencies and winner shares/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
  expect(screen.getByText('Name a limit and cite the release')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /Build a story/ }));
  expect(screen.getByRole('table', { name: /Named constituencies and winner shares/ })).toBeInTheDocument();
  const caseTable = screen.getByRole('table', { name: /Named constituencies and winner shares/ });
  for (const constituency of [
    'Kingston upon Hull East', 'Kingston upon Hull North and Cottingham',
    'Kingston upon Hull West and Haltemprice', 'Beverley and Holderness',
    'Bridlington and The Wolds', 'Goole and Pocklington',
  ]) expect(within(caseTable).getByRole('row', { name: new RegExp(constituency) })).toBeInTheDocument();
  expect(screen.getByText('Separate observation from counterfactual')).toBeInTheDocument();
  for (let index = 0; index < 4; index += 1) fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
  expect(screen.getByText('Check what was public by the cutoff')).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /GB model error against the separate held-out 2024 declared result/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
  expect(screen.getByText('Compare scenarios and preserve provenance')).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /candidate-level winner margins/ })).toBeInTheDocument();
  expect(screen.getByText('A/B target shares match within tolerance')).toBeInTheDocument();

  const oldCreateObjectURL = URL.createObjectURL;
  const oldRevokeObjectURL = URL.revokeObjectURL;
  const createObjectURL = vi.fn(() => 'blob:lab-export');
  const revokeObjectURL = vi.fn();
  Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true, writable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true, writable: true });
  const downloads = [];
  const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { downloads.push(this.download); });
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Export Lab CSV' }));
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(downloads).toEqual(['genny-tracks-election-lab-v1-regional-dhondt.csv']);
  } finally {
    anchorClick.mockRestore();
    if (oldCreateObjectURL) Object.defineProperty(URL, 'createObjectURL', { value: oldCreateObjectURL, configurable: true, writable: true });
    else delete URL.createObjectURL;
    if (oldRevokeObjectURL) Object.defineProperty(URL, 'revokeObjectURL', { value: oldRevokeObjectURL, configurable: true, writable: true });
    else delete URL.revokeObjectURL;
  }

  await waitFor(() => expect(new URLSearchParams(window.location.search).get('view')).toBe('lab'));
  const share = JSON.parse(new URLSearchParams(window.location.search).get('lab'));
  expect(share).toMatchObject({
    releaseId: 'gennytracks-election-lab-v1',
    modelVersion: 'regional-dhondt-fixed-votes-v1',
    assumptionSetId: 'regional-dhondt-fixed-votes-v1',
    region: 'Yorkshire and The Humber',
    journey: 'story',
    journeyStep: 5,
    historicalReplay: expect.objectContaining({
      version: 'dated-poll-replay-v1',
      releaseId: 'gennytracks-election-lab-v1',
      releaseModelVersion: 'regional-dhondt-fixed-votes-v1',
      assumptionSetId: 'regional-dhondt-fixed-votes-v1',
      pollArchiveUpdatedAt: POLL_ARCHIVE.updatedAt,
      asOf: '2024-07-04',
      geography: 'GB',
      method: 'uniform-party-delta-v1',
      poll: expect.objectContaining({ id: 'ipsos-2024-final', publishedDate: '2024-07-04' }),
    }),
    sensitivity: {
      releaseId: 'gennytracks-election-lab-v1',
      baseModelVersion: 'regional-dhondt-fixed-votes-v1',
      modelVersion: 'regional-swing-sensitivity-v1',
      assumptionSetId: 'declared-slate-uniform-party-share-shift-v1',
      assumptions: expect.arrayContaining([expect.stringMatching(/valid-vote weights stay fixed/i)]),
      runs: {
        A: { methodVersion: 'uniform-party-share-shift-v1', scope: 'GB', party: 'Labour', swingPoints: 4 },
        B: { methodVersion: 'uniform-party-share-shift-v1', focusRegion: 'Yorkshire and The Humber', focusSwingPoints: 8 },
      },
    },
  });

  unmount();
  mockFetch();
  const replay = render(<App />);
  expect(await screen.findByText('Compare scenarios and preserve provenance')).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /candidate-level winner margins/ })).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /GB model error against the separate held-out 2024 declared result/ })).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /Named constituencies and winner shares/ })).toBeInTheDocument();
  replay.unmount();
}, 15000);

test('phone Lab journey changes a real outcome and reopens from its pinned share link', async () => {
  mockFetch();
  const { unmount } = render(<App />);
  fireEvent.click(await screen.findByRole('tab', { name: 'Election Lab' }));

  const slider = await screen.findByRole('slider', { name: 'Run A national Labour swing' });
  expect(slider).toHaveValue('4');
  expect(screen.getByText(/Run A changes 46 of 632 seat winners; Run B changes 46\. The runs choose different winners in 8 seats\./)).toBeInTheDocument();
  fireEvent.change(slider, { target: { value: '6' } });
  expect(screen.getByText(/At \+6\.0 pp, Run A changes 65 of 632 seat winners; Run B changes 65\. The runs choose different winners in 4 seats\./)).toBeInTheDocument();

  await waitFor(() => expect(new URLSearchParams(window.location.search).get('view')).toBe('lab'));
  const share = JSON.parse(new URLSearchParams(window.location.search).get('lab'));
  expect(share.sensitivity.runs).toMatchObject({
    A: { scope: 'GB', party: 'Labour', swingPoints: 6 },
    B: { focusRegion: 'Yorkshire and The Humber', focusSwingPoints: 12 },
  });
  expect(screen.getByRole('list', { name: 'First constituency changes from the selected scenario' })).toHaveTextContent('Labour');

  unmount();
  mockFetch();
  render(<App />);
  expect(await screen.findByRole('slider', { name: 'Run A national Labour swing' })).toHaveValue('6');
  expect(screen.getByText(/At \+6\.0 pp, Run A changes 65 of 632 seat winners; Run B changes 65\. The runs choose different winners in 4 seats\./)).toBeInTheDocument();
  expect(screen.getByRole('list', { name: 'First constituency changes from the selected scenario' })).toHaveTextContent('Aberdeen South');
}, 15000);

test('switching the map mode changes the active control', async () => {
  mockFetch();
  render(<App />);

  const turnout = await screen.findByRole('button', { name: 'Turnout' });
  expect(turnout).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(turnout);
  expect(turnout).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Winner' })).toHaveAttribute('aria-pressed', 'false');
});

test('drills a Lab scenario seat into Compare, pins two places, and reopens that comparison', async () => {
  mockPublicDataFiles();
  const firstRender = render(<App />);
  fireEvent.click(await screen.findByRole('tab', { name: 'Election Lab' }));
  const compareButtons = await screen.findAllByRole('button', { name: 'Compare this constituency' });
  fireEvent.click(compareButtons[0]);

  await screen.findByRole('heading', { name: 'Build a sourced story' });
  const search = screen.getByLabelText('Find a constituency');
  await waitFor(() => expect(new URLSearchParams(window.location.search).get('compareSeats')).toBeTruthy());
  const firstPlace = new URLSearchParams(window.location.search).get('compareSeats').split(',')[0];
  fireEvent.change(search, { target: { value: 'a' } });
  fireEvent.click((await screen.findAllByRole('button', { name: /Add/ }))[0]);
  await waitFor(() => expect(new URLSearchParams(window.location.search).get('compareSeats')?.split(',')).toHaveLength(2));

  const replay = `${window.location.pathname}${window.location.search}`;
  expect(new URLSearchParams(window.location.search).get('compareSeats')).toContain(firstPlace);
  firstRender.unmount();
  window.history.replaceState({}, '', replay);
  mockPublicDataFiles();
  render(<App />);
  await screen.findByRole('heading', { name: 'Build a sourced story' });
  await waitFor(() => expect(screen.getAllByRole('status').some((element) => element.textContent.includes('2 of 5 places selected'))).toBe(true));
  expect(screen.getByRole('button', { name: 'Download sourced story pack' })).toBeEnabled();
});

test('clicking a seat bar filters the map and shows a banner', async () => {
  mockFetch();
  render(<App />);

  // Two parties appear in the seats-won chart; Reform UK has 5 seats.
  const seatRow = await screen.findByTitle('Reform UK: 5');
  fireEvent.click(seatRow);

  await waitFor(() => expect(screen.getByText(/Showing 1 Reform UK seats/i)).toBeInTheDocument());
});

test('regional overview selection filters the seat list and survives the shared URL', async () => {
  const scotland = {
    ...SEAT, id: 'glasgow-example', name: 'Glasgow Example', region: 'Scotland',
    party: 'Labour', partyGroup: 'Labour', member: 'Example MP', colour: '#E4003B',
  };
  const manifest = { ...MANIFEST };
  const summary = { ...SUMMARY, regions: [...SUMMARY.regions, { region: 'Scotland', seats: 1 }] };
  global.fetch = vi.fn((url) => {
    const data = url.includes('manifest.json') ? manifest
      : url.includes('summary') ? summary
        : url.includes('geojson') ? { ...BOUNDARIES, features: [...BOUNDARIES.features, {
          ...BOUNDARIES.features[0], properties: { id: scotland.id, name: scotland.name },
        }] }
          : [SEAT, scotland];
    return Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
  });
  const first = render(<App />);

  const region = await screen.findByRole('button', { name: /Scotland/ });
  fireEvent.click(region);
  expect(region).toHaveAttribute('aria-pressed', 'true');
  await waitFor(() => expect(screen.getByText(/Showing 1 Scotland seats/)).toBeInTheDocument());
  await waitFor(() => expect(new URLSearchParams(window.location.search).get('region')).toBe('Scotland'));

  fireEvent.click(screen.getByRole('tab', { name: 'All seats' }));
  expect(screen.getByText('1 seats')).toBeInTheDocument();
  expect(screen.getByText('Glasgow Example')).toBeInTheDocument();
  expect(screen.queryByText('Boston and Skegness')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('row', { name: /Glasgow Example/ }));
  expect(screen.getByRole('heading', { name: 'Glasgow Example' })).toBeInTheDocument();

  first.unmount();
  window.history.replaceState({}, '', '/?election=2024&region=Scotland');
  render(<App />);
  expect(await screen.findByRole('button', { name: /Scotland/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText(/Showing 1 Scotland seats/)).toBeInTheDocument();
});

test('the seat panel renders vote arithmetic and candidates', async () => {
  mockFetch();
  render(<App />);

  // Nothing is selected yet, so the seat tab shows guidance and is named
  // "Seat". Selecting a seat from the list renames the tab and opens the panel.
  // Wait for the data to load before interacting: the tabs are not rendered
  // until the fetch resolves.
  fireEvent.click(await screen.findByRole('tab', { name: 'Seat' }));
  expect(screen.getByText(/Click a constituency on the map/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: 'All seats' }));
  fireEvent.click(await screen.findByRole('row', { name: /Boston and Skegness/ }));

  // The name now appears twice: as the panel heading and as the tab label.
  expect(screen.getByRole('heading', { name: 'Boston and Skegness' })).toBeInTheDocument();
  // The winner's name shows in the header block and again in the results table.
  expect(screen.getAllByText('Richard Tice').length).toBeGreaterThan(0);
  expect(screen.getByText('2,010')).toBeInTheDocument();          // majority
  expect(screen.getByText('64.3%')).toBeInTheDocument();          // turnout
  expect(screen.getByText('RUK gain from Con')).toBeInTheDocument();
  expect(screen.getByText(/Defeated incumbent Matt Warman/)).toBeInTheDocument();

  // Winner share renders in the stat tile and in the top results row. 38.4% is
  // above the 10% threshold so it keeps one decimal; the 4.1% majority below it
  // gains a second, so neither value collapses to the other.
  expect(screen.getAllByText('38.4%').length).toBe(2);
  expect(screen.getByText('4.10%')).toBeInTheDocument();

  // Swing is shown in percentage points, and the sitting-MP badge is set.
  expect(screen.getByText('-43.0')).toBeInTheDocument();
  expect(screen.getByTitle('Was an MP before this election')).toBeInTheDocument();
});

test('an applied scenario shows its changed winner on the selected seat and can be removed', async () => {
  mockFetch();
  render(<App />);

  fireEvent.click(await screen.findByRole('tab', { name: 'Scenario' }));
  fireEvent.change(await screen.findByLabelText('Requested share for Conservative'), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText('Requested share for Reform UK'), { target: { value: '0' } });
  expect(await screen.findByText(/Input total: 100\.0%/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show scenario on map' }));
  await waitFor(() => expect(new URLSearchParams(window.location.search).get('projection')).toBe('1'));

  fireEvent.click(screen.getByRole('tab', { name: 'All seats' }));
  fireEvent.click(await screen.findByRole('row', { name: /Boston and Skegness/ }));
  expect(screen.getByRole('heading', { name: 'Projected result · Boston and Skegness' })).toBeInTheDocument();
  expect(screen.getByText('Projected winner:')).toBeInTheDocument();
  expect(screen.getByText('Conservative', { selector: 'strong' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: 'Scenario' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove scenario from map' }));
  await waitFor(() => expect(new URLSearchParams(window.location.search).has('projection')).toBe(false));
  fireEvent.click(screen.getByRole('tab', { name: 'Boston and Skegness' }));
  expect(screen.queryByRole('heading', { name: 'Projected result · Boston and Skegness' })).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Boston and Skegness' })).toBeInTheDocument();
});

test('applying a projection updates a seat that was already selected', async () => {
  mockFetch();
  render(<App />);

  fireEvent.click(await screen.findByRole('tab', { name: 'All seats' }));
  fireEvent.click(await screen.findByRole('row', { name: /Boston and Skegness/ }));
  expect(screen.getByRole('heading', { name: 'Boston and Skegness' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: 'Scenario' }));
  fireEvent.change(await screen.findByLabelText('Requested share for Conservative'), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText('Requested share for Reform UK'), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Show scenario on map' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Boston and Skegness' }));

  expect(await screen.findByRole('heading', { name: 'Projected result · Boston and Skegness' })).toBeInTheDocument();
  expect(screen.getByText('Conservative', { selector: 'strong' })).toBeInTheDocument();
});

test('selecting a seat on the map keeps its applied projected result', async () => {
  mockFetch();
  render(<App />);

  fireEvent.click(await screen.findByRole('tab', { name: 'Scenario' }));
  fireEvent.change(await screen.findByLabelText('Requested share for Conservative'), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText('Requested share for Reform UK'), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Show scenario on map' }));

  fireEvent.click(await screen.findByTestId('map-seat-boston and skegness'));
  expect(await screen.findByRole('heading', { name: 'Projected result · Boston and Skegness' })).toBeInTheDocument();
  expect(screen.getByText('Conservative', { selector: 'strong' })).toBeInTheDocument();
});

test('searching filters the seat list', async () => {
  mockFetch({ seats: [SEAT, { ...SEAT, id: 'hendon', name: 'Hendon', member: 'Rachel Maskell', partyGroup: 'Labour', colour: '#E4003B' }] });
  render(<App />);

  fireEvent.click(await screen.findByRole('tab', { name: 'All seats' }));
  const input = screen.getByPlaceholderText(/search seat/i);
  expect(screen.getByText('2 seats')).toBeInTheDocument();

  fireEvent.change(input, { target: { value: 'hendon' } });
  await waitFor(() => expect(screen.getByText('1 of 2 seats')).toBeInTheDocument());
  expect(screen.getByText('Hendon')).toBeInTheDocument();
  expect(screen.queryByText('Boston and Skegness')).not.toBeInTheDocument();
});

test("uses Vite's public base for generated data and portraits", async () => {
  mockFetch({ seats: [{ ...SEAT, photo: 'photos/richard-tice.jpg' }] });
  const { container } = render(<App />);

  await screen.findByRole('button', { name: 'Turnout' });
  const base = import.meta.env.BASE_URL;
  expect(global.fetch).toHaveBeenCalledWith(`${base}data/manifest.json`);

  fireEvent.click(screen.getByRole('tab', { name: 'All seats' }));
  fireEvent.click(await screen.findByRole('row', { name: /Boston and Skegness/ }));
  expect(container.querySelector('img[loading="lazy"]')).toHaveAttribute('src', `${base}photos/richard-tice.jpg`);
});
test('reports a helpful error when the data layer is missing', async () => {
  global.fetch = vi.fn(() => Promise.resolve({ ok: false, status: 404, statusText: 'Not Found' }));

  render(<App />);

  await waitFor(() => expect(screen.getByText(/Data unavailable/i)).toBeInTheDocument());
  expect(screen.getByText(/npm run build:data/)).toBeInTheDocument();
});

test('restores a filtered comparison URL and keeps controls and link state synchronized', async () => {
  const older = { ...MANIFEST.elections[0], id: '2019-notional', label: '2019 notional', year: 2019, isNotional: true,
    resultsFile: 'elections/2019-notional.json' };
  const manifest = { ...MANIFEST, elections: [...MANIFEST.elections, older] };
  window.history.replaceState({}, '', '/?election=2024&view=compare&compare=2019-notional&compareArea=East%20Midlands&compareChanges=0&compareQuery=Boston');
  global.fetch = vi.fn((url) => {
    const data = url.includes('manifest.json') ? manifest : url.includes('summary') ? SUMMARY
      : url.includes('geojson') ? BOUNDARIES : url.includes('2019-notional.json') ? [{ ...SEAT, partyGroup: 'Conservative' }] : [SEAT];
    return Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
  });
  render(<App />);
  await screen.findByRole('heading', { name: /2024 versus 2019 notional/ });
  expect(screen.getByLabelText('Area')).toHaveValue('East Midlands');
  expect(screen.getByLabelText('Winner changes only')).not.toBeChecked();
  expect(screen.getByRole('searchbox', { name: 'Search comparison seats or parties' })).toHaveValue('Boston');
  expect(screen.getByRole('button', { name: 'Export comparison' })).toBeEnabled();
  fireEvent.click(screen.getByLabelText('Winner changes only'));
  await waitFor(() => expect(new URLSearchParams(window.location.search).has('compareChanges')).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: /Boston and Skegness/ }));
  expect(screen.getByRole('heading', { name: 'Boston and Skegness' })).toBeInTheDocument();
});

test('comparison picker labels boundaries, filters choices, and falls back when filtering the selection', async () => {
  const notional = {
    ...MANIFEST.elections[0], id: '2019-notional-2024', label: '2019 notional · 2024 boundaries',
    year: 2019, isNotional: true, resultsFile: 'elections/2019-notional-2024.json',
  };
  const older = {
    ...MANIFEST.elections[0], id: '2019', label: '2019', year: 2019,
    boundarySetId: '2010', resultsFile: 'elections/2019.json',
  };
  const manifest = { ...MANIFEST, elections: [...MANIFEST.elections, notional, older] };
  window.history.replaceState({}, '', '/?election=2024&view=compare&compare=2019&compareCompatible=1');
  global.fetch = vi.fn((url) => {
    const data = url.includes('manifest.json') ? manifest : url.includes('summary') ? SUMMARY
      : url.includes('geojson') ? BOUNDARIES
        : url.includes('2019-notional-2024.json') || url.includes('2019.json') ? [{ ...SEAT }] : [SEAT];
    return Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
  });
  render(<App />);

  const picker = await screen.findByLabelText('Compare with');
  await waitFor(() => expect(picker).toHaveValue('2019-notional-2024'));
  expect(screen.getByRole('option', { name: /Same boundaries/ })).toBeInTheDocument();
  expect(screen.getByLabelText('Same boundary set only')).toBeChecked();

  fireEvent.click(screen.getByLabelText('Same boundary set only'));
  await waitFor(() => expect(new URLSearchParams(window.location.search).has('compareCompatible')).toBe(false));
  expect(screen.getByRole('option', { name: /Different boundaries/ })).toBeInTheDocument();
  fireEvent.change(picker, { target: { value: '2019' } });
  await waitFor(() => expect(picker).toHaveValue('2019'));
  expect(await screen.findByText(/different constituency boundaries/i)).toBeInTheDocument();

  fireEvent.click(screen.getByLabelText('Same boundary set only'));
  await waitFor(() => expect(picker).toHaveValue('2019-notional-2024'));
  await waitFor(() => expect(new URLSearchParams(window.location.search).get('compareCompatible')).toBe('1'));
});

test('opens the account route from the app and limits owner account loading to the verified owner', async () => {
  window.history.replaceState({}, '', '/');
  mockPublicDataFiles();
  const publicDataFetch = global.fetch;
  const fetchMock = vi.fn((url, options) => {
    if (url === '/api/auth/me') {
      return Promise.resolve(new Response(JSON.stringify({
        authenticated: true,
        isOwner: true,
        account: { subject: 'verified-owner-sub', name: 'Nate', email: 'owner@example.test' },
        pilotAccess: { status: 'none' },
      }), { headers: { 'Content-Type': 'application/json' } }));
    }
    if (String(url).startsWith('/api/admin/accounts')) {
      return Promise.resolve(new Response(JSON.stringify({ accounts: [], audit: [] }), {
        headers: { 'Content-Type': 'application/json' },
      }));
    }
    return publicDataFetch(url, options);
  });
  vi.stubGlobal('fetch', fetchMock);
  global.fetch = fetchMock;

  render(<App />);
  fireEvent.click(await screen.findByRole('tab', { name: 'Account' }));
  expect(await screen.findByRole('heading', { name: 'Access for teaching and journalism' })).toBeInTheDocument();
  expect(new URLSearchParams(window.location.search).get('view')).toBe('access');
  fireEvent.click(await screen.findByRole('button', { name: 'Open owner admin' }));
  expect(await screen.findByRole('heading', { name: 'Account and pilot access' })).toBeInTheDocument();
  expect(await screen.findByText('No matching accounts.')).toBeInTheDocument();
  expect(new URLSearchParams(window.location.search).get('view')).toBe('admin');
  expect(global.fetch.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/api/admin/accounts'))).toHaveLength(1);
});

test('saves a private Lab scenario through its API and removes its inputs from the public replay URL', async () => {
  window.history.replaceState({}, '', '/?view=lab');
  mockPublicDataFiles();
  const publicDataFetch = global.fetch;
  const savedRow = {
    id: 'private-1', name: 'Private newsroom test', releasePin: 'gennytracks-election-lab-v1',
    updatedAt: Math.floor(Date.now() / 1000), state: { releaseId: 'gennytracks-election-lab-v1', modelVersion: 'v1' },
  };
  const fetchMock = vi.fn((url, options) => {
    if (url === '/api/private/scenarios' && options?.method === 'POST') {
      return Promise.resolve(new Response(JSON.stringify({ id: savedRow.id }), {
        status: 201, headers: { 'Content-Type': 'application/json' },
      }));
    }
    if (url === '/api/private/scenarios') {
      const scenarios = global.fetch.mock.calls.some(([, request]) => request?.method === 'POST') ? [savedRow] : [];
      return Promise.resolve(new Response(JSON.stringify({ scenarios }), {
        headers: { 'Content-Type': 'application/json' },
      }));
    }
    return publicDataFetch(url, options);
  });
  vi.stubGlobal('fetch', fetchMock);
  global.fetch = fetchMock;

  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Private saved scenarios' })).toBeInTheDocument();
  fireEvent.change(await screen.findByLabelText('Name this private scenario'), { target: { value: savedRow.name } });
  fireEvent.click(await screen.findByRole('button', { name: 'Save privately' }));
  expect(await screen.findByText('Saved privately to this account.')).toBeInTheDocument();
  await waitFor(() => expect(new URLSearchParams(window.location.search).has('lab')).toBe(false));
  expect(new URLSearchParams(window.location.search).get('view')).toBe('lab');
  const saveCall = global.fetch.mock.calls.find(([url, options]) => url === '/api/private/scenarios' && options?.method === 'POST');
  expect(JSON.parse(saveCall[1].body)).toMatchObject({ name: savedRow.name, state: expect.any(Object) });
}, 15000);

test('opens an older private Lab save on the current model without losing its saved view', async () => {
  window.history.replaceState({}, '', '/?view=lab');
  mockPublicDataFiles();
  const publicDataFetch = global.fetch;
  const savedRow = {
    id: 'legacy-lab-1', name: 'Earlier Lab run', releasePin: 'gennytracks-election-lab-v1/v1/v1',
    updatedAt: Math.floor(Date.now() / 1000),
    state: {
      view: 'lab',
      dataRelease: RESEARCH_RELEASE_POINTER.releaseId,
      dataHash: RESEARCH_RELEASE_POINTER.contentHash,
      lab: {
        releaseId: 'gennytracks-election-lab-v1', modelVersion: 'v1', assumptionSetId: 'v1',
        region: 'East Midlands', journey: 'story', journeyStep: 2,
      },
    },
  };
  const fetchMock = vi.fn((url, options) => {
    if (url === '/api/private/scenarios') {
      return Promise.resolve(new Response(JSON.stringify({ scenarios: [savedRow] }), {
        headers: { 'Content-Type': 'application/json' },
      }));
    }
    return publicDataFetch(url, options);
  });
  vi.stubGlobal('fetch', fetchMock);
  global.fetch = fetchMock;

  render(<App />);
  fireEvent.click(await screen.findByRole('tab', { name: 'Election Lab' }));
  expect(await screen.findByRole('heading', { name: 'Private saved scenarios' })).toBeInTheDocument();
  const region = await screen.findByRole('combobox', { name: 'Inspect region' });
  fireEvent.change(region, { target: { value: 'London' } });
  expect(region.value).toBe('London');

  fireEvent.click(await screen.findByRole('button', { name: 'Open and edit' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open the available v1 model' }));
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Inspect region' }).value).toBe('East Midlands'));
  expect(screen.getByText('Compare six named boundaries')).toBeInTheDocument();
  await waitFor(() => expect(new URLSearchParams(window.location.search).get('dataRelease')).toBe(RESEARCH_RELEASE_POINTER.releaseId));
  expect(new URLSearchParams(window.location.search).get('dataHash')).toBe(RESEARCH_RELEASE_POINTER.contentHash);
  expect(new URLSearchParams(window.location.search).get('view')).toBe('lab');
}, 15000);
