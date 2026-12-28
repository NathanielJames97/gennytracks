import { json, requireSession, isSameOriginWrite, readJson } from '../../_lib/access.js';
import { salesOpen, billingMode, publicUkMode } from '../../_lib/billing-access.js';
import {useUkSetup,startUkSetup,confirmUkSetup} from '../../_lib/uk-setup.js';
import { getStripe, startCheckout } from '../../_lib/stripe-billing.js';
export async function onRequestPost({request,env}) {
  if (!isSameOriginWrite(request)) return json({error:'same_origin_required'},403);
  const auth = await requireSession(request,env);
  if (auth.response) return auth.response;
  if(!salesOpen(request,env,auth.session))return json({error:'checkout_not_available'},403);
  const parsed = await readJson(request,1024);
  if (parsed.error) return parsed.error;
  if (!['plus','pro'].includes(parsed.body.tier)) return json({error:'invalid_tier'},400);
  if ((billingMode(request,env)==='live'||publicUkMode(env))&&(parsed.body.billingCountry!=='GB'||parsed.body.ukPilotConfirmed!==true||(publicUkMode(env)&&parsed.body.ukAdultConfirmed!==true))) return json({error:'uk_pilot_confirmation_required'},400);
  try {
    const stripe = getStripe(request,env);
    if(useUkSetup(env)){
      const args={db:env.DB,stripe,env,session:auth.session,tier:parsed.body.tier,origin:new URL(request.url).origin,ukPilotConfirmed:parsed.body.ukPilotConfirmed===true&&parsed.body.billingCountry==='GB',ukAdultConfirmed:parsed.body.ukAdultConfirmed===true,termsAccepted:parsed.body.termsAccepted===true};
      return json(await (parsed.body.confirmSetup===true?confirmUkSetup(args):startUkSetup(args)));
    }
    const url = await startCheckout({db:env.DB,stripe,env,session:auth.session,tier:parsed.body.tier,ukPilotConfirmed:parsed.body.ukPilotConfirmed===true&&parsed.body.billingCountry==='GB',origin:new URL(request.url).origin});
    return json({url});
  } catch(error) {
    if(error.message==='uk_payment_method_required')return json({error:error.message},400);
    if(error.type==='StripeCardError'||error.statusCode===402)return json({error:'payment_not_completed'},402);
    if (['manage_existing_subscription','checkout_already_open','billing_reconciliation_required'].includes(error.message)) return json({error:error.message},409);
    return json({error:'billing_unavailable'},503);
  }
}
