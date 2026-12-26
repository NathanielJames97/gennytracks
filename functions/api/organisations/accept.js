import { json,isSameOriginWrite,readJson } from '../../_lib/access.js';
import { requireOrgSession,acceptMember,orgError } from '../../_lib/organisations.js';
export async function onRequestPost({request,env}){
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  const auth=await requireOrgSession(request,env);if(auth.response)return auth.response;
  const parsed=await readJson(request);if(parsed.error)return parsed.error;
  try{return json(await acceptMember(env.DB,auth.session,parsed.body.token));}catch(e){return orgError(e);}
}
