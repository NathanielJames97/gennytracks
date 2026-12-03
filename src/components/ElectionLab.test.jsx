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

test('keyboard navigation reaches the region selector and exposes the NI allocation table', async () => {
  const onStateChange = vi.fn();
  const { rerender } = render(<ElectionLab data={data} status="ready" state={currentState} onStateChange={onStateChange} />);

  userEvent.tab();
  expect(document.activeElement).toHaveTextContent('Teach a class');
  const selector = screen.getByRole('combobox', { name: 'Inspect region' });
  for (let index = 0; index < 40 && document.activeElement !== selector; index += 1) userEvent.tab();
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

test('the sensitivity table sorts its displayed seat rows from the column controls', () => {
  render(<ElectionLab data={data} status="ready" state={currentState} />);

  const table = screen.getByRole('table', { name: /candidate-level winner margins/ });
  const constituencySort = within(table).getByRole('button', { name: 'Constituency' });
  fireEvent.click(constituencySort);
  expect(constituencySort.closest('th')).toHaveAttribute('aria-sort', 'ascending');
  const names = within(table).getAllByRole('row').slice(1).map((row) => row.querySelector('th').childNodes[0].textContent.trim());
  expect(names).toEqual([...names].sort((left, right) => left.localeCompare(right, 'en-GB')));
});
