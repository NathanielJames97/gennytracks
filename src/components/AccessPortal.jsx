import React, { useEffect, useState } from 'react';
import './AccessPortal.css';

async function readJsonResponse(response) {
  const type = response.headers.get('content-type') || '';
  if (!type.includes('application/json')) throw new Error('backend_unavailable');
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.error || 'request_failed'), { status: response.status, body });
  return body;
}

export default function AccessPortal({ onNavigate }) {
  const [status, setStatus] = useState({ kind: 'loading' });
  const [message, setMessage] = useState('');
  const [pilotMessage, setPilotMessage] = useState('');
  const [pilotLoading, setPilotLoading] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' })
      .then(readJsonResponse)
      .then((account) => { if (active) setStatus({ kind: 'ready', account }); })
      .catch((error) => {
        if (!active) return;
        setStatus({ kind: error.status === 503 ? 'unavailable' : 'unavailable' });
      });
    const result = new URLSearchParams(window.location.search).get('signin');
    if (result === 'cancelled') setMessage('Sign-in was cancelled. You can try again whenever you are ready.');
    if (result === 'failed') setMessage('Sign-in did not complete. Please try again.');
    return () => { active = false; };
  }, []);

  const signInUrl = '/api/auth/google?returnTo=' + encodeURIComponent('/?view=access');

  async function signOut() {
    setMessage('');
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}',
      });
      await readJsonResponse(response);
      setStatus({ kind: 'ready', account: { authenticated: false } });
      setPilotMessage('');
    } catch {
      setMessage('Sign-out could not reach the account service. Please try again.');
    }
  }

  async function checkPilotAccess() {
    setPilotLoading(true);
    setPilotMessage('');
    try {
      await readJsonResponse(await fetch('/api/pilot/workspace', { credentials: 'same-origin', cache: 'no-store' }));
      setPilotMessage('Your account has pilot access to the private saved-scenario workspace.');
    } catch (error) {
      setPilotMessage(error.status === 403
        ? 'This account does not currently have pilot access.'
        : error.status === 401
          ? 'Sign in to check pilot access.'
          : 'The pilot access service is not available on this preview.');
    } finally {
      setPilotLoading(false);
    }
  }

  async function copySubject(subject) {
    try {
      await navigator.clipboard.writeText(subject);
      setMessage('Your verified account subject was copied.');
    } catch {
      setMessage('Copy was unavailable. Select the account subject below to copy it.');
    }
  }

  const account = status.kind === 'ready' ? status.account : null;
  const authenticated = Boolean(account?.authenticated);

  return (
    <section className="access-portal">
      <section className="access-hero">
        <p className="eyebrow">Genny Tracks Election Lab</p>
        <h2>Access for teaching and journalism</h2>
        <p className="access-intro">
          Explore the public election atlas and the Election Lab’s transparent, replayable scenarios.
          Pilot accounts can save named Election Lab scenarios privately. Broader teaching and newsroom workspaces are planned.
        </p>
        <div className="access-badges" aria-label="Access availability">
          <span className="access-badge is-open">Public atlas and Lab: open</span>
          <span className="access-badge is-soon">Private pilot: by invitation</span>
        </div>
      </section>

      <div className="access-grid">
        <section className="access-card">
          <p className="eyebrow">Purchase</p>
          <h3>Private pilot access</h3>
          <p>Self-service registration is not open. Invited accounts can sign in to check access; no plan or price has been set.</p>
          <p className="access-coming">Coming soon</p>
          <button className="access-primary" type="button" disabled aria-disabled="true">
            Purchase unavailable
          </button>
          <p className="access-fineprint">There is no checkout, payment request, or subscription active on this page.</p>
        </section>

        <section className="access-card">
          <p className="eyebrow">Account</p>
          <h3>{authenticated ? 'Your account' : 'Sign in'}</h3>
          {status.kind === 'loading' && <p role="status">Checking the account service…</p>}
          {status.kind === 'unavailable' && (
            <>
              <p>The login service is not configured for this deployment yet.</p>
              <button className="access-primary" type="button" disabled aria-disabled="true">Sign-in setup pending</button>
            </>
          )}
          {status.kind === 'ready' && !authenticated && (
            <>
              <p>Sign in with Google to manage your account and, if invited, verify pilot access.</p>
              <a className="access-primary" href={signInUrl}>Continue with Google</a>
            </>
          )}
          {authenticated && (
            <>
              <p className="access-account-name">{account.account.name}</p>
              <p className="access-account-email">{account.account.email}</p>
              <p className="access-status-line">
                Pilot access: <strong>{account.pilotAccess?.status === 'active' ? 'Active' : 'Not granted'}</strong>
                {account.pilotAccess?.expiresAt
                  ? ' · expires ' + new Date(account.pilotAccess.expiresAt * 1000).toLocaleString()
                  : ''}
              </p>
              <div className="access-actions">
                <button className="access-secondary" type="button" onClick={checkPilotAccess} disabled={pilotLoading}>
                  {pilotLoading ? 'Checking…' : 'Check pilot workspace'}
                </button>
                <button className="access-secondary" type="button" onClick={signOut}>Sign out</button>
              </div>
              {pilotMessage && <p className="access-feedback" role="status">{pilotMessage}</p>}
              <details className="access-subject">
                <summary>Owner setup identity</summary>
                <p>This verified Google account subject identifies your account for owner setup. It is not a password or sign-in token.</p>
                <code>{account.account.subject}</code>
                <button className="access-secondary" type="button" onClick={() => copySubject(account.account.subject)}>Copy account subject</button>
                {account.isOwner
                  ? <button className="access-secondary" type="button" onClick={() => onNavigate('admin')}>Open owner admin</button>
                  : <p className="access-fineprint">Owner admin is available only when this exact verified subject is configured for the deployment.</p>}
              </details>
            </>
          )}
        </section>
      </div>

      <section className="access-open-note">
        <h3>What remains open</h3>
        <p>The atlas, declared election results, published 2019 notional results, public Election Lab scenarios, share links, and exports remain available without an account.</p>
        <button className="access-secondary" type="button" onClick={() => onNavigate('overview')}>Return to the atlas</button>
      </section>
      {message && <p className="access-feedback" role="status">{message}</p>}
    </section>
  );
}

export { readJsonResponse };
