import { json,isSameOriginWrite,readJson } from '../../_lib/access.js';
import { requireResearchFeature } from '../../_lib/paid-research.js';
import { getExperiments } from '../../_lib/saved-experiments.js';
const feature=kind=>kind==='sweep'?'advancedScenario':kind==='cohort'?'cohortAnalysis':null;
export async function onRequestGet({request,env}){
  const kind=new URL(request.url).searchParams.get('kind'),required=feature(kind);
  if(!required)return json({error:'invalid_experiment_kind'},400);
  const auth=await requireResearchFeature(request,env,required);if(auth.response)return auth.response;
  try{return json({experiments:await getExperiments(env.DB,auth.session.subject,kind)});}catch{return json({error:'experiments_unavailable'},503);}
}
export async function onRequestDelete({request,env}){
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  const p=await readJson(request);if(p.error)return p.error;
  const {id,kind}=p.body,required=feature(kind);
  if(!required||typeof id!=='string'||id.length>100)return json({error:'invalid_experiment'},400);
  const auth=await requireResearchFeature(request,env,required);if(auth.response)return auth.response;
  try{const r=await env.DB.prepare('DELETE FROM research_experiments WHERE subject=?1 AND kind=?2 AND id=?3').bind(auth.session.subject,kind,id).run();
    return r.meta?.changes?json({ok:true}):json({error:'experiment_not_found'},404);
  }catch{return json({error:'experiments_unavailable'},503);}
}
