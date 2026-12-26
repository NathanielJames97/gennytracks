// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { newAccountDatabase, SQLiteD1 } from '../../scripts/test-support/sqlite-d1.mjs';
import { onRequestPost as signupRequest } from '../api/auth/signup/request.js';
import { onRequestPost as complete } from '../api/auth/signup/complete.js';
import { onRequestPost as resetRequest } from '../api/auth/reset/request.js';
import { onRequestPost as resetComplete } from '../api/auth/reset/complete.js';
import { onRequestPost as login } from '../api/auth/password/login.js';
import { onRequestGet as admin } from '../api/admin/accounts.js';
import { sha256Hex } from './access.js';
const origin='https://billing-test.gennytracks.pages.dev';
const request=(path,body,token='',method='POST')=>new Request(origin+path,{method,headers:{Origin:origin,
  'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.5',...(token?{Cookie:'gt_session='+token}:{})},
  ...(method==='GET'?{}:{body:JSON.stringify(body)})});
let db;
afterEach(()=>{db?.close();db=null;vi.unstubAllGlobals();});
it('only a recipient with the emailed one-time token can create a free account; never an owner',async()=>{
  db=newAccountDatabase();
  const env={DB:new SQLiteD1(db),AUTH_RATE_LIMIT_SECRET:'fixture-secret-at-least-32-characters',SIGNUP_ENABLED:'true',SIGNUP_ORIGIN:origin,
    SIGNUP_FROM:'signup@mail.gennytracks.co.uk',SIGNUP_EMAIL_ACCOUNT_ID:'fixture',SIGNUP_EMAIL_TOKEN:'fixture-secret',SIGNUP_TEST_RECIPIENTS:'member@example.test'};
  let token;
  const send=vi.fn(async(url,opts)=>{
    const data=JSON.parse(opts.body);
    expect(data.to).toBe('member@example.test');
    const link=data.text.match(/https:\/\/[^\s]+/)[0];
    const params=new URLSearchParams(new URL(link).hash.slice(1)); token=params.get('signup')||params.get('reset');
    return new Response(JSON.stringify({success:true}),{headers:{'Content-Type':'application/json'}});
  });
  vi.stubGlobal('fetch',send);
  const other=await signupRequest({request:request('/api/auth/signup/request',{email:'stranger@example.test'}),env});
  expect(other.status).toBe(202);expect(send).not.toHaveBeenCalled();
  const begin=await signupRequest({request:request('/api/auth/signup/request',{email:'Member@example.test'}),env});
  expect(begin.status).toBe(202);expect(send).toHaveBeenCalledTimes(1);expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(db.prepare('SELECT token_hash FROM signup_requests').get().token_hash).toBe(await sha256Hex(token));
  const password='a-long-disposable-passphrase';
  const finish=await complete({request:request('/api/auth/signup/complete',{token,displayName:'Researcher',password}),env});
  expect(finish.status).toBe(201);
  const cookie=finish.headers.get('Set-Cookie').split(';')[0].split('=')[1];
  expect(db.prepare('SELECT COUNT(*) count FROM site_owner').get().count).toBe(0);
  expect((await admin({request:request('/api/admin/accounts',{},cookie,'GET'),env})).status).toBeGreaterThanOrEqual(400);
  expect((await complete({request:request('/api/auth/signup/complete',{token,displayName:'Researcher',password}),env})).status).toBe(400);
  expect((await login({request:request('/api/auth/password/login',{email:'member@example.test',password}),env})).status).toBe(200);
  const requested=await resetRequest({request:request('/api/auth/reset/request',{email:'member@example.test'}),env});
  expect(requested.status).toBe(202);
  const newPassword='a-new-disposable-passphrase';
  expect((await resetComplete({request:request('/api/auth/reset/complete',{token,password:newPassword}),env})).status).toBe(200);
  expect(db.prepare('SELECT COUNT(*) count FROM sessions WHERE revoked_at IS NULL').get().count).toBe(0);
  expect((await resetComplete({request:request('/api/auth/reset/complete',{token,password:newPassword}),env})).status).toBe(400);
  expect((await login({request:request('/api/auth/password/login',{email:'member@example.test',password}),env})).status).toBe(401);
  expect((await login({request:request('/api/auth/password/login',{email:'member@example.test',password:newPassword}),env})).status).toBe(200);
  expect(db.prepare('SELECT COUNT(*) count FROM password_reset_audit').get().count).toBe(1);

});
