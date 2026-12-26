export async function readJsonResponse(response) {
  const type = response.headers.get('content-type') || '';
  if (!type.includes('application/json')) throw new Error('backend_unavailable');
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.error || 'request_failed'), { status: response.status, body });
  return body;
}

const COLLECTION_URL = '/api/private/scenarios';
const request = (url, options) => fetch(url, { credentials: 'same-origin', cache: 'no-store', ...options }).then(readJsonResponse);

export async function listResearch() {
  const response = await request(COLLECTION_URL);
  if (!Array.isArray(response.scenarios)) throw new Error('backend_unavailable');
  return response.scenarios;
}

export function saveResearch(name, state, id) {
  return request(id ? COLLECTION_URL + '/' + encodeURIComponent(id) : COLLECTION_URL, {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name.trim(), state }),
  });
}

export function deleteResearch(id) {
  return request(COLLECTION_URL + '/' + encodeURIComponent(id), { method: 'DELETE' });
}

export function libraryMessage(error) {
  if (error.status === 401) return 'Sign in to use your private workspace.';
  if (error.status === 403) return 'This account needs a subscription, organisation licence or pilot access grant to use private saves.';
  if (error.status === 404) return 'The original is no longer available. Save a new copy instead.';
  if (error.status === 409) return 'This account has reached its limit of 50 items. Remove an item before adding another.';
  if (error.status === 413) return 'This item is too large. Shorten the notes or reduce the number of model inputs.';
  if (error.status === 400) return 'The server could not verify these inputs. Check your selection and data version.';
  return 'Private saves are unavailable on this server. You can still explore results and export data.';
}

const jsonOptions=(method,body)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
export async function listTeams(){return (await request('/api/organisations')).organisations;}
export const teamPath=(id)=>'/api/organisations/'+encodeURIComponent(id);
export const teamRequest=(id,path='',method='GET',body)=>request(teamPath(id)+path,method==='GET'?{}:jsonOptions(method,body));
export function saveTeamResearch(orgId,name,state,editing){
  return teamRequest(orgId,'/projects'+(editing?'/'+encodeURIComponent(editing.id):''),editing?'PUT':'POST',
    {name:name.trim(),state,...(editing?{version:editing.version}:{})});
}
export const createTeamInvite=(org,email,role)=>teamRequest(org,'/members','POST',{email,role});
export const acceptTeamInvite=(token)=>request('/api/organisations/accept',jsonOptions('POST',{token}));
export const adminTeams=()=>request('/api/admin/organisations');
export const updateTeam=(settings)=>request('/api/admin/organisations',jsonOptions('PATCH',settings));
export const createTeam=(settings)=>request('/api/admin/organisations',jsonOptions('POST',settings));
export function teamMessage(error){
  if(error.message==='seat_limit_below_members')return 'The seat limit cannot be lower than the number of existing members.';
  if(error.message==='version_conflict')return 'A collaborator saved a newer revision. Reopen the project from Teams before editing; your changes were not overwritten.';
  if(error.message==='seat_limit_or_invite_invalid')return 'No seat is available, or this invitation has already been used.';
  if(error.message==='invalid_invite')return 'This invitation is invalid or does not match your signed-in email.';
  if(error.message==='active_invitation_exists')return 'A live invitation already exists for that email.';
  if(error.status===403)return 'You do not have permission for this action.';
  if(error.status===401)return 'Sign in first.';
  return 'The organisation request failed. No success was confirmed.';
}
