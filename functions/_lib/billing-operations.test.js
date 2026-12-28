// @vitest-environment node
import { expect,it,vi,afterEach } from 'vitest';
import { newAccountDatabase,SQLiteD1 } from '../../scripts/test-support/sqlite-d1.mjs';
import { queueSubscriptionNotices,queueUpcomingNotice,requestCancellation } from './billing-operations.js';
import { dispatchNotices } from '../../services/billing-notices/index.mjs';
let db;
afterEach(()=>{db?.close();db=null;});
const time=Math.floor(Date.now()/1000),period=time+30*86400,env={BILLING_MODE:'sandbox',BILLING_OPERATIONS_ENABLED:'true',BILLING_TERMS_VERSION:'rehearsal-v1'};
function fixture(){
  db=newAccountDatabase();
  db.prepare('INSERT INTO accounts(sub,email,display_name,created_at,updated_at) VALUES(?,?,?,?,?)').run('fixture','fixture@example.test','Fixture',time,time);
  db.prepare('INSERT INTO billing_customers(subject,customer_key,email,stripe_customer_id,created_at) VALUES(?,?,?,?,?)').run('fixture','customer-key','fixture@example.test','cus_fixture',time);
  db.prepare('INSERT INTO billing_subscriptions VALUES(?,?,?,?,?,?,?)').run('sub_fixture','fixture','plus','active',period,0,time);
  return new SQLiteD1(db);
}
const sub={id:'sub_fixture',customer:'cus_fixture',livemode:false,created:time,status:'active',cancel_at_period_end:false,latest_invoice:{amount_paid:900}};
const state={tier:'plus',status:'active',paidUntil:period};
it('records separate contract and cooling notices once, queues exact upcoming price, and sends once to eligible recipient',async()=>{
  const DB=fixture();
  await queueSubscriptionNotices(DB,env,'fixture',sub,state);
  await queueSubscriptionNotices(DB,env,'fixture',sub,state);
  const upcoming={livemode:false,currency:'gbp',customer:'cus_fixture',amount_due:900,parent:{subscription_details:{subscription:'sub_fixture'}}};
  await queueUpcomingNotice(DB,env,upcoming);await queueUpcomingNotice(DB,env,upcoming);
  expect(db.prepare('SELECT COUNT(*) n FROM billing_notice_jobs').get().n).toBe(3);
  const send=vi.fn(async()=>{});
  const cfg={DB,NOTICE_MODE:'sandbox',NOTICE_ORIGIN:'https://fixture.gennytracks.pages.dev',NOTICE_FROM:'verify@mail.gennytracks.co.uk',NOTICE_SUPPORT:'fixture@example.test',
    NOTICE_OPERATOR:'Fixture only',NOTICE_TERMS_TEXT:'Fixture agreement; no real payments.',NOTICE_TERMS_VERSION:'rehearsal-v1',NOTICE_ALLOWED_RECIPIENTS:'fixture@example.test',EMAIL:{send}};
  expect(await dispatchNotices(cfg,time+2)).toEqual({sent:3,failed:0,obsolete:0});
  expect(await dispatchNotices(cfg,time+3)).toEqual({sent:0,failed:0,obsolete:0});
  expect(send.mock.calls.map(([x])=>x.subject)).toEqual(expect.arrayContaining(['Your GennyTracks subscription agreement','Your GennyTracks cooling-off cancellation rights']));
  expect(send.mock.calls.every(([x])=>x.to==='fixture@example.test')).toBe(true);
  expect(send.mock.calls.find(([x])=>x.subject.includes('renewal'))[0].text).toContain('£9.00');
});
it('keeps durable failed delivery for retry instead of marking sent',async()=>{
  const DB=fixture();await queueSubscriptionNotices(DB,env,'fixture',sub,state);
  const cfg={DB,NOTICE_MODE:'sandbox',NOTICE_ORIGIN:'https://fixture.gennytracks.pages.dev',NOTICE_FROM:'verify@mail.gennytracks.co.uk',NOTICE_SUPPORT:'fixture@example.test',NOTICE_OPERATOR:'Fixture only',NOTICE_TERMS_TEXT:'Fixture agreement',NOTICE_TERMS_VERSION:'rehearsal-v1',NOTICE_ALLOWED_RECIPIENTS:'fixture@example.test',EMAIL:{send:vi.fn(async()=>{throw Error('fixture');})}};
  expect((await dispatchNotices(cfg,time+1)).failed).toBe(2);
  expect(db.prepare("SELECT COUNT(*) n FROM billing_notice_jobs WHERE state='failed' AND attempts=1").get().n).toBe(2);
});
it('stop renewal retains paid access, records provider confirmation, prevents outstanding renewal email',async()=>{
  const DB=fixture();await queueSubscriptionNotices(DB,env,'fixture',sub,state);
  await queueUpcomingNotice(DB,env,{livemode:false,currency:'gbp',customer:'cus_fixture',amount_due:900,parent:{subscription_details:{subscription:'sub_fixture'}}});
  const stripe={subscriptions:{retrieve:vi.fn(async()=>sub),update:vi.fn(async()=>({...sub,cancel_at_period_end:true,cancel_at:period}))}};
  const r=await requestCancellation({db:DB,stripe,env,subject:'fixture',kind:'end_at_period'});
  expect(r.status).toBe('provider_confirmed');
  expect(db.prepare('SELECT paid_until,cancel_at_period_end FROM billing_subscriptions').get()).toMatchObject({paid_until:period,cancel_at_period_end:1});
  expect(db.prepare("SELECT state FROM billing_notice_jobs WHERE kind='renewal'").get().state).toBe('obsolete');
  await requestCancellation({db:DB,stripe,env,subject:'fixture',kind:'end_at_period'});
  expect(stripe.subscriptions.update).toHaveBeenCalledTimes(1);
});
it('retains a cooling-off request even when provider fails, retries and revokes only after provider confirmation',async()=>{
  const DB=fixture();await queueSubscriptionNotices(DB,env,'fixture',sub,state);
  const cancel=vi.fn().mockRejectedValueOnce(Error('transport')).mockResolvedValueOnce({...sub,status:'canceled',ended_at:time});
  const stripe={subscriptions:{retrieve:vi.fn(async()=>sub),cancel}};
  const a=await requestCancellation({db:DB,stripe,env,subject:'fixture',kind:'cooling_off'});expect(a.status).toBe('received');
  expect(db.prepare('SELECT status FROM billing_subscriptions').get().status).toBe('active');
  const b=await requestCancellation({db:DB,stripe,env,subject:'fixture',kind:'cooling_off'});expect(b.id).toBe(a.id);expect(b.status).toBe('provider_confirmed');expect(b.refundReview).toBe(true);
  expect(db.prepare('SELECT paid_until,status FROM billing_subscriptions').get()).toMatchObject({paid_until:0,status:'canceled'});
});

it('queues one durable six-calendar-month reminder exactly 10 days before paid-through renewal, updates its amount without duplicate, and cancels it correctly',async()=>{
 const DB=fixture(), start=Math.floor(Date.UTC(2027,0,31,12)/1000),first=Math.floor(Date.UTC(2027,1,28,12)/1000),sixth=Math.floor(Date.UTC(2027,6,31,12)/1000),fifth=Math.floor(Date.UTC(2027,5,30,12)/1000);
 const live={...env,BILLING_MODE:'live',BILLING_SIX_MONTH_REMINDERS:'true'};
 const snap={termsVersion:'rehearsal-v1',termsText:'fixture',operator:'fixture',support:'support@gennytracks.co.uk',serviceAddress:'fixture address',effective:'2027-01-31'};
 const s={...sub,livemode:true,created:start};
 const mocked=vi.spyOn(Date,'now').mockReturnValue(start*1000);
 try {
  await queueSubscriptionNotices(DB,live,'fixture',s,{...state,paidUntil:first},snap);
  expect(db.prepare("SELECT COUNT(*) n FROM billing_notice_jobs WHERE kind='renewal'").get().n).toBe(0);
  mocked.mockReturnValue(Math.floor(Date.UTC(2027,4,31,12)));
  await queueSubscriptionNotices(DB,live,'fixture',s,{...state,paidUntil:fifth});
  expect(db.prepare("SELECT COUNT(*) n FROM billing_notice_jobs WHERE kind='renewal'").get().n).toBe(0);
  mocked.mockReturnValue(fifth*1000);
  db.prepare('UPDATE billing_subscriptions SET paid_until=?1 WHERE stripe_subscription_id=?2').run(sixth,'sub_fixture');
  await queueSubscriptionNotices(DB,live,'fixture',s,{...state,paidUntil:sixth});
  await queueSubscriptionNotices(DB,live,'fixture',s,{...state,paidUntil:sixth});
  let rows=db.prepare("SELECT * FROM billing_notice_jobs WHERE kind='renewal'").all();
  expect(rows).toHaveLength(1);expect(rows[0].due_at).toBe(sixth-10*86400);expect(JSON.parse(rows[0].payload_json)).toMatchObject({amount:900,due:sixth,scheduledCycle:true});
  const provider={invoices:{list:vi.fn(async()=>({data:[{livemode:true,status:'paid',currency:'gbp',customer:'cus_fixture',parent:{subscription_details:{subscription:'sub_fixture'}},billing_reason:'subscription_cycle',amount_paid:900}],has_more:false}))}};
  const upcoming={livemode:true,currency:'gbp',customer:'cus_fixture',amount_due:950,parent:{subscription_details:{subscription:'sub_fixture'}}};
  await queueUpcomingNotice(DB,live,upcoming,provider);await queueUpcomingNotice(DB,live,upcoming,provider);
  rows=db.prepare("SELECT * FROM billing_notice_jobs WHERE kind='renewal'").all();
  expect(rows).toHaveLength(1);expect(rows[0].due_at).toBe(sixth-10*86400);expect(JSON.parse(rows[0].payload_json)).toMatchObject({amount:950,previousAmount:900,due:sixth,scheduledCycle:true});
  await queueSubscriptionNotices(DB,live,'fixture',{...s,cancel_at_period_end:true,cancel_at:sixth},{...state,paidUntil:sixth});
  expect(db.prepare("SELECT state FROM billing_notice_jobs WHERE kind='renewal'").get().state).toBe('obsolete');
 }finally{mocked.mockRestore();}
});
