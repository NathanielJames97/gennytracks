import React,{useEffect,useState} from 'react';
import {readJsonResponse} from '../lib/account-api';
const post=(url,body)=>fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',
  headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(readJsonResponse);
export default function PublicSignup({onCreated,enabled,onFlowChange}) {
  const [mode,setMode]=useState(''),[token,setToken]=useState(''),[email,setEmail]=useState(''),
    [displayName,setDisplayName]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),
    [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[manual,setManual]=useState(''),[showCode,setShowCode]=useState(false);
  useEffect(()=>{
    const params=new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const signup=params.get('signup'), reset=params.get('reset');
    if(signup||reset){
      setToken(signup||reset);setMode(signup?'signup':'reset');onFlowChange?.(true);
      window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search);
    }
  },[]);
  const submit=async(e)=>{
    e.preventDefault();setMessage('');
    if(token&&password!==confirm){setMessage('Passwords do not match.');return;}
    setBusy(true);
    try{
      if(token){
        if(mode==='signup'){
          const result=await post('/api/auth/signup/complete',{token,displayName,password});setPassword('');setConfirm('');setToken('');await onCreated?.(result);
        }else{
          await post('/api/auth/reset/complete',{token,password});setPassword('');setConfirm('');setToken('');setMode('');onFlowChange?.(false);
          setMessage('Password updated. Please sign in with your new password.');
        }
      }else{
        await post('/api/auth/'+mode+'/request',{email});setMessage('If your address is eligible, a one-time link will arrive. Open it or paste the verification code below.');setShowCode(true);
      }
    }catch(error){setMessage(error.status===429?'Too many attempts. Wait before trying again.':error.message==='signup_service_unavailable'?'The registration service could not complete account creation. Your link may still be valid; please try again shortly.':error.message==='invalid_signup_fields'?'Check your name and choose a passphrase of at least 15 characters.':token?'The link or password was not accepted. Request a fresh link if it has expired.':'The email service is temporarily unavailable. Try again later.');}
    finally{setBusy(false);}
  };
  if(!enabled)return token?<p role="status">This account service is unavailable on this deployment.</p>:null;
  const select=next=>{setMode(next);setToken('');setPassword('');setConfirm('');setMessage('');setManual('');setShowCode(false);onFlowChange?.(!!next);};
  const useCode=()=>{
    const raw=manual.trim();let value=raw;
    try{const parsed=new URL(raw);value=new URLSearchParams(parsed.hash.slice(1)).get(mode)||'';}catch{/* accept copied bare code */}
    if(!/^[A-Za-z0-9_-]{43}$/.test(value)){setMessage('Paste the complete verification code or the full link from the email.');return;}
    setToken(value);setManual('');setMessage('');setShowCode(false);onFlowChange?.(true);
  };
  return <section>
    {window.location.origin==='https://gennytracks.co.uk'&&<p>Read our <a href="/legal/privacy">privacy notice</a> before creating an account.</p>}
    {!mode?<div className="access-actions"><button type="button" className="access-secondary" onClick={()=>select('signup')}>Create a free account</button>
      <button type="button" className="link" onClick={()=>select('reset')}>Forgot your password?</button>
      <button type="button" className="link" onClick={()=>{select('signup');setShowCode(true);}}>Already have a verification code?</button></div>:
      <form className="passkey-form" onSubmit={submit}>
        <h3>{mode==='signup'?(token?'Complete your registration':'Create a free account'):(token?'Choose a new password':'Reset your password')}</h3>
        {!token?<><p>{mode==='signup'?'No card needed. Verify your email first.':'We’ll send you a one-time reset link. The owner uses the owner recovery option.'}</p><label><span>Your email</span><input type="email" required autoComplete="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label></>:
          <>{mode==='signup'&&<label><span>Your name</span><input required autoComplete="name" maxLength={80} minLength={2} value={displayName} onChange={e=>setDisplayName(e.target.value)}/></label>}
            <label><span>New password (at least 15 characters)</span><input type="password" required minLength={15} maxLength={128} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
            <label><span>Confirm password</span><input type="password" required minLength={15} maxLength={128} autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)}/></label></>}
        <button type="submit" className="access-primary" disabled={busy}>{busy?'Please wait…':token?(mode==='signup'?'Create account and sign in':'Set new password'):'Send one-time link'}</button>
        {!token&&<button type="button" className="link" onClick={()=>setShowCode(x=>!x)}>{showCode?'Hide verification code':'Use a verification code instead'}</button>}
        <button type="button" className="link" onClick={()=>select(token?mode:'')}>{token?'Request a new link':'Back to sign in'}</button>
      </form>}
    {mode&&!token&&showCode&&<div className="passkey-form"><h3>Use the verification code from your email</h3><label><span>Verification code or full link</span><input autoComplete="one-time-code" type="password" value={manual} onChange={e=>setManual(e.target.value)} /></label><button type="button" className="access-primary" onClick={useCode} disabled={!manual.trim()}>Continue with code</button><p>Copy the code privately from your email. Never share it with anyone.</p></div>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
