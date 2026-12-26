import React,{useMemo,useState} from 'react';
import { canonicalPartyName } from '../lib/parties.mjs';
import { regionName } from '../lib/comparison';
import { readJsonResponse } from '../lib/account-api';
import { pct,num } from '../lib/analysis';
import './CohortPanel.css';
import ExperimentShelf from './ExperimentShelf';
export default function SwingSweep({seats,releaseId,hash}) {
  const [scope,setScope]=useState('GB'),[party,setParty]=useState('Labour'),[min,setMin]=useState('-5'),
    [max,setMax]=useState('5'),[step,setStep]=useState('1'),[result,setResult]=useState(null),[error,setError]=useState(''),
    [busy,setBusy]=useState(''),[active,setActive]=useState(0),[page,setPage]=useState(0);
  const regions=useMemo(()=>[...new Set(seats.map(regionName))].sort(),[seats]);
  const parties=useMemo(()=>[...new Set(seats.filter(s=>scope==='GB'?s.country!=='Northern Ireland':scope==='NI'?s.country==='Northern Ireland':regionName(s)===scope.slice(7))
    .flatMap(s=>(s.candidates||[]).map(c=>canonicalPartyName(c.partyGroup||c.party))))].sort(),[seats,scope]);
  const selected=parties.includes(party)?party:parties[0]||'';
  const payload={releaseId,hash,config:{scope,party:selected,min:min===''?null:Number(min),max:max===''?null:Number(max),step:step===''?null:Number(step)}};
  const key=JSON.stringify(payload);
  const report=result?.key===key?result.report:null;
  async function run(format='summary') {
    setError('');setBusy(format);
    if(format==='summary'){setResult(null);setActive(0);setPage(0);}
    try{
      const response=await fetch('/api/research/swing-sweep',{method:'POST',credentials:'same-origin',cache:'no-store',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,format})});
      if(format==='summary'){const data=await readJsonResponse(response);setResult({key,report:data.report});}
      else{
        if(!response.ok)await readJsonResponse(response);
        if(!response.headers.get('content-type')?.startsWith('text/csv'))throw new Error('invalid_export');
        const url=URL.createObjectURL(await response.blob()),a=document.createElement('a');
        a.href=url;a.download='gennytracks-swing-'+format+'.csv';document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
      }
    }catch(err){setError(err.status===401?'Sign in to use the swing experiment.':err.status===403?'The swing experiment requires Plus or a higher plan.':
      err.status===400?err.body?.message||'Check the range and party.':'The experiment is not available on this deployment.');}
    finally{setBusy('');}
  }
  const save=async(title,id)=>{
    const data=await readJsonResponse(await fetch('/api/research/swing-sweep',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,format:'summary',saveName:title,...(id?{saveId:id}:{})})}));
    setResult({key,report:data.report});return data.saved;
  };
  const restore=item=>{const c=item.inputs.config;setScope(c.scope);setParty(c.party);setMin(String(c.min));setMax(String(c.max));setStep(String(c.step));setResult(null);setActive(0);setPage(0);};
  const chosen=report?.runs[active];
  return <section className="cohort-panel" aria-label="Swing range experiment">
    <h2>Test an entire range of swings</h2>
    <p className="hint">Run up to 41 hypothetical changes across declared 2024 results. Compare how seat totals and the realised vote share change. No claim is made about future elections.</p>
    <div className="comparison-filters">
      <label>Geography<select value={scope} onChange={e=>setScope(e.target.value)}>
        <option value="GB">Great Britain</option><option value="NI">Northern Ireland</option>
        {regions.filter(r=>r!=='Northern Ireland').map(r=><option key={r} value={'region:'+r}>{r}</option>)}
      </select></label>
      <label>Party<select value={selected} onChange={e=>setParty(e.target.value)}>{parties.map(p=><option key={p}>{p}</option>)}</select></label>
      <label>Start (pp)<input type="number" min="-20" max="20" step=".25" value={min} onChange={e=>setMin(e.target.value)}/></label>
      <label>End (pp)<input type="number" min="-20" max="20" step=".25" value={max} onChange={e=>setMax(e.target.value)}/></label>
      <label>Step (pp)<input type="number" min=".25" max="5" step=".25" value={step} onChange={e=>setStep(e.target.value)}/></label>
    </div>
    <div className="row"><button type="button" className="btn primary" disabled={!!busy||!releaseId||!hash||!selected} onClick={()=>run()}>{busy==='summary'?'Running…':'Run sweep'}</button>
      <button type="button" className="btn" disabled={!report||!!busy} onClick={()=>run('csv')}>Export all runs</button>
      <button type="button" className="btn" disabled={!report||!!busy} onClick={()=>run('detail')}>Export changed seats</button></div>
    <ExperimentShelf kind="sweep" reportReady={!!report&&!busy} save={save} onLoad={restore} releaseId={releaseId} hash={hash}/>
    {error&&<p role="alert" className="boundary-warning">{error} <a href="?view=access">Account</a></p>}
    {!report&&result&&<p className="hint">Inputs changed. Run the sweep to refresh results.</p>}
    {report&&<><p className="hint">{report.runs.length} runs · {report.seatCount} seats · {report.baselineSeats} declared seats for {report.config.party}. {report.note}</p>
      <div className="compare-table-wrap"><table><caption className="sr-only">Swing experiment results by requested change</caption>
        <thead><tr><th>Requested swing</th><th>Target vote share</th><th>Target seats</th><th>Seat change</th><th>All winner changes</th></tr></thead>
        <tbody>{report.runs.map((r,i)=><tr key={r.points}><th scope="row"><button className="link" aria-pressed={active===i} onClick={()=>{setActive(i);setPage(0);}}>{r.points>0?'+':''}{r.points.toFixed(2)} pp</button></th><td>{pct(r.actualShare)}</td><td>{num(r.targetSeats)}</td><td>{r.delta>0?'+':''}{r.delta}</td><td>{r.winnerChanges}</td></tr>)}</tbody>
      </table></div>
      {chosen&&<section><h3>Changed constituencies at {chosen.points.toFixed(2)} pp</h3>
        {!!chosen.flips.length?<><div className="compare-table-wrap"><table><thead><tr><th>Seat</th><th>Declared winner</th><th>Modelled winner</th></tr></thead><tbody>
          {chosen.flips.slice(page*25,page*25+25).map(s=><tr key={s.id}><th scope="row">{s.name}</th><td>{s.before}</td><td>{s.after}</td></tr>)}
        </tbody></table></div>{chosen.flips.length>25&&<div className="row"><button className="btn" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button><span>{page+1} / {Math.ceil(chosen.flips.length/25)}</span><button className="btn" disabled={(page+1)*25>=chosen.flips.length} onClick={()=>setPage(page+1)}>Next</button></div>}</>:<p>No changed winners in this run.</p>}
      </section>}
    </>}
  </section>;
}
