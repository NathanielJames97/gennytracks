import { json, requireSession, isSameOriginWrite, readJson } from '../../_lib/access.js';
import { salesOpen } from '../../_lib/billing-access.js';
import { getStripe, startCheckout } from '../../_lib/stripe-billing.js';
export async function onRequestPost({request,env}) {
  if (!isSameOriginWrite(request)) return json({error:'same_origin_required'},403);
  const auth = await requireSession(request,env);
  if (auth.response) return auth.response;
  if(!salesOpen(request,env,auth.session))return json({error:'checkout_not_available'},403);
  const parsed = await readJson(request,1024);
  if (parsed.error) return parsed.error;
  if (!['plus','pro'].includes(parsed.body.tier)) return json({error:'invalid_tier'},400);
  try {
    const stripe = getStripe(request,env);
    const url = await startCheckout({db:env.DB,stripe,env,session:auth.session,tier:parsed.body.tier,origin:new URL(request.url).origin});
    return json({url});
  } catch(error) {
    if (['manage_existing_subscription','checkout_already_open','billing_reconciliation_required'].includes(error.message)) return json({error:error.message},409);
    return json({error:'billing_unavailable'},503);
  }
}
