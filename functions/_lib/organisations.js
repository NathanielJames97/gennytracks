import { json,requireSession,randomToken,sha256Hex } from './access.js';
import { billingEnabled } from './billing-access.js';
import { organisationsEnabled,memberships,ACTIVE_ORG_SQL } from './organisation-entitlements.js';
import { validSavedState,releasePin } from './private-scenario-state.js';
import { normalizeEmail } from './passwords.js';
export const nowSeconds=()=>Math.floor(Date.now()/1000);
export const validRole=role=>['admin','editor','viewer'].includes(role);
export const canEdit=role=>['admin','editor'].includes(role);
export function orgPreview(request,env){return billingEnabled(request,env)&&organisationsEnabled(env);}
export async function requireOrgSession(request,env){
  return orgPreview(request,env)?requireSession(request,env):{response:json({error:'organisation_unavailable'},503)};
}
export async function requireOrg(request,env,id,permission='read'){
  const auth=await requireOrgSession(request,env);
  if(auth.response)return auth;
  try{
    const groups=await memberships(env.DB,auth.session.subject);
    const org=groups.find(r=>r.id===id&&r.active);
    if(!org||permission==='admin'&&org.role!=='admin'||permission==='edit'&&!canEdit(org.role))return {response:json({error:'organisation_access_required'},403)};
    return {...auth,org};
  }catch{return {response:json({error:'organisation_unavailable'},503)};}
}
export async function createOrg(db,{name,licenceKind,billingEmail,seatLimit,pilotExpiresAt,actor}){
  const email=normalizeEmail(billingEmail),title=String(name||'').trim(),now=nowSeconds();
  if(!email||!title||title.length>100||!['educational','commercial'].includes(licenceKind)||!Number.isInteger(seatLimit)||seatLimit<1||seatLimit>200
    ||(pilotExpiresAt!=null&&(!Number.isInteger(pilotExpiresAt)||pilotExpiresAt<=now||pilotExpiresAt>now+90*86400)))throw new RangeError('invalid_organisation');
  const account=await db.prepare('SELECT sub FROM accounts WHERE lower(email)=?1 LIMIT 1').bind(email).first();
  if(!account)throw new RangeError('account_not_found');
  if(await db.prepare('SELECT id FROM organisations WHERE billing_subject=?1').bind(account.sub).first())throw new RangeError('billing_account_already_assigned');
  const id=randomToken(18);
  await db.batch([
    db.prepare(`INSERT INTO organisations(id,name,licence_kind,billing_subject,seat_limit,pilot_expires_at,created_by,created_at)
      VALUES(?1,?2,?3,?4,?5,?6,?7,?8)`).bind(id,title,licenceKind,account.sub,seatLimit,pilotExpiresAt??null,actor,now),
    db.prepare('INSERT INTO organisation_members(org_id,subject,role,joined_at) VALUES(?1,?2,\'admin\',?3)').bind(id,account.sub,now),
    db.prepare('INSERT INTO organisation_audit(org_id,actor_sub,action,target,created_at) VALUES(?1,?2,\'created\',?3,?4)').bind(id,actor,id,now)
  ]);
  return {id,name:title,licenceKind,seatLimit};
}
export async function inviteMember(db,{orgId,email,role,actor}){
  email=normalizeEmail(email);if(!email||!validRole(role))throw new RangeError('invalid_invite');
  const now=nowSeconds(),token=randomToken(),hash=await sha256Hex(token);
  const current=await db.prepare('SELECT token_hash FROM organisation_invites WHERE org_id=?1 AND email=?2 AND expires_at>?3 AND consumed_at IS NULL AND revoked_at IS NULL').bind(orgId,email,now).first();
  if(current)throw new RangeError('active_invitation_exists');
  await db.batch([db.prepare('UPDATE organisation_invites SET revoked_at=?1 WHERE org_id=?2 AND email=?3 AND expires_at<=?1 AND consumed_at IS NULL AND revoked_at IS NULL').bind(now,orgId,email),db.prepare(`INSERT INTO organisation_invites(token_hash,org_id,email,role,created_by,created_at,expires_at)
    VALUES(?1,?2,?3,?4,?5,?6,?7)`).bind(hash,orgId,email,role,actor,now,now+7*86400),
    db.prepare('INSERT INTO organisation_audit(org_id,actor_sub,action,target,created_at) VALUES(?1,?2,\'invited\',?3,?4)').bind(orgId,actor,hash,now)]);
  return {token,expiresAt:now+7*86400};
}
export async function acceptMember(db,session,token){
  if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token)||!normalizeEmail(session.email))throw new RangeError('invalid_invite');
  const hash=await sha256Hex(token),now=nowSeconds();
  const invite=await db.prepare(`SELECT i.org_id,i.role FROM organisation_invites i JOIN organisations o ON o.id=i.org_id
    WHERE i.token_hash=?2 AND i.email=?3 AND i.expires_at>?1 AND i.consumed_at IS NULL AND i.revoked_at IS NULL AND ${ACTIVE_ORG_SQL}`)
    .bind(now,hash,normalizeEmail(session.email)).first();
  if(!invite)throw new RangeError('invalid_invite');
  const rows=await db.batch([
    db.prepare(`INSERT INTO organisation_members(org_id,subject,role,joined_at,accepted_invite_hash)
      SELECT i.org_id,?4,i.role,?1,?2 FROM organisation_invites i JOIN organisations o ON o.id=i.org_id
      WHERE i.token_hash=?2 AND i.email=?3 AND i.expires_at>?1 AND i.consumed_at IS NULL AND i.revoked_at IS NULL
        AND ${ACTIVE_ORG_SQL} AND (SELECT COUNT(*) FROM organisation_members m WHERE m.org_id=o.id)<o.seat_limit
      ON CONFLICT(org_id,subject) DO NOTHING`).bind(now,hash,normalizeEmail(session.email),session.subject),
    db.prepare(`UPDATE organisation_invites SET consumed_at=?1,consumed_by=?2
      WHERE token_hash=?3 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>?1
        AND EXISTS(SELECT 1 FROM organisation_members WHERE org_id=?4 AND subject=?2 AND accepted_invite_hash=?3)`).bind(now,session.subject,hash,invite.org_id),
    db.prepare(`INSERT INTO organisation_audit(org_id,actor_sub,action,target,created_at)
      SELECT ?1,?2,'accepted',?3,?4 WHERE EXISTS(SELECT 1 FROM organisation_invites WHERE token_hash=?3 AND consumed_by=?2 AND consumed_at=?4)`)
      .bind(invite.org_id,session.subject,hash,now)
  ]);
  if(!rows[0]?.meta?.changes||!rows[1]?.meta?.changes)throw new RangeError('seat_limit_or_invite_invalid');
  return {orgId:invite.org_id};
}
const cleanProject=(name,state)=>{
  const title=typeof name==='string'?name.trim():'';
  if(!title||title.length>80||!validSavedState(state))throw new RangeError('invalid_project');
  const stateJson=JSON.stringify(state);
  if(new TextEncoder().encode(stateJson).byteLength>16000)throw new RangeError('invalid_project');
  return {name:title,stateJson,release:releasePin(state)};
};
export async function createProject(db,orgId,actor,name,state){
  const value=cleanProject(name,state),id=randomToken(18),rev=randomToken(18),now=nowSeconds();
  // Bound the number of active shared projects per organisation.
  const result=await db.batch([
    db.prepare(`INSERT INTO organisation_projects(id,org_id,name,head_revision,version,created_by,created_at,updated_at)
      SELECT ?1,?2,?3,?4,1,?5,?6,?6 WHERE (SELECT COUNT(*) FROM organisation_projects WHERE org_id=?2 AND archived_at IS NULL)<200`)
      .bind(id,orgId,value.name,rev,actor,now),
    db.prepare(`INSERT INTO organisation_revisions(id,project_id,version,name,state_json,release_pin,created_by,created_at)
      SELECT ?1,?2,1,?3,?4,?5,?6,?7 WHERE EXISTS(SELECT 1 FROM organisation_projects WHERE id=?2 AND head_revision=?1)`)
      .bind(rev,id,value.name,value.stateJson,value.release,actor,now),
    db.prepare(`INSERT INTO organisation_audit(org_id,actor_sub,action,target,created_at)
      SELECT ?1,?2,'project_created',?3,?4 WHERE EXISTS(SELECT 1 FROM organisation_projects WHERE id=?3)`).bind(orgId,actor,id,now),
  ]);
  if(!result[0]?.meta?.changes)throw new RangeError('project_limit');
  return {id,orgId,name:value.name,state,releasePin:value.release,version:1,revisionId:rev,updatedAt:now};
}
export async function updateProject(db,orgId,id,actor,expectedVersion,name,state,restoredFrom=null){
  const value=cleanProject(name,state),rev=randomToken(18),now=nowSeconds();
  if(!Number.isInteger(expectedVersion)||expectedVersion<1)throw new RangeError('invalid_revision');
  const version=expectedVersion+1;
  const changes=await db.batch([
    db.prepare(`UPDATE organisation_projects SET name=?1,head_revision=?2,version=?3,updated_at=?4
      WHERE id=?5 AND org_id=?6 AND version=?7 AND archived_at IS NULL`).bind(value.name,rev,version,now,id,orgId,expectedVersion),
    db.prepare(`INSERT INTO organisation_revisions(id,project_id,version,name,state_json,release_pin,created_by,created_at,restored_from)
      SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9 WHERE EXISTS(SELECT 1 FROM organisation_projects WHERE id=?2 AND head_revision=?1 AND org_id=?10)`)
      .bind(rev,id,version,value.name,value.stateJson,value.release,actor,now,restoredFrom,orgId),
    db.prepare(`INSERT INTO organisation_audit(org_id,actor_sub,action,target,created_at)
      SELECT ?1,?2,?3,?4,?5 WHERE EXISTS(SELECT 1 FROM organisation_projects WHERE org_id=?1 AND id=?4 AND head_revision=?6)`)
      .bind(orgId,actor,restoredFrom?'revision_restored':'project_updated',id,now,rev)
  ]);
  if(!changes[0]?.meta?.changes)throw new RangeError('version_conflict');
  return {id,orgId,name:value.name,state,releasePin:value.release,version,revisionId:rev,updatedAt:now};
}
export async function listProjects(db,orgId){
  const rows=await db.prepare(`SELECT p.id,p.org_id AS orgId,p.name,p.version,p.head_revision AS revisionId,
    p.updated_at AS updatedAt,r.state_json,r.release_pin AS releasePin FROM organisation_projects p
    JOIN organisation_revisions r ON r.id=p.head_revision AND r.project_id=p.id
    WHERE p.org_id=?1 AND p.archived_at IS NULL ORDER BY p.updated_at DESC,p.id LIMIT 200`).bind(orgId).all();
  return (rows.results||[]).map(({state_json,...row})=>({...row,state:JSON.parse(state_json)}));
}
export async function revisions(db,orgId,id){
  const rows=await db.prepare(`SELECT r.id,r.version,r.name,r.release_pin AS releasePin,r.created_at AS createdAt,
    a.display_name AS author,r.restored_from AS restoredFrom FROM organisation_revisions r
    JOIN organisation_projects p ON p.id=r.project_id JOIN accounts a ON a.sub=r.created_by
    WHERE p.org_id=?1 AND p.id=?2 AND p.archived_at IS NULL ORDER BY r.version DESC LIMIT 200`).bind(orgId,id).all();
  return rows.results||[];
}
export async function restoreProject(db,orgId,id,actor,expectedVersion,revisionId){
  const row=await db.prepare(`SELECT r.name,r.state_json FROM organisation_revisions r JOIN organisation_projects p ON p.id=r.project_id
    WHERE p.org_id=?1 AND p.id=?2 AND r.id=?3 AND p.archived_at IS NULL`).bind(orgId,id,revisionId).first();
  if(!row)throw new RangeError('revision_not_found');
  return updateProject(db,orgId,id,actor,expectedVersion,row.name,JSON.parse(row.state_json),revisionId);
}
export async function listMembers(db,id){
  const rows=await db.prepare(`SELECT m.subject,m.role,a.email,a.display_name AS name,m.joined_at AS joinedAt,
    CASE WHEN o.billing_subject=m.subject THEN 1 ELSE 0 END AS sponsor FROM organisation_members m
    JOIN accounts a ON a.sub=m.subject JOIN organisations o ON o.id=m.org_id WHERE m.org_id=?1 ORDER BY lower(a.email)`).bind(id).all();
  return rows.results||[];
}
export async function changeMember(db,{orgId,subject,role,actor}){
  if(!subject||role!==null&&!validRole(role))throw new RangeError('invalid_member');
  // The contract owner remains an administrator; do not allow deleting the last administrator.
  const changes=await db.batch([
    role===null? db.prepare(`DELETE FROM organisation_members WHERE org_id=?1 AND subject=?2
      AND subject<>(SELECT billing_subject FROM organisations WHERE id=?1)`).bind(orgId,subject):
      db.prepare(`UPDATE organisation_members SET role=?3 WHERE org_id=?1 AND subject=?2
      AND subject<>(SELECT billing_subject FROM organisations WHERE id=?1)`).bind(orgId,subject,role),
    db.prepare(`INSERT INTO organisation_audit(org_id,actor_sub,action,target,created_at)
      SELECT ?1,?2,?3,?4,?5 WHERE changes()>0`).bind(orgId,actor,role===null?'member_removed':'role_changed',subject,nowSeconds())
  ]);
  if(!changes[0]?.meta?.changes)throw new RangeError('member_not_changed');
}
export function orgError(e){
  if(e instanceof RangeError)return json({error:e.message},['version_conflict','seat_limit_or_invite_invalid','member_not_changed','project_limit','seat_limit_below_members','active_invitation_exists','billing_account_already_assigned'].includes(e.message)?409:e.message.endsWith('not_found')?404:400);
  return json({error:'organisation_service_unavailable'},503);
}
export async function editOrganisation(db,{id,seatLimit,status,pilotExpiresAt,actor}){
  const now=nowSeconds();
  if(typeof id!=='string'||!id||!Number.isInteger(seatLimit)||seatLimit<1||seatLimit>200||!['active','paused'].includes(status)
    ||(pilotExpiresAt!==null&&(!Number.isInteger(pilotExpiresAt)||pilotExpiresAt<=now||pilotExpiresAt>now+90*86400)))throw new RangeError('invalid_organisation');
  const result=await db.batch([
    db.prepare(`UPDATE organisations SET seat_limit=?1,status=?2,pilot_expires_at=?3
      WHERE id=?4 AND (SELECT COUNT(*) FROM organisation_members WHERE org_id=?4)<=?1`).bind(seatLimit,status,pilotExpiresAt,id),
    db.prepare(`INSERT INTO organisation_audit(org_id,actor_sub,action,target,created_at)
      SELECT ?1,?2,'licence_updated',?3,?4 WHERE changes()>0`).bind(id,actor,JSON.stringify({seatLimit,status,pilotExpiresAt}),now),
  ]);
  if(!result[0]?.meta?.changes)throw new RangeError('seat_limit_below_members');
  return {ok:true,id,seatLimit,status,pilotExpiresAt};
}
