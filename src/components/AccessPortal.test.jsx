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
    expect(screen.getByText(/Access is by invitation/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /checkout|purchase|pay now|subscribe/i })).not.toBeInTheDocument();
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
    expect(global.fetch.mock.calls.map(([url]) => url)).toEqual(['/api/auth/me']);
  });

  it('keeps public sign-up closed and signs an invited account in with its password', async () => {
    global.fetch
      .mockResolvedValueOnce(jsonResponse({ authenticated: false }))
      .mockResolvedValueOnce(jsonResponse({
        authenticated: true,
      }))
      .mockResolvedValueOnce(jsonResponse({
        authenticated: true, isOwner: false, accountKind: 'password',
        account: { subject: 'password-sub', email: 'seminar@example.test', name: 'Seminar tutor' },
        pilotAccess: { status: 'none' },
      }))
      .mockResolvedValueOnce(jsonResponse({ passkeys: [] }));
    render(<AccessPortal onNavigate={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'Sign in with email and password' })).toBeInTheDocument();
    expect(screen.queryByText('Create a new passkey account')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'seminar@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long-fixture-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with email and password' }));
    expect(await screen.findByRole('heading', { name: 'Your account' })).toBeInTheDocument();
    expect(await screen.findByText('seminar@example.test')).toBeInTheDocument();
    expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/auth/me', '/api/auth/password/login',
      '/api/auth/me', '/api/account/passkeys',
    ]);
    expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toMatchObject({ email: 'seminar@example.test', password: 'long-fixture-password' });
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

it('distinguishes public account registration from invitation-only setup', async () => {
  global.fetch=vi.fn(async()=>jsonResponse({authenticated:false,signupEnabled:true,billing:{enabled:true,mode:'live',publicUkSales:true}}));
  render(<AccessPortal onNavigate={vi.fn()}/>);
  expect(await screen.findByText(/email address you registered with/)).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Create a free account'})).toBeInTheDocument();
  expect(screen.queryByText(/Use the email address from your invitation/)).not.toBeInTheDocument();
});
