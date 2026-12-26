import { json,isSameOriginWrite,readJson } from '../../../_lib/access.js';
import { requireOrg,listMembers,inviteMember,changeMember,orgError } from '../../../_lib/organisations.js';
export async function onRequestGet({request,env,params}){
  const auth=await requireOrg(request,env,params.org,'admin');if(auth.response)return auth.response;
  try{return json({members:await listMembers(env.DB,params.org)});}catch(e){return orgError(e);}
}
export async function onRequestPost({request,env,params}){
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  const auth=await requireOrg(request,env,params.org,'admin');if(auth.response)return auth.response;
  const p=await readJson(request);if(p.error)return p.error;
  try{return json(await inviteMember(env.DB,{orgId:params.org,email:p.body.email,role:p.body.role,actor:auth.session.subject}),201);}catch(e){return orgError(e);}
}
export async function onRequestPatch({request,env,params}){
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  const auth=await requireOrg(request,env,params.org,'admin');if(auth.response)return auth.response;
  const p=await readJson(request);if(p.error)return p.error;
  try{await changeMember(env.DB,{orgId:params.org,subject:p.body.subject,role:p.body.role,actor:auth.session.subject});return json({ok:true});}catch(e){return orgError(e);}
}
