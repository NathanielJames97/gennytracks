import { useState } from 'react';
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

function Workspace({ state = currentState, polls = pollsData, observe }) {
  const [active, setActive] = useState(state);
  return <ElectionLab {...{ data, pollsData: polls }} status="ready" pollsStatus="ready" state={active}
    onStateChange={(next) => { observe?.(next); setActive(next); }} />;
}
const button = (name) => screen.getByRole('button', { name });
const table = (name) => screen.getByRole('table', { name });
const change = (field, value) => fireEvent.change(field, { target: { value } });

test('shows national, regional and same-boundary results with an inspectable allocation and sources', async () => {
  render(<Workspace />);
  expect(table(/National party seat totals/)).toHaveTextContent(/411\s*234/);
  expect(table(/2024 seats allocated region by region/)).toHaveTextContent('650');
  const region = screen.getByRole('combobox', { name: 'Inspect region' });
  region.focus();
  expect(region).toHaveFocus();
  change(region, 'Northern Ireland');
  expect(table(/Northern Ireland regional D’Hondt allocation/)).toHaveTextContent('Region total');
  expect(screen.getByText(/18 seats separately/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('How each seat was awarded'));
  expect(within(table(/Winning list and quotient/)).getAllByRole('row')).toHaveLength(19);
  button('2019 and 2024').focus();
  await userEvent.keyboard('{Enter}');
  expect(table(/published 2019 notional snapshot and declared 2024 results/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Method, caveats, release and sources'));
  expect(screen.getByRole('link', { name: /House of Commons Library/ })).toHaveAttribute('href', 'https://commonslibrary.parliament.uk/research-briefings/cbp-10009/');
});

test('newsroom guide uses the dated replay and admits Ipsos only from its publication date', () => {
  const observe = vi.fn();
  render(<Workspace observe={observe} />);
  fireEvent.click(button('Guided analysis'));
  change(screen.getByLabelText('Guide step'), '4');
  expect(screen.getByRole('heading', { name: 'Check what was public by the cutoff' })).toBeInTheDocument();
  expect(table(/Model error across 632 seats/)).toHaveTextContent('Ipsos');
  expect(screen.getByText(/cannot tell if the poll was public/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Reported poll shares and source note'));
  expect(table(/Reported Ipsos voting-intention inputs/)).toBeInTheDocument();

  change(screen.getByLabelText(/Replay as-of date/), '2024-07-03');
  expect(observe.mock.calls.at(-1)[0].historicalReplay).toMatchObject({
    version: 'dated-poll-replay-v1', asOf: '2024-07-03', geography: 'GB',
    method: 'uniform-party-delta-v1', pollArchiveUpdatedAt: pollsData.updatedAt, poll: null,
  });
  expect(screen.queryByRole('table', { name: /Model error across/ })).not.toBeInTheDocument();
  expect(screen.getByText(/fieldwork that day, but its source page is dated 4 July/)).toBeInTheDocument();
  change(screen.getByLabelText(/Replay as-of date/), '2024-07-04');
  expect(observe.mock.calls.at(-1)[0].historicalReplay.poll).toMatchObject({
    id: 'ipsos-2024-final', fieldworkEnd: '2024-07-03', publishedDate: '2024-07-04', geography: 'GB',
  });
  expect(table(/Model error across 632 seats/)).toBeInTheDocument();
});

test('neither a missing archive nor a stale publication pin produces a score', () => {
  const state = { ...currentState, section: 'replay' };
  const empty = render(<Workspace state={state} polls={{ ...pollsData, polls: [] }} />);
  expect(screen.getByText(/No archived poll is matched/)).toBeInTheDocument();
  expect(screen.queryByRole('table', { name: /Model error across/ })).not.toBeInTheDocument();
  empty.unmount();

  const observe = vi.fn();
  const valid = render(<Workspace state={state} observe={observe} />);
  const pinned = observe.mock.calls.at(-1)[0];
  valid.unmount();
  render(<Workspace state={{ ...pinned, historicalReplay: { ...pinned.historicalReplay, asOf: '2024-07-03' } }} />);
  expect(screen.getByRole('alert')).toHaveTextContent(/different release, poll archive/);
  expect(screen.queryByRole('table', { name: /Model error across/ })).not.toBeInTheDocument();
});

test('does not silently replace a release or model pinned in a shared link', () => {
  render(<Workspace state={{ ...currentState, releaseId: 'gennytracks-election-lab-v2' }} />);
  expect(screen.getByRole('alert')).toHaveTextContent(/different data release, model, or assumption set/);
  expect(screen.queryByRole('table', { name: /National party seat totals/ })).not.toBeInTheDocument();
  expect(button('Open the available v1 model')).toBeInTheDocument();
});

test('swing controls pin the release, sort outcomes, and distinguish changed from different winners', async () => {
  const observe = vi.fn();
  render(<Workspace observe={observe} state={{ ...currentState, section: 'swing' }} />);
  button('Scotland').focus();
  await userEvent.keyboard('{Enter}');
  expect(observe.mock.calls.at(-1)[0].sensitivity.runs.B.focusRegion).toBe('Scotland');
  expect(screen.getByLabelText(/Vote-weighted scenario comparison/)).toHaveTextContent(/46 gains or losses/);
  change(screen.getByLabelText('Seat outcomes'), 'diff');
  const outcomes = table(/Baseline and two modelled winners/);
  expect(within(outcomes).getAllByRole('row')).toHaveLength(7);
  const sort = within(outcomes).getByRole('button', { name: 'Constituency' });
  fireEvent.click(sort);
  expect(sort.closest('th')).toHaveAttribute('aria-sort', 'ascending');
  const names = within(outcomes).getAllByRole('rowheader').map((cell) => cell.firstChild.textContent);
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en-GB')));
  const field = screen.getByLabelText('Uniform swing, points');
  expect(field).toHaveValue(4);
  change(field, '6');
  fireEvent.blur(field);
  expect(observe.mock.calls.at(-1)[0].sensitivity.runs.A.swingPoints).toBe(6);
  expect(screen.getByLabelText(/Vote-weighted scenario comparison/)).toHaveTextContent(/65 gains or losses/);
  change(screen.getByLabelText('Scope'), 'NI');
  expect(screen.getByText(/Northern Ireland is a single region/)).toBeInTheDocument();
  expect(screen.getByLabelText('Run B focus region')).toBeDisabled();
});
