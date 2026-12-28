import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, BookOpen, FileChartColumn, Layers3, LockKeyhole, Map as MapIcon } from 'lucide-react';
import { PLANS, PLAN_ORDER } from '../lib/billing-plans.mjs';
import { readJsonResponse } from '../lib/account-api';

// The example and its counts refer to this archived, immutable research release.
// If public datasets are updated, the published example still reopens the same data.
const researchPin = {
  dataRelease: 'gtr-9e13965fcfe1c56de542',
  dataHash: '9e13965fcfe1c56de54235f23d2e278e7705063dbe2aa2f4ed57faa4a42a133b',
};
const query = (values) => '?' + new URLSearchParams(values).toString();
const comparison = query({ view: 'compare', election: '2024', compare: '2019-notional-2024',
  compareView: 'seats', compareChanges: '0', ...researchPin });
const teaching = query({ view: 'discovery', lesson: 'studio', ...researchPin });
const lab = query({ view: 'lab', election: '2024', ...researchPin });
const atlas = query({ election: '2024' });

const planFeatures = [
  { label: 'Public atlas and election results', values: [true, true, true, true] },
  { label: 'Core comparisons, teaching, and public exports', values: [true, true, true, true] },
  { label: 'Private account research saves', values: [false, true, true, true] },
  { label: 'Multi-run swing experiments and CSV', values: [false, true, true, true] },
  { label: 'Custom matched-seat cohorts and sourced CSV', values: [false, false, true, true] },
  { label: 'Shared projects and revision history', values: [false, false, false, true] },
  { label: 'Named team roles and agreed seat allowance', values: [false, false, false, true] },
];

const money = (amount) => new Intl.NumberFormat('en-GB', {
  style: 'currency', currency: 'GBP', maximumFractionDigits: 0,
}).format(amount / 100);
const shortName = { free: 'Free', plus: 'Plus', pro: 'Research Pro', institutional: 'Organisation' };
const audience = {
  free: 'Explore published evidence.',
  plus: 'Build repeatable individual studies.',
  pro: 'Analyse custom groups of places.',
  institutional: 'Work together with agreed access.',
};

function Price({ tier }) {
  const plan = PLANS[tier];
  return <span className="product-price">{tier === 'free' ? '£0' : money(plan.amount)}
    <small>{plan.interval ? '/' + plan.interval : ''}</small></span>;
}

function Included({ value }) {
  return value ? <span className="product-included"><Check size={17} aria-hidden="true" /><span className="product-cell-text">Included</span></span>
    : <span className="product-not-included"><span aria-hidden="true">—</span><span className="product-cell-text">Not included</span></span>;
}

function PlanComparison({ status, availability }) {
  const isLive = status?.enabled && status.mode === 'live';
  const isTest = status?.enabled && (status.mode === 'sandbox'
    || (!status.mode && window.location.hostname.endsWith('.gennytracks.pages.dev')));
  return <section className="product-plans" aria-labelledby="product-plans-title">
    <div className="product-heading-row"><div><span className="product-kicker">Research plans</span>
      <h2 id="product-plans-title">Pay for the research tools, not the public data.</h2>
      <p>Explore the archive without a card. Upgrade for a repeatable workspace and deeper analysis.</p></div>
      <span className="product-status" role="status">{availability==='loading'?'Checking subscription availability…':availability==='unavailable'?'Availability temporarily unavailable':isLive ? (status?.publicUkSales?'UK subscriptions available':'Paid beta · invitations only') : isTest ? 'Sandbox · test payments only'
        : status?.enabled ? 'See current billing availability in Plans' : 'Subscriptions coming soon'}</span>
    </div>
    <div className="product-table-wrap" role="region" aria-label="Compare plans">
      <table className="product-compare-table">
        <caption className="product-cell-text">Intended access by research plan. Check current purchase availability on the Plans page.</caption>
        <thead><tr><th scope="col">Compare features</th>{PLAN_ORDER.map(tier => <th scope="col" key={tier}>
          <span className="product-plan-name">{shortName[tier]}</span><Price tier={tier} />
          <span className="product-plan-purpose">{audience[tier]}</span>
        </th>)}</tr></thead>
        <tbody>{planFeatures.map(feature => <tr key={feature.label}><th scope="row">{feature.label}</th>
          {feature.values.map((value, i) => <td key={PLAN_ORDER[i]}><Included value={value} /></td>)}</tr>)}
          <tr className="product-plan-actions"><th scope="row"><span className="product-cell-text">Next step</span></th>
            {PLAN_ORDER.map(tier => <td key={tier}><a className={tier === 'plus' ? 'btn primary' : 'btn'} href={tier === 'free' ? atlas : '?view=pricing'}>
              {tier === 'free' ? 'Explore free' : tier === 'institutional' ? 'Licence details' : 'Plan details'} <ArrowRight /></a></td>)}</tr>
        </tbody>
      </table>
    </div>
    <div className="product-plan-list">
      {PLAN_ORDER.map((tier, i) => <article key={tier} className="product-plan-summary">
        <header><h3>{shortName[tier]}</h3><Price tier={tier}/></header>
        <p>{audience[tier]}</p>
        <ul>{planFeatures.filter((feature) => feature.values[i]).map((feature) =>
          <li key={feature.label}><Check size={16} aria-hidden="true"/>{feature.label}</li>)}</ul>
        <a className={tier === 'plus' ? 'btn primary' : 'btn'} href={tier === 'free' ? atlas : '?view=pricing'}>
          {tier === 'free' ? 'Explore free' : tier === 'institutional' ? 'Licence details' : 'Plan details'} <ArrowRight /></a>
      </article>)}
    </div>
    <p className="product-plan-note">The annual organisation licence is by arrangement. Named seats and contract scope are agreed at onboarding; this is not an unlimited institution-wide licence. Prices are in GBP.</p>
  </section>;
}

function EvidenceFigure() {
  return <figure className="product-evidence-figure" aria-labelledby="product-figure-title">
    <div className="product-figure-head">
      <p className="product-kicker">Study 01 / UK · 650 constituencies</p>
      <h2 id="product-figure-title">What changed between 2019 and 2024?</h2>
      <p>Same 2024 geography, matched by constituency.</p>
    </div>
    <div className="product-figure-values">
      <div><strong>304</strong><span><i className="product-dot changed" aria-hidden="true"/> Changed winner</span></div>
      <div><strong>346</strong><span><i className="product-dot held" aria-hidden="true"/> Same winner</span></div>
    </div>
    <svg className="product-evidence-grid" viewBox="0 0 250 65" role="img"
      aria-label="650 dots: 304 changed party winner and 346 retained the same party winner."
      focusable="false">
      {Array.from({ length: 650 }, (_, number) => <rect key={number}
        x={number % 50 * 5 + .9} y={Math.floor(number / 50) * 5 + .9} width="3.2" height="3.2" rx=".7"
        className={number < 304 ? 'changed' : 'held'} />)}
    </svg>
    <figcaption>
      <p>One dot per matched seat, grouped by whether the party winner changed. 2019 uses the <strong>published notional results</strong> on the 2024 boundaries; it is not a declared result on those boundaries.</p>
      <a href={comparison}>Open the full comparison <ArrowRight size={16}/></a>
    </figcaption>
  </figure>;
}

const studies = [
  { number: '01', icon: Layers3, label: 'Compare elections', title: 'Find real differences, not boundary artefacts.',
    description: 'Compare 2019 notional results with the 2024 declared results using all 650 matching constituency codes. Inspect results, turnout, majorities and the underlying source.', action: 'Reopen the 650-seat study', href: comparison,
    evidence: '650', measure: 'matched constituencies' },
  { number: '02', icon: FileChartColumn, label: 'Election Lab', title: 'One election. Two counting rules.',
    description: 'Hold the 2024 candidate votes fixed. Compare the actual first-past-the-post seat totals with a regional D’Hondt allocation. It is a transparent counterfactual, not a forecast.', action: 'Explore the counterfactual', href: lab,
    evidence: '12', measure: 'allocation regions' },
  { number: '03', icon: BookOpen, label: 'Teaching studio', title: 'Bring a source-backed example to class.',
    description: 'Use guided exercises to move between the overall result and the constituencies. Learn the difference between observations, a notional result and an illustrative electoral model.', action: 'Open teaching studio', href: teaching,
    evidence: '2001–24', measure: 'historical archive' },
];

export default function ProductPage() {
  const [status, setStatus] = useState(null);
  const [availability,setAvailability]=useState("loading");
  useEffect(() => {
    let active = true;
    fetch('/api/billing/status', { credentials: 'same-origin', cache: 'no-store' })
      .then(readJsonResponse).then(value => { if (active) {setStatus(value);setAvailability("ready");} })
      .catch(() => { if (active) {setStatus(null);setAvailability("unavailable");} });
    return () => { active = false; };
  }, []);

  return <div className="product-page">
    <header className="product-hero">
      <div className="product-hero-copy">
        <p className="product-kicker"><span className="product-kicker-rule"/> UK election research</p>
        <h1>Election research,<br className="product-hero-line"/> not just election maps.</h1>
        <p className="product-lead">Explore UK general election results from 2001 to 2024. Compare constituencies on like-for-like boundaries, test transparent scenarios and keep the source trail attached.</p>
        <div className="product-hero-actions">
          <a className="btn primary" href={atlas}><MapIcon /> Explore the free atlas <ArrowRight /></a>
          <a className="btn" href="?view=pricing">See research plans</a>
        </div>
        <p className="product-hero-note">Public results, source notes and core comparisons remain free.</p>
      </div>
      <EvidenceFigure/>
    </header>
    <section className="product-timeline" aria-label="Declared election coverage">
      <div><span className="product-kicker">Archive coverage</span><strong>Six declared elections</strong></div>
      <ol>{['2001','2010','2015','2017','2019','2024'].map(year =>
        <li key={year}><a href={query({ election: year })}>{year}</a></li>)}</ol>
      <p>Plus a 2019 notional bridge to the 2024 boundaries. Field availability varies by election.</p>
    </section>
    <section className="product-studies" aria-labelledby="product-study-title">
      <div className="product-heading-row"><div><span className="product-kicker">Work from the evidence</span>
        <h2 id="product-study-title">Start with a real research question.</h2></div>
        <p>Open each example in the actual app, change the inputs, inspect the data and follow the source trail.</p>
      </div>
      {studies.map(({ number, icon: Icon, label, title, description, action, href, evidence, measure }) =>
        <article className="product-study" key={number}>
          <div className="product-study-type"><span>{number}</span><Icon aria-hidden="true" size={23}/><strong>{label}</strong></div>
          <div className="product-study-copy"><h3>{title}</h3><p>{description}</p><a href={href}>{action} <ArrowRight size={16}/></a></div>
          <div className="product-study-evidence"><strong>{evidence}</strong><span>{measure}</span></div>
        </article>)}
    </section>
    <PlanComparison status={status} availability={availability}/>
    <section className="product-trust" aria-labelledby="product-trust-title">
      <span className="product-trust-icon"><LockKeyhole size={27} aria-hidden="true"/></span>
      <div><h2 id="product-trust-title">Show your working.</h2>
        <p>Declared results, estimates, modelling assumptions and missing data stay distinct. Research links and exports carry source context. Keep the archive and its attribution open to inspection.</p>
        <a href="?view=sources">Read the data sources and coverage <ArrowRight size={16}/></a></div>
    </section>
  </div>;
}
