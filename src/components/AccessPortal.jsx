import React, { useEffect, useState } from 'react';
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import './AccessPortal.css';

async function readJsonResponse(response) {
  const type = response.headers.get('content-type') || '';
  if (!type.includes('application/json')) throw new Error('backend_unavailable');
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.error || 'request_failed'), { status: response.status, body });
  return body;
}

async function postJson(url, body = {}) {
  return readJsonResponse(await fetch(url, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
}

function messageFor(error, fallback) {
  if (error?.name === 'NotAllowedError') return 'The passkey request was cancelled or timed out. Try again when you are ready.';
  if (error?.message === 'owner_already_claimed') return 'Owner access has already been claimed.';
  if (error?.message === 'setup_token_invalid') return 'The owner setup key was not accepted.';
  if (error?.message === 'owner_recovery_failed') return 'Owner recovery could not be verified. Check the recovery code and try again.';
  if (error?.status === 503) return 'The account service is not configured for this deployment yet.';
  return fallback;
}

export default function AccessPortal({ onNavigate }) {
  const [status, setStatus] = useState({ kind: 'loading' });
  const [message, setMessage] = useState('');
  const [pilotMessage, setPilotMessage] = useState('');
  const [pilotLoading, setPilotLoading] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [showRecovery, setShowRecovery] = useState(false);
  const [passkeys, setPasskeys] = useState([]);
  const [busy, setBusy] = useState('');

  async function refreshAccount() {
    const account = await readJsonResponse(await fetch('/api/auth/me', {
      credentials: 'same-origin', cache: 'no-store',
    }));
    setStatus({ kind: 'ready', account });
    if (account.authenticated) await loadPasskeys();
    else setPasskeys([]);
    return account;
  }

  async function loadPasskeys() {
    try {
      const result = await readJsonResponse(await fetch('/api/account/passkeys', {
        credentials: 'same-origin', cache: 'no-store',
      }));
      setPasskeys(result.passkeys || []);
    } catch { setPasskeys([]); }
  }

  useEffect(() => {
    let active = true;
    fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' })
      .then(readJsonResponse)
      .then((account) => {
        if (!active) return;
        setStatus({ kind: 'ready', account });
        if (account.authenticated) void loadPasskeys();
      })
      .catch(() => { if (active) setStatus({ kind: 'unavailable' }); });
    return () => { active = false; };
  }, []);

  async function register(event) {
    event.preventDefault();
    setBusy('register'); setMessage(''); setRecoveryCode('');
    try {
      if (!browserSupportsWebAuthn()) throw new Error('webauthn_unsupported');
      const options = await postJson('/api/auth/register/options', { displayName });
      const credential = await startRegistration({ optionsJSON: options });
      await postJson('/api/auth/register/verify', { credential });
      setDisplayName('');
      await refreshAccount();
      setMessage('Your passkey account is ready. Add a second passkey or save a backup recovery option if owner access is enabled.');
    } catch (error) {
      setMessage(error.message === 'webauthn_unsupported'
        ? 'This browser does not support passkeys. Try a current browser on a device with screen lock enabled.'
        : messageFor(error, 'Account creation did not complete. You can safely try again.'));
    } finally { setBusy(''); }
  }

  async function signIn() {
    setBusy('login'); setMessage(''); setRecoveryCode('');
    try {
      if (!browserSupportsWebAuthn()) throw new Error('webauthn_unsupported');
      const options = await postJson('/api/auth/login/options');
      const credential = await startAuthentication({ optionsJSON: options });
      await postJson('/api/auth/login/verify', { credential });
      await refreshAccount();
      setMessage('You are signed in with your passkey.');
    } catch (error) {
      setMessage(error.message === 'webauthn_unsupported'
        ? 'This browser does not support passkeys. Try a current browser on a device with screen lock enabled.'
        : messageFor(error, 'Passkey sign-in did not complete. If this is your first visit, create an account below.'));
    } finally { setBusy(''); }
  }

  async function addPasskey() {
    setBusy('add-passkey'); setMessage('');
    try {
      const options = await postJson('/api/auth/register/options');
      const credential = await startRegistration({ optionsJSON: options });
      await postJson('/api/auth/register/verify', { credential });
      await loadPasskeys();
      setMessage('Passkey added to this account.');
    } catch (error) { setMessage(messageFor(error, 'The passkey could not be added.')); }
    finally { setBusy(''); }
  }

  async function removePasskey(id) {
    setBusy('remove:' + id); setMessage('');
    try {
      await readJsonResponse(await fetch('/api/account/passkeys/' + encodeURIComponent(id), {
        method: 'DELETE', credentials: 'same-origin', cache: 'no-store',
      }));
      await loadPasskeys();
      setMessage('Passkey removed from this account.');
    } catch (error) {
      setMessage(error.message === 'last_passkey_cannot_be_removed'
        ? 'Add a second passkey before removing the last one.'
        : 'The passkey could not be removed.');
    } finally { setBusy(''); }
  }

  async function claimOwner(event) {
    event.preventDefault(); setBusy('claim'); setMessage(''); setRecoveryCode('');
    try {
      const result = await postJson('/api/auth/owner/claim', { setupToken });
      setSetupToken(''); setRecoveryCode(result.recoveryCode || '');
      await refreshAccount();
      setMessage('Owner access is configured. Save the one-time recovery code somewhere private and offline.');
    } catch (error) { setMessage(messageFor(error, 'Owner setup did not complete.')); }
    finally { setBusy(''); }
  }

  async function recoverOwner(event) {
    event.preventDefault(); setBusy('recover'); setMessage(''); setRecoveryCode('');
    try {
      if (!browserSupportsWebAuthn()) throw new Error('webauthn_unsupported');
      const options = await postJson('/api/auth/owner/recover/options', { recoveryCode: recoveryInput });
      const credential = await startRegistration({ optionsJSON: options });
      const result = await postJson('/api/auth/owner/recover/verify', { credential });
      setRecoveryInput(''); setRecoveryCode(result.recoveryCode || '');
      await refreshAccount();
      setMessage('Owner access was recovered and its recovery code rotated. Save the new code privately and offline.');
    } catch (error) {
      setMessage(error.message === 'webauthn_unsupported'
        ? 'This browser does not support passkeys.'
        : messageFor(error, 'Owner recovery did not complete.'));
    } finally { setBusy(''); }
  }

  async function rotateRecoveryCode() {
    setBusy('rotate-recovery'); setMessage(''); setRecoveryCode('');
    try {
      const result = await postJson('/api/admin/recovery-code');
      setRecoveryCode(result.recoveryCode || '');
      setMessage('The previous recovery code no longer works. Save this replacement privately and offline.');
    } catch { setMessage('The recovery code could not be rotated.'); }
    finally { setBusy(''); }
  }

  async function signOut() {
    setMessage('');
    try {
      await postJson('/api/auth/logout');
      setStatus({ kind: 'ready', account: { authenticated: false } });
      setPasskeys([]); setPilotMessage(''); setRecoveryCode('');
    } catch { setMessage('Sign-out could not reach the account service. Please try again.'); }
  }

  async function checkPilotAccess() {
    setPilotLoading(true); setPilotMessage('');
    try {
      await readJsonResponse(await fetch('/api/pilot/workspace', { credentials: 'same-origin', cache: 'no-store' }));
      setPilotMessage('Your account has pilot access to the private saved-scenario workspace.');
    } catch (error) {
      setPilotMessage(error.status === 403 ? 'This account does not currently have pilot access.'
        : error.status === 401 ? 'Sign in to check pilot access.'
          : 'The pilot access service is not available on this deployment.');
    } finally { setPilotLoading(false); }
  }

  const account = status.kind === 'ready' ? status.account : null;
  const authenticated = Boolean(account?.authenticated);

  return (
    <section className="access-portal">
      <section className="access-hero">
        <p className="eyebrow">Genny Tracks Election Lab</p>
        <h2>Access for teaching and journalism</h2>
        <p className="access-intro">Explore the public election atlas and the Election Lab's transparent, replayable scenarios. Pilot accounts can save named Election Lab scenarios privately. Broader teaching and newsroom workspaces are planned.</p>
        <div className="access-badges" aria-label="Access availability">
          <span className="access-badge is-open">Public atlas and Lab: open</span>
          <span className="access-badge is-soon">Private pilot: by invitation</span>
        </div>
      </section>

      <div className="access-grid">
        <section className="access-card">
          <p className="eyebrow">Purchase</p>
          <h3>Private pilot access</h3>
          <p>Private pilot access is by invitation. Creating an account does not grant pilot access; no plan or price has been set.</p>
          <p className="access-coming">Coming soon</p>
          <button className="access-primary" type="button" disabled aria-disabled="true">Purchase unavailable</button>
          <p className="access-fineprint">There is no checkout, payment request, or subscription active on this page.</p>
        </section>

        <section className="access-card">
          <p className="eyebrow">Account</p>
          <h3>{authenticated ? 'Your account' : 'Passkey account'}</h3>
          {status.kind === 'loading' && <p role="status">Checking the account service.</p>}
          {status.kind === 'unavailable' && <>
            <p>The account service is not configured for this deployment yet. Public atlas and Lab routes remain open.</p>
            <button className="access-primary" type="button" disabled aria-disabled="true">Account setup pending</button>
          </>}
          {status.kind === 'ready' && !authenticated && <>
            <p>Sign in with a passkey, or create an account with a device screen lock or security key. The server stores the passkey public key and account metadata; the private key stays with your authenticator.</p>
            <div className="access-actions">
              <button className="access-primary" type="button" onClick={signIn} disabled={Boolean(busy)}>{busy === 'login' ? 'Waiting for passkey…' : 'Sign in with passkey'}</button>
              <button className="access-secondary" type="button" onClick={() => setShowRecovery((value) => !value)}>Recover owner access</button>
            </div>
            {showRecovery && <form className="passkey-form" onSubmit={recoverOwner}>
              <label><span>One-time owner recovery code</span><input autoComplete="off" value={recoveryInput} onChange={(event) => setRecoveryInput(event.target.value)} required /></label>
              <button className="access-secondary" type="submit" disabled={Boolean(busy)}>{busy === 'recover' ? 'Waiting for passkey…' : 'Recover owner account'}</button>
              <p className="access-fineprint">This works only with the recovery code issued during owner setup or the most recent rotation.</p>
            </form>}
            <details className="account-create">
              <summary>Create a new passkey account</summary>
              <form className="passkey-form" onSubmit={register}>
                <label><span>Display name</span><input autoComplete="name" maxLength={80} minLength={2} value={displayName} onChange={(event) => setDisplayName(event.target.value)} required /></label>
                <button className="access-secondary" type="submit" disabled={Boolean(busy)}>{busy === 'register' ? 'Waiting for passkey…' : 'Create account with passkey'}</button>
              </form>
              <p className="access-fineprint">Your display name is not verified identity. Registration never grants owner or pilot access.</p>
            </details>
          </>}
          {authenticated && <>
            <p className="access-account-name">{account.account.name || 'Passkey account'}</p>
            <p className="access-account-email">{account.account.email || 'No email linked'}</p>
            <p className="access-status-line">Pilot access: <strong>{account.pilotAccess?.status === 'active' ? 'Active' : 'Not granted'}</strong>
              {account.pilotAccess?.expiresAt ? ' · expires ' + new Date(account.pilotAccess.expiresAt * 1000).toLocaleString() : ''}
            </p>
            <div className="access-actions">
              <button className="access-secondary" type="button" onClick={checkPilotAccess} disabled={pilotLoading}>{pilotLoading ? 'Checking…' : 'Check pilot workspace'}</button>
              <button className="access-secondary" type="button" onClick={addPasskey} disabled={Boolean(busy)}>{busy === 'add-passkey' ? 'Waiting for passkey…' : 'Add another passkey'}</button>
              <button className="access-secondary" type="button" onClick={signOut}>Sign out</button>
              {account.isOwner && <button className="access-secondary" type="button" onClick={() => onNavigate('admin')}>Open owner admin</button>}
            </div>
            {pilotMessage && <p className="access-feedback" role="status">{pilotMessage}</p>}
            <section className="passkey-list" aria-labelledby="passkey-list-title">
              <h4 id="passkey-list-title">Passkeys on this account</h4>
              {passkeys.length ? <ul>{passkeys.map((key) => <li key={key.id}>
                <span>{key.deviceType === 'multiDevice' ? 'Synced passkey' : 'Device passkey'} · added {new Date(key.createdAt * 1000).toLocaleDateString()}</span>
                <button className="access-secondary" type="button" onClick={() => removePasskey(key.id)} disabled={Boolean(busy)} aria-label="Remove this passkey">Remove</button>
              </li>)}</ul> : <p className="access-fineprint">Passkey details are not available on this deployment.</p>}
            </section>
            {account.ownerSetupAvailable && <form className="passkey-form owner-setup" onSubmit={claimOwner}>
              <h4>Claim the one-time owner role</h4>
              <p className="access-fineprint">This is enabled only before an owner is established. Enter the private setup key provided by the site operator. The first claim is permanent and creates an offline recovery code.</p>
              <label><span>Private owner setup key</span><input type="password" autoComplete="off" value={setupToken} onChange={(event) => setSetupToken(event.target.value)} required /></label>
              <button className="access-secondary" type="submit" disabled={Boolean(busy)}>{busy === 'claim' ? 'Claiming…' : 'Claim owner role'}</button>
            </form>}
            {account.isOwner && <section className="passkey-list owner-recovery-actions">
              <h4>Owner recovery</h4>
              <p className="access-fineprint">Rotating a recovery code immediately invalidates the previous one. Keep the new code private and offline.</p>
              <button className="access-secondary" type="button" onClick={rotateRecoveryCode} disabled={Boolean(busy)}>{busy === 'rotate-recovery' ? 'Rotating…' : 'Rotate recovery code'}</button>
            </section>}
          </>}
        </section>
      </div>

      {recoveryCode && <section className="access-card recovery-code-card" aria-live="polite">
        <h3>Save this one-time recovery code</h3>
        <p>It will not be shown again. Store it in a private password manager or offline secure location. Never share it in chat or email.</p>
        <code>{recoveryCode}</code>
        <button className="access-secondary" type="button" onClick={() => { navigator.clipboard?.writeText(recoveryCode).then(() => setMessage('Recovery code copied. Save it privately and offline.')).catch(() => {}); }}>Copy recovery code</button>
      </section>}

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
