import {useUkSetup,pendingUkSetup} from '../../_lib/uk-setup.js';
import { json, requireSession } from '../../_lib/access.js';
import { billingReady, paidPlan, billingMode, publicUkSalesOpen, salesOpen } from '../../_lib/billing-access.js';
export async function onRequestGet({request,env}) {
  const enabled = billingReady(request,env);
  if (!enabled) return json({ enabled:false, tier:'free' });
  const auth = await requireSession(request,env);
  if (auth.response) return auth.response.status === 401 ? json({enabled:true,tier:'free',authenticated:false,mode:billingMode(request,env),...(publicUkSalesOpen(request,env)?{publicUkSales:true}:{}),checkoutAvailable:false}) : auth.response;
  try {
    const mode=billingMode(request,env),plan=await paidPlan(env.DB,auth.session.subject,undefined,mode==='live');
    return json({ enabled:true, authenticated:true,mode,...(publicUkSalesOpen(request,env)?{publicUkSales:true}:{}),ukSetup:useUkSetup(env),pendingSetupTier:useUkSetup(env)?await pendingUkSetup(env.DB,auth.session.subject):null,checkoutAvailable:plan.status!=='contract_pending'&&salesOpen(request,env,auth.session), ...plan });
  } catch { return json({error:'billing_unavailable'},503); }
}
