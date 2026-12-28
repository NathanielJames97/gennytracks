// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { newAccountDatabase, SQLiteD1 } from '../../scripts/test-support/sqlite-d1.mjs';
import { startCheckout, handleBillingEvent } from './stripe-billing.js';
import { paidPlan } from './billing-access.js';
import { queueUpcomingNotice } from './billing-operations.js';
import { dispatchNotices } from '../../services/billing-notices/index.mjs';
import { contractSnapshot } from './public-legal.js';
import { onRequestPost as checkoutRoute } from '../api/billing/checkout.js';
import { sha256Hex } from './access.js';
let db;
afterEach(()=>{db?.close();db=null;});
const origin='https://gennytracks.co.uk',session={subject:'fixture',email:'fixture@example.test'};
const now=Math.floor(Date.now()/1000),due=now+30*86400;
const envBase={BILLING_MODE:'live',BILLING_LIVE_ORIGIN:origin,BILLING_LIVE_ENABLED:'true',BILLING_LIVE_SALES_ENABLED:'true',BILLING_TERMS_READY:'true',BILLING_OPERATIONS_ENABLED:'true',BILLING_NOTICES_READY:'true',BILLING_LIVE_PILOT_EMAILS:session.email,BILLING_LIVE_UK_PILOT_APPROVED:'true',BILLING_LIVE_UK_PROVIDER_GUARD_READY:'true',STRIPE_SECRET_KEY:'rk_live_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',STRIPE_PLUS_PRICE_ID:'price_plus',STRIPE_PRO_PRICE_ID:'price_pro',STRIPE_INSTITUTIONAL_PRICE_ID:'price_inst',STRIPE_PORTAL_CONFIGURATION_ID:'bpc_fixture',LEGAL_PUBLISHED:'true',LEGAL_TRADER_NAME:'Fixture original trader',LEGAL_SERVICE_ADDRESS:'Fixture original address',LEGAL_SUPPORT_EMAIL:'support@gennytracks.co.uk',BILLING_TERMS_PUBLIC_TEXT:'Fixture original terms only',BILLING_TERMS_VERSION:'legal-v1',LEGAL_PRIVACY_PUBLIC_TEXT:'Fixture privacy',LEGAL_PRIVACY_VERSION:'privacy-v1',LEGAL_EFFECTIVE_DATE:'2026-12-27'};
function setup(){
  db=newAccountDatabase();
  db.prepare('INSERT INTO accounts(sub,email,display_name,created_at,updated_at) VALUES(?,?,?,?,?)').run(session.subject,session.email,'Fixture',now,now);
  const env={...envBase,DB:new SQLiteD1(db)};
  let checkout, metadata;
  const stripe={customers:{create:vi.fn(async()=>({id:'cus_fixture',livemode:true}))},checkout:{sessions:{
    create:vi.fn(async params=>{metadata=params.subscription_data.metadata; checkout={id:'cs_fixture',mode:'subscription',livemode:true,customer:params.customer,client_reference_id:params.client_reference_id,status:'open',url:'https://checkout.stripe.com/test'};return checkout;}),
    retrieve:vi.fn(async()=>checkout)}},
    subscriptions:{retrieve:vi.fn(async()=>({id:'sub_fixture',customer:'cus_fixture',livemode:true,status:'active',cancel_at_period_end:false,created:now,metadata,
      latest_invoice:{status:'paid',amount_paid:900,amount_due:900,currency:'gbp'},
      items:{data:[{quantity:1,current_period_end:due,price:{id:'price_plus',unit_amount:900,currency:'gbp',recurring:{interval:'month',interval_count:1}}}]}}))},
    finish(country='GB',consent='accepted'){checkout={...checkout,status:'complete',subscription:'sub_fixture',payment_status:'paid',consent:{terms_of_service:consent},customer_details:{address:{country}}}}};
  return {env,stripe};
}
const ev=(id,type,obj)=>({id,type,livemode:true,data:{object:obj}});
it('refuses live Checkout before Stripe without separately approved country control and explicit UK attestation',async()=>{
  const {env,stripe}=setup();
  const input={db:env.DB,stripe,env,session,tier:'plus',origin};
  await expect(startCheckout(input)).rejects.toThrow('billing_unavailable');
  await expect(startCheckout({...input,ukPilotConfirmed:true,env:{...env,BILLING_LIVE_UK_PROVIDER_GUARD_READY:'false'}})).rejects.toThrow('billing_unavailable');
  expect(stripe.customers.create).not.toHaveBeenCalled();
  await expect(startCheckout({...input,ukPilotConfirmed:true})).resolves.toContain('checkout.stripe.com');
  const params=stripe.checkout.sessions.create.mock.calls[0][0];
  expect(params.billing_address_collection).toBe('required');
  expect(params.consent_collection).toEqual({terms_of_service:'required'});
  expect(params.subscription_data.metadata).toMatchObject({gennytracks_terms_version:'legal-v1'});
  expect(JSON.stringify(params)).not.toContain('Fixture original address');
});
it('requires accepted exact contract and GB billing after payment, persists accepted original wording and opens use only after durable delivery',async()=>{
  const {env,stripe}=setup();
  await startCheckout({db:env.DB,stripe,env,session,tier:'plus',origin,ukPilotConfirmed:true});
  stripe.finish('GB','not_accepted');
  await expect(handleBillingEvent({db:env.DB,stripe,env,event:ev('evt_1','checkout.session.completed',{id:'cs_fixture'})})).rejects.toThrow('billing_contract_review_required');
  stripe.finish('FR','accepted');
  await expect(handleBillingEvent({db:env.DB,stripe,env,event:ev('evt_2','checkout.session.completed',{id:'cs_fixture'})})).rejects.toThrow('billing_scope_review_required');
  expect(db.prepare('SELECT COUNT(*) AS n FROM billing_subscriptions').get().n).toBe(0);
  stripe.finish();
  const changedTerms={...env,BILLING_TERMS_PUBLIC_TEXT:'unapproved change'};
  await expect(handleBillingEvent({db:env.DB,stripe,env:changedTerms,event:ev('evt_3','checkout.session.completed',{id:'cs_fixture'})})).rejects.toThrow('billing_contract_review_required');
  await handleBillingEvent({db:env.DB,stripe,env,event:ev('evt_4','checkout.session.completed',{id:'cs_fixture'})});
  const payload=JSON.parse(db.prepare("SELECT payload_json FROM billing_notice_jobs WHERE kind='contract'").get().payload_json);
  expect(payload.contract).toEqual(contractSnapshot(env));
  expect(await paidPlan(env.DB,session.subject,undefined,true)).toMatchObject({tier:'free',status:'contract_pending',pendingTier:'plus'});
  const send=vi.fn(async()=>{});
  const notify={DB:env.DB,NOTICE_MODE:'live',NOTICE_LIVE_ENABLED:'true',NOTICE_ORIGIN:origin,NOTICE_FROM:'verify@mail.gennytracks.co.uk',NOTICE_SUPPORT:'support@gennytracks.co.uk',NOTICE_OPERATOR:'Fixture changed trader',NOTICE_TERMS_TEXT:'Fixture changed terms',NOTICE_TERMS_VERSION:'legal-v2',NOTICE_SERVICE_ADDRESS:'Fixture changed address',EMAIL:{send}};
  expect(await dispatchNotices(notify,now+100)).toEqual({sent:2,failed:0,obsolete:0});
  const original=send.mock.calls.map(([m])=>m).find(m=>m.subject.includes('subscription agreement'));
  expect(original.text).toContain('Fixture original terms only');
  expect(original.text).toContain('Fixture original address');
  expect(original.text).not.toContain('Fixture changed');
  expect(await paidPlan(env.DB,session.subject,undefined,true)).toMatchObject({tier:'plus',status:'active'});
  expect(await dispatchNotices(notify,now+101)).toEqual({sent:0,failed:0,obsolete:0});
});
it('requires UK declaration in live HTTP route before creating any billing customer; signed-in fixture only',async()=>{
  const {env}=setup();
  db.prepare('INSERT INTO sessions(token_hash,subject,created_at,expires_at,auth_method) VALUES(?,?,?,?,?)').run(await sha256Hex('fixture-token'),session.subject,now,now+3600,'password');
  const r=await checkoutRoute({env,request:new Request(origin+'/api/billing/checkout',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:'gt_session=fixture-token'},body:JSON.stringify({tier:'plus',billingCountry:'FR',ukPilotConfirmed:true})})});
  expect(r.status).toBe(400);expect(await r.json()).toEqual({error:'uk_pilot_confirmation_required'});
  expect(db.prepare('SELECT COUNT(*) AS n FROM billing_customers').get().n).toBe(0);
});
it('live renewal uses actual previous paid cycle instead of a list price or proration and fails closed without history',async()=>{
  const {env,stripe}=setup();
  await startCheckout({db:env.DB,stripe,env,session,tier:'plus',origin,ukPilotConfirmed:true});
  stripe.finish();await handleBillingEvent({db:env.DB,stripe,env,event:ev('evt_renew','checkout.session.completed',{id:'cs_fixture'})});
  const upcoming={livemode:true,currency:'gbp',customer:'cus_fixture',amount_due:900,parent:{subscription_details:{subscription:'sub_fixture'}}};
  await expect(queueUpcomingNotice(env.DB,env,upcoming)).rejects.toThrow('renewal_history_unavailable');
  const invoiceBase={livemode:true,currency:'gbp',customer:'cus_fixture',status:'paid',parent:{subscription_details:{subscription:'sub_fixture'}}};
  const provider={invoices:{list:vi.fn(async()=>({has_more:false,data:[{...invoiceBase,id:'in_proration',billing_reason:'subscription_update',amount_paid:550},{...invoiceBase,id:'in_cycle',billing_reason:'subscription_cycle',amount_paid:1200}]}))}};
  await queueUpcomingNotice(env.DB,env,upcoming,provider);
  const payload=JSON.parse(db.prepare("SELECT payload_json FROM billing_notice_jobs WHERE kind='renewal'").get().payload_json);
  expect(payload).toMatchObject({amount:900,previousAmount:1200,minimumFuture:900});
});
