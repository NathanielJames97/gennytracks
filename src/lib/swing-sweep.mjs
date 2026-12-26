import { simulateUniformSwing, SCENARIO_METHOD_VERSION } from './scenario.js';
import { canonicalPartyName } from './parties.mjs';
import { regionName } from './comparison.js';
export const SWEEP_METHOD='uniform-swing-sweep-v1';
const canonical=seat=>canonicalPartyName(seat.partyGroup||seat.party);
const numeric=v=>typeof v==='number'&&Number.isFinite(v);
export function sweepInputs(input) {
  const {scope,party,min,max,step}=input||{};
  if(typeof scope!=='string'||scope.length>100||!['GB','NI'].includes(scope)&&!scope.startsWith('region:')
    ||typeof party!=='string'||!party.trim()||party.length>100||![min,max,step].every(numeric)
    ||min< -20||max>20||min>max||step<.25||step>5
    ||[min,max,step].some(value=>Math.abs(value*100-Math.round(value*100))>1e-8)) throw new RangeError('Invalid sweep range.');
  const low=Math.round(min*100),high=Math.round(max*100),stride=Math.round(step*100);
  if((high-low)%stride!==0||((high-low)/stride+1)>41)throw new RangeError('Choose an evenly divisible range with no more than 41 runs.');
  return {scope,party:canonicalPartyName(party),min,max,step,points:Array.from({length:(high-low)/stride+1},(_,i)=>(low+i*stride)/100)};
}
export function runSwingSweep(seats,input) {
  const config=sweepInputs(input);
  const scope=config.scope;
  const eligible=seats.filter(s=>scope==='GB'?s.country!=='Northern Ireland':scope==='NI'?s.country==='Northern Ireland':regionName(s)===scope.slice(7));
  if(!eligible.length||!eligible.some(s=>(s.candidates||[]).some(c=>canonicalPartyName(c.partyGroup||c.party)===config.party)))throw new RangeError('Party or geography not available in the declared result.');
  if(eligible.some(s=>!Array.isArray(s.candidates)||!Number.isFinite(s.validVotes)||s.validVotes<=0))throw new RangeError('Declared candidate totals are required.');
  const total=eligible.reduce((sum,s)=>sum+s.validVotes,0);
  const old=new Map(eligible.map(s=>[s.id,s]));
  const baselineSeats=eligible.filter(s=>canonical(s)===config.party).length;
  const runs=config.points.map(points=>{
    const projected=simulateUniformSwing(eligible,config.party,points);
    if(projected.some(s=>!s.simulatedCandidates?.length))throw new RangeError('One or more constituency candidate totals could not be modelled.');
    const flips=projected.filter(s=>canonical(s)!==canonical(old.get(s.id))).map(s=>({id:s.id,name:s.name,region:regionName(s),before:canonical(old.get(s.id)),after:canonical(s),margin:s.majority}));
    const targetSeats=projected.filter(s=>canonical(s)===config.party).length;
    const actualShare=projected.reduce((sum,s)=>sum+s.validVotes*s.simulatedCandidates.reduce((n,c)=>n+(c.party===config.party?c.share:0),0),0)/total;
    const eligibleCount=projected.filter(s=>s.scenarioTargetEligible).length;
    return {points,targetSeats,delta:targetSeats-baselineSeats,actualShare,eligibleCount,winnerChanges:flips.length,flips};
  });
  return {method:SWEEP_METHOD,baseMethod:SCENARIO_METHOD_VERSION,config,seatCount:eligible.length,baselineSeats,runs,
    note:'Hypothetical uniform swing across the fixed declared 2024 candidate slate and valid-vote totals. Absent parties remain absent; no forecast or poll estimate.'};
}
const cell=v=>{const s=String(v??'');return '"'+(typeof v!=='number'&&/^\s*[=+@\-]|^[\t\r]/.test(s)?"'"+s:s).replace(/"/g,'""')+'"';};
export function sweepCsv(report,release,sourceUrl,detail=false) {
  if(!release?.releaseId||!release?.contentHash)throw new Error('Verified release required');
  const head=['method','base_method','release_id','release_hash','source','scope','party','fixed_declared_year','requested_pp','actual_vote_share','scoped_seats','eligible_seats','target_seats','target_seat_delta','winner_changes'];
  if(detail)head.push('seat_code','constituency','region','declared_winner','modelled_winner','modelled_majority');
  const rows=[head];
  for(const run of report.runs){
    const fixed=[report.method,report.baseMethod,release.releaseId,release.contentHash,sourceUrl,report.config.scope,report.config.party,2024,run.points,run.actualShare,report.seatCount,run.eligibleCount,run.targetSeats,run.delta,run.winnerChanges];
    if(detail)for(const s of run.flips)rows.push([...fixed,s.id,s.name,s.region,s.before,s.after,s.margin]);
    else rows.push(fixed);
  }
  return rows.map(row=>row.map(cell).join(',')).join('\r\n');
}
