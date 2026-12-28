// @vitest-environment node
import { afterEach,expect,it,vi } from 'vitest';
import { billingMode,billingReady,salesOpen,publicUkSalesOpen,featureAccess } from './billing-access.js';
import { signupMode,recipientAllowed } from './signup.js';
import { onRequestPost as signupRequest } from '../api/auth/signup/request.js';
import { onRequestPost as signupComplete } from '../api/auth/signup/complete.js';
import { onRequestPost as checkoutRoute } from '../api/billing/checkout.js';
import { onRequestGet as me } from '../api/auth/me.js';
import { newAccountDatabase,SQLiteD1 } from '../../scripts/test-support/sqlite-d1.mjs';
import { requirePilotAccess,sha256Hex } from './access.js';
import { handleBillingEvent } from './stripe-billing.js';
let db;
afterEach(()=>{db?.close();db=null;});
const live='https://gennytracks.co.uk',preview='https://billing-test.gennytracks.pages.dev';
const request=(origin,path,body,session)=>new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.55',...(session?{Cookie:'gt_session='+session}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
const legal={LEGAL_PUBLISHED:'true',LEGAL_TRADER_NAME:'Fixture trader',LEGAL_SERVICE_ADDRESS:'Fixture only',LEGAL_SUPPORT_EMAIL:'support@example.test',BILLING_TERMS_PUBLIC_TEXT:'Fixture terms',LEGAL_PRIVACY_PUBLIC_TEXT:'Fixture privacy',BILLING_TERMS_VERSION:'fixture-v1',LEGAL_PRIVACY_VERSION:'fixture-v1',LEGAL_EFFECTIVE_DATE:'2026-12-27'};
const full={...legal,STRIPE_SECRET_KEY:'rk_live_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',STRIPE_PLUS_PRICE_ID:'price_plus',STRIPE_PRO_PRICE_ID:'price_pro',STRIPE_INSTITUTIONAL_PRICE_ID:'price_org',STRIPE_PORTAL_CONFIGURATION_ID:'bpc_fixture',
  BILLING_MODE:'live',BILLING_LIVE_ENABLED:'true',BILLING_LIVE_ORIGIN:live,BILLING_LIVE_SALES_ENABLED:'true',BILLING_TERMS_READY:'true',BILLING_TERMS_VERSION:'fixture-v1',BILLING_OPERATIONS_ENABLED:'true',BILLING_NOTICES_READY:'true',BILLING_LIVE_PILOT_EMAILS:'pilot@example.test',BILLING_LIVE_UK_PILOT_APPROVED:'true',BILLING_LIVE_UK_PROVIDER_GUARD_READY:'true'};
it('requires explicit production gates and live restricted key at the canonical origin; separate sandbox and existing paid access',()=>{
  const r=request(live,'/');
  expect(billingMode(r,{})).toBeNull();
  expect(billingMode(r,{...full,BILLING_LIVE_ENABLED:'false'})).toBeNull();
  expect(billingMode(request(preview,'/'),full)).toBeNull();
  expect(billingMode(request('https://www.gennytracks.co.uk','/'),full)).toBeNull();
  expect(billingReady(r,{...full,STRIPE_SECRET_KEY:'rk_test_fixture'})).toBe(false);
  expect(billingReady(r,full)).toBe(true);
  expect(salesOpen(r,full,null)).toBe(false);
  expect(salesOpen(r,full,{email:'outside@example.test'})).toBe(false);
  expect(salesOpen(r,full,{email:'PILOT@example.test'})).toBe(true);
  for(const gate of ['LEGAL_PUBLISHED','BILLING_LIVE_UK_PILOT_APPROVED','BILLING_LIVE_UK_PROVIDER_GUARD_READY'])expect(salesOpen(r,{...full,[gate]:'false'},{email:'pilot@example.test'})).toBe(false);
  expect(salesOpen(r,{...full,BILLING_TERMS_READY:'false'},{email:'pilot@example.test'})).toBe(false);
  expect(salesOpen(r,{...full,BILLING_LIVE_SALES_ENABLED:'false'},{email:'pilot@example.test'})).toBe(false);
  expect(billingReady(r,{...full,BILLING_LIVE_SALES_ENABLED:'false'})).toBe(true);
});
it('rejects test events from production without reading or writing its database',async()=>{
  const db={prepare:vi.fn()};
  await expect(handleBillingEvent({db,stripe:{},env:full,event:{id:'evt_0',type:'invoice.paid',livemode:false,data:{object:{}}}})).rejects.toThrow('billing_mismatch');
  expect(db.prepare).not.toHaveBeenCalled();
});
it('rejects a live checkout for non-pilot even with live config, without any Stripe request',async()=>{
  db=newAccountDatabase();
  const now=Math.floor(Date.now()/1000);
  db.prepare('INSERT INTO accounts(sub,email,display_name,created_at,updated_at) VALUES(?,?,?,?,?)').run('outsider','outsider@example.test','Outside',now,now);
  db.prepare('INSERT INTO sessions(token_hash,subject,created_at,expires_at,auth_method) VALUES(?,?,?,?,?)').run(await sha256Hex('out-test'),'outsider',now,now+3600,'password');
  const r=await checkoutRoute({request:request(live,'/api/billing/checkout',{tier:'plus'},'out-test'),env:{...full,DB:new SQLiteD1(db)}});
  expect(r.status).toBe(403);
  expect(db.prepare('SELECT COUNT(*) AS n FROM billing_customers').get().n).toBe(0);
});
it('requires a separately gated service-binding production mailer and explicit beta allowlist',()=>{
  const env={...legal,SIGNUP_ENABLED:'true',SIGNUP_ORIGIN:live,SIGNUP_LIVE_ENABLED:'true',SIGNUP_LIVE_RECIPIENTS:'pilot@example.test',ACCOUNT_MAILER:{fetch:vi.fn()}};
  expect(signupMode(request(live,'/'),env)).toBe('live');
  expect(signupMode(request(live,'/'),{...env,ACCOUNT_MAILER:undefined})).toBeNull();
  expect(signupMode(request(preview,'/'),env)).toBeNull();
  expect(signupMode(request(live,'/'),{...env,LEGAL_PUBLISHED:'false'})).toBeNull();
  expect(recipientAllowed(env,'pilot@example.test')).toBe(true);
  expect(recipientAllowed(env,'other@example.test')).toBe(false);
});
it('one-time verified configured owner email gets original owner role and recovery credential; other invited accounts remain ordinary',async()=>{
  db=newAccountDatabase();
  let token;
  const env={DB:new SQLiteD1(db),BILLING_MODE:'sandbox',BILLING_TEST_ORIGIN:preview,AUTH_RATE_LIMIT_SECRET:'fixture-secret-at-least-32-characters',SIGNUP_ENABLED:'true',SIGNUP_ORIGIN:preview,SIGNUP_TEST_RECIPIENTS:'owner@example.test,guest@example.test',OWNER_VERIFIED_SIGNUP_EMAIL:'owner@example.test',OWNER_VERIFIED_SIGNUP_ENABLED:'true',
    ACCOUNT_MAILER:{fetch:async(req)=>{token=(await req.json()).token;return new Response(null,{status:204});}}};
  const create=async(email)=>{
    expect((await signupRequest({request:request(preview,'/api/auth/signup/request',{email}),env})).status).toBe(202);
    const res=await signupComplete({request:request(preview,'/api/auth/signup/complete',{token,displayName:'Researcher',password:'fixture-passphrase-long'}),env});
    expect(res.status).toBe(201);
    const session=res.headers.get('set-cookie').split(';')[0].split('=')[1]; const data=await res.json();
    return {data,session};
  };
  const guest=await create('guest@example.test');expect(guest.data.recoveryCode).toBeUndefined();
  expect(db.prepare('SELECT COUNT(*) AS n FROM site_owner').get().n).toBe(0);
  const owner=await create('owner@example.test');expect(owner.data.recoveryCode).toBeTruthy();
  expect(db.prepare('SELECT code_hash FROM owner_recovery_codes').get().code_hash).toBe(await sha256Hex(owner.data.recoveryCode));
  const profile=await (await me({request:request(preview,'/api/auth/me',undefined,owner.session),env})).json();expect(profile.isOwner).toBe(true);expect(profile.pilotAccess).toMatchObject({status:'active',source:'owner'});
  expect((await requirePilotAccess(request(preview,'/api/pilot/workspace',undefined,owner.session),env)).grant.source).toBe('owner');
  expect((await (await me({request:request(preview,'/api/auth/me',undefined,guest.session),env})).json()).isOwner).toBe(false);
});

it('public UK mode requires explicit switch, verified account and all readiness gates',()=>{const r=request(live,'/'),e={...full,BILLING_LIVE_UK_PUBLIC:'true',BILLING_LIVE_UK_APP_GUARD_READY:'true',BILLING_LIVE_UK_PROVIDER_GUARD_READY:'false'},verified={subject:'verified',email:'public@example.test',auth_method:'password'};delete e.BILLING_LIVE_PILOT_EMAILS;expect(publicUkSalesOpen(r,e)).toBe(true);expect(salesOpen(r,e,verified)).toBe(true);expect(salesOpen(r,e,null)).toBe(false);expect(salesOpen(r,e,{...verified,auth_method:'google'})).toBe(false);expect(salesOpen(r,{...e,BILLING_LIVE_UK_PUBLIC:'false'},verified)).toBe(false);for(const k of ['BILLING_LIVE_UK_APP_GUARD_READY','BILLING_LIVE_SALES_ENABLED','BILLING_NOTICES_READY','LEGAL_PUBLISHED'])expect(salesOpen(r,{...e,[k]:'false'},verified)).toBe(false);});
