import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AccessPortal from './AccessPortal';
import AdminPortal from './AdminPortal';

vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: () => true,
  startRegistration: vi.fn(async () => ({ id: 'credential-fixture', response: {} })),
  startAuthentication: vi.fn(async () => ({ id: 'credential-fixture', response: {} })),
}));

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Election Lab access screens', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/?view=access');
    global.fetch = vi.fn();
  });

  it('keeps purchase unavailable and makes no checkout or payment request', async () => {
    global.fetch.mockResolvedValue(jsonResponse({ authenticated: false }));
    render(<AccessPortal onNavigate={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'Sign in with passkey' })).toBeInTheDocument();
    expect(screen.getByText('Coming soon')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Purchase unavailable' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Purchase unavailable' }));
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
    expect(global.fetch.mock.calls.map(([url]) => url)).toEqual(['/api/auth/me']);
  });

  it('creates an account through the passkey routes without requesting payment', async () => {
    global.fetch
      .mockResolvedValueOnce(jsonResponse({ authenticated: false }))
      .mockResolvedValueOnce(jsonResponse({ challenge: 'registration-options' }))
      .mockResolvedValueOnce(jsonResponse({ authenticated: true }))
      .mockResolvedValueOnce(jsonResponse({
        authenticated: true, isOwner: false, ownerSetupAvailable: true,
        account: { subject: 'passkey-sub', email: '', name: 'Seminar tutor' },
        pilotAccess: { status: 'none' },
      }))
      .mockResolvedValueOnce(jsonResponse({ passkeys: [{ id: 'key-1', deviceType: 'singleDevice', createdAt: 10 }] }));
    render(<AccessPortal onNavigate={vi.fn()} />);
    fireEvent.click(await screen.findByText('Create a new passkey account'));
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Seminar tutor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account with passkey' }));
    expect(await screen.findByRole('heading', { name: 'Your account' })).toBeInTheDocument();
    expect(await screen.findByText(/Passkeys on this account/)).toBeInTheDocument();
    expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/auth/me', '/api/auth/register/options', '/api/auth/register/verify',
      '/api/auth/me', '/api/account/passkeys',
    ]);
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes('checkout') || String(url).includes('payment'))).toBe(false);
  });

  it('does not request the admin account list for an ordinary signed-in member', async () => {
    global.fetch.mockResolvedValue(jsonResponse({
      authenticated: true,
      isOwner: false,
      account: { subject: 'member-sub', email: 'member@example.test', name: 'Member' },
      pilotAccess: { status: 'none', source: null, expiresAt: null },
    }));
    render(<AdminPortal onNavigate={vi.fn()} />);
    expect(await screen.findByRole('heading', { name: 'Owner access required' })).toBeInTheDocument();
    expect(global.fetch.mock.calls.map(([url]) => url)).toEqual(['/api/auth/me']);
  });

  it('loads account status for the verified owner and posts a manual grant', async () => {
    global.fetch
      .mockResolvedValueOnce(jsonResponse({ authenticated: true, isOwner: true }))
      .mockResolvedValueOnce(jsonResponse({
        accounts: [{
          subject: 'member-sub', name: 'Member', email: 'member@example.test',
          accessStatus: 'none', accessSource: null, expiresAt: null,
        }],
        audit: [],
      }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({
        accounts: [{
          subject: 'member-sub', name: 'Member', email: 'member@example.test',
          accessStatus: 'active', accessSource: 'manual', expiresAt: Math.floor(Date.now() / 1000) + 86400,
        }],
        audit: [],
      }));
    render(<AdminPortal onNavigate={vi.fn()} />);
    expect(await screen.findByText('member@example.test')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Grant' }));
    await waitFor(() => expect(screen.getByText('Source: manual')).toBeInTheDocument());
    const changeCall = global.fetch.mock.calls.find(([url]) => url === '/api/admin/entitlements');
    expect(changeCall[1]).toMatchObject({ method: 'POST', credentials: 'same-origin' });
    expect(JSON.parse(changeCall[1].body)).toMatchObject({ action: 'grant', subject: 'member-sub' });
  });

  it('signs out the current account through the server session endpoint', async () => {
    global.fetch
      .mockResolvedValueOnce(jsonResponse({
        authenticated: true,
        isOwner: false,
        account: { subject: 'member-sub', email: 'member@example.test', name: 'Member' },
        pilotAccess: { status: 'none' },
      }))
      .mockResolvedValueOnce(jsonResponse({ passkeys: [] }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    render(<AccessPortal onNavigate={vi.fn()} />);
    expect(await screen.findByRole('heading', { name: 'Your account' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('button', { name: 'Sign in with passkey' })).toBeInTheDocument();
    expect(global.fetch.mock.calls[2]).toMatchObject(['/api/auth/logout', expect.objectContaining({ method: 'POST' })]);
  });

  it('posts a server-side revoke and refreshes the displayed entitlement', async () => {
    global.fetch
      .mockResolvedValueOnce(jsonResponse({ authenticated: true, isOwner: true }))
      .mockResolvedValueOnce(jsonResponse({
        accounts: [{
          subject: 'member-sub', name: 'Member', email: 'member@example.test',
          accessStatus: 'active', accessSource: 'manual', expiresAt: Math.floor(Date.now() / 1000) + 86400,
        }],
        audit: [],
      }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({
        accounts: [{
          subject: 'member-sub', name: 'Member', email: 'member@example.test',
          accessStatus: 'none', accessSource: null, expiresAt: null,
        }],
        audit: [{ action: 'manual_revoke', actor: 'owner-sub', target: 'member-sub', createdAt: 10 }],
      }));
    render(<AdminPortal onNavigate={vi.fn()} />);
    expect(await screen.findByText('member@example.test')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    expect(await screen.findByText('No access')).toBeInTheDocument();
    const changeCall = global.fetch.mock.calls.find(([url]) => url === '/api/admin/entitlements');
    expect(JSON.parse(changeCall[1].body)).toMatchObject({ action: 'revoke', subject: 'member-sub' });
  });
});
