import { randomToken } from './access.js';
const encoder=new TextEncoder();
const compact=(kind,report)=>{
  if(kind==='sweep')return {...report,runs:report.runs.map(({flips,...summary})=>summary)};
  return report;
};
export async function saveExperiment({db,subject,kind,title,inputs,report,id}){
  if(typeof title!=='string'||!title.trim()||title.trim().length>100)throw new RangeError('invalid_experiment_title');
  const config=JSON.stringify(inputs),snapshot=JSON.stringify(compact(kind,report));
  if(encoder.encode(config).byteLength>32000||encoder.encode(snapshot).byteLength>200000)throw new RangeError('experiment_too_large');
  const now=Math.floor(Date.now()/1000),name=title.trim();
  if(id!==undefined&&id!==null){
    if(typeof id!=='string'||!id)throw new RangeError('invalid_experiment_id');
    const r=await db.prepare(`UPDATE research_experiments SET title=?1,release_id=?2,release_hash=?3,inputs_json=?4,snapshot_json=?5,updated_at=?6
       WHERE id=?7 AND subject=?8 AND kind=?9`).bind(name,inputs.releaseId,inputs.hash,config,snapshot,now,id,subject,kind).run();
    if(!r.meta?.changes)throw new RangeError('experiment_not_found');
    return {id,title:name,kind,updatedAt:now};
  }
  id=randomToken(18);
  const r=await db.prepare(`INSERT INTO research_experiments(id,subject,kind,title,release_id,release_hash,inputs_json,snapshot_json,created_at,updated_at)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?9 WHERE (SELECT COUNT(*) FROM research_experiments WHERE subject=?2)<100`).bind(id,subject,kind,name,inputs.releaseId,inputs.hash,config,snapshot,now).run();
  if(!r.meta?.changes)throw new RangeError('experiment_limit');
  return {id,title:name,kind,updatedAt:now};
}
export async function getExperiments(db,subject,kind){
  const rows=await db.prepare(`SELECT id,title,kind,release_id AS releaseId,release_hash AS releaseHash,inputs_json,snapshot_json,updated_at AS updatedAt
    FROM research_experiments WHERE subject=?1 AND kind=?2 ORDER BY updated_at DESC LIMIT 100`).bind(subject,kind).all();
  return (rows.results||[]).map(({inputs_json,snapshot_json,...row})=>({...row,inputs:JSON.parse(inputs_json),snapshot:JSON.parse(snapshot_json)}));
}
