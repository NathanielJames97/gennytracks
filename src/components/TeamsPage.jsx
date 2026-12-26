import React,{useEffect,useState} from 'react';
import { listTeams,teamRequest,createTeamInvite,acceptTeamInvite,teamMessage,adminTeams,createTeam,updateTeam,readJsonResponse } from '../lib/account-api';
import './AccessPortal.css';
export function useTeamsEnabled(){
  const [enabled,setEnabled]=useState(false);
  useEffect(()=>{let active=true;fetch('/api/auth/me',{credentials:'same-origin',cache:'no-store'}).then(readJsonResponse).then(x=>{if(active)setEnabled(!!x.organisationsEnabled);}).catch(()=>{});return()=>{active=false;};},[]);
  return enabled;
}
export default function TeamsPage({onOpen,onNavigate}){
  const [teams,setTeams]=useState([]),[selected,setSelected]=useState(''),[projects,setProjects]=useState([]),[members,setMembers]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true),[teamLoading,setTeamLoading]=useState(false),[busy,setBusy]=useState(false);
  const [email,setEmail]=useState(''),[role,setRole]=useState('editor'),[link,setLink]=useState(''),[revisionProject,setRevisionProject]=useState(null),[revisions,setRevisions]=useState([]),[query,setQuery]=useState('');
  const [inviteToken,setInviteToken]=useState(()=>new URLSearchParams(window.location.hash.slice(1)).get('orginvite')||'');
  const team=teams.find(x=>x.id===selected);
  const refresh=async()=>{const rows=await listTeams();setTeams(rows);setSelected(old=>rows.some(r=>r.id===old)?old:(rows[0]?.id||''));};
  useEffect(()=>{if(inviteToken)window.history.replaceState(null,'',window.location.pathname+window.location.search);refresh().catch(e=>setError(teamMessage(e))).finally(()=>setLoading(false));},[]);
  const refreshTeam=async(id,admin)=>{const data=await teamRequest(id,'/projects');setProjects(data.projects);if(admin)setMembers((await teamRequest(id,'/members')).members);};
  useEffect(()=>{let active=true;setProjects([]);setMembers([]);setRevisionProject(null);setLink('');setTeamLoading(!!team?.active);if(!team?.active)return;
    Promise.all([teamRequest(team.id,'/projects'),team.role==='admin'?teamRequest(team.id,'/members'):Promise.resolve({members:[]})]).then(([a,b])=>{if(active){setProjects(a.projects);setMembers(b.members);}}).catch(e=>{if(active)setError(teamMessage(e));}).finally(()=>{if(active)setTeamLoading(false);});
    return()=>{active=false;};},[team?.id,team?.role,team?.active]);
  async function perform(fn){setBusy(true);setError('');try{await fn();}catch(e){setError(teamMessage(e));}finally{setBusy(false);}}
  const getHistory=project=>perform(async()=>{const data=await teamRequest(team.id,'/projects/'+encodeURIComponent(project.id));setRevisionProject(project);setRevisions(data.revisions);});
  return <section className="access-portal team-workspace"><section className="access-hero"><h1>Team research</h1><p>Shared studies, private to your organisation, with revision history and named member roles.</p><button className="btn" onClick={()=>onNavigate('saved')}>Personal saved research</button></section>
    {loading&&<p role="status">Loading organisations…</p>}
    {error&&<p role="alert" className="access-feedback">{error}</p>}
    {inviteToken&&<section className="access-card"><h3>Organisation invitation</h3><p>Sign in with the email specified by your organisation administrator. If you need to sign in first, reopen the original invitation link afterwards.</p><button className="btn primary" disabled={busy} onClick={()=>perform(async()=>{const r=await acceptTeamInvite(inviteToken);setInviteToken('');await refresh();setSelected(r.orgId);})}>Accept invitation</button> <button className="btn" onClick={()=>onNavigate('access')}>Account</button></section>}
    {!loading&&!teams.length&&<section className="access-card"><h3>No team workspace yet</h3><p>Your organisation administrator can invite your registered GennyTracks email. Individual research remains under Saved.</p></section>}
    {!!teams.length&&<section className="access-card"><label>Organisation<select value={selected} onChange={e=>setSelected(e.target.value)}>{teams.map(t=><option value={t.id} key={t.id}>{t.name}</option>)}</select></label>
      {team&&<p>{team.licenceKind==='educational'?'Educational':'Commercial'} · {team.role} · {team.members}/{team.seatLimit} seats · {team.active?'Active':'Licence inactive'}{team.expiresAt?' until '+new Date(team.expiresAt*1000).toLocaleDateString('en-GB'):''}</p>}</section>}
    {team?.active&&<><section className="access-card local-saves"><h3>Shared projects</h3><p>Use Save in Explore, Compare or Election Lab to start a project in this workspace. Opening a project keeps its data version and notes.</p><button className="btn" onClick={()=>onNavigate('overview')}>Explore elections</button>
      <label>Find projects<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search by title"/></label>
      {teamLoading?<p role="status">Loading shared projects…</p>:!projects.length&&<p>No shared projects yet.</p>}<ul>{projects.filter(p=>p.name.toLowerCase().includes(query.toLowerCase())).map(p=><li key={p.id}><div><button className="link" onClick={()=>onOpen({...p,orgRole:team.role})}>{p.name}</button><small>Version {p.version} · {new Date(p.updatedAt*1000).toLocaleString('en-GB')}</small></div><button className="btn" disabled={busy} onClick={()=>getHistory(p)}>History</button></li>)}</ul>
      {revisionProject&&<section><h4>Version history · {revisionProject.name}</h4><p>Restore creates a new version and retains the history.</p><ol>{revisions.map(r=><li key={r.id}>v{r.version} · {r.author} · {new Date(r.createdAt*1000).toLocaleString('en-GB')} {team.role!=='viewer'&&r.version!==revisionProject.version&&<button className="btn" disabled={busy} onClick={()=>perform(async()=>{await teamRequest(team.id,'/projects/'+encodeURIComponent(revisionProject.id),'POST',{version:revisionProject.version,revisionId:r.id});setRevisionProject(null);await refreshTeam(team.id,team.role==='admin');})}>Restore</button>}</li>)}</ol></section>}</section>
    {team.role==='admin'&&<section className="access-card"><h3>Members and seats</h3><form onSubmit={e=>{e.preventDefault();perform(async()=>{const result=await createTeamInvite(team.id,email,role);setLink(location.origin+'/?view=teams#orginvite='+encodeURIComponent(result.token));setEmail('');});}}><label>Registered email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Role<select value={role} onChange={e=>setRole(e.target.value)}><option value="viewer">Viewer · read projects</option><option value="editor">Editor · save versions</option><option value="admin">Admin · manage members</option></select></label><button className="btn primary" disabled={busy}>Create private invitation</button></form>
      {link&&<label>Copy and deliver privately (valid seven days)<input readOnly value={link} onFocus={e=>e.target.select()}/></label>}
      <ul className="admin-audit-list">{members.map(m=><li key={m.subject}><strong>{m.name}</strong><span>{m.email}</span>{m.sponsor?<span>Contract administrator</span>:<><label>Role<select disabled={busy} value={m.role} onChange={e=>perform(async()=>{await teamRequest(team.id,'/members','PATCH',{subject:m.subject,role:e.target.value});await refreshTeam(team.id,true);})}><option>viewer</option><option>editor</option><option>admin</option></select></label><button className="btn" disabled={busy} onClick={()=>{if(window.confirm('Remove this member’s access to shared projects?'))perform(async()=>{await teamRequest(team.id,'/members','PATCH',{subject:m.subject,role:null});await refresh();await refreshTeam(team.id,true);});}}>Remove member</button></>}</li>)}</ul></section>}
    </>}
  </section>;
}
export function OwnerTeams(){
  const [rows,setRows]=useState([]),[name,setName]=useState(''),[billingEmail,setEmail]=useState(''),[licenceKind,setKind]=useState('educational'),[seatLimit,setSeats]=useState('5'),[days,setDays]=useState('30'),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [billing,setBilling]=useState(null),[selected,setSelected]=useState(null),[editSeats,setEditSeats]=useState(''),[editStatus,setEditStatus]=useState('active'),[editDays,setEditDays]=useState('0'),[prepared,setPrepared]=useState(null);
  const load=async()=>{const data=await adminTeams();setRows(data.organisations);setBilling(data);};
  useEffect(()=>{load().catch(e=>setError(teamMessage(e)));},[]);
  const edit=org=>{setSelected(org);setEditSeats(String(org.seatLimit));setEditStatus(org.status);setEditDays(org.pilotExpiresAt?String(Math.max(0,Math.ceil((org.pilotExpiresAt-Date.now()/1000)/86400))):'0');setPrepared(null);};
  async function change(fn){setBusy(true);setError('');try{await fn();await load();}catch(e){setError(teamMessage(e));}finally{setBusy(false);}}
  return <section className="access-card"><h3>Organisation licences</h3><p>Set up a contracted organisation with an existing account. Pilot grants expire automatically; seat allowance is configurable rather than implied by the annual price.</p><form onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await createTeam({name,billingEmail,licenceKind,seatLimit:Number(seatLimit),pilotExpiresAt:Number(days)?Math.floor(Date.now()/1000)+Number(days)*86400:null});setName('');setEmail('');await load();}catch(x){setError(teamMessage(x));}finally{setBusy(false);}}}>
    <label>Organisation name<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label><label>Contract admin's registered email<input type="email" required value={billingEmail} onChange={e=>setEmail(e.target.value)}/></label>
    <label>Licence<select value={licenceKind} onChange={e=>setKind(e.target.value)}><option>educational</option><option>commercial</option></select></label>
    <label>Named seats<input type="number" min="1" max="200" required value={seatLimit} onChange={e=>setSeats(e.target.value)}/></label><label>Pilot days (0 = paid licence only)<input type="number" min="0" max="90" required value={days} onChange={e=>setDays(e.target.value)}/></label><button className="btn primary" disabled={busy}>Create organisation</button></form>
    {error&&<p role="alert">{error}</p>}<ul className="admin-audit-list">{rows.map(r=><li key={r.id}><strong>{r.name}</strong><span>{r.billingEmail} · {r.members}/{r.seatLimit} seats · {r.licenceKind} · {r.status}</span><button className="btn" onClick={()=>edit(r)}>Manage licence</button></li>)}</ul>
  {selected&&<div className="access-card"><h4>Manage {selected.name}</h4>
    <form onSubmit={e=>{e.preventDefault();if(editStatus==='paused'&&!window.confirm('Pause team access? Saved research remains stored.'))return;void change(async()=>{await updateTeam({id:selected.id,seatLimit:Number(editSeats),status:editStatus,pilotExpiresAt:Number(editDays)?Math.floor(Date.now()/1000)+Number(editDays)*86400:null});setSelected(null);});}}>
      <label>Seat allowance<input type="number" min={selected.members} max="200" required value={editSeats} onChange={e=>setEditSeats(e.target.value)}/></label>
      <label>Status<select value={editStatus} onChange={e=>setEditStatus(e.target.value)}><option value="active">Active</option><option value="paused">Paused</option></select></label>
      <label>Pilot days from today (0 = paid licence only)<input type="number" min="0" max="90" required value={editDays} onChange={e=>setEditDays(e.target.value)}/></label>
      <button className="btn primary" disabled={busy}>Save licence settings</button><button type="button" className="btn" onClick={()=>setSelected(null)}>Close</button>
    </form>
    <h4>Contract billing</h4><p>Prepare the organisation's Stripe customer record for a separately agreed annual licence. This does not send an invoice or charge anything.</p>
    <button type="button" className="btn" disabled={busy||!billing?.billingReady} onClick={()=>change(async()=>setPrepared(await updateTeam({id:selected.id,action:'prepare_billing'})))}>Prepare Stripe customer</button>
    {!billing?.billingReady&&<p>Stripe is not configured for this deployment yet.</p>}
    {(prepared||selected.stripeCustomerId)&&<p>Customer: <code>{prepared?.customerId||selected.stripeCustomerId}</code><br/>Annual price: <code>{prepared?.priceId||billing?.institutionalPriceId}</code><br/>Create the agreed invoice in the correct Stripe {billing?.mode==='live'?'live account':'sandbox'} only. Access activates after the paid invoice webhook.</p>}
  </div>}</section>;
}
