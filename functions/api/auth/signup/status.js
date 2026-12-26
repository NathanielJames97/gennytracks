import { json } from '../../../_lib/access.js';
import { signupEnabled } from '../../../_lib/signup.js';
export async function onRequestGet({request,env}) { return json({enabled:signupEnabled(request,env)}); }
