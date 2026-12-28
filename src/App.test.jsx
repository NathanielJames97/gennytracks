import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { webcrypto } from 'node:crypto';
import { readShareState } from './lib/share';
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
      (data?.features || []).filter((f) => f.properties.id === 'E14001114').map((feature) => {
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

vi.mock('./components/TeachingMap', async (original) => ({ ...await original(), default: () => null }));

// Use the released files for both live and archived routes, including the
// byte-level integrity checks. Only requests to the account service are faked.
const root = join(process.cwd(), 'public/data');
const pointer = JSON.parse(readFileSync(join(root, 'research-release.json')));
const pins = { dataRelease: pointer.releaseId, dataHash: pointer.contentHash };
const api = vi.fn();
const wait = { timeout: 6000 };
const boston = 'E14001114';

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  localStorage.clear();
  vi.stubGlobal('crypto', webcrypto);
  api.mockReset();
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    if (String(url).startsWith('/api/')) {
      return api(url, options) || Response.json({ access: 'denied' }, { status: 403 });
    }
    const file = String(url).split('/data/')[1]?.split('?')[0];
    if (file) {
      try {
        return new Response(readFileSync(join(root, decodeURIComponent(file))),
          { headers: { 'Content-Type': 'application/json' } });
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    return new Response(null, { status: 404 });
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function open(query = '') {
  window.history.replaceState({}, '', '/' + query);
  return render(<App />);
}
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const heading = (name) => screen.findByRole('heading', { name }, wait);
const mapSeat = () => screen.findByTestId('map-seat-' + boston, wait);
const searchField = 'Search constituencies, candidates or codes';

test('the national result, map layer, region and winning party carry through to the seat table', async () => {
  open();
  expect(await screen.findByText('28,809,340', {}, wait)).toBeInTheDocument();
  expect(screen.getByText('48,224,212')).toBeInTheDocument();
  expect(screen.getByText('59.7%')).toBeInTheDocument();
  expect(screen.getByText('411')).toBeInTheDocument();
  expect(fetch.mock.calls.map(([url]) => url)).toContain(import.meta.env.BASE_URL + 'data/manifest.json');
  change('Map layer', 'turnout');
  change('Country or region', 'East Midlands');
  change('Winning party', 'Reform UK');
  expect(await heading('2 seats')).toBeInTheDocument();
  click('Table');
  expect(await screen.findByText('Ashfield', {}, wait)).toBeInTheDocument();
  expect(screen.getByText('Boston and Skegness')).toBeInTheDocument();
  expect(screen.queryByText('Clacton')).not.toBeInTheDocument();
  expect(readShareState()).toMatchObject({ view: 'list', mode: 'turnout', party: 'Reform UK', region: 'East Midlands' });
});

test('finding a losing candidate opens the full ballot, including the declared winner', async () => {
  open();
  const search = await screen.findByLabelText(searchField, {}, wait);
  fireEvent.focus(search);
  change(searchField, 'Matt Warman');
  expect(await screen.findByRole('option', { name: /Boston and Skegness/ })).toHaveTextContent('Matt Warman');
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(await heading('Boston and Skegness')).toBeInTheDocument();
  expect(screen.getByText('2,010')).toBeInTheDocument();
  const table = screen.getByRole('table');
  expect(within(table).getByText('Richard Tice')).toBeInTheDocument();
  expect(within(table).getByText('15,520')).toBeInTheDocument();
  expect(within(table).getByText('Matt Warman')).toBeInTheDocument();
  expect(readShareState()).toMatchObject({ view: 'seat', seat: boston });
  window.history.back();
  await waitFor(() => expect(readShareState().seat).toBeUndefined());
  expect(await screen.findByLabelText(searchField, {}, wait)).toHaveValue('Matt Warman');
});

test('selecting a projected map seat keeps modelled and declared evidence separate', async () => {
  open('?election=2024&swingParty=Conservative&swing=15&projection=1');
  await waitFor(() => expect(readShareState().scenario).toBeDefined(), wait);
  fireEvent.click(await mapSeat());
  await heading('Boston and Skegness');
  expect(screen.getByText('Applied 2024 scenario')).toBeInTheDocument();
  expect(screen.getByText(/Projected winner/)).toHaveTextContent('Conservative');
  expect(screen.getByText('Declared winner')).toBeInTheDocument();
  expect(screen.getByLabelText('Ballot measure')).toHaveValue('projected');
  change('Ballot measure', 'share');
  expect(screen.getByText('15,520')).toBeInTheDocument();
  expect(readShareState()).toMatchObject({ seat: boston, projection: '1' });
});

test('a matched-seat link preserves area and search while building an evidence briefing', async () => {
  open('?view=compare&election=2024&compare=2019-notional-2024&compareView=seats&compareArea=East+Midlands&compareQuery=Boston&compareChanges=0');
  const include = await screen.findByLabelText('Include Boston and Skegness in briefing', {}, wait);
  expect(screen.getByLabelText('Area')).toHaveValue('East Midlands');
  expect(screen.getByLabelText('Winner changes only')).not.toBeChecked();
  expect(screen.getByDisplayValue('Boston')).toBeInTheDocument();
  fireEvent.click(include);
  expect(readShareState()).toMatchObject({ ...pins, compareArea: 'East Midlands', compareQuery: 'Boston',
    compareSeats: [boston], compareChanges: '0', compareView: 'seats' });
  click('Briefing (1)');
  expect(await screen.findByLabelText('Briefing preview')).toHaveTextContent('Boston and Skegness');
  expect(readShareState().compareView).toBe('brief');
});

test('a declared 2019 comparison only offers party totals until a compatible baseline is chosen', async () => {
  open('?election=2024&view=compare&compare=2019');
  const picker = await screen.findByLabelText('Compare with', {}, wait);
  expect(picker).toHaveValue('2019');
  expect(within(picker).getAllByRole('option', { name: /Different boundaries/ })).toHaveLength(5);
  expect(screen.queryByRole('button', { name: /Matched seats/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('Same boundaries only'));
  await waitFor(() => expect(picker).toHaveValue('2019-notional-2024'));
  expect(within(picker).getAllByRole('option')).toHaveLength(1);
  expect(await screen.findByRole('button', { name: /Matched seats/ }, wait)).toBeEnabled();
  expect(readShareState()).toMatchObject({ compareCompatible: '1', compare: '2019-notional-2024' });
});

test('a teaching round and the Hull trail share the same archived inputs', async () => {
  open();
  await mapSeat();
  click('Teaching');
  fireEvent.click(await screen.findByRole('button', { name: 'Hull trail' }, wait));
  await heading(/Which seat changed winning party/);
  expect(readShareState()).toMatchObject({ ...pins, view: 'discovery', lesson: 'trail' });
  expect(screen.getByRole('group', { name: 'Choose a Hull or East Yorkshire seat' })).toHaveTextContent('Kingston upon Hull');
  click('Daily question');
  expect(readShareState().discoveryDate).toMatch(/^\d{4}-\d\d-\d\d$/);
});

test('a missing data file reports a recoverable load error', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
  open();
  await heading('Election results could not load');
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
});

test('a broken archive pin never silently substitutes the current comparison', async () => {
  open('?view=compare&election=2024&compare=2019-notional-2024&dataRelease=' + pointer.releaseId + '&dataHash=' + 'a'.repeat(64));
  await heading(/failed verification|different data release/);
  expect(screen.queryByLabelText('Compare with')).not.toBeInTheDocument();
  click('Explore current results');
  expect(await mapSeat()).toBeInTheDocument();
});

test('owner management loads only after entering the verified owner route', async () => {
  api.mockImplementation((url) => {
    if (url === '/api/auth/me') return Response.json({
      authenticated: true, isOwner: true, pilotAccess: { status: 'none' },
      account: { subject: 'owner', name: 'Owner', email: 'owner@example.test' },
    });
    if (url.startsWith('/api/admin/accounts')) return Response.json({ accounts: [], audit: [] });
  });
  open();
  await mapSeat();
  click('Account');
  await heading('Account and access');
  const adminCalls = () => api.mock.calls.filter(([url]) => url.startsWith('/api/admin/accounts'));
  expect(adminCalls()).toHaveLength(0);
  fireEvent.click(await screen.findByRole('button', { name: 'Open owner admin' }));
  await heading('Account and pilot access');
  expect(await screen.findByText('No matching accounts.')).toBeInTheDocument();
  expect(readShareState().view).toBe('admin');
  expect(adminCalls()).toHaveLength(1);
});

test('a private Lab save includes its pins in the request and removes them from the address', async () => {
  api.mockImplementation((url, options) => {
    if (url === '/api/pilot/workspace') return Response.json({ access: 'granted', privateScenarioLibrary: true });
    if (url === '/api/private/scenarios' && options?.method === 'POST') {
      return Response.json({ id: 'private-1' }, { status: 201 });
    }
  });
  open('?view=lab');
  const name = 'Newsroom test';
  const field = await screen.findByLabelText('Election Lab name', {}, wait);
  change('Inspect region', 'London');
  expect(readShareState()).toMatchObject({ ...pins, lab: { region: 'London' } });
  fireEvent.change(field, { target: { value: name } });
  click('Save privately');
  await waitFor(() => expect(readShareState()).toEqual({ view: 'lab' }));
  const post = api.mock.calls.find(([url, options]) => url === '/api/private/scenarios' && options?.method === 'POST');
  expect(JSON.parse(post[1].body)).toMatchObject({ name, state: { ...pins, view: 'lab', lab: { region: 'London' } } });
  expect(screen.getByRole('button', { name: 'Leave private session' })).toBeInTheDocument();
});

test('opening an older private Lab version requires an explicit decision and keeps the saved step', async () => {
  const item = {
    id: 'legacy-lab-1', name: 'Earlier Lab run', releasePin: 'gennytracks-election-lab-v1/v1/v1',
    updatedAt: Math.floor(Date.now() / 1000),
    state: { view: 'lab', ...pins, lab: {
      releaseId: 'gennytracks-election-lab-v1', modelVersion: 'v1', assumptionSetId: 'v1',
      region: 'East Midlands', journey: 'story', journeyStep: 2,
    } },
  };
  api.mockImplementation((url) => {
    if (url === '/api/private/scenarios') return Response.json({ scenarios: [item] });
  });
  open('?view=saved');
  fireEvent.click(await screen.findByRole('button', { name: item.name }, wait));
  fireEvent.click(await screen.findByRole('button', { name: 'Open the available v1 model' }, wait));
  await heading('Compare six named boundaries');
  expect(readShareState()).toEqual({ view: 'lab' });
  const choices = screen.getAllByRole('button', { name: /^Add .+ to Compare/ });
  expect(choices).toHaveLength(6);
  fireEvent.click(choices[0]);
  expect(await screen.findByLabelText('Briefing preview', {}, wait)).toBeInTheDocument();
  expect(readShareState()).toEqual({ view: 'compare' });
}, 15000);

test('opens pricing from the main navigation and keeps all payments disabled on the public build', async () => {
  api.mockImplementation(url => url === '/api/auth/me' ? Response.json({ authenticated: false }) : null);
  open();
  await screen.findByRole('button', {name:'Plans'}, {timeout:10000});
  fireEvent.click(screen.getByRole('button',{name:'Plans'}));
  await screen.findByRole('heading',{name:'Start with the evidence. Go further with the tools.'},{timeout:10000});
  expect(screen.getByRole('heading',{name:'Plans and licences'})).toBeInTheDocument();
  expect(screen.getByText('£9')).toBeInTheDocument();
  expect(screen.getByText('£25')).toBeInTheDocument();
  expect(screen.getByText('£500')).toBeInTheDocument();
  expect((await screen.findAllByRole('button',{name:'Coming soon'})).every(b=>b.disabled)).toBe(true);
  expect(api.mock.calls.some(([url])=>String(url).includes('checkout'))).toBe(false);
},20000);

test('opens Product from the atlas without changing the default route', async () => {
  api.mockImplementation(url => url === '/api/billing/status' ? Response.json({enabled:false,tier:'free'}) : null);
  open();
  expect(await screen.findByText('28,809,340', {}, wait)).toBeInTheDocument();
  expect(screen.queryByRole('heading', {name:/Election research, not just election maps/})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Product'}));
  expect(await screen.findByRole('heading',{name:/Election research, not just election maps/},{timeout:10000})).toBeInTheDocument();
  expect(readShareState().view).toBe('product');
  expect(screen.getByRole('link',{name:'Open the full comparison'})).toHaveAttribute('href', expect.stringContaining('compare=2019-notional-2024'));
}, 20000);

test('direct Product URL is a safe public route with no purchase action', async () => {
  api.mockImplementation(url => url === '/api/billing/status' ? Response.json({enabled:false,tier:'free'}) : null);
  open('?view=product');
  expect(await screen.findByRole('heading',{name:/Election research, not just election maps/},{timeout:10000})).toBeInTheDocument();
  expect(await screen.findByText('Subscriptions coming soon')).toBeInTheDocument();
  expect(api.mock.calls.some(([url])=>String(url).includes('checkout'))).toBe(false);
},20000);
