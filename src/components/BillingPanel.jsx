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
export default function BillingPanel({authenticated,status,onRefresh,onRetry,legalReady=false,availability="ready"}) {
  const [busy,setBusy]=useState(''),[message,setMessage]=useState(''),[ukPilotConfirmed,setUkPilotConfirmed]=useState(false),[termsAccepted,setTermsAccepted]=useState(false),[setupTier,setSetupTier]=useState('');
  const current=status?.tier||'free';
  const checking=availability==="loading";
  const unavailable=availability==="unavailable"||status?.status==="unavailable";
  const enabled=availability==="ready"&&!unavailable&&Boolean(status?.enabled);
  const live=enabled&&status?.mode==='live';
  const checkoutAvailable=enabled&&status?.checkoutAvailable===true;
  const publicUkSales=status?.publicUkSales===true;
  const returned = new URLSearchParams(window.location.search).get('billing') === 'return';
  const setupReturned=new URLSearchParams(window.location.search).get('billing')==='setup-return';
  const setupMode=live||status?.ukSetup===true;
  const confirmedTier=setupTier||(setupReturned?status?.pendingSetupTier:null);
  const confirmationPlan=['plus','pro'].includes(confirmedTier)?PLANS[confirmedTier]:null;
  const manage=async(tier,confirmSetup=false)=>{
    setBusy(tier);setMessage('');
    try {
      const portal=tier==='manage';
      const result=await post(portal?'/api/billing/portal':'/api/billing/checkout',portal?{}:{tier,...(setupMode?{billingCountry:'GB',ukPilotConfirmed,...(publicUkSales?{ukAdultConfirmed:ukPilotConfirmed}:{}),confirmSetup,termsAccepted}:{})});
      if(result.setupReady){setSetupTier(result.tier);setMessage('Card setup complete. Confirm the displayed recurring price to submit payment.');return;}
      if(result.submitted){setMessage('Payment submitted. We are confirming your subscription and sending your agreement.');onRefresh?.();return;}
      const url=new URL(result.url);
      if(url.protocol!=='https:'||url.hostname!==(portal?'billing.stripe.com':'checkout.stripe.com')) throw new Error('unexpected_checkout_url');
      window.location.assign(url.href);
    } catch(error) {
      setMessage(error.message==='uk_payment_method_required'?'Use a UK-issued card with a UK billing address. No subscription payment was taken.':error.message==='payment_not_completed'?'Your card could not complete the payment. No subscription was confirmed; contact support before trying again.':error.message==='uk_pilot_confirmation_required'?'Confirm your UK eligibility first.':error.message==='checkout_not_available'?'Paid checkout is not available for this account right now.':error.message==='manage_existing_subscription'?'You already have a subscription. Manage it in the billing portal.':
        error.message==='checkout_already_open'?'A checkout is already open for another plan. Finish or expire that checkout before switching.':
        error.message==='billing_reconciliation_required'?'Your checkout is being reconciled. Check your billing status before trying again.':
        'Billing is unavailable. No subscription has been confirmed.');
    } finally {setBusy('');}
  };
  return <section className="billing-panel access-card" aria-labelledby="billing-title">
    <div className="between"><h2 id="billing-title">Plans and licences</h2>{enabled?<span className="billing-badge">{live?(publicUkSales?'UK subscriptions':'Paid beta'):'Test environment'}</span>:<span className="billing-badge">{checking?"Checking availability…":unavailable?"Temporarily unavailable":"Coming soon"}</span>}</div>
    <p role="status">{checking?'Checking current subscription availability. Plan prices are shown below; checkout is unavailable until this check completes.':unavailable?'We could not check billing availability. Checkout is disabled. Try again before subscribing.':enabled?(live?(publicUkSales?'Individual subscriptions are available to UK-based adults, renew monthly unless cancelled and require a UK-issued card and UK billing address.':'Individual subscriptions renew monthly unless cancelled. This initial paid beta is available to invited accounts.'):'This preview uses Stripe test payments. No real payment is taken.'):'Paid access is not yet available. Explore the free atlas while the new research tools are prepared.'}{unavailable&&(onRetry||onRefresh)&&<> <button className="link" type="button" onClick={onRetry||onRefresh}>Retry billing status</button></>}</p>
    {(live||legalReady)&&<p className="access-feedback"><a href="/legal/terms">Subscription terms</a> · <a href="/legal/privacy">Privacy notice</a></p>}
    {live&&<p>Plus and Research Pro charge the displayed monthly price on subscription and renew each month until cancelled. No further minimum period; stop future renewal in your account before your next payment. Initial 14-day cooling-off rights apply; see the subscription terms for details.</p>}
    {setupMode&&authenticated&&checkoutAvailable&&current==='free'&&<label><input type="checkbox" checked={ukPilotConfirmed} onChange={e=>setUkPilotConfirmed(e.target.checked)}/> {publicUkSales?'I am aged 18 or over, based in the UK, and my billing address is in the UK.':'I am based in the UK and my billing address is in the UK.'}</label>}
    {setupMode&&authenticated&&checkoutAvailable&&current==='free'&&(setupReturned||confirmationPlan)&&<section className="billing-confirmation" aria-labelledby="billing-confirmation-title">
      <h3 id="billing-confirmation-title">{confirmationPlan?'Review and confirm '+confirmationPlan.name:'Finish your card setup'}</h3>
      <p>Card setup does not charge you. {confirmationPlan?'Review the price and renewal terms below before you confirm.':'If card setup was not completed, return to card setup.'}</p>
      {confirmationPlan&&<>
        {!live&&<p className="billing-badge">Sandbox rehearsal: no real payment</p>}
        <dl className="billing-confirmation-cost" aria-label="Payment summary">
          <div><dt>Due today</dt><dd>{money(confirmationPlan)}</dd></div>
          <div><dt>Minimum total</dt><dd>{money(confirmationPlan)}</dd></div>
          <div><dt>Future payments</dt><dd>{money(confirmationPlan)} / month</dd></div>
        </dl>
        <div id="billing-confirmation-key-terms" className="billing-confirmation-terms">
          <p><strong>Monthly auto-renewal.</strong> Your subscription renews each month until cancelled. No additional minimum term, deposit, setup or exit fee.</p>
          <p><strong>Renewal reminder.</strong> We schedule a reminder 10 days before the renewal at the end of each six-month period, and a further notice for agreed price changes.</p>
          <p><strong>Cancel before your next payment.</strong> In Account → Manage your subscription, select Stop auto-renewal at no charge; or contact support@gennytracks.co.uk. Your current paid period normally continues.</p>
          <p><strong>14-day cooling-off.</strong> Use Cancel within cooling-off period under statutory rights or contact support. Paid access ends on confirmed cancellation and we refund your full first payment. Other statutory rights are unaffected.</p>
        </div>
        <label className="billing-confirmation-consent"><input type="checkbox" checked={termsAccepted} onChange={e=>setTermsAccepted(e.target.checked)}/><span>I accept the <a href="/legal/terms" target="_blank" rel="noreferrer">subscription terms</a> and authorise {money(confirmationPlan)} today and each month until cancelled.</span></label>
        <button type="button" className="access-primary billing-confirmation-pay" aria-describedby="billing-confirmation-key-terms" disabled={!termsAccepted||!ukPilotConfirmed||Boolean(busy)} onClick={()=>manage(confirmedTier,true)}>Subscribe and pay {money(confirmationPlan)} now</button>
      </>}
    </section>}
    {status?.status==='contract_pending'&&<p role="status">Payment confirmed; paid tools open after your contract confirmation has been sent. You can manage billing or cancel now.</p>}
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
          <button type="button" className="access-secondary" disabled={!enabled||!authenticated||Boolean(busy)||current===tier||current==='free'&&(!checkoutAvailable||(setupMode&&!ukPilotConfirmed))} onClick={()=>manage(current==='free'?tier:'manage')}>
            {current===tier?'Current plan':checking?'Checking availability…':unavailable?'Unavailable':!enabled?'Coming soon':!authenticated?'Sign in to upgrade':!checkoutAvailable&&current==='free'?(status?.status==='contract_pending'?'Awaiting confirmation':publicUkSales?'Unavailable':'Invite only'):busy===tier?'Opening checkout…':(setupMode?'Set up card for ':'Choose ')+plan.name}
          </button>}
      </article>;})}
    </div>
    {authenticated&&enabled&&status?.operationsEnabled&&<BillingOperations status={status} onRefresh={onRefresh}/> }
    <p className="access-feedback">Questions about accounts or plans? <a href="mailto:support@gennytracks.co.uk">Contact GennyTracks support</a>.</p>
    {message&&<p role="status" className="access-feedback">{message}</p>}
  </section>;
}
