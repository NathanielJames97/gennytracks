import { json, isSameOriginWrite, readJson } from '../../_lib/access.js';
import { saveExperiment } from '../../_lib/saved-experiments.js';
import { requireResearchFeature } from '../../_lib/paid-research.js';
import { normaliseCohort,compareCohorts,cohortToCsv } from '../../../src/lib/cohort-analysis.mjs';
import { buildComparison } from '../../../src/lib/comparison.js';
import { loadResearchReplay } from '../../../src/lib/research-replay.mjs';

export async function onRequestPost({request,env}) {
  if(!isSameOriginWrite(request)) return json({error:'same_origin_required'},403);
  const auth=await requireResearchFeature(request,env,'cohortAnalysis');
  if(auth.response) return auth.response;
  const parsed=await readJson(request,32000);
  if(parsed.error) return parsed.error;
  const {releaseId,hash,electionId,baselineId,a,b,format,saveName,saveId}=parsed.body;
  if(!/^gtr-[a-f0-9]{20}$/.test(releaseId||'')||!/^[a-f0-9]{64}$/.test(hash||'')||
    typeof electionId!=='string'||typeof baselineId!=='string'||electionId.length>40||baselineId.length>40||electionId===baselineId) return json({error:'invalid_research_request'},400);
  try { normaliseCohort(a);normaliseCohort(b); } catch {return json({error:'invalid_cohort'},400);}
  try {
    if(!env.ASSETS?.fetch) return json({error:'research_service_unavailable'},503);
    const baseUrl=new URL('/data/',request.url).href;
    const replay=await loadResearchReplay({releaseId,expectedHash:hash,electionId,compareId:baselineId,baseUrl,
      fetcher:url=>env.ASSETS.fetch(new Request(url)),loadBoundaries:false});
    if(replay.status!=='ready') return json({error:'research_archive_unavailable'},409);
    const {election,comparison:baseline,seats,comparisonSeats,release}=replay;
    const model=buildComparison(seats,comparisonSeats,election,baseline);
    if(!model.sameBoundaries) return json({error:'boundary_mismatch'},400);
    const report=compareCohorts({election,baseline,pairs:model.pairs,a,b,release});
    if(format==='csv') return new Response('\uFEFF'+cohortToCsv(report),{headers:{
      'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="gennytracks-cohort-membership.csv"',
      'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
    // Return summaries only; full membership is available through the owned,
    // server-authorized export. No client-supplied seat rows are accepted.
    const summary={method:report.method,universe:report.universe,overlap:report.overlap,
      a:{definition:report.a.definition,summary:report.a.summary},b:{definition:report.b.definition,summary:report.b.summary}};
    const saved=saveName!==undefined?await saveExperiment({db:env.DB,subject:auth.session.subject,kind:'cohort',title:saveName,inputs:{releaseId,hash,electionId,baselineId,a:normaliseCohort(a),b:normaliseCohort(b)},report:summary,id:saveId}):undefined;
    return json({report:summary,...(saved?{saved}:{})});
  } catch(e) {return json({error:e instanceof RangeError?e.message:'research_service_unavailable'},e instanceof RangeError?400:503);}
}
