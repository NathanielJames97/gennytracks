// A service-binding-only Worker. Deploy with workers.dev / preview URLs disabled
// and no route; restrict the EMAIL binding to the configured sender/recipient.
const normalise = email => typeof email==='string' ? email.trim().toLowerCase() : '';
const response = (status) => new Response(null,{status});
export default {
  async fetch(request,env) {
    if(request.method!=='POST'||new URL(request.url).origin!=='https://gennytracks-account-mailer.invalid')return response(404);
    if(!['sandbox','live'].includes(env.MAILER_MODE)||!env.EMAIL?.send||!env.MAIL_FROM||!env.MAIL_ORIGIN)return response(503);
    let origin;
    try{origin=new URL(env.MAIL_ORIGIN);}catch{return response(503);}
    if(origin.protocol!=='https:'|| (env.MAILER_MODE==='sandbox'?!origin.hostname.endsWith('.gennytracks.pages.dev'):origin.origin!=='https://gennytracks.co.uk'||env.MAIL_LIVE_ENABLED!=='true'))return response(503);
    const support=normalise(env.MAIL_SUPPORT);
    if(env.MAILER_MODE==='live'&&support!=='support@gennytracks.co.uk')return response(503);
    try{
      if(Number(request.headers.get('Content-Length')||0)>2048)return response(413);
      const raw=await request.text();if(raw.length>2048)return response(413);
      const {email,token,kind}=JSON.parse(raw);const to=normalise(email);
      const allowlist=String((env.MAILER_MODE==='live'?env.MAIL_LIVE_RECIPIENTS:env.MAIL_TEST_RECIPIENTS)||'').split(',').map(normalise).filter(Boolean);
      const open=env.MAILER_MODE==='live'&&env.MAIL_LIVE_PUBLIC==='true'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)&&to.length<=254;
      if(!open&&!allowlist.includes(to)||!['signup','reset'].includes(kind)||typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return response(400);
      const link=new URL('/?view=access',origin);link.hash=kind+'='+encodeURIComponent(token);
      const signup=kind==='signup';
      await env.EMAIL.send({from:{email:env.MAIL_FROM,name:'GennyTracks'},to,...(support?{replyTo:{email:support,name:'GennyTracks Support'}}:{}),
        subject:signup?'Verify your GennyTracks account':'Reset your GennyTracks password',
        text:(signup?'You requested a GennyTracks account.':'You requested a password reset.')+
          ' Open this one-time link within 30 minutes to choose a password: '+link.href+'\n\nIf opening the link does not work, go to '+origin.origin+'/?view=access and choose the verification code option. Copy this one-time code:\n'+token+'\n\nIf you did not request this, ignore the message.'+(support?'\n\nNeed help? '+support:'')});
      return response(204);
    }catch{return response(503);}
  }
};
