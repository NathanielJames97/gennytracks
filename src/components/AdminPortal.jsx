import React, { useEffect, useMemo, useState } from 'react';
import { readJsonResponse } from '../lib/account-api';
import './AccessPortal.css';
import { OwnerBillingOperations } from './BillingOperations';
import { OwnerTeams } from './TeamsPage';
import { PLANS } from '../lib/billing-plans.mjs';

function localDateAfterDays(days) {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function formatDate(seconds) {
  return seconds ? new Date(seconds * 1000).toLocaleString() : '—';
}

export default function AdminPortal({ onNavigate }) {
  const [teamsEnabled,setTeamsEnabled]=useState(false);
  const [operationsEnabled,setOperationsEnabled]=useState(false);
  const [phase, setPhase] = useState('loading');
  const [error, setError] = useState('');
  const [accounts, setAccounts] = useState([]);
  const [audit, setAudit] = useState([]);
  const [query, setQuery] = useState('');
  const [expiresAt, setExpiresAt] = useState(() => localDateAfterDays(30));
  const [reason, setReason] = useState('');
  const [busySubject, setBusySubject] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteLink, setInviteLink] = useState('');

  async function loadAccounts(search = '') {
    const url = '/api/admin/accounts?q=' + encodeURIComponent(search);
    const result = await readJsonResponse(await fetch(url, {
      credentials: 'same-origin', cache: 'no-store',
    }));
    setAccounts(result.accounts);
    setAudit(result.audit);
  }

  useEffect(() => {
    let active = true;
    fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' })
      .then(readJsonResponse)
      .then(async (account) => {
        if (!active) return;
        setTeamsEnabled(!!account.organisationsEnabled);
        setOperationsEnabled(!!(account.billingOperationsEnabled||account.billing?.operationsEnabled));
        if (!account.authenticated) {
          setPhase('signed-out');
          return;
        }
        if (!account.isOwner) {
          setPhase('denied');
          return;
        }
        await loadAccounts();
        if (active) setPhase('owner');
      })
      .catch((requestError) => {
        if (active) {
          setPhase(requestError.status === 503 ? 'unavailable' : 'unavailable');
          setError(requestError.status === 503 ? 'The account database or owner bootstrap is not configured.' : 'The admin service is unavailable.');
        }
      });
    return () => { active = false; };
  }, []);

  async function submitSearch(event) {
    event.preventDefault();
    setError('');
    try {
      await loadAccounts(query);
    } catch {
      setError('Account search failed. Your current results are unchanged.');
    }
  }

  async function updateAccess(account, action) {
    setBusySubject(account.subject);
    setError('');
    try {
      const body = {
        action,
        subject: account.subject,
        reason: reason.trim(),
        ...(action === 'grant' ? { expiresAt: new Date(expiresAt).toISOString() } : {}),
      };
      await readJsonResponse(await fetch('/api/admin/entitlements', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }));
      await loadAccounts(query);
    } catch (requestError) {
      setError(requestError.status === 409 ? 'There is no active grant to revoke for that account.' : 'The access change did not complete.');
    } finally {
      setBusySubject('');
    }
  }

  async function createInvite(event) {
    event.preventDefault();
    setError(''); setInviteLink(''); setBusySubject('invite');
    try {
      const invite = await readJsonResponse(await fetch('/api/admin/invites', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: inviteEmail }),
      }));
      setInviteEmail('');
      setInviteLink(window.location.origin + '/?view=access#invite=' + encodeURIComponent(invite.inviteCode));
      await loadAccounts(query);
    } catch (requestError) {
      setError(requestError.status === 409
        ? 'That address already has an account or an active invite.'
        : requestError.status === 429 ? 'Too many invite requests. Wait before trying again.'
          : 'The invitation could not be created.');
    } finally { setBusySubject(''); }
  }

  const auditRows = useMemo(() => audit.map((entry) => ({
    ...entry,
    description: entry.action === 'manual_grant' ? 'Pilot access granted' : 'Pilot access revoked',
  })), [audit]);

  return (
    <section className="access-portal admin-portal">
      <section className="access-hero">
        <h1>Account and pilot access</h1>
        <p className="access-intro">Manage temporary manual pilot access. Every successful change is recorded on the server.</p>
      </section>

      {phase === 'loading' && <p role="status">Verifying owner access…</p>}
      {phase === 'signed-out' && (
        <section className="access-card">
          <h3>Sign in required</h3>
          <p>Sign in with the owner’s invited email and password or passkey on the access page to continue.</p>
          <button className="access-primary" type="button" onClick={() => onNavigate('access')}>Go to owner sign-in</button>
        </section>
      )}
      {phase === 'denied' && (
        <section className="access-card" role="status">
          <h3>Owner access required</h3>
          <p>This account is not configured as the owner for this deployment.</p>
          <button className="access-secondary" type="button" onClick={() => onNavigate('access')}>Back to access page</button>
        </section>
      )}
      {phase === 'unavailable' && (
        <section className="access-card">
          <h3>Admin service unavailable</h3>
          <p>{error || 'The server-side admin service is not configured.'}</p>
          <button className="access-secondary" type="button" onClick={() => onNavigate('access')}>Back to access page</button>
        </section>
      )}

      {phase === 'owner' && (
        <>
          <section className="access-card">
            <h3>Invite a pilot account</h3>
            <p>Enter the exact email address. This app does not send email; copy the single-use link and deliver it privately. Creating an account does not grant pilot access; grant it below when appropriate.</p>
            <form className="admin-search" onSubmit={createInvite}>
              <label><span>Invitee email address</span><input type="email" autoComplete="off" maxLength={254} value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} required /></label>
              <button className="access-secondary" type="submit" disabled={busySubject === 'invite'}>{busySubject === 'invite' ? 'Creating invite.' : 'Create seven-day invite'}</button>
            </form>
            {inviteLink && <div className="passkey-form">
              <label className="invite-link-label"><span>One-time invite link — shown once</span><input readOnly value={inviteLink} onFocus={(event) => event.target.select()} /></label>
              <button className="access-secondary" type="button" onClick={() => navigator.clipboard?.writeText(inviteLink).then(() => setError('Invite link copied; deliver it privately.')).catch(() => setError('Select and copy the invite link above.'))}>Copy invite link</button>
            </div>}
          </section>
          {teamsEnabled&&<OwnerTeams/>}
          {operationsEnabled&&<OwnerBillingOperations/>}
          <section className="access-card">
            <h3>Find accounts</h3>
            <form className="admin-search" onSubmit={submitSearch}>
              <label>
              <span>Search by name, email, or account ID</span>
                <input value={query} onChange={(event) => setQuery(event.target.value)} type="search" maxLength={100} />
              </label>
              <button className="access-secondary" type="submit">Search accounts</button>
            </form>
            <div className="admin-grant-defaults">
              <label>
                <span>Grant expiry</span>
                <input type="datetime-local" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} />
              </label>
              <label>
                <span>Audit reason</span>
                <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="Optional, for example: invited seminar pilot" />
              </label>
            </div>
            <div className="admin-table-wrap" role="region" aria-label="Accounts and pilot access" tabIndex="0">
              <table className="admin-table">
                <thead><tr><th scope="col">Account</th><th scope="col">Pilot access</th><th scope="col">Actions</th></tr></thead>
                <tbody>
                  {accounts.map((account) => (
                    <tr key={account.subject}>
                      <td>
                        <strong>{account.name || 'Passkey account'}</strong>
                        <span className="admin-email">{account.email || 'No email linked'}</span>
                        <span className="admin-email">{account.accountKind === 'passkey' ? `Passkey account · ${account.passkeyCount} passkey(s)` : account.accountKind === 'password' ? 'Email/password account' : 'Legacy account'}</span>
                        <details className="admin-subject"><summary>Account ID</summary><code>{account.subject}</code></details>
                      </td>
                      <td>
                        <strong>{account.accessStatus === 'active' ? 'Active' : 'No access'}</strong>
                        <span className="admin-email">Source: {account.accessSource || '—'}</span>
                        <span className="admin-email">Expiry: {formatDate(account.expiresAt)}</span>
                        {account.billing && <div className="admin-email"><strong>Subscription: {PLANS[account.billing.tier]?.name || 'Free'}</strong><br />Status: {account.billing.status}{account.billing.paidUntil ? ' · through ' + formatDate(account.billing.paidUntil) : ''}{account.billing.status === 'review_required' ? ' · Review in Stripe before restoring paid access.' : ''}</div>}
                      </td>
                      <td>
                        <div className="admin-actions">
                          <button className="access-secondary" type="button" disabled={busySubject === account.subject}
                            onClick={() => updateAccess(account, 'grant')}>Grant</button>
                          <button className="access-secondary" type="button" disabled={busySubject === account.subject || account.accessStatus !== 'active'}
                            onClick={() => updateAccess(account, 'revoke')}>Revoke</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!accounts.length && <tr><td colSpan="3">No matching accounts.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="access-fineprint">Showing up to 100 accounts. Passwords, session tokens, and payment details are never displayed or stored by this admin page.</p>
          </section>

          <section className="access-card">
            <h3>Recent access audit</h3>
            {auditRows.length ? (
              <ol className="admin-audit-list">
                {auditRows.map((entry, index) => (
                  <li key={entry.createdAt + entry.action + entry.target + index}>
                    <strong>{entry.description}</strong>
                    <span>{formatDate(entry.createdAt)} · target {entry.target} · actor {entry.actor}</span>
                    {entry.details?.expiresAt && <span>Expiry: {formatDate(entry.details.expiresAt)}</span>}
                    {entry.details?.reason && <span>Reason: {entry.details.reason}</span>}
                  </li>
                ))}
              </ol>
            ) : <p>No access changes have been recorded.</p>}
          </section>
        </>
      )}
      {error && phase === 'owner' && <p className="access-feedback" role="alert">{error}</p>}
      <p className="admin-return"><button className="access-secondary" type="button" onClick={() => onNavigate('access')}>Back to access page</button></p>
    </section>
  );
}
