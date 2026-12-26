import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { electionTitle } from '../lib/explorer';

export function citation(election, seat, releaseId) {
  return [seat?.name && seat.name + ' (' + (seat.gss || seat.areaCode || seat.id) + ')',
    electionTitle(election), election.boundaryLabel, election.sourceName, election.sourceLicense,
    election.sourceUrl, releaseId && 'GennyTracks ' + releaseId].filter(Boolean).join('. ');
}

export function CopyCitation({ election, seat, releaseId, label = "Copy citation" }) {
  const [status, setStatus] = useState('');
  const text = citation(election, seat, releaseId);
  return <div className="copy-note">
    <button className="btn" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setStatus('copied'); }
      catch { setStatus('manual'); }
    }}>{status === 'copied' ? <><Check /> Citation copied</> : <><Copy /> {label}</>}</button>
    {status === 'manual' && <textarea aria-label="Citation to copy" readOnly value={text} onFocus={(e) => e.target.select()} />}
  </div>;
}
