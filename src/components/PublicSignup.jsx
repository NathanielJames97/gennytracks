import React,{useEffect,useState} from 'react';
import {readJsonResponse} from '../lib/account-api';
const post=(url,body)=>fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',
  headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(readJsonResponse);
export default function PublicSignup({onCreated,enabled}) {
  const [mode,setMode]=useState(''),[token,setToken]=useState(''),[email,setEmail]=useState(''),
    [displayName,setDisplayName]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),
    [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{
    const params=new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const signup=params.get('signup'), reset=params.get('reset');
    if(signup||reset){
      setToken(signup||reset);setMode(signup?'signup':'reset');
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
          await post('/api/auth/reset/complete',{token,password});setPassword('');setConfirm('');setToken('');setMode('');
          setMessage('Password updated. Please sign in with your new password.');
        }
      }else{
        await post('/api/auth/'+mode+'/request',{email});setMessage('If your address is eligible, a one-time link will arrive. Open it to choose a password.');
      }
    }catch(error){setMessage(error.status===429?'Too many attempts. Wait before trying again.':token?'The link or password was not accepted. Request a fresh link if it has expired.':'The email service is temporarily unavailable. Try again later.');}
    finally{setBusy(false);}
  };
  if(!enabled)return token?<p role="status">This account service is unavailable on this deployment.</p>:null;
  const select=next=>{setMode(next);setToken('');setPassword('');setConfirm('');setMessage('');};
  return <section>
    {!mode?<div className="access-actions"><button type="button" className="access-secondary" onClick={()=>select('signup')}>Create a free account</button>
      <button type="button" className="link" onClick={()=>select('reset')}>Forgot your password?</button></div>:
      <form className="passkey-form" onSubmit={submit}>
        <h3>{mode==='signup'?(token?'Complete your registration':'Create a free account'):(token?'Choose a new password':'Reset your password')}</h3>
        {!token?<><p>{mode==='signup'?'No card needed. Verify your email first.':'We’ll send you a one-time reset link. The owner uses the owner recovery option.'}</p><label><span>Your email</span><input type="email" required autoComplete="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label></>:
          <>{mode==='signup'&&<label><span>Your name</span><input required autoComplete="name" maxLength={80} minLength={2} value={displayName} onChange={e=>setDisplayName(e.target.value)}/></label>}
            <label><span>New password (at least 15 characters)</span><input type="password" required minLength={15} maxLength={128} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
            <label><span>Confirm password</span><input type="password" required minLength={15} maxLength={128} autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)}/></label></>}
        <button type="submit" className="access-primary" disabled={busy}>{busy?'Please wait…':token?(mode==='signup'?'Create account and sign in':'Set new password'):'Send one-time link'}</button>
        <button type="button" className="link" onClick={()=>select(token?mode:'')}>{token?'Request a new link':'Back to sign in'}</button>
      </form>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
