import React from 'react';
import { beforeEach,describe,it,expect,vi } from 'vitest';
import { fireEvent,render,screen,waitFor } from '@testing-library/react';
import TeamsPage from './TeamsPage';
const response=(body,status=200)=>Promise.resolve(new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}}));
const team={id:'org-1',name:'Research department',role:'editor',active:true,members:2,seatLimit:5,licenceKind:'educational'};
const project={id:'project-1',orgId:'org-1',name:'National comparison',version:2,revisionId:'rev2',state:{view:'compare'},updatedAt:1700000000};
const history=[{id:'rev2',version:2,author:'A',createdAt:1700000000},{id:'rev1',version:1,author:'B',createdAt:1699999999}];
describe('Organisation workspace',()=>{
 beforeEach(()=>{window.history.replaceState(null,'','/?view=teams');global.fetch=vi.fn();});
 it('opens a team project, then restores a specific older revision',async()=>{
  let version=2;
  global.fetch.mockImplementation((url,options)=>{
   if(url==='/api/organisations')return response({organisations:[team]});
   if(url.endsWith('/projects'))return response({projects:[{...project,version}]});
   if(url.endsWith('/projects/project-1')&&options.method==='POST'){version=3;return response({...project,version});}
   if(url.endsWith('/projects/project-1'))return response({revisions:history});
   throw Error(url);
  });
  const onOpen=vi.fn();render(<TeamsPage onOpen={onOpen} onNavigate={vi.fn()}/>);
  fireEvent.click(await screen.findByRole('button',{name:'National comparison'},{timeout:6000}));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({orgId:'org-1',version:2,orgRole:'editor'}));
  fireEvent.click(screen.getByRole('button',{name:'History'}));
  fireEvent.click(await screen.findByRole('button',{name:'Restore'},{timeout:6000}));
  await waitFor(()=>expect(screen.getByText(/Version 3/)).toBeInTheDocument());
  const call=global.fetch.mock.calls.find(([url,opts])=>url.endsWith('/project-1')&&opts.method==='POST');
  expect(JSON.parse(call[1].body)).toEqual({version:2,revisionId:'rev1'});
 });
 it('does not show restore or member-management actions to viewers',async()=>{
  global.fetch.mockImplementation(url=>url==='/api/organisations'?response({organisations:[{...team,role:'viewer'}]}):url.endsWith('/projects')?response({projects:[project]}):response({revisions:history}));
  render(<TeamsPage onOpen={vi.fn()} onNavigate={vi.fn()}/>);
  fireEvent.click(await screen.findByRole('button',{name:'History'}));
  expect(await screen.findByText(/v1 · B/)).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Restore'})).not.toBeInTheDocument();
  expect(screen.queryByText('Members and seats')).not.toBeInTheDocument();
 });
 it('removes the invite token from the address and accepts only on explicit action',async()=>{
  window.history.replaceState(null,'','/?view=teams#orginvite=one-time-token');
  global.fetch.mockImplementation(url=>url==='/api/organisations/accept'?response({orgId:'org-1'}):response({organisations:[]}));
  render(<TeamsPage onOpen={vi.fn()} onNavigate={vi.fn()}/>);
  expect(window.location.hash).toBe('');
  expect(global.fetch.mock.calls.some(([url])=>url.endsWith('/accept'))).toBe(false);
  fireEvent.click(await screen.findByRole('button',{name:'Accept invitation'}));
  await waitFor(()=>expect(global.fetch.mock.calls.some(([url])=>url.endsWith('/accept'))).toBe(true));
 });
});
