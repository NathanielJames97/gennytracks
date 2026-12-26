import { json,isSameOriginWrite,readJson } from '../../_lib/access.js';
import { saveExperiment } from '../../_lib/saved-experiments.js';
import { requireResearchFeature } from '../../_lib/paid-research.js';
import { loadResearchReplay } from '../../../src/lib/research-replay.mjs';
import { sweepInputs,runSwingSweep,sweepCsv } from '../../../src/lib/swing-sweep.mjs';
export async function onRequestPost({request,env}) {
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  const auth=await requireResearchFeature(request,env,'advancedScenario');
  if(auth.response)return auth.response;
  const parsed=await readJson(request,4096);
  if(parsed.error)return parsed.error;
  const {releaseId,hash,config,format,saveName,saveId}=parsed.body;
  if(!/^gtr-[a-f0-9]{20}$/.test(releaseId||'')||!/^[a-f0-9]{64}$/.test(hash||''))return json({error:'invalid_research_request'},400);
  try{sweepInputs(config);}catch(e){return json({error:'invalid_sweep',message:e.message},400);}
  try {
    if(!env.ASSETS?.fetch)return json({error:'research_service_unavailable'},503);
    const replay=await loadResearchReplay({releaseId,expectedHash:hash,electionId:'2024',baseUrl:new URL('/data/',request.url).href,
      fetcher:url=>env.ASSETS.fetch(new Request(url)),loadBoundaries:false});
    if(replay.status!=='ready'||replay.election.isNotional)return json({error:'research_archive_unavailable'},409);
    const report=runSwingSweep(replay.seats,config);
    if(format==='csv'||format==='detail')return new Response('\uFEFF'+sweepCsv(report,replay.release,replay.election.sourceUrl,format==='detail'),{headers:{
      'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="gennytracks-swing-sweep.csv"',
      'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
    const saved=saveName!==undefined?await saveExperiment({db:env.DB,subject:auth.session.subject,kind:'sweep',title:saveName,inputs:{releaseId,hash,config:sweepInputs(config)},report,id:saveId}):undefined;
    return json({report,...(saved?{saved}:{})});
  }catch(e){if(e instanceof RangeError)return json({error:'invalid_sweep',message:e.message},400);return json({error:'research_service_unavailable'},503);}
}
