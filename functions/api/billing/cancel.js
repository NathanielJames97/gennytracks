import { json,requireSession,isSameOriginWrite,readJson } from '../../_lib/access.js';
import { operationsEnabled,listCancellationRequests,requestCancellation } from '../../_lib/billing-operations.js';
import { getStripe } from '../../_lib/stripe-billing.js';
export async function onRequestGet({request,env}){
  if(!operationsEnabled(request,env))return json({error:'billing_operations_unavailable'},503);
  const auth=await requireSession(request,env);if(auth.response)return auth.response;
  try{return json({requests:await listCancellationRequests(env.DB,auth.session.subject)});}catch{return json({error:'billing_operations_unavailable'},503);}
}
export async function onRequestPost({request,env}){
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  if(!operationsEnabled(request,env))return json({error:'billing_operations_unavailable'},503);
  const auth=await requireSession(request,env);if(auth.response)return auth.response;
  const parsed=await readJson(request,1024);if(parsed.error)return parsed.error;
  try{
    const stripe=getStripe(request,env);
    const result=await requestCancellation({db:env.DB,stripe,env,subject:auth.session.subject,kind:parsed.body.kind});
    return json(result,result.status==='received'?202:200);
  }catch(e){return json({error:e instanceof RangeError?e.message:'billing_operations_unavailable'},e instanceof RangeError?409:503);}
}
