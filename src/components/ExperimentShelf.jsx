import React,{useState} from 'react';
import {readJsonResponse} from '../lib/account-api';
const get=kind=>fetch('/api/research/experiments?kind='+encodeURIComponent(kind),{credentials:'same-origin',cache:'no-store'}).then(readJsonResponse);
const del=(kind,id)=>fetch('/api/research/experiments',{method:'DELETE',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,id})}).then(readJsonResponse);
export default function ExperimentShelf({kind,reportReady,save,onLoad,compatible=()=>true,releaseId,hash}){
  const [open,setOpen]=useState(false),[list,setList]=useState([]),[title,setTitle]=useState(''),[selected,setSelected]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  async function refresh(){const data=await get(kind);setList(data.experiments||[]);}
  async function action(fn){setBusy(true);setMessage('');try{await fn();}catch(e){setMessage(e.status===401?'Sign in to save experiments.':e.status===403?'Your account needs access to this research tool.':'The experiment library is unavailable. Your current research is unchanged.');}finally{setBusy(false);}}
  const load=item=>{setSelected(item);setTitle(item.title);onLoad(item);setMessage(item.releaseId===releaseId&&item.releaseHash===hash?'Inputs restored. Run again to refresh all result details and exports.':'Inputs restored from an older release. The saved summary stays available below; running again uses the current release.');};
  return <details className="cohort-advanced" open={open} onToggle={e=>{const next=e.currentTarget.open;if(next&&!open)void action(refresh);setOpen(next);}}>
    <summary>My saved {kind==='sweep'?'swing experiments':'cohort studies'}</summary>
    <p className="hint">Private to your account. Saved results include the actual server-computed summary, data version and exact inputs.</p>
    <label>Experiment title<input value={title} maxLength={100} onChange={e=>setTitle(e.target.value)} placeholder={kind==='sweep'?'e.g. National swing range':'e.g. Scotland vs Wales'}/></label>
    <div className="row"><button type="button" className="btn primary" disabled={!reportReady||!title.trim()||busy} onClick={()=>action(async()=>{const result=await save(title,null);setSelected(result);await refresh();setMessage('Saved a new private experiment.');})}>Save new experiment</button>
      {selected?.id&&<button type="button" className="btn" disabled={!reportReady||!title.trim()||busy} onClick={()=>action(async()=>{const result=await save(title,selected.id);setSelected(result);await refresh();setMessage('Experiment updated.');})}>Update selected experiment</button>}
      <button type="button" className="btn" disabled={busy} onClick={()=>action(refresh)}>Refresh list</button></div>
    {message&&<p role="status">{message}</p>}
    <ul className="admin-audit-list">{list.map(item=><li key={item.id}><strong>{item.title}</strong><span>{new Date(item.updatedAt*1000).toLocaleString('en-GB')} · {item.releaseId}</span>
      {compatible(item)?<button className="btn" disabled={busy} onClick={()=>load(item)}>Reopen {item.title}</button>:<span>Different election pair. Switch to {item.inputs.electionId} and {item.inputs.baselineId} to reopen.</span>}
      <button className="btn" disabled={busy} onClick={()=>{if(window.confirm('Delete this saved experiment?'))void action(async()=>{await del(kind,item.id);if(selected?.id===item.id)setSelected(null);await refresh();});}}>Delete</button>
      <details><summary>Recorded results</summary>{kind==='sweep'?<><p>{item.snapshot.runs.length} runs · {item.snapshot.seatCount} seats</p><div className="compare-table-wrap"><table><thead><tr><th>Swing</th><th>Seats</th><th>Winner changes</th></tr></thead><tbody>{item.snapshot.runs.map(r=><tr key={r.points}><td>{r.points} pp</td><td>{r.targetSeats}</td><td>{r.winnerChanges}</td></tr>)}</tbody></table></div></>:<p>{item.snapshot.a.definition.name}: {item.snapshot.a.summary.count} seats; {item.snapshot.b.definition.name}: {item.snapshot.b.summary.count} seats; overlap {item.snapshot.overlap}.</p>}</details>
    </li>)}</ul>
    {!list.length&&!busy&&<p>No saved experiments yet.</p>}
  </details>;
}
