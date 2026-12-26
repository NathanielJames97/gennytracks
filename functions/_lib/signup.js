import { normalizeEmail } from './passwords.js';
export function signupEnabled(request,env) {
  if (env.SIGNUP_ENABLED !== 'true' || !env.SIGNUP_ORIGIN ||
    (!env.ACCOUNT_MAILER?.fetch && (!env.SIGNUP_FROM || !env.SIGNUP_EMAIL_TOKEN || !env.SIGNUP_EMAIL_ACCOUNT_ID))) return false;
  try {
    const origin=new URL(env.SIGNUP_ORIGIN);
    // This release supports only a separate preview; never send verification
    // requests to arbitrary origins or to a production hostname.
    return origin.protocol==='https:' && origin.hostname.endsWith('.gennytracks.pages.dev')
      && origin.origin===new URL(request.url).origin;
  } catch { return false; }
}
export function recipientAllowed(env,email) {
  const allowed=String(env.SIGNUP_TEST_RECIPIENTS || '').split(',').map(normalizeEmail).filter(Boolean);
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
      text:(signup?'You requested a GennyTracks account.':'You requested a password reset.')+' Open this one-time link within 30 minutes to choose a password: '+link.href+'\n\nIf you did not request this, ignore the message.'})
  });
  if(!response.ok) throw new Error('signup_email_unavailable');
  const result=await response.json();
  if(!result.success) throw new Error('signup_email_unavailable');
}

export const sendSignupEmail = (env,email,token) => sendAuthEmail(env,email,token,'signup');
export const sendResetEmail = (env,email,token) => sendAuthEmail(env,email,token,'reset');
