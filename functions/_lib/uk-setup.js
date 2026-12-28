import {randomToken,sha256Hex} from './access.js';
import {contractSnapshot} from './public-legal.js';
import {configuredPrices,expectedLiveMode,ukCustomerAllowed,publicUkMode} from './billing-access.js';
import {customerFor} from './stripe-billing.js';
import {PLANS} from '../../src/lib/billing-plans.mjs';
const idOf=x=>typeof x==='string'?x:x?.id;
const now=()=>Math.floor(Date.now()/1000);
const terminal=new Set(['canceled','incomplete_expired']);
export const useUkSetup=env=>env.BILLING_MODE==='live'||env.BILLING_TEST_UK_SETUP==='true';
export function ukApproval(env,session){
  if(!expectedLiveMode(env)&&!publicUkMode(env))return true;
  return ukCustomerAllowed(env,session);
}
// Accept genuine Stripe GB billing addresses with a plausible UK postcode,
// not self-attested country alone. Country and exact method ownership are mandatory.
export const validUkPostcode=value=>typeof value==='string'&&/^(?:GIR0AA|[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2})$/.test(value.trim().toUpperCase().replace(/\s+/g,''));
export async function validateCard(stripe,customer,pmId,live){
  const pm=await stripe.paymentMethods.retrieve(pmId);
  if(pm.id!==pmId||pm.livemode!==live||idOf(pm.customer)!==customer||pm.type!=='card'||pm.card?.country!=='GB'||pm.billing_details?.address?.country!=='GB'||!validUkPostcode(pm.billing_details?.address?.postal_code))throw Error('uk_payment_method_required');
  return pm.id;
}
export async function checkedSetup(stripe,checkout,customer,attempt,env){
  const live=expectedLiveMode(env);
  if(checkout.id!==attempt.stripe_session_id||checkout.mode!=='setup'||checkout.livemode!==live||checkout.client_reference_id!==attempt.id||idOf(checkout.customer)!==customer||checkout.status!=='complete'||checkout.payment_status!=='no_payment_required'||(checkout.customer_details?.address?.country&&checkout.customer_details.address.country!=='GB')||!checkout.setup_intent)throw Error('uk_payment_method_required');
  const si=await stripe.setupIntents.retrieve(idOf(checkout.setup_intent));
  if(si.id!==idOf(checkout.setup_intent)||si.livemode!==live||idOf(si.customer)!==customer||si.status!=='succeeded'||si.usage!=='off_session'||si.metadata?.gennytracks_checkout_attempt!==attempt.id||!si.payment_method)throw Error('uk_payment_method_required');
  return validateCard(stripe,customer,idOf(si.payment_method),live);
}
const save=async(db,attempt,params)=>db.prepare("UPDATE billing_checkout_attempts SET params_json=?1 WHERE id=?2 AND state='pending' AND params_json=?3").bind(JSON.stringify(params),attempt.id,attempt.params_json).run();
const get=async(db,subject)=>db.prepare("SELECT * FROM billing_checkout_attempts WHERE subject=?1 AND state='pending'").bind(subject).first();
export async function startUkSetup({db,stripe,env,session,tier,origin,ukPilotConfirmed,ukAdultConfirmed}){
  if(!['plus','pro'].includes(tier)||!ukPilotConfirmed||!ukApproval(env,session)||(publicUkMode(env)&&ukAdultConfirmed!==true))throw Error('uk_pilot_confirmation_required');
  const live=expectedLiveMode(env),snap=live?contractSnapshot(env):null;
  if(live&&!snap)throw Error('billing_unavailable');
  const digest=snap?await sha256Hex(JSON.stringify(snap)):'fixture';
  const customer=await customerFor(db,stripe,session,env);
  const subs=await db.prepare('SELECT status FROM billing_subscriptions WHERE subject=?1').bind(session.subject).all();
  if(subs.results?.some(s=>!terminal.has(s.status)))throw Error('manage_existing_subscription');
  let attempt=await get(db,session.subject);
  if(attempt && attempt.expires_at<=now()){
    if(!attempt.stripe_session_id||JSON.parse(attempt.params_json).approved_payment_method)throw Error('billing_reconciliation_required');
    const s=await stripe.checkout.sessions.retrieve(attempt.stripe_session_id);
    if(s.livemode!==live||s.status!=='expired')throw Error('billing_reconciliation_required');
    await db.prepare("UPDATE billing_checkout_attempts SET state='expired',session_url=NULL WHERE id=?1 AND state='pending'").bind(attempt.id).run();attempt=null;
  }
  if(!attempt){
    const id=randomToken(24),created=now(),expires=created+3600;
    const params={mode:'setup',ui_mode:'hosted_page',integration_identifier:'hosted_web_kpfmznqa',origin_context:'web',currency:'gbp',customer,client_reference_id:id,allowed_payment_method_types:['card'],billing_address_collection:'required',
      setup_intent_data:{metadata:{gennytracks_checkout_attempt:id}},success_url:origin+'/?view=access&billing=setup-return',cancel_url:origin+'/?view=access&billing=cancel',expires_at:expires};
    const payload={kind:'uk_setup',setup_params:params,terms_digest:digest,terms_version:snap?.termsVersion||'fixture'};
    await db.prepare("INSERT INTO billing_checkout_attempts(id,subject,tier,params_json,state,created_at,expires_at) VALUES(?1,?2,?3,?4,'pending',?5,?6) ON CONFLICT DO NOTHING").bind(id,session.subject,tier,JSON.stringify(payload),created,expires).run();
    attempt=await get(db,session.subject);
  }
  const payload=JSON.parse(attempt?.params_json||'{}');
  if(attempt?.tier!==tier||payload.kind!=='uk_setup')throw Error('checkout_already_open');
  if(payload.terms_digest!==digest||payload.approved_payment_method)throw Error('billing_reconciliation_required');
  if(attempt.stripe_session_id){
    const s=await stripe.checkout.sessions.retrieve(attempt.stripe_session_id);
    if(idOf(s.customer)!==customer||s.livemode!==live)throw Error('billing_mismatch');
    if(s.status==='complete')return {setupReady:true,tier};
    if(s.status==='open'&&s.url)return {url:s.url};
    throw Error('billing_reconciliation_required');
  }
  const s=await stripe.checkout.sessions.create(payload.setup_params,{idempotencyKey:'gt-uk-setup-'+attempt.id});
  if(s.mode!=='setup'||s.livemode!==live||idOf(s.customer)!==customer||s.client_reference_id!==attempt.id||!s.url)throw Error('billing_mismatch');
  await db.prepare("UPDATE billing_checkout_attempts SET stripe_session_id=?1,session_url=?2 WHERE id=?3 AND state='pending' AND (stripe_session_id IS NULL OR stripe_session_id=?1)").bind(s.id,s.url,attempt.id).run();
  return {url:s.url};
}
export async function confirmUkSetup({db,stripe,env,session,tier,ukPilotConfirmed,ukAdultConfirmed,termsAccepted}){
  const live=expectedLiveMode(env),snap=live?contractSnapshot(env):null;
  if(!ukPilotConfirmed||!termsAccepted||!ukApproval(env,session)||live&&!snap||publicUkMode(env)&&ukAdultConfirmed!==true)throw Error('uk_pilot_confirmation_required');
  const attempt=await get(db,session.subject);
  if(!attempt||attempt.tier!==tier||!attempt.stripe_session_id||attempt.expires_at<=now())throw Error('billing_reconciliation_required');
  const payload=JSON.parse(attempt.params_json);
  if(payload.kind!=='uk_setup'||payload.terms_digest!==(snap?await sha256Hex(JSON.stringify(snap)):'fixture'))throw Error('billing_contract_review_required');
  const cust=await db.prepare('SELECT stripe_customer_id FROM billing_customers WHERE subject=?1').bind(session.subject).first();
  if(!cust?.stripe_customer_id)throw Error('billing_mismatch');
  const customer=cust.stripe_customer_id;
  const checkout=await stripe.checkout.sessions.retrieve(attempt.stripe_session_id);
  const pm=await checkedSetup(stripe,checkout,customer,attempt,env);
  const price=await stripe.prices.retrieve(configuredPrices(env)[tier]), plan=PLANS[tier];
  if(price.id!==configuredPrices(env)[tier]||price.livemode!==live||price.active!==true||price.currency!=='gbp'||price.unit_amount!==plan.amount||price.recurring?.interval!=='month'||price.recurring?.interval_count!==1)throw Error('billing_mismatch');
  const rec={...payload,approved_payment_method:pm,confirmed_at:payload.confirmed_at||now(),...(publicUkMode(env)?{uk_adult_confirmed:true}:{}),...(snap?{contract_snapshot:snap}:{})};
  if(payload.approved_payment_method&&payload.approved_payment_method!==pm)throw Error('billing_mismatch');
  if(!payload.approved_payment_method){const updated=await save(db,attempt,rec);if(!updated.meta?.changes)throw Error('billing_reconciliation_required');}
  // Persist approved exact method before first possible charge. Retries reuse
  // same parameters/key, including after a timeout. Never fallback to another card.
  const sub=await stripe.subscriptions.create({customer,items:[{price:price.id,quantity:1}],default_payment_method:pm,
    collection_method:'charge_automatically',payment_behavior:'error_if_incomplete',off_session:true,payment_settings:{save_default_payment_method:'off'},
    metadata:{gennytracks_checkout_attempt:attempt.id,gennytracks_terms_version:payload.terms_version,gennytracks_terms_sha256:payload.terms_digest,gennytracks_uk_setup:'true'},
    expand:['latest_invoice']},{idempotencyKey:'gt-uk-subscription-'+attempt.id});
  if(sub.livemode!==live||idOf(sub.customer)!==customer||idOf(sub.default_payment_method)!==pm||sub.status!=='active'||sub.latest_invoice?.status!=='paid'||sub.latest_invoice?.amount_paid!==plan.amount)throw Error('billing_reconciliation_required');
  return {submitted:true};
}
export async function approvedUkContract({db,stripe,env,sub,subject,attempt}){
  const ref=sub.metadata?.gennytracks_checkout_attempt;
  if(!attempt)attempt=await db.prepare('SELECT * FROM billing_checkout_attempts WHERE id=?1 AND subject=?2').bind(ref,subject).first();
  if(!attempt||attempt.id!==ref||attempt.subject!==subject)throw Error('billing_contract_review_required');
  const payload=JSON.parse(attempt.params_json),snap=payload.contract_snapshot;
  if(!snap||payload.kind!=='uk_setup'||!payload.approved_payment_method||!payload.confirmed_at||payload.terms_digest!==await sha256Hex(JSON.stringify(snap))||sub.metadata?.gennytracks_terms_sha256!==payload.terms_digest||sub.metadata?.gennytracks_terms_version!==payload.terms_version||idOf(sub.default_payment_method)!==payload.approved_payment_method)throw Error('billing_contract_review_required');
  await validateCard(stripe,idOf(sub.customer),payload.approved_payment_method,true);
  return snap;
}
export async function verifyUkRenewal({db,stripe,env,sub,subject}){
  if(!expectedLiveMode(env)||sub.metadata?.gennytracks_uk_setup!=='true')return;
  const attempt=await db.prepare('SELECT * FROM billing_checkout_attempts WHERE id=?1 AND subject=?2').bind(sub.metadata.gennytracks_checkout_attempt,subject).first();
  const payload=JSON.parse(attempt?.params_json||'{}');
  if(!payload.approved_payment_method||idOf(sub.default_payment_method)!==payload.approved_payment_method)throw Error('billing_scope_review_required');
  await validateCard(stripe,idOf(sub.customer),payload.approved_payment_method,true);
}

export async function pendingUkSetup(db,subject){
  const a=await get(db,subject);
  return a&&a.stripe_session_id&&a.expires_at>now()&&JSON.parse(a.params_json).kind==='uk_setup'?a.tier:null;
}
