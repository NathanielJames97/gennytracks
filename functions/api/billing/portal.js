import { json, requireSession, isSameOriginWrite } from '../../_lib/access.js';
import { getStripe, createPortal } from '../../_lib/stripe-billing.js';
export async function onRequestPost({request,env}) {
  if(!isSameOriginWrite(request)) return json({error:'same_origin_required'},403);
  const auth=await requireSession(request,env);
  if(auth.response) return auth.response;
  try {
    const stripe=getStripe(request,env);
    return json({url:await createPortal({db:env.DB,stripe,session:auth.session,origin:new URL(request.url).origin,configuration:env.STRIPE_PORTAL_CONFIGURATION_ID,env})});
  } catch(error) {
    if(error.message==='billing_customer_required') return json({error:error.message},404);
    return json({error:'billing_unavailable'},503);
  }
}
