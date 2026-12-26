import { json, requireSession, isOwnerSubject } from './access.js';
import { billingEnabled, featureAccess } from './billing-access.js';
export async function requireResearchFeature(request,env,feature) {
  if (!billingEnabled(request,env)) return {response:json({error:'feature_not_available'},503)};
  const auth=await requireSession(request,env);
  if(auth.response) return auth;
  const {subject,auth_method}=auth.session;
  try {
    if(['passkey','password'].includes(auth_method) && await isOwnerSubject(env.DB,subject)) return auth;
    const grant=await env.DB.prepare("SELECT id FROM entitlements WHERE subject=?1 AND scope='pilot_lab' AND status='active' AND expires_at>?2 LIMIT 1")
      .bind(subject,Math.floor(Date.now()/1000)).first();
    if(grant||await featureAccess(request,env,subject,feature)) return auth;
    return {response:json({error:'upgrade_required',feature},403)};
  } catch {return {response:json({error:'billing_unavailable'},503)};}
}
