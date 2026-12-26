import {json,isSameOriginWrite,readJson,sha256Hex} from '../../../_lib/access.js';
import {validNewPassword,createPasswordRecord} from '../../../_lib/passwords.js';
import {enforceAuthRateLimit} from '../../../_lib/rate-limit.js';
import {signupEnabled,recipientAllowed} from '../../../_lib/signup.js';
export async function onRequestPost({request,env}) {
  if(!isSameOriginWrite(request))return json({error:'same_origin_required'},403);
  if(!signupEnabled(request,env))return json({error:'reset_unavailable'},503);
  const limit=await enforceAuthRateLimit(request,env,'password-reset-complete',{limit:10,windowSeconds:1800});
  if(limit)return limit;
  const parsed=await readJson(request,4096);if(parsed.error)return parsed.error;
  const {token,password}=parsed.body;
  if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token)||!validNewPassword(password))return json({error:'invalid_reset'},400);
  try{
    const now=Math.floor(Date.now()/1000),hash=await sha256Hex(token);
    const row=await env.DB.prepare(`SELECT r.subject,p.email FROM password_reset_requests r JOIN account_passwords p ON p.subject=r.subject
      WHERE r.token_hash=?1 AND r.expires_at>?2 AND r.consumed_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM site_owner WHERE subject=r.subject)`).bind(hash,now).first();
    if(!row||!recipientAllowed(env,row.email))return json({error:'invalid_reset'},400);
    const record=await createPasswordRecord(password);
    // Claim a unique consumption marker so simultaneous retries cannot overwrite a
    // password after the first successful reset, even in the same clock second.
    const marker=await sha256Hex(crypto.randomUUID());
    // token_hash is replaced with an unguessable marker when consumed; the original token is invalid immediately.
    const result=await env.DB.batch([
      env.DB.prepare(`UPDATE password_reset_requests SET consumed_at=?1,token_hash=?2 WHERE subject=?3 AND token_hash=?4
        AND expires_at>?1 AND consumed_at IS NULL AND NOT EXISTS(SELECT 1 FROM site_owner WHERE subject=?3)`).bind(now,marker,row.subject,hash),
      env.DB.prepare(`UPDATE account_passwords SET salt=?1,password_hash=?2,iterations=?3,updated_at=?4 WHERE subject=?5
        AND EXISTS(SELECT 1 FROM password_reset_requests WHERE subject=?5 AND token_hash=?6 AND consumed_at=?4)`).bind(record.salt,record.passwordHash,record.iterations,now,row.subject,marker),
      env.DB.prepare(`UPDATE sessions SET revoked_at=?1 WHERE subject=?2 AND revoked_at IS NULL
        AND EXISTS(SELECT 1 FROM password_reset_requests WHERE subject=?2 AND token_hash=?3 AND consumed_at=?1)`).bind(now,row.subject,marker),
      env.DB.prepare(`INSERT INTO password_reset_audit(subject,created_at) SELECT ?1,?2 WHERE EXISTS(
        SELECT 1 FROM password_reset_requests WHERE subject=?1 AND token_hash=?3 AND consumed_at=?2)`).bind(row.subject,now,marker)
    ]);
    if(!result[0]?.meta?.changes||!result[1]?.meta?.changes)return json({error:'invalid_reset'},400);
    return json({reset:true});
  }catch{return json({error:'invalid_reset'},400);}
}
