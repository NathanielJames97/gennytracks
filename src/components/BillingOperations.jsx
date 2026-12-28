import React,{useEffect,useState} from 'react';
import { readJsonResponse } from '../lib/account-api';
const req=(url,method='GET',body)=>fetch(url,{method,credentials:'same-origin',cache:'no-store',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})}).then(readJsonResponse);
const date=n=>n?new Date(n*1000).toLocaleString('en-GB'):'—';
export default function BillingOperations({status,onRefresh}){
  const [rows,setRows]=useState([]),[busy,setBusy]=useState(''),[message,setMessage]=useState('');
  const load=()=>req('/api/billing/cancel').then(r=>setRows(r.requests));
  useEffect(()=>{load().catch(()=>setMessage('Cancellation history is temporarily unavailable.'));},[]);
  const cancel=async(kind)=>{
    setBusy(kind);setMessage('');
    try{
      const r=await req('/api/billing/cancel','POST',{kind});
      setMessage(r.status==='provider_confirmed'?(r.refundReview?'Cancellation confirmed; refund review is recorded.':'Auto-renewal stopped.'): 'Request recorded; payment provider confirmation is pending.');
      await load();await onRefresh?.();
    }catch(e){setMessage(e.message==='cooling_off_not_confirmed'?'The automatic 14-day eligibility check could not confirm your request. Use statutory cancellation below or contact support.':'Unable to confirm this action. Check your account or use the billing portal.');}
    finally{setBusy('');}
  };
  return <section className="access-card" aria-label="Cancellation and notices"><h3>Manage your subscription</h3>
    {['plus','pro'].includes(status.pendingTier||status.tier)&&<><p>Stop automatic renewal without giving feedback. Your paid access continues until the current period ends.</p>
      <button className="btn" disabled={!!busy||status.cancelAtPeriodEnd} onClick={()=>cancel('end_at_period')}>{status.cancelAtPeriodEnd?'Auto-renewal stopped':'Stop auto-renewal'}</button>
      <details><summary>Cancel under statutory rights</summary><p>Request immediate cancellation and refund assessment. The first 14 days have cooling-off rights; your other legal rights remain unchanged.</p>
      <button className="btn" disabled={!!busy} onClick={()=>{if(window.confirm('Request immediate cooling-off cancellation? Paid access ends if confirmed.'))void cancel('cooling_off');}}>Cancel within cooling-off period</button>
      <button className="btn" disabled={!!busy} onClick={()=>{if(window.confirm('Request immediate cancellation under your statutory rights?'))void cancel('statutory');}}>Other statutory cancellation</button></details></>}
    {!!rows.length&&<ul className="admin-audit-list">{rows.map(r=><li key={r.id}><strong>{r.kind==='end_at_period'?'Stop renewal':'Cancellation'} · {r.status.replaceAll('_',' ')}</strong><span>Requested {date(r.requestedAt)}</span>{r.resolution&&<span>{r.resolution}</span>}</li>)}</ul>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
export function OwnerBillingOperations(){
  const [requests,setRequests]=useState([]),[notices,setNotices]=useState([]),[resolution,setResolution]=useState(''),[busy,setBusy]=useState(''),[message,setMessage]=useState('');
  const load=async()=>{const r=await req('/api/admin/billing-operations');setRequests(r.requests);setNotices(r.notices);};
  useEffect(()=>{load().catch(()=>setMessage('Billing operations unavailable.'));},[]);
  async function resolve(id){setBusy(id);setMessage('');try{await req('/api/admin/billing-operations','POST',{id,resolution});setResolution('');await load();}catch{setMessage('Could not confirm resolution. Provider cancellation must be confirmed first.');}finally{setBusy('');}}
  return <section className="access-card"><h3>Billing operations</h3><p>Review cancellations, refunds and undelivered notices. Only record a resolution after the payment provider or refund decision has actually been confirmed.</p>
    <h4>Open cancellations ({requests.length})</h4><ul className="admin-audit-list">{requests.map(r=><li key={r.id}><strong>{r.name} · {r.kind}</strong><span>{r.email} · {date(r.requestedAt)} · {r.status}</span><code>{r.subscriptionId}</code>
    <label>Resolution / confirmed refund reference<input value={resolution} onChange={e=>setResolution(e.target.value)} maxLength={500}/></label><button className="btn" disabled={!resolution.trim()||r.status!=='provider_confirmed'||!!busy} onClick={()=>resolve(r.id)}>Record reviewed resolution</button></li>)}</ul>
    <h4>Pending or failed notices</h4>{notices.length?<ul>{notices.map(n=><li key={n.kind+n.state}>{n.kind} · {n.state}: {n.count} · oldest {date(n.oldest)}</li>)}</ul>:<p>None outstanding.</p>}
    <button className="btn" onClick={()=>load().catch(()=>setMessage('Could not refresh operations.'))}>Refresh</button>{message&&<p role="status">{message}</p>}
  </section>;
}
