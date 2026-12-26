import { json,isSameOriginWrite,readJson,requireOwner } from '../../_lib/access.js';
import { orgPreview,createOrg,orgError } from '../../_lib/organisations.js';
export async function onRequestGet({request,env}){
  if(!orgPreview(request,env))return json({error:'organisation_unavailable'},503);
  const auth=await requireOwner(request,env);if(auth.response)return auth.response;
  try{const rows=await env.DB.prepare(`SELECT o.id,o.name,o.licence_kind AS licenceKind,o.seat_limit AS seatLimit,
    o.status,o.pilot_expires_at AS pilotExpiresAt,a.email AS billingEmail,
    (SELECT COUNT(*) FROM organisation_members m WHERE m.org_id=o.id) AS members
    FROM organisations o JOIN accounts a ON a.sub=o.billing_subject ORDER BY lower(o.name) LIMIT 200`).all();return json({organisations:rows.results||[]});}catch(e){return orgError(e);}
}
export async function onRequestPost({request,env}){
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  if(!orgPreview(request,env))return json({error:'organisation_unavailable'},503);
  const auth=await requireOwner(request,env);if(auth.response)return auth.response;
  const p=await readJson(request);if(p.error)return p.error;
  try{return json(await createOrg(env.DB,{...p.body,actor:auth.session.subject}),201);}catch(e){return orgError(e);}
}
