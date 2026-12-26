import { json, requireSession } from '../../_lib/access.js';
import { billingReady, paidPlan } from '../../_lib/billing-access.js';
export async function onRequestGet({request,env}) {
  const enabled = billingReady(request,env);
  if (!enabled) return json({ enabled:false, tier:'free' });
  const auth = await requireSession(request,env);
  if (auth.response) return auth.response.status === 401 ? json({enabled:true,tier:'free',authenticated:false}) : auth.response;
  try {
    const plan = await paidPlan(env.DB,auth.session.subject);
    return json({ enabled:true, authenticated:true, ...plan });
  } catch { return json({error:'billing_unavailable'},503); }
}
