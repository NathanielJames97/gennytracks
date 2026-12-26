import { json, isSameOriginWrite, readJson, randomToken, sha256Hex } from '../../../_lib/access.js';
import { normalizeEmail } from '../../../_lib/passwords.js';
import { enforceAuthRateLimit } from '../../../_lib/rate-limit.js';
import { signupEnabled,recipientAllowed,sendSignupEmail } from '../../../_lib/signup.js';
export async function onRequestPost({request,env}) {
  if(!isSameOriginWrite(request)) return json({error:'same_origin_required'},403);
  if(!signupEnabled(request,env)) return json({error:'signup_unavailable'},503);
  const limited=await enforceAuthRateLimit(request,env,'self-signup-ip',{limit:5,windowSeconds:900});
  if(limited) return limited;
  const parsed=await readJson(request,1024);
  if(parsed.error) return parsed.error;
  const email=normalizeEmail(parsed.body.email);
  if(!email) return json({error:'invalid_email'},400);
  const accepted=()=>json({accepted:true},202);
  // Do not identify registered addresses or non-allowlisted preview recipients.
  if(!recipientAllowed(env,email)) return accepted();
  const byEmail=await enforceAuthRateLimit(request,env,'self-signup-email',{limit:3,windowSeconds:3600,discriminator:email,shared:true});
  if(byEmail) return byEmail;
  const budget=await enforceAuthRateLimit(request,env,'self-signup-global',{limit:100,windowSeconds:3600,shared:true});if(budget)return budget;
  try {
    if(await env.DB.prepare('SELECT sub FROM accounts WHERE lower(email)=?1 LIMIT 1').bind(email).first()) return accepted();
    const now=Math.floor(Date.now()/1000), token=randomToken(32), tokenHash=await sha256Hex(token);
    await env.DB.prepare('DELETE FROM signup_requests WHERE expires_at<=?1').bind(now).run();
    const row=await env.DB.prepare(`INSERT INTO signup_requests(email,token_hash,created_at,expires_at)
      VALUES(?1,?2,?3,?4)
      ON CONFLICT(email) DO UPDATE SET token_hash=excluded.token_hash,created_at=excluded.created_at,
        expires_at=excluded.expires_at,consumed_at=NULL,consumed_by=NULL
      WHERE signup_requests.created_at <= ?5 RETURNING token_hash`).bind(email,tokenHash,now,now+1800,now-300).first();
    if(!row) return accepted();
    try { await sendSignupEmail(env,email,token); }
    catch {
      await env.DB.prepare('DELETE FROM signup_requests WHERE token_hash=?1 AND consumed_at IS NULL').bind(tokenHash).run();
      return json({error:'signup_email_unavailable'},503);
    }
    return accepted();
  } catch { return json({error:'signup_unavailable'},503); }
}
