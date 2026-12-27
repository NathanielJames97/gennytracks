import React, {useState} from 'react';
import {PLANS,PLAN_ORDER} from '../lib/billing-plans.mjs';
import {readJsonResponse} from '../lib/account-api';
import './BillingPanel.css';
import BillingOperations from './BillingOperations';

const money=(p)=>p.amount?new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP',maximumFractionDigits:0}).format(p.amount/100):'Free';
const post=(url,body)=>fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',
  headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(readJsonResponse);
const descriptions={
  free:['Explore public election results and maps','Core comparison and basic election simulation','Teaching exercises and source links'],
  plus:['Private research saved to your account','Swing range experiment with seat changes and CSV exports'],
  pro:['Everything in Plus','Custom matched-seat cohort comparison and sourced CSV'],
  institutional:['Named members with administrator, editor and viewer roles','Shared research projects and revision history','Annual educational or commercial licence — seats and terms agreed separately'],
};
export default function BillingPanel({authenticated,status,onRefresh}) {
  const [busy,setBusy]=useState(''),[message,setMessage]=useState('');
  const current=status?.tier||'free';
  const enabled=Boolean(status?.enabled);
  const live=status?.mode==='live';
  const checkoutAvailable=enabled&&status?.checkoutAvailable===true;
  const returned = new URLSearchParams(window.location.search).get('billing') === 'return';
  const manage=async(tier)=>{
    setBusy(tier);setMessage('');
    try {
      const portal=tier==='manage';
      const result=await post(portal?'/api/billing/portal':'/api/billing/checkout',portal?{}:{tier});
      const url=new URL(result.url);
      if(url.protocol!=='https:'||url.hostname!==(portal?'billing.stripe.com':'checkout.stripe.com')) throw new Error('unexpected_checkout_url');
      window.location.assign(url.href);
    } catch(error) {
      setMessage(error.message==='checkout_not_available'?'This account is not yet invited to paid beta checkout.':error.message==='manage_existing_subscription'?'You already have a subscription. Manage it in the billing portal.':
        error.message==='checkout_already_open'?'A checkout is already open for another plan. Finish or expire that checkout before switching.':
        error.message==='billing_reconciliation_required'?'Your checkout is being reconciled. Check your billing status before trying again.':
        'Billing is unavailable. No subscription has been confirmed.');
    } finally {setBusy('');}
  };
  return <section className="billing-panel access-card" aria-labelledby="billing-title">
    <div className="between"><h2 id="billing-title">Plans and licences</h2>{enabled?<span className="billing-badge">{live?'Paid beta':'Test environment'}</span>:<span className="billing-badge">Coming soon</span>}</div>
    <p>{enabled?(live?'Individual subscriptions renew monthly unless cancelled. This initial paid beta is available to invited accounts.':'This preview uses Stripe test payments. No real payment is taken.'):'Paid access is not yet available. Explore the free atlas while the new research tools are prepared.'}</p>
    {live&&<p className="access-feedback"><a href="/legal/terms">Subscription terms</a> · <a href="/legal/privacy">Privacy notice</a></p>}
    {authenticated&&enabled&&returned&&status?.status!=='active'&&<p role="status">Stripe is confirming your subscription. Access appears only after confirmation. <button className="link" type="button" onClick={onRefresh}>Refresh billing status</button></p>}
    {authenticated&&enabled&&<div className="billing-status">
      <strong>Current plan: {PLANS[current]?.name||'Free'}</strong>
      <span>{status?.status==='review_required'?'Billing is under review.':status?.status==='active'&&status.paidUntil?'Access through '+new Date(status.paidUntil*1000).toLocaleDateString('en-GB')+(status.cancelAtPeriodEnd?' · cancels at period end':''):status?.status==='none'?'No paid subscription.':status?.status?'Billing: '+status.status:''}</span>
      <button type="button" className="access-secondary" disabled={Boolean(busy)} onClick={()=>manage('manage')}>Manage billing</button>
    </div>}
    <div className="billing-grid">
      {PLAN_ORDER.map(tier=>{const plan=PLANS[tier];return <article key={tier} className={'billing-tier'+(current===tier?' billing-current':'')}>
        <h3>{plan.name}</h3>
        <p className="billing-price">{money(plan)}{plan.interval&&<small>/{plan.interval}</small>}</p>
        <p>{plan.description}</p>
        <ul>{descriptions[tier].map(item=><li key={item}>{item}</li>)}</ul>
        {tier==='free'?<span className="billing-badge">No card needed</span>:tier==='institutional'?<><span className="billing-badge">By arrangement</span><a href="mailto:support@gennytracks.co.uk?subject=GennyTracks%20organisation%20licence">Enquire about a licence</a></>:
          <button type="button" className="access-secondary" disabled={!enabled||!authenticated||Boolean(busy)||current===tier||current==='free'&&!checkoutAvailable} onClick={()=>manage(current==='free'?tier:'manage')}>
            {current===tier?'Current plan':!enabled?'Coming soon':!authenticated?'Sign in to upgrade':!checkoutAvailable&&current==='free'?'Invite only':busy===tier?'Opening checkout…':'Choose '+plan.name}
          </button>}
      </article>;})}
    </div>
    {authenticated&&enabled&&status?.operationsEnabled&&<BillingOperations status={status} onRefresh={onRefresh}/> }
    <p className="access-feedback">Questions about accounts or plans? <a href="mailto:support@gennytracks.co.uk">Contact GennyTracks support</a>.</p>
    {message&&<p role="status" className="access-feedback">{message}</p>}
  </section>;
}
