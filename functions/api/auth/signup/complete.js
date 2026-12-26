import { json, readJson, isSameOriginWrite, randomToken, sha256Hex, SESSION_SECONDS,cookieHeader } from '../../../_lib/access.js';
import { createPasswordRecord, validNewPassword,normalizeEmail } from '../../../_lib/passwords.js';
import { cleanDisplayName,createRecoveryCode } from '../../../_lib/passkeys.js';
import { enforceAuthRateLimit } from '../../../_lib/rate-limit.js';
import { signupEnabled,recipientAllowed } from '../../../_lib/signup.js';
export async function onRequestPost({request,env}) {
  if(!isSameOriginWrite(request)) return json({error:'same_origin_required'},403);
  if(!signupEnabled(request,env)) return json({error:'signup_unavailable'},503);
  const limited=await enforceAuthRateLimit(request,env,'self-signup-complete',{limit:10,windowSeconds:1800});
  if(limited) return limited;
  const parsed=await readJson(request,4096);
  if(parsed.error) return parsed.error;
  const {token,password}=parsed.body, name=cleanDisplayName(parsed.body.displayName);
  if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token)||!name||!validNewPassword(password)) return json({error:'invalid_signup_fields'},400);
  let stage='token_lookup';
  try {
    const now=Math.floor(Date.now()/1000), tokenHash=await sha256Hex(token);
    const pending=await env.DB.prepare('SELECT email FROM signup_requests WHERE token_hash=?1 AND expires_at>?2 AND consumed_at IS NULL').bind(tokenHash,now).first();
    if(!pending||!recipientAllowed(env,pending.email)) return json({error:'invalid_signup'},400);
    stage='password_derivation';
    const record=await createPasswordRecord(password), subject=randomToken(24), sessionToken=randomToken(), sessionHash=await sha256Hex(sessionToken);
    const ownerEmail=normalizeEmail(env.OWNER_VERIFIED_SIGNUP_EMAIL);
    const ownerCandidate=env.OWNER_VERIFIED_SIGNUP_ENABLED==='true'&&ownerEmail&&ownerEmail===pending.email;
    const recoveryCode=ownerCandidate?createRecoveryCode():null;
    const recoveryHash=recoveryCode?await sha256Hex(recoveryCode):null;
    const operations=[
      env.DB.prepare(`INSERT INTO accounts(sub,email,display_name,picture_url,created_at,updated_at,account_kind)
        SELECT ?1,?2,?3,NULL,?4,?4,'legacy'
        WHERE EXISTS(SELECT 1 FROM signup_requests WHERE token_hash=?5 AND email=?2 AND expires_at>?4 AND consumed_at IS NULL)
          AND NOT EXISTS(SELECT 1 FROM accounts WHERE lower(email)=?2)`).bind(subject,pending.email,name,now,tokenHash),
      env.DB.prepare(`INSERT INTO account_passwords(subject,email,salt,password_hash,iterations,created_at,updated_at)
        SELECT ?1,?2,?3,?4,?5,?6,?6 WHERE EXISTS(SELECT 1 FROM accounts WHERE sub=?1)`).bind(subject,pending.email,record.salt,record.passwordHash,record.iterations,now),
      env.DB.prepare(`UPDATE signup_requests SET consumed_at=?1,consumed_by=?2 WHERE token_hash=?3 AND expires_at>?1
        AND consumed_at IS NULL AND EXISTS(SELECT 1 FROM account_passwords WHERE subject=?2)`).bind(now,subject,tokenHash),
      env.DB.prepare(`INSERT INTO sessions(token_hash,subject,created_at,expires_at,revoked_at,auth_method)
        SELECT ?1,?2,?3,?4,NULL,'password' WHERE EXISTS(SELECT 1 FROM signup_requests WHERE token_hash=?5 AND consumed_by=?2)`).bind(sessionHash,subject,now,now+SESSION_SECONDS,tokenHash),
      env.DB.prepare(`INSERT INTO auth_audit_log(actor_sub,action,detail_json,created_at)
        SELECT ?1,'account_created','{"method":"verified_email_signup"}',?2 WHERE EXISTS(SELECT 1 FROM sessions WHERE token_hash=?3 AND subject=?1)`).bind(subject,now,sessionHash)
    ];
    if(ownerCandidate){
      operations.push(env.DB.prepare(`INSERT INTO site_owner(singleton_id,subject,established_at)
        SELECT 1,?1,?2 WHERE EXISTS(SELECT 1 FROM signup_requests WHERE token_hash=?3 AND consumed_by=?1)
        AND NOT EXISTS(SELECT 1 FROM site_owner WHERE singleton_id=1)
        AND NOT EXISTS(SELECT 1 FROM owner_invite_setup s JOIN account_invites i ON i.token_hash=s.token_hash WHERE i.consumed_at IS NULL AND i.expires_at>?2)`).bind(subject,now,tokenHash),
        env.DB.prepare(`INSERT INTO owner_recovery_codes(singleton_id,subject,code_hash,created_at)
          SELECT 1,?1,?2,?3 WHERE EXISTS(SELECT 1 FROM site_owner WHERE singleton_id=1 AND subject=?1)`).bind(subject,recoveryHash,now),
        env.DB.prepare(`INSERT INTO auth_audit_log(actor_sub,action,detail_json,created_at)
        SELECT ?1,'owner_claimed','{"method":"verified_owner_email"}',?2 WHERE EXISTS(SELECT 1 FROM site_owner WHERE singleton_id=1 AND subject=?1)`).bind(subject,now));
    }
    stage='database_write';
    const results=await env.DB.batch(operations);
    if(results.slice(0,4).some(r=>!r?.meta?.changes)) return json({error:'invalid_signup'},400);
    const ownerCreated=ownerCandidate&&results[5]?.meta?.changes===1&&results[6]?.meta?.changes===1;
    return json({authenticated:true,...(ownerCreated?{recoveryCode}:{}),account:{name,email:pending.email,subject}},201,{'Set-Cookie':cookieHeader('gt_session',sessionToken,SESSION_SECONDS,request)});
  } catch(e) {console.error('verified_signup_failed',stage,e?.name||'Error');return json({error:'signup_service_unavailable',stage},503); }
}
