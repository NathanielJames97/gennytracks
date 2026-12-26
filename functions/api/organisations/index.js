import { json } from '../../_lib/access.js';
import { requireOrgSession,orgError } from '../../_lib/organisations.js';
import { memberships } from '../../_lib/organisation-entitlements.js';
export async function onRequestGet({request,env}){
  const auth=await requireOrgSession(request,env);if(auth.response)return auth.response;
  try{return json({organisations:await memberships(env.DB,auth.session.subject)});}catch(e){return orgError(e);}
}
