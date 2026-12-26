import { json,isSameOriginWrite,readJson } from '../../../../_lib/access.js';
import { requireOrg,listProjects,createProject,orgError } from '../../../../_lib/organisations.js';
export async function onRequestGet({request,env,params}){
  const auth=await requireOrg(request,env,params.org);if(auth.response)return auth.response;
  try{return json({projects:await listProjects(env.DB,params.org)});}catch(e){return orgError(e);}
}
export async function onRequestPost({request,env,params}){
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  const auth=await requireOrg(request,env,params.org,'edit');if(auth.response)return auth.response;
  const p=await readJson(request,20000);if(p.error)return p.error;
  try{return json(await createProject(env.DB,params.org,auth.session.subject,p.body.name,p.body.state),201);}catch(e){return orgError(e);}
}
