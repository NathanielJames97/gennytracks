import { json,isSameOriginWrite,readJson } from '../../../../_lib/access.js';
import { requireOrg,revisions,updateProject,restoreProject,orgError } from '../../../../_lib/organisations.js';
export async function onRequestGet({request,env,params}){
  const auth=await requireOrg(request,env,params.org);if(auth.response)return auth.response;
  try{return json({revisions:await revisions(env.DB,params.org,params.id)});}catch(e){return orgError(e);}
}
export async function onRequestPut({request,env,params}){
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  const auth=await requireOrg(request,env,params.org,'edit');if(auth.response)return auth.response;
  const p=await readJson(request,20000);if(p.error)return p.error;
  try{return json(await updateProject(env.DB,params.org,params.id,auth.session.subject,p.body.version,p.body.name,p.body.state));}catch(e){return orgError(e);}
}
export async function onRequestPost({request,env,params}){
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  const auth=await requireOrg(request,env,params.org,'edit');if(auth.response)return auth.response;
  const p=await readJson(request);if(p.error)return p.error;
  try{return json(await restoreProject(env.DB,params.org,params.id,auth.session.subject,p.body.version,p.body.revisionId));}catch(e){return orgError(e);}
}
