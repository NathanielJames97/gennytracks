import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newAccountDatabase, SQLiteD1 } from './test-support/sqlite-d1.mjs';
import { sha256Hex } from '../functions/_lib/access.js';
import { onRequestPost } from '../functions/api/research/cohorts.js';
import { onRequestPost as sweep } from '../functions/api/research/swing-sweep.js';
const db=newAccountDatabase(),now=Math.floor(Date.now()/1000),origin='https://billing-test.gennytracks.pages.dev';
const env={DB:new SQLiteD1(db),BILLING_MODE:'sandbox',BILLING_TEST_ORIGIN:origin,ASSETS:{
  async fetch(request){const path=new URL(request.url).pathname;
    try{return new Response(readFileSync(new URL('../dist'+path,import.meta.url)),{status:200});}
    catch{return new Response('Not found',{status:404});}
  }
}};
db.prepare('INSERT INTO accounts(sub,email,display_name,created_at,updated_at) VALUES(?,?,?,?,?)').run('researcher','member@example.test','Member',now,now);
db.prepare('INSERT INTO sessions(token_hash,subject,created_at,expires_at,auth_method) VALUES(?,?,?,?,?)').run(await sha256Hex('cohort-fixture'),'researcher',now,now+3600,'password');
db.prepare('INSERT INTO billing_subscriptions VALUES(?,?,?,?,?,?,?)').run('sub_fixture','researcher','pro','active',now+3600,0,now);
const release=JSON.parse(readFileSync(new URL('../dist/data/research-release.json',import.meta.url)));
const payload={releaseId:release.releaseId,hash:release.contentHash,electionId:'2024',baselineId:'2019-notional-2024',
  a:{name:'Changed seats',outcome:'changed'},b:{name:'Holds',outcome:'held'}};
const request=(body,token='cohort-fixture')=>new Request(origin+'/api/research/cohorts',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(token?{Cookie:'gt_session='+token}:{})},body:JSON.stringify(body)});
const reportResponse=await onRequestPost({request:request(payload),env});
assert.equal(reportResponse.status,200,JSON.stringify(await reportResponse.clone().json()));
const report=(await reportResponse.json()).report;
assert.equal(report.a.summary.count,304);assert.equal(report.b.summary.count,346);assert.equal(report.overlap,0);
const csv=await onRequestPost({request:request({...payload,format:'csv'}),env});
assert.equal(csv.status,200);assert.equal((await csv.text()).split('\r\n').length,651);
assert.equal((await onRequestPost({request:request(payload,''),env})).status,401);
db.prepare("UPDATE billing_subscriptions SET tier='plus'").run();
assert.equal((await onRequestPost({request:request(payload),env})).status,403);
const sweepRequest=(config,format='summary')=>new Request(origin+'/api/research/swing-sweep',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:'gt_session=cohort-fixture'},body:JSON.stringify({releaseId:release.releaseId,hash:release.contentHash,config,format})});
const config={scope:'GB',party:'Labour',min:-5,max:5,step:1};
const swept=await sweep({request:sweepRequest(config),env});
assert.equal(swept.status,200,JSON.stringify(await swept.clone().json()));
const scenarios=(await swept.json()).report;
assert.equal(scenarios.seatCount,632);assert.equal(scenarios.runs.length,11);
assert.equal(scenarios.runs.find(r=>r.points===0).targetSeats,411);
assert.equal(scenarios.runs.find(r=>r.points===0).winnerChanges,0);
assert.equal(scenarios.runs.find(r=>r.points===4).winnerChanges,46);
const ni=await sweep({request:sweepRequest({scope:'NI',party:'Alliance',min:-1,max:1,step:1}),env});
assert.equal((await ni.json()).report.seatCount,18);
const output=await sweep({request:sweepRequest(config,'csv'),env});assert.equal((await output.text()).split('\r\n').length,12);
assert.equal((await sweep({request:sweepRequest({...config,min:-20,max:20,step:.25}),env})).status,400);
db.prepare("UPDATE billing_subscriptions SET tier='pro',paid_until=?").run(now-1);
assert.equal((await onRequestPost({request:request(payload),env})).status,403);
assert.equal((await sweep({request:sweepRequest(config),env})).status,403);
db.close();
console.log('Actual built research release verified through the D1-protected cohort API: 304 changed, 346 held, 650 CSV rows. Anonymous, Plus and expired Pro denied for cohorts; Plus swing sweep verified on 632 GB and 18 NI seats.');
