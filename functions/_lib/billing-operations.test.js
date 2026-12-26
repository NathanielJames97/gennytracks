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
