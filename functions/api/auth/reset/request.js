import {json,isSameOriginWrite,readJson,randomToken,sha256Hex} from '../../../_lib/access.js';
import {normalizeEmail} from '../../../_lib/passwords.js';
import {enforceAuthRateLimit} from '../../../_lib/rate-limit.js';
import {signupEnabled,recipientAllowed,sendResetEmail} from '../../../_lib/signup.js';
export async function onRequestPost({request,env}) {
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  if(!signupEnabled(request,env))return json({error:'reset_unavailable'},503);
  const limit=await enforceAuthRateLimit(request,env,'password-reset-ip',{limit:5,windowSeconds:900});
  if(limit)return limit;
  const parsed=await readJson(request,1024);if(parsed.error)return parsed.error;
  const email=normalizeEmail(parsed.body.email);if(!email)return json({error:'invalid_email'},400);
  const accepted=()=>json({accepted:true},202);
  if(!recipientAllowed(env,email))return accepted();
  const byEmail=await enforceAuthRateLimit(request,env,'password-reset-email',{limit:3,windowSeconds:3600,discriminator:email,shared:true});if(byEmail)return byEmail;
  const budget=await enforceAuthRateLimit(request,env,'password-reset-global',{limit:100,windowSeconds:3600,shared:true});if(budget)return budget;
  try{
    // The owner uses the existing owner-specific recovery path. A public
    // email reset cannot recover or promote the owner.
    const row=await env.DB.prepare(`SELECT p.subject FROM account_passwords p JOIN accounts a ON a.sub=p.subject
      WHERE p.email=?1 AND lower(a.email)=?1 AND NOT EXISTS(SELECT 1 FROM site_owner WHERE subject=p.subject)`).bind(email).first();
    if(!row)return accepted();
    const now=Math.floor(Date.now()/1000),token=randomToken(),hash=await sha256Hex(token);
    await env.DB.prepare('DELETE FROM password_reset_requests WHERE expires_at<=?1').bind(now).run();
    const pending=await env.DB.prepare(`INSERT INTO password_reset_requests(subject,token_hash,created_at,expires_at)
      VALUES(?1,?2,?3,?4) ON CONFLICT(subject) DO UPDATE SET token_hash=excluded.token_hash,
      created_at=excluded.created_at,expires_at=excluded.expires_at,consumed_at=NULL
      WHERE password_reset_requests.created_at<=?5 RETURNING token_hash`).bind(row.subject,hash,now,now+1800,now-300).first();
    if(!pending)return accepted();
    try{await sendResetEmail(env,email,token);}catch{
      await env.DB.prepare('DELETE FROM password_reset_requests WHERE token_hash=?1 AND consumed_at IS NULL').bind(hash).run();
      return json({error:'reset_email_unavailable'},503);
    }
    return accepted();
  }catch{return json({error:'reset_unavailable'},503);}
}
