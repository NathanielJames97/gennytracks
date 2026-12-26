import { json, requireSession } from '../../_lib/access.js';
import { billingReady, paidPlan, billingMode, salesOpen } from '../../_lib/billing-access.js';
export async function onRequestGet({request,env}) {
  const enabled = billingReady(request,env);
  if (!enabled) return json({ enabled:false, tier:'free' });
  const auth = await requireSession(request,env);
  if (auth.response) return auth.response.status === 401 ? json({enabled:true,tier:'free',authenticated:false,mode:billingMode(request,env),checkoutAvailable:false}) : auth.response;
  try {
    const plan = await paidPlan(env.DB,auth.session.subject);
    return json({ enabled:true, authenticated:true,mode:billingMode(request,env),checkoutAvailable:salesOpen(request,env,auth.session), ...plan });
  } catch { return json({error:'billing_unavailable'},503); }
}
