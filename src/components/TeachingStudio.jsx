import React, { useEffect, useMemo, useState } from 'react';
import { CLASSROOM_DISCOVERY_METHOD, CLASSROOM_SESSION_METHOD, classroomAssignmentUrl, classroomWorksheetMarkdown, makeClassroomExercise } from '../lib/discovery';

const number = (value) => Number.isFinite(value) ? new Intl.NumberFormat('en-GB').format(value) : 'Not reported';
const percent = (value) => Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : 'Not reported';

function downloadText(filename, content) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
}

export default function TeachingStudio({ seats = [], date, releaseId, releaseHash = '', source, onOpenSeat, onCompare }) {
  const initialParams = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search);
  const [scope, setScope] = useState(() => {
    const value = initialParams.get('classScope');
    return ['UK', 'GB', 'England', 'Scotland', 'Wales', 'Northern Ireland'].includes(value) ? value : 'UK';
  });
  const [metricId, setMetricId] = useState(() => {
    const value = initialParams.get('classMetric');
    return ['smallest-majority', 'largest-majority', 'highest-turnout'].includes(value) ? value : 'smallest-majority';
  });
  const [lessonTitle, setLessonTitle] = useState(() => initialParams.get('classTitle')?.slice(0, 160) || 'Election evidence seminar');
  const [learningObjective, setLearningObjective] = useState(() => initialParams.get('classObjective')?.slice(0, 500)
    || 'Use released constituency data to compare a stated measure, its units and the limits of the evidence.');
  const [choice, setChoice] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [reflection, setReflection] = useState('');
  const [status, setStatus] = useState('');
  const [assignmentHref, setAssignmentHref] = useState('');
  const pinnedMethod = initialParams.get('classMethod') || '';
  const pinnedSessionMethod = initialParams.get('classSessionMethod') || '';
  const methodMismatch = Boolean((pinnedMethod && pinnedMethod !== CLASSROOM_DISCOVERY_METHOD)
    || (pinnedSessionMethod && pinnedSessionMethod !== CLASSROOM_SESSION_METHOD));
  const exercise = useMemo(() => {
    if (methodMismatch) return null;
    try { return makeClassroomExercise(seats, date, releaseId, { scope, metricId }); } catch { return null; }
  }, [seats, date, releaseId, scope, metricId, methodMismatch]);
  const packReady = Boolean(exercise && lessonTitle.trim() && learningObjective.trim());

  useEffect(() => {
    setChoice('');
    setRevealed(false);
    setReflection('');
  }, [exercise?.id]);

  const selected = exercise?.options.find((option) => option.id === choice);
  const answer = exercise?.options.find((option) => option.id === exercise.answerId);
  const releasePinned = Boolean(releaseId && /^[a-f0-9]{64}$/.test(releaseHash));
  const link = () => classroomAssignmentUrl(window.location.href, { date, releaseId, releaseHash, scope, metricId, lessonTitle, learningObjective });

  const copyAssignment = async () => {
    let assignmentUrl;
    try {
      assignmentUrl = link();
      setAssignmentHref(assignmentUrl);
      await navigator.clipboard.writeText(assignmentUrl);
      setStatus('Student link copied. It pins the exercise date, scope, data release and exercise method.');
    } catch {
      setAssignmentHref(assignmentUrl || '');
      setStatus(assignmentUrl ? 'Copy is unavailable here. Open the student link or copy its address.' : 'A verified release hash is not available, so no reproducible assignment link was created.');
    }
  };

  const downloadWorksheet = (answerKey) => {
    if (!exercise) return;
    const content = classroomWorksheetMarkdown(exercise, { releaseHash, answerKey, lessonTitle, learningObjective });
    downloadText(answerKey ? 'gennytracks-lecturer-guide.md' : 'gennytracks-student-worksheet.md', content);
    setStatus(answerKey ? 'Lecturer guide downloaded separately from the student worksheet.' : 'Student worksheet downloaded without the answer key.');
  };

  const downloadFindings = () => {
    if (!exercise || !selected || !revealed) return;
    const content = `# Student evidence note\n\n**Question:** ${exercise.prompt}\n\n**Selection:** ${selected.name} (${selected.country}; ${selected.id}) — ${selected.valueLabel}\n\n**Published answer:** ${answer?.name} (${answer?.id}) — ${answer?.valueLabel}\n\n**My explanation:** ${reflection.trim() || 'No explanation entered.'}\n\n**Evidence:** ${exercise.explanation}\n\nSource: [${source?.name || exercise.source.label}](${source?.url || exercise.source.url}); ${source?.license || exercise.source.licence}.\n\nDeclared 2024 results on 2024 boundaries. Data release ${releaseId}; content SHA-256 ${releaseHash || 'unavailable'}. Method ${exercise.methodVersion}. ${scope === 'GB' ? 'Scope: Great Britain; Northern Ireland excluded.' : scope === 'UK' ? 'Scope: United Kingdom, including Northern Ireland.' : `Scope: ${scope}.`}\n`;
    downloadText('gennytracks-student-evidence-note.md', content);
    setStatus('Your evidence note was downloaded to this device. No student account or tracking is used.');
  };

  return (
    <section className="discovery-card teaching-studio" aria-labelledby="teaching-studio-title">
      <div className="discovery-card-heading">
        <div><p className="eyebrow">Teaching Studio</p><h3 id="teaching-studio-title">Assign a real-data investigation</h3></div>
        <span className="private-label">No student accounts</span>
      </div>
      <p className="note">Create a short, reproducible question from the same released results used by Discovery. Students make a choice, inspect the evidence, then explain what the numbers do and do not show.</p>
      <details className="teaching-settings">
        <summary>Lecturer setup and materials</summary>
        <div className="teaching-controls">
          <label>Geography
            <select value={scope} onChange={(event) => setScope(event.target.value)}>
              <option value="UK">United Kingdom (including Northern Ireland)</option>
              <option value="GB">Great Britain (Northern Ireland excluded)</option>
              <option value="England">England</option>
              <option value="Scotland">Scotland</option>
              <option value="Wales">Wales</option>
              <option value="Northern Ireland">Northern Ireland</option>
            </select>
          </label>
          <label>Question
            <select value={metricId} onChange={(event) => setMetricId(event.target.value)}>
              <option value="smallest-majority">Smallest winning majority</option>
              <option value="largest-majority">Largest winning majority</option>
              <option value="highest-turnout">Highest turnout</option>
            </select>
          </label>
        </div>
        <label>Seminar title<input maxLength={160} value={lessonTitle} onChange={(event) => setLessonTitle(event.target.value)} placeholder="Election evidence seminar" /></label>
        <label>Learning objective<textarea rows="2" maxLength={500} value={learningObjective} onChange={(event) => setLearningObjective(event.target.value)} /></label>
        <p className="note">The exported student worksheet and lecturer answer guide each include a 50-minute sequence. The exercise date is {date}; its options are seeded by date, release, geography and question. UK includes Northern Ireland; GB excludes it.</p>
        <div className="teaching-actions">
          <button type="button" className="primary-action" onClick={copyAssignment} disabled={!packReady || !releasePinned}>Copy student assignment link</button>
          <button type="button" className="secondary-action" onClick={() => downloadWorksheet(false)} disabled={!packReady || !releasePinned}>Download 50-minute student worksheet</button>
          <button type="button" className="secondary-action" onClick={() => downloadWorksheet(true)} disabled={!packReady || !releasePinned}>Download lecturer guide and answer key</button>
        </div>
        {!lessonTitle.trim() || !learningObjective.trim() ? <p className="hint" role="status">Add a seminar title and learning objective to create the pinned class pack.</p> : null}
      </details>

      {!exercise ? <p className="hint" role="status">{methodMismatch
        ? `This assignment pins a classroom method this build cannot replay (${pinnedMethod || pinnedSessionMethod}). No replacement exercise is calculated.`
        : 'This release does not have three distinct, reportable values for this question and geography. Choose another scope or question; no missing values are treated as zero.'}</p> : <>
        <div className="teaching-task">
          <p className="eyebrow">Student task · {scope === 'UK' ? 'UK including Northern Ireland' : scope === 'GB' ? 'GB only' : scope}</p>
          <h4>{lessonTitle}</h4>
          <p className="note"><strong>Learning objective:</strong> {learningObjective}</p>
          <h5>{exercise.prompt}</h5>
          <p className="note">This three-seat sample represents {exercise.coverage.includedCountries.join(', ')}{exercise.coverage.excludedCountries.length ? `; eligible nations not represented in this round: ${exercise.coverage.excludedCountries.join(', ')}` : ''}.</p>
          <fieldset className="discovery-options" disabled={revealed}>
            <legend className="sr-only">Choose a constituency before revealing the evidence</legend>
            {exercise.options.map((option) => <label className="discovery-option" key={option.id}>
              <input type="radio" name="classroom-answer" value={option.id} checked={choice === option.id} onChange={() => setChoice(option.id)} />
              <span><strong>{option.name}</strong><small>{option.country} · {option.id}</small></span>
            </label>)}
          </fieldset>
          {!revealed
            ? <button type="button" className="primary-action" disabled={!choice} onClick={() => setRevealed(true)}>Reveal published evidence</button>
            : <div className="discovery-reveal" role="status">
              <p className={choice === exercise.answerId ? 'discovery-outcome correct' : 'discovery-outcome'}>{choice === exercise.answerId ? 'Your selection matches the evidence.' : 'Compare your selection with the evidence.'}</p>
              <p><strong>{answer?.name}</strong> — {answer?.valueLabel}. {exercise.explanation}</p>
              <div className="compare-table-wrap"><table className="discovery-table">
                <caption>Three declared 2024 results; measures use the stated units and denominators</caption>
                <thead><tr><th scope="col">Constituency</th><th scope="col">Nation</th><th scope="col">Majority</th><th scope="col">Turnout</th><th scope="col">Electorate</th><th scope="col">Valid votes</th></tr></thead>
                <tbody>{exercise.options.map((option) => <tr key={option.id}><th scope="row">{option.name}</th><td>{option.country}</td><td>{number(option.majority)} votes</td><td>{percent(option.turnout)}</td><td>{number(option.electorate)}</td><td>{number(option.validVotes)}</td></tr>)}</tbody>
              </table></div>
              <p className="note">{exercise.missingPolicy} Source: <a href={source?.url || exercise.source.url} target="_blank" rel="noreferrer">{source?.name || exercise.source.label}</a>; {source?.license || exercise.source.licence}. Data release {releaseId}; content SHA-256 {releaseHash || 'unavailable'}; method {exercise.methodVersion}. {scope === 'GB' ? 'Great Britain scope excludes Northern Ireland.' : scope === 'UK' ? 'United Kingdom scope includes Northern Ireland.' : `Selected nation: ${scope}.`}</p>
              <div className="discovery-actions">
                {exercise.options.map((option) => <button key={option.id} type="button" className="secondary-action" onClick={() => onOpenSeat?.(option.id)}>Open {option.name}</button>)}
                <button type="button" className="primary-action" onClick={() => onCompare?.(exercise.options.map((option) => option.id))}>Compare all three places</button>
              </div>
              <label className="teaching-reflection">What does this evidence show, and what can’t you conclude?
                <textarea rows="3" maxLength={1000} value={reflection} onChange={(event) => setReflection(event.target.value)} placeholder="Write one evidence-based sentence." />
              </label>
              <button type="button" className="secondary-action" onClick={downloadFindings} disabled={!releasePinned}>Download my evidence note</button>
            </div>}
        </div>
      </>}
      {status && <p className="note" role="status">{status}</p>}
      {!releasePinned && <p className="hint" role="status">A complete SHA-256 release pin is not available. The activity is viewable, but assignment links and downloadable packs are disabled until it can be identified exactly.</p>}
      {assignmentHref && <p className="note"><a href={assignmentHref}>Open student assignment link</a></p>}
    </section>
  );
}
