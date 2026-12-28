import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import ProductPage from './ProductPage';

afterEach(() => vi.unstubAllGlobals());
const mockStatus = status => vi.stubGlobal('fetch', vi.fn(async () => Response.json(status)));

test('markets actual archive evidence, exact study links and planned subscription features', async () => {
  mockStatus({ enabled: false, tier: 'free' });
  render(<ProductPage />);
  expect(screen.getByRole('heading', { name: /Election research, not just election maps/ })).toBeInTheDocument();
  expect(screen.getByText('304')).toBeInTheDocument();
  expect(screen.getByText('346')).toBeInTheDocument();
  expect(screen.getByRole('img', { name: /650 dots/ }).querySelectorAll('rect')).toHaveLength(650);
  expect(screen.getByRole('img', { name: /650 dots/ }).querySelectorAll('.changed')).toHaveLength(304);
  const url = new URL(screen.getByRole('link', { name: 'Open the full comparison' }).href);
  expect(url.searchParams.get('election')).toBe('2024');
  expect(url.searchParams.get('compare')).toBe('2019-notional-2024');
  expect(url.searchParams.get('compareView')).toBe('seats');
  expect(url.searchParams.get('dataRelease')).toBe('gtr-9e13965fcfe1c56de542');
  expect(url.searchParams.get('dataHash')).toHaveLength(64);
  expect(new URL(screen.getByRole('link', { name: 'Explore the counterfactual' }).href).searchParams.get('view')).toBe('lab');
  expect(new URL(screen.getByRole('link', { name: 'Open teaching studio' }).href).searchParams.get('lesson')).toBe('studio');
  expect(await screen.findByText('Subscriptions coming soon')).toBeInTheDocument();
  expect(screen.getAllByText('£9').length).toBeGreaterThan(0);
  expect(screen.getAllByText('£25').length).toBeGreaterThan(0);
  expect(screen.getAllByText('£500').length).toBeGreaterThan(0);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(fetch).toHaveBeenCalledWith('/api/billing/status', expect.objectContaining({ cache: 'no-store' }));
});

test('labels sandbox billing as test-only and never routes directly to checkout', async () => {
  mockStatus({ enabled: true, mode: 'sandbox', tier: 'free' });
  render(<ProductPage />);
  expect(await screen.findByText('Sandbox · test payments only')).toBeInTheDocument();
  expect(screen.getAllByRole('link').every(link => !link.href.includes('checkout'))).toBe(true);
});

test('shows availability for an explicitly enabled live billing mode', async () => {
  mockStatus({ enabled: true, mode: 'live', tier: 'free' });
  render(<ProductPage />);
  expect(await screen.findByText('Paid beta · invitations only')).toBeInTheDocument();
});

test('shows unresolved or failed availability truthfully instead of claiming subscriptions are coming soon', async () => {
  let reject;
  vi.stubGlobal('fetch',vi.fn(()=>new Promise((resolve, fail)=>{reject=fail;})));
  render(<ProductPage />);
  expect(screen.getByText('Checking subscription availability…')).toBeInTheDocument();
  expect(screen.queryByText('Subscriptions coming soon')).not.toBeInTheDocument();
  reject(new Error('offline'));
  expect(await screen.findByText('Availability temporarily unavailable')).toBeInTheDocument();
});
