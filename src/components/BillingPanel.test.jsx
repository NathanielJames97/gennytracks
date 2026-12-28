import React from 'react';
import {expect,it,vi} from 'vitest';
import {render,screen,fireEvent} from '@testing-library/react';
import BillingPanel from './BillingPanel';
const status={enabled:true,mode:'live',tier:'free',checkoutAvailable:true};
it('shows terms and privacy when documents are ready even with billing off',()=>{
 render(<BillingPanel authenticated={false} legalReady status={{enabled:false}}/>);
 expect(screen.getByRole('link',{name:'Subscription terms'})).toHaveAttribute('href','/legal/terms');
 expect(screen.getByRole('link',{name:'Privacy notice'})).toHaveAttribute('href','/legal/privacy');
 expect(screen.getAllByRole('button',{name:'Coming soon'}).every(x=>x.disabled)).toBe(true);
});
it('requires the UK qualification declaration before choosing either live individual plan; manual institution stays separate',()=>{
 render(<BillingPanel authenticated status={status}/>);
 const plus=screen.getByRole('button',{name:'Set up card for Plus'}),pro=screen.getByRole('button',{name:'Set up card for Research Pro'});
 expect(plus).toBeDisabled();expect(pro).toBeDisabled();
 expect(screen.getByText(/renew each month until cancelled/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole('checkbox',{name:/My billing address is in the UK/i}));
 expect(plus).toBeEnabled();expect(pro).toBeEnabled();
 fireEvent.click(screen.getByRole('checkbox'));
 expect(plus).toBeDisabled();
 expect(screen.getByRole('link',{name:'Enquire about a licence'})).toHaveAttribute('href',expect.stringContaining('mailto:'));
});
it('keeps new checkout disabled while waiting on durable contract delivery',()=>{
 render(<BillingPanel authenticated status={{...status,status:'contract_pending',pendingTier:'plus',checkoutAvailable:false}} onRefresh={vi.fn()}/>);
 expect(screen.getByText(/Payment confirmed; paid tools open after/)).toBeInTheDocument();
 expect(screen.getAllByRole('button',{name:'Awaiting confirmation'}).every(x=>x.disabled)).toBe(true);
 expect(screen.getByRole('button',{name:'Manage billing'})).toBeEnabled();
});

it('shows exact Plus confirmation price, minimum and prominent rolling terms before accepting payment; both UK and terms required',()=>{
  const original=window.location.pathname+window.location.search;
  window.history.replaceState(null,'','/?billing=setup-return');
  try {
    render(<BillingPanel authenticated legalReady status={{...status,ukSetup:true,pendingSetupTier:'plus'}}/>);
    const section=screen.getByRole('region',{name:'Review and confirm Plus'});
    expect(section).toHaveTextContent(/Due today\s*£9/);
    expect(section).toHaveTextContent(/Minimum total\s*£9/);
    expect(section).toHaveTextContent(/Future payments\s*£9 \/ month/);
    expect(section).toHaveTextContent('10 days before the renewal at the end of each six-month period');
    expect(section).toHaveTextContent('No additional minimum term, deposit, setup or exit fee.');
    expect(section).toHaveTextContent('Cancel before your next payment.');
    expect(section).toHaveTextContent('14-day cooling-off.');
    const pay=screen.getByRole('button',{name:'Subscribe and pay £9 now'});
    expect(pay).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox',{name:/My billing address is in the UK/i}));
    expect(pay).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox',{name:/I accept the subscription terms/i}));
    expect(pay).toBeEnabled();
    expect(pay).toHaveAttribute('aria-describedby','billing-confirmation-key-terms');
  }finally{window.history.replaceState(null,'',original);}
});
it('shows distinct Pro price and refuses public non-invite confirmation or institutional checkout',()=>{
  const original=window.location.pathname+window.location.search;
  window.history.replaceState(null,'','/?billing=setup-return');
  try {
    const {rerender}=render(<BillingPanel authenticated status={{...status,pendingSetupTier:'pro'}}/>);
    const section=screen.getByRole('region',{name:'Review and confirm Research Pro'});
    expect(section).toHaveTextContent(/Minimum total\s*£25/);
    expect(screen.getByRole('button',{name:'Subscribe and pay £25 now'})).toBeDisabled();
    rerender(<BillingPanel authenticated status={{...status,pendingSetupTier:'institutional'}}/>);
    expect(screen.queryByRole('button',{name:/Subscribe and pay/})).not.toBeInTheDocument();
    rerender(<BillingPanel authenticated status={{...status,pendingSetupTier:'plus',checkoutAvailable:false}}/>);
    expect(screen.queryByRole('button',{name:/Subscribe and pay/})).not.toBeInTheDocument();
  }finally{window.history.replaceState(null,'',original);}
});
it('public UK checkout displays adult and address declaration, requires terms, and sends explicit adult flag',async()=>{
  const original=window.location.pathname+window.location.search;
  window.history.replaceState(null,'','/?billing=setup-return');
  const oldFetch=globalThis.fetch;
  try{
    globalThis.fetch=vi.fn(async()=>new Response(JSON.stringify({submitted:true}),{headers:{'Content-Type':'application/json'}}));
    render(<BillingPanel authenticated status={{...status,publicUkSales:true,pendingSetupTier:'plus'}}/>);
    expect(screen.getByText(/available to UK-based adults/i)).toBeInTheDocument();
    const pay=screen.getByRole('button',{name:'Subscribe and pay £9 now'});
    expect(pay).toBeDisabled();fireEvent.click(screen.getByRole('checkbox',{name:/aged 18 or over/i}));expect(pay).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox',{name:/I accept the subscription terms/i}));expect(pay).toBeEnabled();fireEvent.click(pay);
    const call=globalThis.fetch.mock.calls[0];expect(call[0]).toBe('/api/billing/checkout');
    expect(JSON.parse(call[1].body)).toMatchObject({tier:'plus',billingCountry:'GB',ukPilotConfirmed:true,ukAdultConfirmed:true,confirmSetup:true,termsAccepted:true});
    await screen.findByText(/Payment submitted/);
  }finally{globalThis.fetch=oldFetch;window.history.replaceState(null,'',original);}
});

it('never advertises a closure or opens checkout when status is unknown; recovers only from a confirmed result',()=>{
 const retry=vi.fn();
 const {rerender}=render(<BillingPanel authenticated={false} status={null} availability="loading" onRefresh={retry}/>);
 expect(screen.getByText(/Checking current subscription availability/i)).toBeInTheDocument();
 expect(screen.queryByText('Coming soon')).not.toBeInTheDocument();
 expect(screen.getAllByRole('button',{name:'Checking availability…'}).every(x=>x.disabled)).toBe(true);
 rerender(<BillingPanel authenticated status={{...status,publicUkSales:true}} availability="unavailable" onRetry={retry}/>);
 expect(screen.getByText(/could not check billing availability/i)).toBeInTheDocument();
 expect(screen.getAllByRole('button',{name:'Unavailable'}).every(x=>x.disabled)).toBe(true);
 fireEvent.click(screen.getByRole('button',{name:'Retry billing status'}));expect(retry).toHaveBeenCalledTimes(1);
 rerender(<BillingPanel authenticated={false} status={{...status,publicUkSales:true,checkoutAvailable:false}} availability="ready"/>);
 expect(screen.getByText(/available to UK-based adults/i)).toBeInTheDocument();
 expect(screen.getAllByRole('button',{name:'Sign in to upgrade'}).every(x=>x.disabled)).toBe(true);
});
