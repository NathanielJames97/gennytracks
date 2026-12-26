import { json,isSameOriginWrite,readJson,requireOwner } from '../../_lib/access.js';
import { getStripe,customerFor } from '../../_lib/stripe-billing.js';
import { billingReady,configuredPrices,billingMode } from '../../_lib/billing-access.js';
import { orgPreview,createOrg,editOrganisation,orgError } from '../../_lib/organisations.js';
export async function onRequestGet({request,env}){
  if(!orgPreview(request,env))return json({error:'organisation_unavailable'},503);
  const auth=await requireOwner(request,env);if(auth.response)return auth.response;
  try{const rows=await env.DB.prepare(`SELECT o.id,o.name,o.licence_kind AS licenceKind,o.seat_limit AS seatLimit,
    o.status,o.pilot_expires_at AS pilotExpiresAt,a.email AS billingEmail,c.stripe_customer_id AS stripeCustomerId,
    (SELECT COUNT(*) FROM organisation_members m WHERE m.org_id=o.id) AS members
    FROM organisations o JOIN accounts a ON a.sub=o.billing_subject LEFT JOIN billing_customers c ON c.subject=o.billing_subject ORDER BY lower(o.name) LIMIT 200`).all();return json({organisations:rows.results||[],billingReady:billingReady(request,env),mode:billingMode(request,env),institutionalPriceId:billingReady(request,env)?configuredPrices(env).institutional:null});}catch(e){return orgError(e);}
}
export async function onRequestPost({request,env}){
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  if(!orgPreview(request,env))return json({error:'organisation_unavailable'},503);
  const auth=await requireOwner(request,env);if(auth.response)return auth.response;
  const p=await readJson(request);if(p.error)return p.error;
  try{return json(await createOrg(env.DB,{...p.body,actor:auth.session.subject}),201);}catch(e){return orgError(e);}
}

export async function onRequestPatch({request,env}){
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  if(!orgPreview(request,env))return json({error:'organisation_unavailable'},503);
  const auth=await requireOwner(request,env);if(auth.response)return auth.response;
  const p=await readJson(request);if(p.error)return p.error;
  try{
    if(p.body.action==='prepare_billing'){
      const row=await env.DB.prepare(`SELECT o.billing_subject AS subject,a.email FROM organisations o JOIN accounts a ON a.sub=o.billing_subject WHERE o.id=?1`).bind(p.body.id).first();
      if(!row) return json({error:'organisation_not_found'},404);
      const customer=await customerFor(env.DB,getStripe(request,env),row,env);
      return json({customerId:customer,priceId:configuredPrices(env).institutional,mode:billingMode(request,env)});
    }
    return json(await editOrganisation(env.DB,{...p.body,actor:auth.session.subject}));
  }catch(e){return orgError(e);}
}
