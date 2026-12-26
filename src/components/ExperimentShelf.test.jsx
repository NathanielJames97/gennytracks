import React from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import ExperimentShelf from './ExperimentShelf';
const response=body=>new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json'}});
afterEach(()=>vi.unstubAllGlobals());
it('loads a private saved experiment on demand, reopens inputs and saves an intentional update',async()=>{
  const item={id:'saved-1',title:'National range',kind:'sweep',releaseId:'gtr-test',releaseHash:'hash',inputs:{config:{scope:'GB',party:'Labour'}},snapshot:{seatCount:632,runs:[{points:0,targetSeats:411,winnerChanges:0}]},updatedAt:1700000000};
  vi.stubGlobal('fetch',vi.fn(async()=>response({experiments:[item]})));
  const load=vi.fn(),save=vi.fn(async()=>({id:item.id,title:'Updated title'}));
  render(<ExperimentShelf kind="sweep" reportReady={true} save={save} onLoad={load} releaseId="gtr-test" hash="hash"/>);
  fireEvent.click(screen.getByText('My saved swing experiments'));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Reopen National range'})).toBeInTheDocument(),{timeout:6000});
  fireEvent.click(screen.getByRole('button',{name:'Reopen National range'}));
  expect(load).toHaveBeenCalledWith(item);
  fireEvent.change(screen.getByLabelText('Experiment title'),{target:{value:'Updated title'}});
  fireEvent.click(screen.getByRole('button',{name:'Update selected experiment'}));
  await waitFor(()=>expect(save).toHaveBeenCalledWith('Updated title','saved-1'));
});
