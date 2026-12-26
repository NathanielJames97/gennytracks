// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';
import { newAccountDatabase, SQLiteD1 } from '../../scripts/test-support/sqlite-d1.mjs';
import { startCheckout, handleBillingEvent, verifyBillingEvent } from './stripe-billing.js';
import { billingEnabled, paidPlan, featureAccess } from './billing-access.js';
import { onRequestPost as checkoutRoute } from '../api/billing/checkout.js';
import { onRequestPost as cohortRoute } from '../api/research/cohorts.js';
import { sha256Hex } from './access.js';
const origin='https://billing-test.gennytracks.pages.dev';
const tierEnv={BILLING_MODE:'sandbox',BILLING_TEST_ORIGIN:origin,STRIPE_PLUS_PRICE_ID:'price_plus',STRIPE_PRO_PRICE_ID:'price_pro',STRIPE_INSTITUTIONAL_PRICE_ID:'price_inst'};
const session={subject:'person1',email:'person1@example.test'};
const req=(path,body,token='')=>new Request(origin+path,{method:'POST',headers:{Origin:origin,
  'Content-Type':'application/json',...(token?{Cookie:'gt_session='+token}:{})},body:JSON.stringify(body)});
const event=(id,type,object)=>({id,type,livemode:false,data:{object}});
const end=Math.floor(Date.now()/1000)+3600;
const sub=(status='active',tier='pro')=>({id:'sub_test',customer:'cus_test',livemode:false,status,cancel_at_period_end:false,
  latest_invoice:{status:status==='active'?'paid':'open',amount_paid:status==='active'?2500:0,amount_due:2500,currency:'gbp'},
  items:{data:[{quantity:1,current_period_end:end,price:{id:'price_'+tier,unit_amount:tier==='pro'?2500:900,currency:'gbp',recurring:{interval:'month',interval_count:1}}}]}});
function fakeStripe() {
  let checkout,subscription=sub();
  const create=vi.fn(async(params)=>{checkout={id:'cs_test',customer:params.customer,mode:'subscription',
    client_reference_id:params.client_reference_id,status:'open',livemode:false,url:'https://checkout.stripe.com/test'};return checkout;});
  return { customers:{create:vi.fn(async()=>({id:'cus_test',livemode:false}))},checkout:{sessions:{create,retrieve:vi.fn(async()=>checkout)}},
    subscriptions:{retrieve:vi.fn(async()=>subscription)},invoices:{retrieve:vi.fn(async()=>({livemode:false,parent:{subscription_details:{subscription:'sub_test'}},customer:'cus_test'}))},
    charges:{retrieve:vi.fn(async()=>({id:'ch_test',customer:'cus_test',livemode:false}))},
    setSub(value){subscription=value;},finish(){checkout={...checkout,status:'complete',subscription:'sub_test'};} };
}
describe('GennyTracks sandbox billing service',()=>{
  let db;
  afterEach(()=>{db?.close();db=null;});
  const setup=async()=>{
    db=newAccountDatabase();
    const now=Math.floor(Date.now()/1000);
    for(const s of ['person1','other'])db.prepare('INSERT INTO accounts(sub,email,display_name,created_at,updated_at) VALUES(?,?,?,?,?)').run(s,s+'@example.test',s,now,now);
    db.prepare('INSERT INTO sessions(token_hash,subject,created_at,expires_at,auth_method) VALUES(?,?,?,?,?)').run(await sha256Hex('test-session'),'person1',now,end,'password');
    return {env:{...tierEnv,DB:new SQLiteD1(db)},stripe:fakeStripe()};
  };
  it('persists a checkout and reuses its session on repeated requests; only a confirmed paid subscription unlocks Pro',async()=>{
    const {env,stripe}=await setup();
    const input={db:env.DB,stripe,env,session,tier:'pro',origin};
    expect(await startCheckout(input)).toBe('https://checkout.stripe.com/test');
    expect(await paidPlan(env.DB,session.subject)).toMatchObject({tier:'free'});
    expect(await startCheckout(input)).toBe('https://checkout.stripe.com/test');
    expect(stripe.checkout.sessions.create).toHaveBeenCalledTimes(1);
    expect(stripe.customers.create).toHaveBeenCalledTimes(1);
    expect(stripe.checkout.sessions.create.mock.calls[0][0]).toMatchObject({mode:'subscription',customer:'cus_test',line_items:[{price:'price_pro',quantity:1}]});
    expect(stripe.checkout.sessions.create.mock.calls[0][0]).not.toHaveProperty('payment_method_types');
    stripe.finish();
    const complete=event('evt_checkout','checkout.session.completed',{id:'cs_test'});
    await handleBillingEvent({db:env.DB,stripe,env,event:complete});
    await handleBillingEvent({db:env.DB,stripe,env,event:complete});
    expect(await paidPlan(env.DB,session.subject)).toMatchObject({tier:'pro',paidUntil:end});
    expect(await featureAccess(req('/api/research/cohorts',{},'test-session'),env,session.subject,'cohortAnalysis')).toBe(true);
    expect(await paidPlan(env.DB,'other')).toMatchObject({tier:'free'});
    expect(db.prepare('SELECT COUNT(*) count FROM billing_webhook_events').get().count).toBe(1);
    await expect(startCheckout(input)).rejects.toThrow('manage_existing_subscription');
    stripe.setSub(sub('past_due'));
    await handleBillingEvent({db:env.DB,stripe,env,event:event('evt_failed','invoice.payment_failed',{id:'in_test'})});
    expect(await paidPlan(env.DB,session.subject)).toMatchObject({tier:'free',status:'past_due'});
    stripe.setSub(sub());
    await handleBillingEvent({db:env.DB,stripe,env,event:event('evt_renew','invoice.paid',{id:'in_test'})});
    expect(await paidPlan(env.DB,session.subject)).toMatchObject({tier:'pro'});
    await handleBillingEvent({db:env.DB,stripe,env,event:event('evt_dispute','charge.dispute.created',{charge:'ch_test'})});
    expect(await paidPlan(env.DB,session.subject)).toMatchObject({tier:'free',status:'review_required'});
  });
  it('does not start a new payment after a timeout; retry uses stored identical parameters and key',async()=>{
    const {env,stripe}=await setup();
    const realCreate=stripe.checkout.sessions.create.getMockImplementation();
    stripe.checkout.sessions.create.mockImplementationOnce(async()=>{throw new Error('network timeout');});
    const input={db:env.DB,stripe,env,session,tier:'plus',origin};
    await expect(startCheckout(input)).rejects.toThrow('network timeout');
    stripe.checkout.sessions.create.mockImplementation(realCreate);
    await startCheckout(input);
    expect(stripe.checkout.sessions.create.mock.calls[0]).toEqual(stripe.checkout.sessions.create.mock.calls[1]);
    expect(db.prepare('SELECT COUNT(*) count FROM billing_checkout_attempts').get().count).toBe(1);
  });
  it('reconciles a webhook arriving before the checkout response is saved and rejects stale concurrent sync', async () => {
    const {env,stripe}=await setup();
    const input={db:env.DB,stripe,env,session,tier:'pro',origin};
    const create=stripe.checkout.sessions.create.getMockImplementation();
    stripe.checkout.sessions.create.mockImplementationOnce(async(params,options)=>{
      const result=await create(params,options);
      stripe.finish();
      await handleBillingEvent({db:env.DB,stripe,env,event:event('evt_before_save','checkout.session.completed',{id:'cs_test'})});
      return result;
    });
    await expect(startCheckout(input)).rejects.toThrow('manage_existing_subscription');
    expect(await paidPlan(env.DB,session.subject)).toMatchObject({tier:'pro'});
    expect(db.prepare('SELECT state,session_url FROM billing_checkout_attempts').get()).toMatchObject({state:'complete',session_url:null});
    let finishOld;
    stripe.subscriptions.retrieve.mockImplementationOnce(()=>new Promise(resolve=>{finishOld=resolve;}));
    const old=event('evt_old','customer.subscription.updated',{id:'sub_test',customer:'cus_test'});
    const pending=handleBillingEvent({db:env.DB,stripe,env,event:old});
    while(!finishOld) await Promise.resolve();
    // Attach rejection handler before allowing the deliberately stale result to finish.
    const stale=expect(pending).rejects.toThrow('billing_sync_race');
    stripe.setSub(sub('past_due'));
    await handleBillingEvent({db:env.DB,stripe,env,event:event('evt_new','customer.subscription.updated',{id:'sub_test',customer:'cus_test'})});
    finishOld(sub()); await stale;
    expect(await paidPlan(env.DB,session.subject)).toMatchObject({tier:'free',status:'past_due'});
    await handleBillingEvent({db:env.DB,stripe,env,event:old});
    expect(await paidPlan(env.DB,session.subject)).toMatchObject({tier:'free',status:'past_due'});
  });
  it('never enables billing on the production domain and rejects unauthorized or lower-tier cohort requests',async()=>{
    const {env}=await setup();
    expect(billingEnabled(new Request('https://gennytracks.co.uk/'),{...env,BILLING_TEST_ORIGIN:'https://gennytracks.co.uk'})).toBe(false);
    expect((await checkoutRoute({request:req('/api/billing/checkout',{tier:'plus'}),env})).status).toBe(401);
    expect((await cohortRoute({request:req('/api/research/cohorts',{},'test-session'),env})).status).toBe(403);
    db.prepare('INSERT INTO billing_subscriptions VALUES(?,?,?,?,?,?,?)').run('sub_plus','person1','plus','active',end,0,1);
    expect((await cohortRoute({request:req('/api/research/cohorts',{},'test-session'),env})).status).toBe(403);
    expect(await featureAccess(req('/api/research/cohorts',{},'test-session'),env,'person1','privateResearch')).toBe(true);
  });
  it('accepts only authentic Stripe webhook bodies',async()=>{
    const stripe=new Stripe('rk_test_fixture',{httpClient:Stripe.createFetchHttpClient()});
    const secret='whsec_fixture';
    const raw=JSON.stringify(event('evt_test','invoice.paid',{id:'in_test'}));
    const header=stripe.webhooks.generateTestHeaderString({payload:raw,secret});
    expect((await verifyBillingEvent(stripe,raw,header,secret)).id).toBe('evt_test');
    await expect(verifyBillingEvent(stripe,raw+' ',header,secret)).rejects.toThrow();
  });
});
