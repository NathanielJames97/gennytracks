// Focused billing-notice integration rehearsal. Node 24+; no external services.
// SQLite uses the actual migrations; only the external Email binding is stubbed.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { dispatchNotices } from '../services/billing-notices/index.mjs';

const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON;');
const migrations = new URL('../migrations/', import.meta.url);
for (const filename of readdirSync(migrations).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()) {
  db.exec(readFileSync(new URL(filename, migrations), 'utf8'));
}
const d1={prepare(sql){let args=[];let st=db.prepare(sql.replace(/\?([0-9]+)/g,':p$1'));let params=()=>Object.fromEntries(args.map((v,i)=>['p'+(i+1),v]));return {bind(...a){args=a;return this},async all(){return{results:st.all(params())}},async run(){return{meta:{changes:Number(st.run(params()).changes)}}}}}}; 
const now=Math.floor(Date.now()/1000), due=now+86400;
for(const [sub,email,sid,status,cancels] of [['a','eligible@example.test','s_a','active',0],['b','wrong@example.test','s_b','active',0],['c','eligible@example.test','s_c','canceled',1],['d','retry@example.test','s_d','active',0]]){
 db.prepare('INSERT INTO accounts(sub,email,display_name,created_at,updated_at) VALUES(?,?,?,?,?)').run(sub,email,sub,now,now);
 db.prepare('INSERT INTO billing_subscriptions(stripe_subscription_id,subject,tier,status,paid_until,cancel_at_period_end,observed_at) VALUES(?,?,?,?,?,?,?)').run(sid,sub,'plus',status,due,cancels,now);
 db.prepare('INSERT INTO billing_contracts(subscription_id,subject,initial_tier,started_at,terms_version,first_amount) VALUES(?,?,?,?,?,?)').run(sid,sub,'plus',now,'v1',900);
}
const add=(id,sub,sid,kind,payload)=>db.prepare('INSERT INTO billing_notice_jobs(id,subject,subscription_id,kind,payload_json,due_at,created_at) VALUES(?,?,?,?,?,?,?)').run(id,sub,sid,kind,JSON.stringify(payload),now,now);
const contract={tier:'plus',amount:900,startedAt:now,paidUntil:due,termsVersion:'v1',coolingUntil:now+14*86400};
add('contract','a','s_a','contract',contract);add('cool','a','s_a','cooling_off',contract);add('renew','a','s_a','renewal',{tier:'plus',amount:900,previousAmount:900,due});
add('end','c','s_c','end',{tier:'plus',end:now});add('cancel','c','s_c','cancellation_received',{kind:'cooling_off',requestedAt:now});
add('stale','c','s_c','renewal',{tier:'plus',amount:900,previousAmount:900,due});
add('wrong','b','s_b','contract',contract);add('retry','d','s_d','contract',contract);
let attempted=0,delivered=[],fail=true;
const env={NOTICE_MODE:'sandbox',NOTICE_ORIGIN:'https://test.gennytracks.pages.dev',DB:d1,EMAIL:{async send(message){attempted++; if(message.to==='wrong@example.test')throw Error('wrong recipient called');if(message.to==='retry@example.test'&&fail){fail=false;throw Error('provider unavailable');}delivered.push(message)}},NOTICE_FROM:'verify@mail.gennytracks.co.uk',NOTICE_SUPPORT:'support@example.test',NOTICE_OPERATOR:'Test Trader',NOTICE_SERVICE_ADDRESS:'Test Service Address',NOTICE_TERMS_TEXT:'Test terms only',NOTICE_TERMS_VERSION:'v1',NOTICE_ALLOWED_RECIPIENTS:'eligible@example.test,retry@example.test'};
const res=await dispatchNotices(env,now);assert.deepEqual(res,{sent:5,failed:2,obsolete:1});assert.equal(attempted,6);assert.equal(delivered.length,5);
assert.equal(db.prepare('SELECT last_error FROM billing_notice_jobs WHERE id=?').get('wrong').last_error,'sandbox_recipient_not_allowed');
assert.equal(db.prepare('SELECT last_error FROM billing_notice_jobs WHERE id=?').get('retry').last_error,'delivery_failed');
assert.equal(db.prepare('SELECT state FROM billing_notice_jobs WHERE id=?').get('stale').state,'obsolete');
assert.ok(delivered.some(x=>x.subject.includes('subscription agreement')&&x.text.includes('£9.00')&&x.text.includes('Test terms only')&&x.text.includes('Service address: Test Service Address')));
assert.ok(delivered.some(x=>x.subject.includes('renewal reminder')&&x.text.includes('£9.00')));
assert.equal(delivered.every(x=>x.to==='eligible@example.test'),true);
assert.equal(delivered.every(x=>x.replyTo.email===env.NOTICE_SUPPORT),true);
assert.equal(delivered.every(x=>x.text.includes('Support: '+env.NOTICE_SUPPORT)),true);
const second=await dispatchNotices(env,now+61);assert.deepEqual(second,{sent:1,failed:1,obsolete:0});
assert.equal(db.prepare('SELECT state FROM billing_notice_jobs WHERE id=?').get('retry').state,'sent');
const third=await dispatchNotices(env,now+61);assert.deepEqual(third,{sent:0,failed:0,obsolete:0});
db.exec("UPDATE billing_contracts SET terms_version='v0' WHERE subscription_id='s_d'");add('version','d','s_d','contract',contract);
const mismatch=await dispatchNotices(env,now+61);assert.equal(mismatch.failed,1);assert.equal(db.prepare("SELECT last_error FROM billing_notice_jobs WHERE id='version'").get().last_error,'terms_version_unavailable');
await assert.rejects(dispatchNotices({...env,NOTICE_MODE:'live',NOTICE_LIVE_ENABLED:'false'},now),/notice_configuration_unavailable/);
await assert.rejects(dispatchNotices({...env,NOTICE_MODE:'live',NOTICE_LIVE_ENABLED:'true',NOTICE_ORIGIN:'https://gennytracks.co.uk'},now),/notice_configuration_unavailable/);
await assert.rejects(dispatchNotices({...env,NOTICE_MODE:'live',NOTICE_LIVE_ENABLED:'true',NOTICE_ORIGIN:'https://gennytracks.co.uk',NOTICE_SUPPORT:'support@gennytracks.co.uk',NOTICE_SERVICE_ADDRESS:''},now),/notice_configuration_unavailable/);
assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
console.log('PASS: actual ten-migration SQLite schema, five notice types, stale renewal, recipient gate, provider failure retry, no duplicate resend, terms mismatch, closed live gate, foreign-key integrity. No email sent; provider stub only.');
