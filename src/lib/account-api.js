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
  if (error.status === 403) return 'This account needs a pilot access grant to use private saves.';
  if (error.status === 404) return 'The original is no longer available. Save a new copy instead.';
  if (error.status === 409) return 'This account has reached its limit of 50 items. Remove an item before adding another.';
  if (error.status === 413) return 'This item is too large. Shorten the notes or reduce the number of model inputs.';
  if (error.status === 400) return 'The server could not verify these inputs. Check your selection and data version.';
  return 'Private saves are unavailable on this server. You can still explore results and export data.';
}
