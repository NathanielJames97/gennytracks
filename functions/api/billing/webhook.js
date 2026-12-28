import { json } from '../../_lib/access.js';
import { getStripe, handleBillingEvent, verifyBillingEvent } from '../../_lib/stripe-billing.js';
export async function onRequestPost({request,env}) {
  let stripe;
  try { stripe=getStripe(request,env); } catch { return json({error:'billing_unavailable'},503); }
  const signature=request.headers.get('Stripe-Signature');
  if(!signature) return json({error:'invalid_signature'},400);
  let event;
  try {
    const max=256000, reader=request.body?.getReader();
    if(!reader) return json({error:'invalid_event'},400);
    const decoder=new TextDecoder();
    let bytes=0,raw='';
    while(true) {
      const {done,value}=await reader.read();
      if(done) break;
      bytes+=value.byteLength;
      if(bytes>max) { await reader.cancel(); return json({error:'request_too_large'},413); }
      raw+=decoder.decode(value,{stream:true});
    }
    raw+=decoder.decode();
    event=await verifyBillingEvent(stripe,raw,signature,env.STRIPE_WEBHOOK_SECRET);
  } catch { return json({error:'invalid_signature'},400); }
  try { await handleBillingEvent({db:env.DB,stripe,env,event});return json({received:true}); }
  catch(error) { return json({error:['billing_contract_review_required','billing_scope_review_required'].includes(error.message)?error.message:'billing_sync_retry'},503); }
}
