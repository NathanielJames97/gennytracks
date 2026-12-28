import { normalizeEmail } from './passwords.js';
import { publicLegalReady } from './public-legal.js';
export function signupMode(request,env) {
  if(env.SIGNUP_ENABLED !== 'true'||!env.SIGNUP_ORIGIN)return null;
  try {
    const origin=new URL(env.SIGNUP_ORIGIN);
    if(origin.protocol!=='https:'||origin.origin!==new URL(request.url).origin)return null;
    if(origin.hostname.endsWith('.gennytracks.pages.dev')&&
      (env.ACCOUNT_MAILER?.fetch||(env.SIGNUP_FROM&&env.SIGNUP_EMAIL_TOKEN&&env.SIGNUP_EMAIL_ACCOUNT_ID)))return 'sandbox';
    if(origin.origin==='https://gennytracks.co.uk'&&env.SIGNUP_LIVE_ENABLED==='true'&&env.ACCOUNT_MAILER?.fetch&&publicLegalReady(env))return 'live';
  } catch { /* fail closed */ }
  return null;
}
export function signupEnabled(request,env){return signupMode(request,env)!==null;}
export function recipientAllowed(env,email) {
  const live=env.SIGNUP_ORIGIN==='https://gennytracks.co.uk'&&env.SIGNUP_LIVE_ENABLED==='true';
  if(live&&env.SIGNUP_LIVE_PUBLIC==='true')return !!normalizeEmail(email)&&normalizeEmail(email)===email;
  const allowed=String(live?env.SIGNUP_LIVE_RECIPIENTS||'':env.SIGNUP_TEST_RECIPIENTS||'').split(',').map(normalizeEmail).filter(Boolean);
  return allowed.includes(email);
}
async function sendAuthEmail(env,email,token,kind) {
  if(env.ACCOUNT_MAILER?.fetch) {
    const sent=await env.ACCOUNT_MAILER.fetch(new Request('https://gennytracks-account-mailer.invalid/verify',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,token,kind})}));
    if(sent.status!==204)throw new Error('signup_email_unavailable');
    return;
  }
  const link=new URL('/?view=access',env.SIGNUP_ORIGIN);
  link.hash=kind+'='+encodeURIComponent(token);
  const signup=kind==='signup';
  const response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(env.SIGNUP_EMAIL_ACCOUNT_ID)+'/email/sending/send',{
    method:'POST',headers:{Authorization:'Bearer '+env.SIGNUP_EMAIL_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({from:{address:env.SIGNUP_FROM,name:'GennyTracks'},to:email,
      subject:signup?'Verify your GennyTracks account':'Reset your GennyTracks password',
      text:(signup?'You requested a GennyTracks account.':'You requested a password reset.')+' Open this one-time link within 30 minutes to choose a password: '+link.href+'\n\nIf the link does not work, open '+new URL(env.SIGNUP_ORIGIN).origin+'/?view=access and choose the verification code option. Copy this one-time code:\n'+token+'\n\nIf you did not request this, ignore the message.'})
  });
  if(!response.ok) throw new Error('signup_email_unavailable');
  const result=await response.json();
  if(!result.success) throw new Error('signup_email_unavailable');
}

export const sendSignupEmail = (env,email,token) => sendAuthEmail(env,email,token,'signup');
export const sendResetEmail = (env,email,token) => sendAuthEmail(env,email,token,'reset');
