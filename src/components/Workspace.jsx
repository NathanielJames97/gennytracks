import React, { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowLeftRight, BarChart3, BookOpen, Bookmark, ChartNoAxesCombined, Check, ChevronDown, Compass,
  Database, Download, FileChartColumn, FlaskConical, GraduationCap, History, LogIn, Map as MapIcon,
  Menu, ScatterChart, Share2, Table2, Users, X,
} from 'lucide-react';
import { electionTitle } from '../lib/explorer';

const ANALYSIS = [
  ['census', 'Census profiles', Users, 'People, housing and education'],
  ['correlate', 'Compare measures', ScatterChart, 'Look for relationships across seats'],
  ['polling', 'Polling', ChartNoAxesCombined, 'Inspect published observations'],
  ['scenario', 'Scenario builder', BarChart3, 'Model changes in vote share'],
  ['lab', 'Election Lab', FlaskConical, 'Test alternative electoral systems'],
  ['backtest', 'Backtests', History, 'Check models against past results'],
];
const NAV = [
  ['overview', 'Explore', Compass], ['compare', 'Compare', ArrowLeftRight],
  ['discovery', 'Teaching', GraduationCap], ['sources', 'Sources', Database], ['product', 'Product', BookOpen],
];
export const TITLES = Object.fromEntries([
  ...NAV, ...ANALYSIS, ['pricing', 'Plans'], ['access', 'Account'], ['saved', 'Saved research'], ['teams', 'Team research'], ['admin', 'Access management'],
  ['list', 'Constituencies'], ['seat', 'Constituency'], ['history', 'Election history'],
].map(([id, label]) => [id, label]));

export function Brand() {
  return <span className="brand"><img src={import.meta.env.BASE_URL + 'parliament.svg'} width="39" height="27" alt="" />
    GennyTracks</span>;
}

export function useDismiss(ref, open, onClose) {
  useEffect(() => {
    if (!open) return undefined;
    const dismiss = (event) => {
      if (event.type === 'keydown' ? event.key === 'Escape' : !ref.current?.contains(event.target)) onClose(event);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', dismiss);
    };
  }, [ref, open, onClose]);
}

export function Header({ tab, navigate }) {
  const [open, setOpen] = useState('');
  const group = useRef(null);
  const trigger = useRef(null);
  const mobile = useRef(null);
  useDismiss(group, open, (event) => {
    setOpen('');
    if (event.key === 'Escape') (open === 'analysis' ? trigger : mobile).current?.focus();
  });
  const current = ['seat', 'history', 'list'].includes(tab) ? 'overview' : tab;
  const go = (route) => { setOpen(''); navigate(route); };
  const link = ([id, label, Icon, detail]) => <button type="button" key={id} onClick={() => go(id)}
    aria-current={current === id ? 'page' : undefined} className={'nav-link nav-' + id}>
    <Icon size={18} /><span>{label}{detail && <small>{detail}</small>}</span>
  </button>;
  return <header className="masthead">
    <a className="skip-link" href="#content">Skip to content</a>
    <button className="brand-button" onClick={() => go('overview')} aria-label="GennyTracks home"><Brand /></button>
    <nav aria-label="Primary" className="main-nav" ref={group}>
      {NAV.slice(0, 2).map(link)}
      <div className="nav-analysis">
        <button className={'nav-link' + (ANALYSIS.some(([id]) => id === current) ? ' active' : '')} ref={trigger}
          onClick={() => setOpen(open === 'analysis' ? '' : 'analysis')} aria-expanded={open === 'analysis'}>
          <FileChartColumn size={18} /> Analysis <ChevronDown size={14} />
        </button>
        {open === 'analysis' && <div className="nav-flyout popover">{ANALYSIS.map(link)}</div>}
      </div>
      {NAV.slice(2).map(link)}
      <button className="mobile-menu icon-btn" aria-label="Navigation" ref={mobile}
        aria-expanded={open === 'mobile'} onClick={() => setOpen(open === 'mobile' ? '' : 'mobile')}>
        {open === 'mobile' ? <X /> : <Menu />}
      </button>
      {open === 'mobile' && <div className="mobile-flyout popover">
        {NAV.map(link)}
        {link(['saved', 'Saved research', Bookmark])}
        {link(['access', 'Account', LogIn])}
        {link(['pricing', 'Plans', BookOpen])}
        <strong>Analysis</strong>
        {ANALYSIS.map(link)}
      </div>}
    </nav>
    <div className="account-nav">
      {link(['saved', 'Saved', Bookmark])}
      {link(['pricing', 'Plans', BookOpen])}
      <button className="btn primary sign-in" onClick={() => go('access')}>Account</button>
    </div>
  </header>;
}

export function Actions({ onExport, exportLabel = 'Export CSV', exportDisabled, onShare, onSave, onOpenSources }) {
  return <div className="page-actions">
    {onOpenSources && <button className="btn" onClick={onOpenSources}><BookOpen /> Sources</button>}
    {onSave && <button className="btn" onClick={onSave} aria-label="Save research"><Bookmark /> <span>Save</span></button>}
    {onExport && <button className="btn" onClick={onExport} disabled={exportDisabled} aria-label={exportLabel}>
      <Download /><span>{exportLabel}</span></button>}
    {onShare && <button className="btn" aria-label="Share link" onClick={onShare}><Share2 /><span>Share</span></button>}
  </div>;
}

export function ElectionPicker({ election, elections, onChange, label = 'Election', heading = false }) {
  const notional = election?.isNotional;
  return <label className={'election-picker' + (heading ? ' title-select' : '')}>
    <span>{heading ? electionTitle(election) : notional ? election.year + ' notional' : election.year || election.label}</span>
    <ChevronDown size={heading ? 22 : 16} />
    <select aria-label={label} value={election.id} onChange={(e) => onChange(e.target.value)}>
      {[...elections].reverse().map((item) => <option value={item.id} key={item.id}>
        {item.isNotional ? item.label : electionTitle(item)}
      </option>)}
    </select>
  </label>;
}

export function ViewSwitch({ tab, onChange }) {
  return <div className="view-switch" role="group" aria-label="Explore view">
    <button aria-pressed={tab !== 'list'} onClick={() => onChange('overview')}><MapIcon /> Map</button>
    <button aria-pressed={tab === 'list'} onClick={() => onChange('list')}><Table2 /> Table</button>
  </div>;
}

export function Dialog({ title, onClose, children, className = '' }) {
  const id = useId();
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    const focus = document.activeElement;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open', '');
    dialog.querySelector('[data-autofocus]')?.focus();
    return () => { dialog.close?.(); focus?.focus?.(); };
  }, []);
  return <dialog className={'dialog ' + className} ref={ref} aria-labelledby={id} onCancel={onClose}
    onClick={(e) => { if (e.target === ref.current) onClose(); }}>
    <div>
      <div className="dialog-title"><h2 id={id}>{title}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close dialog"><X /></button></div>
      {children}
    </div>
  </dialog>;
}

export function Toast({ children, onDismiss }) {
  return <div className="toast" role="status">
    {children === 'Link copied' && <Check size={16} />}{children}
    <button className="icon-btn" aria-label="Dismiss" onClick={onDismiss}><X size={16} /></button>
  </div>;
}

export function ActivityNav({ label, sections, current, onChange }) {
  return <nav className="activity-nav" aria-label={label}>
    <div className="summary-switch">
      {Object.entries(sections).map(([key, title]) => <button key={key} type="button" aria-pressed={current === key}
        onClick={() => onChange(key)}>{title}</button>)}
    </div>
    <label>{label}<select value={current} onChange={(event) => onChange(event.target.value)}>
      {Object.entries(sections).map(([key, title]) => <option value={key} key={key}>{title}</option>)}
    </select></label>
  </nav>;
}
