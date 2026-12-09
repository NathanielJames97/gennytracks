import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import ElectionLab from './ElectionLab';

const releaseDir = join(process.cwd(), 'public', 'data', 'lab-releases', 'v1');
const data = {
  manifest: JSON.parse(readFileSync(join(releaseDir, 'manifest.json'), 'utf8')),
  declared: JSON.parse(readFileSync(join(releaseDir, '2024.json'), 'utf8')),
  notional: JSON.parse(readFileSync(join(releaseDir, '2019-notional-2024.json'), 'utf8')),
  geometry: JSON.parse(readFileSync(join(releaseDir, '2024-boundaries.geojson'), 'utf8')),
};
const pollsData = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'polls.json'), 'utf8'));
const currentState = {
  releaseId: 'gennytracks-election-lab-v1',
  modelVersion: 'regional-dhondt-fixed-votes-v1',
  assumptionSetId: 'regional-dhondt-fixed-votes-v1',
  region: 'UK',
};

test('shows accessible national, regional, and same-boundary result tables with provenance', () => {
  render(<ElectionLab data={data} status="ready" state={currentState} />);

  expect(screen.getByRole('heading', { name: /2024 FPTP and a regional list counterfactual/ })).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /National party seat totals/ })).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /2024 seats allocated region by region/ })).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /published 2019 notional snapshot and declared 2024 results/ })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /House of Commons Library/ })).toHaveAttribute('href', 'https://commonslibrary.parliament.uk/research-briefings/cbp-10009/');
  expect(screen.getByText(/illustrative counterfactual, not an election result/i)).toBeInTheDocument();
});

test('replays only after source publication, pins inputs, and scores the held-out GB result', () => {
  const onStateChange = vi.fn();
  const props = { data, status: 'ready', pollsData, pollsStatus: 'ready', state: currentState, onStateChange };
  const { rerender } = render(<ElectionLab {...props} />);

  expect(screen.getByRole('table', { name: /Reported Ipsos voting-intention inputs actually admitted/ })).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /GB model error against the separate held-out 2024 declared result/ })).toHaveTextContent('632');
  expect(screen.getByText(/cannot establish availability before voting closed/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /Build a story/ }));
  let newsroomState = onStateChange.mock.calls.at(-1)[0];
  rerender(<ElectionLab {...props} state={newsroomState} />);
  for (let index = 0; index < 4; index += 1) {
    onStateChange.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    newsroomState = onStateChange.mock.calls.at(-1)[0];
    rerender(<ElectionLab {...props} state={newsroomState} />);
  }
  expect(screen.getByRole('heading', { name: 'Check what was public by the cutoff' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open the as-of replay' })).toHaveAttribute('href', '#lab-historical-replay');

  onStateChange.mockClear();
  const asOf = screen.getByLabelText(/Replay as-of date/);
  fireEvent.change(asOf, { target: { value: '2024-07-03' } });
  const july3State = onStateChange.mock.calls.at(-1)[0];
  expect(july3State.historicalReplay).toMatchObject({
    version: 'dated-poll-replay-v1',
    asOf: '2024-07-03',
    geography: 'GB',
    method: 'uniform-party-delta-v1',
    pollArchiveUpdatedAt: pollsData.updatedAt,
    poll: null,
  });
  rerender(<ElectionLab {...props} state={july3State} />);
  expect(screen.queryByRole('table', { name: /GB model error against the separate held-out 2024 declared result/ })).not.toBeInTheDocument();
  expect(screen.getByText(/fieldwork that day, but its source page is dated 4 July/)).toBeInTheDocument();

  onStateChange.mockClear();
  fireEvent.change(screen.getByLabelText(/Replay as-of date/), { target: { value: '2024-07-04' } });
  const july4State = onStateChange.mock.calls.at(-1)[0];
  expect(july4State.historicalReplay.poll).toMatchObject({
    id: 'ipsos-2024-final',
    fieldworkEnd: '2024-07-03',
    publishedDate: '2024-07-04',
    geography: 'GB',
  });
  rerender(<ElectionLab {...props} state={july4State} />);
  expect(screen.getByRole('table', { name: /GB model error against the separate held-out 2024 declared result/ })).toBeInTheDocument();
  expect(screen.getByRole('table', { name: /Held-out declared GB party seats/ })).toBeInTheDocument();
});

test('shows an honest empty replay when the archive has no matched 2024 coverage', () => {
  render(<ElectionLab {...{
    data,
    status: 'ready',
    pollsData: { schemaVersion: 1, updatedAt: '2026-10-09', polls: [] },
    pollsStatus: 'ready',
    state: currentState,
  }} />);

  expect(screen.getByText(/No archived poll is matched/)).toBeInTheDocument();
  expect(screen.queryByRole('table', { name: /GB model error against the separate held-out 2024 declared result/ })).not.toBeInTheDocument();
});

test('keyboard controls and regional selector remain accessible', async () => {
  const onStateChange = vi.fn();
  const { rerender } = render(<ElectionLab data={data} status="ready" state={currentState} onStateChange={onStateChange} />);

  const exampleDisclosure = screen.getByText(/Current setup:/);
  exampleDisclosure.focus();
  expect(document.activeElement).toBe(exampleDisclosure);
  await userEvent.keyboard('{Enter}');
  await userEvent.tab();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Load Scotland focus/ }));
  await userEvent.tab();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Load Yorkshire focus/ }));
  await userEvent.tab();
  expect(document.activeElement).toBe(screen.getByRole('slider', { name: 'Run A national Labour swing' }));
  const selector = screen.getByRole('combobox', { name: 'Inspect region' });
  selector.focus();
  expect(document.activeElement).toBe(selector);
  fireEvent.change(selector, { target: { value: 'Northern Ireland' } });
  expect(onStateChange).toHaveBeenCalledWith({ ...currentState, region: 'Northern Ireland' });
  rerender(<ElectionLab data={data} status="ready" state={{ ...currentState, region: 'Northern Ireland' }} onStateChange={onStateChange} />);
  expect(screen.getByRole('table', { name: /Northern Ireland: each list’s fixed 2024 votes/ })).toBeInTheDocument();
  expect(screen.getByText(/separate 18-seat region/)).toBeInTheDocument();
});

test('does not silently replace a release or model pinned in a shared link', () => {
  render(<ElectionLab data={data} status="ready" state={{ ...currentState, releaseId: 'gennytracks-election-lab-v2' }} />);

  expect(screen.getByRole('alert')).toHaveTextContent(/different data release, model, or assumption set/);
  expect(screen.queryByRole('table', { name: /National party seat totals/ })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Open the available v1 model' })).toBeInTheDocument();
});

test('phone view starts with detailed Lab tools closed and opens them on request', () => {
  const previousWidth = window.innerWidth;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
  const { unmount } = render(<ElectionLab data={data} status="ready" state={currentState} />);

  const summary = screen.getByText('More Lab tools and controls');
  const disclosure = summary.closest('details');
  expect(disclosure.open).toBe(false);
  fireEvent.click(summary);
  expect(disclosure.open).toBe(true);
  expect(screen.getByRole('table', { name: /National party seat totals/ })).toBeInTheDocument();

  unmount();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousWidth });
});

test('the sensitivity table sorts its displayed seat rows from the column controls', () => {
  render(<ElectionLab data={data} status="ready" state={currentState} />);

  const table = screen.getByRole('table', { name: /candidate-level winner margins/ });
  const constituencySort = within(table).getByRole('button', { name: 'Constituency' });
  fireEvent.click(constituencySort);
  expect(constituencySort.closest('th')).toHaveAttribute('aria-sort', 'ascending');
  const names = within(table).getAllByRole('row').slice(1).map((row) => row.querySelector('th').childNodes[0].textContent.trim());
  expect(names).toEqual([...names].sort((left, right) => left.localeCompare(right, 'en-GB')));
});

test('phone studio uses the real release data and pins changed swing outcomes', () => {
  const onStateChange = vi.fn();
  const props = { data, status: 'ready', state: currentState, onStateChange };
  const { rerender } = render(<ElectionLab {...props} />);

  expect(screen.getByRole('heading', { name: '2024 swing' })).toBeInTheDocument();
  fireEvent.click(screen.getByText(/Current setup:/));
  expect(screen.getByRole('button', { name: /Load Scotland focus/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('slider', { name: 'Run A national Labour swing' })).toHaveValue('4');
  expect(screen.getByRole('status', { name: 'Current scenario result' })).toHaveTextContent('Run A changes 46 of 632 seat winners');
  const firstSeatRows = screen.getByRole('list', { name: 'First constituency changes from the selected scenario' });
  expect(within(firstSeatRows).getAllByRole('listitem').length).toBeGreaterThan(0);
  expect(within(firstSeatRows).getAllByText(/Run A/).length).toBeGreaterThan(0);

  fireEvent.change(screen.getByRole('slider', { name: 'Run A national Labour swing' }), { target: { value: '6' } });
  const changedState = onStateChange.mock.calls.at(-1)[0];
  expect(changedState.sensitivity.runs.A.swingPoints).toBe(6);
  rerender(<ElectionLab {...props} state={changedState} />);
  expect(screen.getByRole('status', { name: 'Current scenario result' })).toHaveTextContent('at +6.0 pp, Run A changes 65 of 632 seat winners');
  fireEvent.change(screen.getByLabelText('Scope'), { target: { value: 'NI' } });
  const northernIrelandState = onStateChange.mock.calls.at(-1)[0];
  rerender(<ElectionLab {...props} state={northernIrelandState} />);
  expect(screen.getByText(/Northern Ireland only\. Hypothetical scenario, not forecast\./)).toBeInTheDocument();
});

test('phone example buttons and swing control remain keyboard reachable', async () => {
  const onStateChange = vi.fn();
  render(<ElectionLab data={data} status="ready" state={currentState} onStateChange={onStateChange} />);

  const exampleDisclosure = screen.getByText(/Current setup:/);
  exampleDisclosure.focus();
  await userEvent.keyboard('{Enter}');
  const scotlandExample = screen.getByRole('button', { name: /Load Scotland focus/ });
  scotlandExample.focus();
  expect(document.activeElement).toBe(scotlandExample);
  await userEvent.keyboard('{Enter}');
  expect(onStateChange.mock.calls.at(-1)[0].sensitivity.runs.B.focusRegion).toBe('Scotland');

  const slider = screen.getByRole('slider', { name: 'Run A national Labour swing' });
  slider.focus();
  expect(document.activeElement).toBe(slider);
  expect(slider).toHaveAttribute('aria-describedby', 'lab-phone-swing-help');
});
