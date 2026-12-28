import React,{useEffect,useState} from 'react';
import { ArrowRight, BookOpen, FileChartColumn, FlaskConical } from 'lucide-react';
import BillingPanel from './BillingPanel';
import { readJsonResponse } from '../lib/account-api';
import './BillingPanel.css';

export default function PricingPage({onNavigate}) {
  const [account,setAccount]=useState(null);
  const [availability,setAvailability]=useState("loading");
  const refresh=async()=>{setAvailability("loading");try{
    setAccount(await readJsonResponse(await fetch('/api/auth/me',{credentials:'same-origin',cache:'no-store'})));setAvailability("ready");
  }catch{setAccount(null);setAvailability("unavailable");}};
  useEffect(()=>{void refresh();},[]);
  return <section className="access-portal pricing-page">
    <header className="pricing-heading">
      <p className="pricing-eyebrow">UK election research · seven datasets · 650 current constituencies</p>
      <h1>Start with the evidence. Go further with the tools.</h1>
      <p>GennyTracks makes election results explorable by place, candidate and party. Build a research question, inspect the results and understand the sources. Paid plans add repeatable analysis and private research workflows without putting core public data behind a subscription.</p>
      <div className="row"><button className="btn primary" onClick={()=>onNavigate('overview')}>Explore the free atlas <ArrowRight /></button>
        <button className="btn" onClick={()=>onNavigate('access')}>{account?.authenticated?'Your account':account?.signupEnabled?'Sign in or create an account':'Sign in'}</button></div>
    </header>
    <BillingPanel authenticated={Boolean(account?.authenticated)} legalReady={Boolean(account?.legalReady)} status={account?.billing} availability={availability} onRefresh={refresh} />
    <section className="pricing-use-cases">
      <article><FlaskConical/><h2>Test an assumption</h2><p>Explore how a hypothetical swing changes seat counts, inspect changed constituencies and download the parameters and results. No forecast is implied.</p><button className="link" onClick={()=>onNavigate('lab')}>Open Election Lab <ArrowRight/></button></article>
      <article><FileChartColumn/><h2>Research a group of places</h2><p>Compare two independently defined constituency cohorts on the same boundaries. Filter by geography, result, majority and turnout; export the exact membership and source references.</p><button className="link" onClick={()=>onNavigate('compare')}>Explore comparisons <ArrowRight/></button></article>
      <article><BookOpen/><h2>Teach with the evidence</h2><p>Use the public teaching workspace and source-backed exercises. Annual educational and commercial licences are intended for organisations; seating and contractual features are subject to agreement.</p><button className="link" onClick={()=>onNavigate('discovery')}>Explore teaching <ArrowRight/></button></article>
    </section>
    <section className="access-card pricing-faq"><h2>Before you subscribe</h2>
      <details><summary>What stays free?</summary><p>Public election results, the election atlas, core comparisons, existing public teaching and source attribution remain accessible without payment.</p></details>
      <details><summary>Are the models predictions?</summary><p>No. Simulations specify their data release, inputs, geographic scope and assumptions. A counterfactual estimate is not a declared election result or forecast.</p></details>
      <details><summary>Will I be able to cancel?</summary><p>Manage or cancel future renewal from your account. Paid access normally continues until the current paid period ends unless statutory cooling-off rights apply. Check current eligibility and cancellation terms before subscribing. If billing is unavailable, no payment is taken.</p></details>
      <details><summary>Does the licence change public data rights?</summary><p>No. Source licence and attribution requirements continue to apply. Paid access purchases research functionality, not exclusive ownership of public data.</p><button className="link" onClick={()=>onNavigate('sources')}>View sources and licences <ArrowRight /></button></details>
    </section>
  </section>;
}
