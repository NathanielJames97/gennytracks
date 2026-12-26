import { renderLegal } from '../_lib/public-legal.js';
export const onRequest = ({request,env,params})=>renderLegal(request,env,params.document);
