// Cron-triggered, private Worker. No public route; native email binding.
// The job table is an audit trail; never log addresses or message content.
const epoch=()=>Math.floor(Date.now()/1000);
const accountLink='https://gennytracks.co.uk/?view=access';
const fmt=(seconds)=>new Intl.DateTimeFormat('en-GB',{dateStyle:'long',timeZone:'Europe/London'}).format(new Date(seconds*1000));
const gbp=pence=>new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(pence/100);
const plan=tier=>tier==='plus'?'GennyTracks Plus':'GennyTracks Research Pro';
export function noticeMessage(kind,p,settings){
  const {accountUrl,support,operator,termsText,serviceAddress,businessPhone}=settings;
  const contact='Account and cancellation: '+accountUrl+'\nSupport: '+support+'\nTrader: '+operator+(businessPhone?'\nBusiness telephone: '+businessPhone:'');
  switch(kind){
    case 'contract': return {subject:'Your GennyTracks subscription agreement',text:`${plan(p.tier)} began on ${fmt(p.startedAt)}. Your first payment was ${gbp(p.amount)} and your current paid period ends on ${fmt(p.paidUntil)}. This is a monthly auto-renewing subscription. Cancel future payments via your account before the next renewal.\n\nAgreement version: ${p.termsVersion}${p.contract?.effective?' · Effective '+p.contract.effective:''}\n${termsText}\n\n${contact}${serviceAddress?'\nService address: '+serviceAddress:''}`};
    case 'cooling_off':return {subject:'Your GennyTracks cooling-off cancellation rights',text:`You can cancel during the 14-day initial cooling-off period ending ${fmt(p.coolingUntil)}. Use your online account's cancellation option or contact support to make an unambiguous request. We aim to refund the full first payment for requests in this period and end paid access. This does not restrict your statutory rights.\n\n${contact}`};
    case 'renewal':return {subject:'GennyTracks renewal reminder: '+fmt(p.due),text:`Your monthly subscription will renew on ${fmt(p.due)} unless you stop auto-renewal before that date. The next payment is ${gbp(p.amount)}. The previous recurring price was ${gbp(p.previousAmount)}${p.previousAmount!==p.amount?' (difference '+gbp(p.amount-p.previousAmount)+')':''}. Further recurring payments are monthly under your chosen plan (${gbp(p.minimumFuture??p.amount)} per month at its current recurring price), subject to agreed changes. There is no additional minimum term. Stop renewal at no charge via your account before ${fmt(p.due)}; you may also contact support to give an unambiguous cancellation instruction.\n\n${contact}`};
    case 'end':return {subject:'GennyTracks end-of-subscription confirmation',text:`Your subscription has been set to end on ${fmt(p.end)}. No further renewal is due under this subscription. If you believe this is incorrect or are awaiting a refund, contact support.\n\n${contact}`};
    case 'cancellation_received':return {subject:'GennyTracks cancellation request received',text:`We recorded your ${p.kind==='end_at_period'?'request to stop auto-renewal':'cancellation request'} on ${fmt(p.requestedAt)}. Check your account for provider confirmation. Your request timestamp is preserved; no additional feedback is required. For statutory cancellation, we will review any refund due and confirm the resolution.\n\n${contact}`};
    default:throw Error('unknown_notice');
  }
}
function settings(env){
  const live=env.NOTICE_MODE==='live'&&env.NOTICE_LIVE_ENABLED==='true';
  const sandbox=env.NOTICE_MODE==='sandbox';
  if(!live&&!sandbox||!env.DB||!env.EMAIL?.send||!env.NOTICE_FROM||!env.NOTICE_SUPPORT||!env.NOTICE_OPERATOR||!env.NOTICE_TERMS_TEXT||!env.NOTICE_TERMS_VERSION)return null;
  if(live&&(env.NOTICE_SUPPORT!=='support@gennytracks.co.uk'||!env.NOTICE_SERVICE_ADDRESS?.trim()))return null;
  const url=new URL(env.NOTICE_ORIGIN||'https://gennytracks.co.uk');
  if(live&&url.origin!=='https://gennytracks.co.uk'||sandbox&&!url.hostname.endsWith('.gennytracks.pages.dev')||url.protocol!=='https:')return null;
  return {live,accountUrl:live?accountLink:url.origin+'/?view=access',support:env.NOTICE_SUPPORT,operator:env.NOTICE_OPERATOR,termsText:env.NOTICE_TERMS_TEXT,serviceAddress:env.NOTICE_SERVICE_ADDRESS?.trim()||''};
}
export async function dispatchNotices(env,at=epoch()){
  const cfg=settings(env);if(!cfg)throw Error('notice_configuration_unavailable');
  const q=await env.DB.prepare(`SELECT n.*,a.email,s.status AS subscription_status,s.cancel_at_period_end,s.paid_until,k.terms_version
    FROM billing_notice_jobs n JOIN accounts a ON a.sub=n.subject JOIN billing_subscriptions s ON s.stripe_subscription_id=n.subscription_id
    LEFT JOIN billing_contracts k ON k.subscription_id=n.subscription_id
    WHERE n.due_at<=?1 AND (n.state IN ('pending','failed') OR (n.state='sending' AND n.lease_until<?1)) AND n.attempts<8 ORDER BY n.due_at LIMIT 25`).bind(at).all();
  let sent=0,failed=0,obsolete=0;
  for(const row of q.results||[]){
    const claim=await env.DB.prepare(`UPDATE billing_notice_jobs SET state='sending',attempts=attempts+1,lease_until=?1
      WHERE id=?2 AND (state IN ('pending','failed') OR (state='sending' AND lease_until<?3))`).bind(at+600,row.id,at).run();
    if(!claim.meta?.changes)continue;
    try{
      const p=JSON.parse(row.payload_json);
      if(row.kind==='renewal'&&(row.subscription_status!=='active'||row.cancel_at_period_end||p.due<=at)){
        await env.DB.prepare("UPDATE billing_notice_jobs SET state='obsolete',lease_until=NULL WHERE id=?1").bind(row.id).run();obsolete++;continue;
      }
      let messageSettings=cfg;
      if(row.kind==='contract'){
        if(cfg.live){
          const snap=p.contract;
          if(!snap||snap.termsVersion!==row.terms_version||snap.termsVersion!==p.termsVersion||!snap.operator||!snap.support||!snap.serviceAddress||!snap.termsText||!snap.effective)throw Error('terms_version_unavailable');
          // Preserve the accepted contract even if a later release revises
          // public documents; the original text is durable, not a link.
          messageSettings={...cfg,...snap};
        }else if(row.terms_version!==env.NOTICE_TERMS_VERSION)throw Error('terms_version_unavailable');
      }
      const to=row.email.toLowerCase();
      const allowed=String(env.NOTICE_ALLOWED_RECIPIENTS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
      if(!cfg.live&&!allowed.includes(to))throw Error('sandbox_recipient_not_allowed');
      const message=noticeMessage(row.kind,p,messageSettings);
      await env.EMAIL.send({from:{email:env.NOTICE_FROM,name:'GennyTracks'},to,replyTo:{email:cfg.support,name:'GennyTracks Support'},subject:message.subject,text:message.text});
      await env.DB.prepare("UPDATE billing_notice_jobs SET state='sent',sent_at=?1,lease_until=NULL,last_error=NULL WHERE id=?2").bind(epoch(),row.id).run();sent++;
    }catch(e){
      // Retain the failure for owner review and use backoff rather than discarding.
      await env.DB.prepare("UPDATE billing_notice_jobs SET state='failed',due_at=?1,lease_until=NULL,last_error=?2 WHERE id=?3").bind(at+Math.min(3600,60*2**row.attempts),['terms_version_unavailable','sandbox_recipient_not_allowed'].includes(e.message)?e.message:'delivery_failed',row.id).run();failed++;
    }
  }
  return {sent,failed,obsolete};
}
export default {
  async fetch(){return new Response(null,{status:404});},
  async scheduled(_controller,env,ctx){ctx.waitUntil(dispatchNotices(env));},
};
