import React, { useEffect, useState } from 'react';
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { ArrowLeft, ArrowRight, Bookmark, BookOpen, FileText, LockKeyhole, Search } from 'lucide-react';
import './AccessPortal.css';
import BillingPanel from './BillingPanel';
import PublicSignup from './PublicSignup';

import { readJsonResponse } from '../lib/account-api';

async function postJson(url, body = {}) {
  return readJsonResponse(await fetch(url, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
}

function messageFor(error, fallback) {
  if (error?.name === 'NotAllowedError') return 'The passkey request was cancelled or timed out. Try again when you are ready.';
  if (error?.message === 'owner_already_claimed') return 'Owner access has already been claimed.';
  if (error?.message === 'owner_invitee_account_exists') return 'That email already has an account. Use a different address for the initial owner invitation.';
  if (error?.message === 'setup_token_invalid' || error?.message === 'owner_setup_failed') return 'The owner setup token was not accepted.';
  if (error?.message === 'owner_invite_already_issued') return 'The one-time owner invitation has already been issued.';
  if (error?.message === 'owner_recovery_failed') return 'Owner recovery could not be verified. Check the recovery code and try again.';
  if (error?.status === 503) return 'The account service is not configured for this deployment yet.';
  return fallback;
}

export default function AccessPortal({ onNavigate, onSignedOut }) {
  const [status, setStatus] = useState({ kind: 'loading' });
  const [message, setMessage] = useState('');
  const [pilotMessage, setPilotMessage] = useState('');
  const [pilotLoading, setPilotLoading] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [invitePasswordConfirm, setInvitePasswordConfirm] = useState('');
  const [ownerInviteLink, setOwnerInviteLink] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [showRecovery, setShowRecovery] = useState(false);
  const [verificationFlow,setVerificationFlow]=useState(()=>{const p=new URLSearchParams(window.location.hash.slice(1));return !!(p.get('signup')||p.get('reset'));});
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

  useEffect(() => {
    const code = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('invite') || '';
    if (code) {
      setInviteCode(code);
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
  }, []);

  function inviteUrl(code) {
    return window.location.origin + '/?view=access#invite=' + encodeURIComponent(code);
  }

  async function signInWithPassword(event) {
    event.preventDefault();
    setBusy('password-login'); setMessage(''); setRecoveryCode('');
    try {
      await postJson('/api/auth/password/login', { email: loginEmail, password: loginPassword });
      setLoginPassword('');
      await refreshAccount();
      setMessage('You are signed in.');
    } catch (error) {
      setMessage(error.status === 429 ? 'Too many sign-in attempts. Wait before trying again.'
        : messageFor(error, 'Email or password was not accepted.'));
    } finally { setBusy(''); }
  }

  async function acceptInvite(event) {
    event.preventDefault(); setMessage('');
    if (invitePassword !== invitePasswordConfirm) {
      setMessage('The passwords do not match.');
      return;
    }
    setBusy('accept-invite');
    try {
      await postJson('/api/auth/invites/accept', {
        inviteCode, email: inviteEmail, displayName, password: invitePassword,
      });
      setInvitePassword(''); setInvitePasswordConfirm(''); setDisplayName(''); setInviteCode('');
      await refreshAccount();
      setMessage('Invitation accepted. You are signed in.');
    } catch (error) {
      setMessage(error.status === 429 ? 'Too many invite attempts. Wait before trying again.'
        : error.message === 'password_policy_failed'
          ? 'Use a passphrase of at least 15 characters.'
          : messageFor(error, 'This invitation could not be accepted. Check the email and try again.'));
    } finally { setBusy(''); }
  }

  async function createOwnerInvite(event) {
    event.preventDefault(); setBusy('owner-invite'); setMessage(''); setOwnerInviteLink('');
    try {
      const result = await postJson('/api/auth/owner/invite', { email: inviteEmail, setupToken });
      const link = inviteUrl(result.inviteCode);
      setOwnerInviteLink(link); setSetupToken('');
      await refreshAccount();
      setMessage('One-time owner invite created. Deliver this link privately to the exact address shown; the app does not send email.');
    } catch (error) {
      setMessage(error.status === 429 ? 'Too many setup attempts. Wait before trying again.'
        : messageFor(error, 'The owner invitation could not be created.'));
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
        : messageFor(error, status.account?.signupEnabled?'Passkey sign-in did not complete. If you are new here, create a free account below.':'Passkey sign-in did not complete. New accounts require a private invitation.'));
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
      onSignedOut?.();
    } catch { setMessage('Sign-out could not reach the account service. Please try again.'); }
  }

  async function checkPilotAccess() {
    setPilotLoading(true); setPilotMessage('');
    try {
      await readJsonResponse(await fetch('/api/pilot/workspace', { credentials: 'same-origin', cache: 'no-store' }));
      setPilotMessage('Your account has access to private research saves.');
    } catch (error) {
      setPilotMessage(error.status === 403 ? 'This account does not currently have pilot access.'
        : error.status === 401 ? 'Sign in to check pilot access.'
          : 'The pilot access service is not available on this deployment.');
    } finally { setPilotLoading(false); }
  }

  const account = status.kind === 'ready' ? status.account : null;
  const authenticated = Boolean(account?.authenticated);
  const unavailable = status.kind === 'unavailable';
  const invite = Boolean(inviteCode && !authenticated);

  return (
    <section className="access-portal">
      <div className="tool-heading">
        <div><button className="link back" onClick={() => onNavigate('overview')}><ArrowLeft /> Explore</button>
          <h1>Account and access</h1></div>
      </div>
      <div className="access-grid">
        <section className="access-card">
          <h2>{authenticated ? 'Your account' : unavailable ? 'Account service unavailable' :
            invite ? 'Accept your private invitation' : 'Sign in'}</h2>
          {status.kind === 'loading' && <p role="status">Checking the account service.</p>}
          {status.kind === 'unavailable' && <>
            <p role="status">This site could not connect to the account service. You can still search, compare results and save research on this device.</p>
            {invite && <p>Your invitation needs an account-enabled site. Reopen the original invitation there.</p>}
            <button className="btn primary" onClick={() => onNavigate('saved')}><Bookmark /> View saved research</button>
          </>}
          {status.kind === 'ready' && !authenticated && <>
            {!invite && !verificationFlow && <p>{account.signupEnabled?'Use the email address you registered with, or sign in with a registered passkey. New here? Create a free account below.':'Use the email address from your invitation or existing account, or sign in with a registered passkey.'}</p>}
            {!invite && <>
            {!verificationFlow&&<>
            <form className="passkey-form" onSubmit={signInWithPassword}>
              <label><span>Email address</span><input type="email" autoComplete="username" maxLength={254} value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} required /></label>
              <label><span>Password</span><input type="password" autoComplete="current-password" maxLength={128} value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} required /></label>
              <button className="access-primary" type="submit" disabled={Boolean(busy)}>{busy === 'password-login' ? 'Signing in.' : 'Sign in with email and password'}</button>
            </form>
            <div className="access-actions">
              <button className="access-secondary" type="button" onClick={signIn} disabled={Boolean(busy)}>{busy === 'login' ? 'Waiting for passkey…' : 'Sign in with passkey'}</button>
              <button className="access-secondary" type="button" onClick={() => setShowRecovery((value) => !value)}>Recover an owner account</button>
            </div>
            </>}
            <PublicSignup onFlowChange={setVerificationFlow} enabled={Boolean(account.signupEnabled)} onCreated={async (result) => { await refreshAccount(); if(result?.recoveryCode){setRecoveryCode(result.recoveryCode);setMessage('Owner account is ready. Save the recovery code privately and offline.');}else setMessage('Your account is ready.'); }} />
            {!verificationFlow && showRecovery && <form className="passkey-form" onSubmit={recoverOwner}>
              <label><span>One-time owner recovery code</span><input autoComplete="off" value={recoveryInput} onChange={(event) => setRecoveryInput(event.target.value)} required /></label>
              <button className="access-secondary" type="submit" disabled={Boolean(busy)}>{busy === 'recover' ? 'Waiting for passkey…' : 'Recover owner account'}</button>
              <p className="access-fineprint">This legacy recovery route works only for an owner who has a passkey and recovery code.</p>
            </form>}
            </>}
            {inviteCode && <form className="passkey-form owner-setup" onSubmit={acceptInvite}>
              <p className="access-fineprint">Use the email address the invitation was created for. Choose a passphrase with at least 15 characters. Pilot invitations expire after 7 days. The first owner invitation expires after 24 hours.</p>
              <label><span>Invited email address</span><input type="email" autoComplete="email" maxLength={254} value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} required /></label>
              <label><span>Your name</span><input autoComplete="name" maxLength={80} minLength={2} value={displayName} onChange={(event) => setDisplayName(event.target.value)} required /></label>
              <label><span>Choose a password</span><input type="password" autoComplete="new-password" minLength={15} maxLength={128} value={invitePassword} onChange={(event) => setInvitePassword(event.target.value)} required /></label>
              <label><span>Confirm password</span><input type="password" autoComplete="new-password" minLength={15} maxLength={128} value={invitePasswordConfirm} onChange={(event) => setInvitePasswordConfirm(event.target.value)} required /></label>
              <button className="access-primary" type="submit" disabled={Boolean(busy)}>{busy === 'accept-invite' ? 'Creating account.' : 'Accept invitation and sign in'}</button>
            </form>}
            {invite && <button type="button" className="link" onClick={() => setInviteCode('')}>Already have an account? Sign in</button>}
            {!invite && account.ownerSetupAvailable && <details><summary>Initial owner setup</summary>
              <form className="passkey-form owner-setup" onSubmit={createOwnerInvite}>
              <h4>Set up the site owner invitation</h4>
              <p className="access-fineprint">Enter the exact owner email and the temporary server setup token. The app does not send email. The one-time link appears once; deliver it privately to that address. The recipient chooses their password.</p>
              <label><span>Owner email address</span><input type="email" autoComplete="off" maxLength={254} value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} required /></label>
              <label><span>Temporary owner setup token</span><input type="password" autoComplete="off" value={setupToken} onChange={(event) => setSetupToken(event.target.value)} required /></label>
              <button className="access-secondary" type="submit" disabled={Boolean(busy)}>{busy === 'owner-invite' ? 'Creating invitation.' : 'Create one-time owner invite'}</button>
              </form></details>}
            {ownerInviteLink && <section className="passkey-list" aria-live="polite">
              <h4>Owner invitation link — shown once</h4>
              <label className="invite-link-label"><span>Copy this private link and deliver it to the intended email address</span><input readOnly value={ownerInviteLink} onFocus={(event) => event.target.select()} /></label>
              <button className="access-secondary" type="button" onClick={() => navigator.clipboard?.writeText(ownerInviteLink).then(() => setMessage('Invite link copied. Send it privately to the intended address.')).catch(() => setMessage('Select and copy the invite link above.'))}>Copy invite link</button>
            </section>}
          </>}
          {authenticated && <>
            <p className="access-account-name">{account.account.name || 'Account'}</p>
            <p className="access-account-email">{account.account.email || 'No email linked'}</p>
            <p className="access-status-line">Pilot access: <strong>{account.pilotAccess?.status === 'active' ? 'Active' : 'Not granted'}</strong>
              {account.pilotAccess?.expiresAt ? ' · expires ' + new Date(account.pilotAccess.expiresAt * 1000).toLocaleString() : ''}
            </p>
            <div className="access-actions">
              {(account.pilotAccess?.status === 'active' || account.billing?.status === 'active') && <button className="btn primary" onClick={() => onNavigate('saved')}><Bookmark />Open saved research</button>}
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
              </li>)}</ul> : <p className="access-fineprint">No passkeys are registered. Your password sign-in remains available; you can add a passkey after signing in.</p>}
            </section>

            {account.isOwner && <section className="passkey-list owner-recovery-actions">
              <h4>Owner recovery</h4>
              <p className="access-fineprint">Rotating a recovery code immediately invalidates the previous one. Keep the new code private and offline.</p>
              <button className="access-secondary" type="button" onClick={rotateRecoveryCode} disabled={Boolean(busy)}>{busy === 'rotate-recovery' ? 'Rotating…' : 'Rotate recovery code'}</button>
            </section>}
          </>}
          {message && <p className="access-feedback" role="status">{message}</p>}
        </section>
        <section className="access-guide">
          <h2><LockKeyhole size={20} /> Private workspace</h2>
          <p>{status.kind!=="ready"?"Private research requires an eligible paid plan, organisation licence or pilot grant.":account?.billing?.enabled ? "Private research is available with a paid plan or invitation-based pilot grant. Save up to 50 items under your own account." : account?.signupEnabled?"Free registration is open; private research requires eligible paid or organisational access when available, or a pilot grant. Save up to 50 items under your own account.":"Access is by invitation. Ask your organisation’s GennyTracks administrator for an invitation and an active pilot grant. Save up to 50 items under your own account."}</p>
          <ul>
            <li><Search /><div><strong>Research</strong><p>Keep filtered maps, constituencies and notes with the data version you used.</p></div></li>
            <li><FileText /><div><strong>Briefings</strong><p>Reopen selected seats, headlines and verification notes together.</p></div></li>
            <li><BookOpen /><div><strong>Teaching and analysis</strong><p>Keep your model inputs private while preparing a public exercise or testing a scenario.</p></div></li>
          </ul>
          <button className="link" onClick={() => onNavigate('sources')}>Check source licences <ArrowRight /></button>
          <button className="link" onClick={() => onNavigate('pricing')}>Compare plans <ArrowRight /></button>
        </section>
      </div>

      <BillingPanel authenticated={authenticated} legalReady={Boolean(account?.legalReady)} status={account?.billing} availability={status.kind} onRefresh={refreshAccount} onRetry={async()=>{setStatus({kind:"loading"});try{await refreshAccount();}catch{setStatus({kind:"unavailable"});}}} />

      {recoveryCode && <section className="access-card recovery-code-card" aria-live="polite">
        <h3>Save this one-time recovery code</h3>
        <p>It will not be shown again. Store it in a private password manager or offline secure location. Never share it in chat or email.</p>
        <code>{recoveryCode}</code>
        <button className="access-secondary" type="button" onClick={() => { navigator.clipboard?.writeText(recoveryCode).then(() => setMessage('Recovery code copied. Save it privately and offline.')).catch(() => {}); }}>Copy recovery code</button>
      </section>}

      <section className="access-open-note">
        <h2>Available without an account</h2>
        <p>Explore all published results, create comparisons, download evidence and run classroom exercises. Device saves are visible to anyone using the same browser profile.</p>
        <div className="row"><button className="btn" onClick={() => onNavigate('overview')}>Explore elections</button>
          <button className="btn" onClick={() => onNavigate('discovery')}>Teaching tools</button></div>
      </section>
    </section>
  );
}
