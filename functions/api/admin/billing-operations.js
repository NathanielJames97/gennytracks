import { json,requireOwner,isSameOriginWrite,readJson } from '../../_lib/access.js';
import { operationsEnabled } from '../../_lib/billing-operations.js';
export async function onRequestGet({request,env}){
  if(!operationsEnabled(request,env))return json({error:'billing_operations_unavailable'},503);
  const auth=await requireOwner(request,env);if(auth.response)return auth.response;
  try{
    const requests=await env.DB.prepare(`SELECT r.id,r.kind,r.status,r.requested_at AS requestedAt,r.provider_confirmed_at AS providerConfirmedAt,r.resolution,a.email,a.display_name AS name,r.subscription_id AS subscriptionId
      FROM billing_cancellation_requests r JOIN accounts a ON a.sub=r.subject WHERE r.status<>'resolved' ORDER BY r.requested_at LIMIT 100`).all();
    const notices=await env.DB.prepare(`SELECT kind,state,COUNT(*) AS count,MIN(due_at) AS oldest FROM billing_notice_jobs WHERE state IN ('pending','failed','sending') GROUP BY kind,state`).all();
    return json({requests:requests.results||[],notices:notices.results||[]});
  }catch{return json({error:'billing_operations_unavailable'},503);}
}
export async function onRequestPost({request,env}){
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  if(!operationsEnabled(request,env))return json({error:'billing_operations_unavailable'},503);
  const auth=await requireOwner(request,env);if(auth.response)return auth.response;
  const p=await readJson(request,4096);if(p.error)return p.error;
  const id=p.body.id, resolution=typeof p.body.resolution==='string'?p.body.resolution.trim():'';
  if(typeof id!=='string'||!resolution||resolution.length>500)return json({error:'resolution_required'},400);
  try{
    const r=await env.DB.prepare(`UPDATE billing_cancellation_requests SET status='resolved',resolved_at=?1,resolution=?2 WHERE id=?3 AND status='provider_confirmed'`).bind(Math.floor(Date.now()/1000),resolution,id).run();
    return r.meta?.changes?json({ok:true}):json({error:'provider_confirmation_required'},409);
  }catch{return json({error:'billing_operations_unavailable'},503);}
}
