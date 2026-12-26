import React, { useEffect, useMemo, useState } from 'react';
import { CLASSROOM_DISCOVERY_METHOD, CLASSROOM_SESSION_METHOD, classroomAssignmentUrl, classroomWorksheetMarkdown, makeClassroomExercise } from '../lib/discovery';

import { BookOpen, Download, Link2 } from 'lucide-react';
import Exercise from './Exercise';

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

export default function TeachingStudio({ seats = [], date, releaseId, releaseHash = '', source, onOpenSeat, onCompare,
  assignment, privateMode = false }) {
  const [scope, setScope] = useState(assignment?.classScope ?? 'UK');
  const [metricId, setMetricId] = useState(assignment?.classMetric ?? 'smallest-majority');
  const [lessonTitle, setLessonTitle] = useState(assignment?.classTitle?.slice(0, 160) ?? 'Election evidence seminar');
  const [learningObjective, setLearningObjective] = useState(assignment?.classObjective?.slice(0, 500)
    ?? 'Compare three constituency results. Explain the units and what the figures can tell us.');
  const [choice, setChoice] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [reflection, setReflection] = useState('');
  const [status, setStatus] = useState('');
  const [assignmentHref, setAssignmentHref] = useState('');
  const methodMismatch = assignment && (assignment.classMethod !== CLASSROOM_DISCOVERY_METHOD
    || (assignment.classSessionMethod && assignment.classSessionMethod !== CLASSROOM_SESSION_METHOD)
    || !assignment.classScope || !assignment.classMetric || !assignment.discoveryDate
    || !assignment.dataRelease || !assignment.dataHash);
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

  useEffect(() => {
    setStatus('');
    setAssignmentHref('');
  }, [exercise?.id, lessonTitle, learningObjective]);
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

  if (methodMismatch) return <p className="boundary-warning" role="alert">
    This assignment is missing required settings or uses an unsupported classroom method. Ask the lecturer for a complete student link.</p>;
  return <div className={assignment ? 'student-lesson' : 'studio-layout'}>
    {!assignment && <section className="teaching-settings">
      <h2 className="row"><BookOpen />Lecturer setup</h2>
      <p>Prepare a 50-minute investigation. The student link opens the question without the lecturer controls or answer key.</p>
      <label>Seminar title<input maxLength={160} value={lessonTitle} onChange={(e) => setLessonTitle(e.target.value)} /></label>
      <label>Learning objective<textarea rows="3" maxLength={500} value={learningObjective} onChange={(e) => setLearningObjective(e.target.value)} /></label>
      <label>Geography
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="UK">United Kingdom</option><option value="GB">Great Britain</option>
          {['England', 'Scotland', 'Wales', 'Northern Ireland'].map((country) => <option key={country}>{country}</option>)}
        </select>
      </label>
      <label>Question
        <select value={metricId} onChange={(e) => setMetricId(e.target.value)}>
          <option value="smallest-majority">Smallest winning majority</option>
          <option value="largest-majority">Largest winning majority</option>
          <option value="highest-turnout">Highest turnout</option>
        </select>
      </label>
      <p className="hint">UK includes Northern Ireland. GB excludes it. The link includes the title and objective, so leave out personal information.</p>
      {!privateMode && <button type="button" className="btn primary" onClick={copyAssignment} disabled={!packReady || !releasePinned}>
        <Link2 />Copy student link</button>}
      {assignmentHref && <a href={assignmentHref} target="_blank" rel="noreferrer">Open student assignment in a new tab</a>}
      <div className="teaching-downloads">
        <button type="button" className="btn" onClick={() => downloadWorksheet(false)} disabled={!packReady || !releasePinned}>
          <Download />Student worksheet</button>
        <button type="button" className="btn" onClick={() => downloadWorksheet(true)} disabled={!packReady || !releasePinned}>
          <Download />Lecturer guide and answer key</button>
      </div>
      <p className="hint">Both files use Markdown. The worksheet contains no answers.</p>
      {(!lessonTitle.trim() || !learningObjective.trim()) && <p className="hint" role="status">Add a title and learning objective to create the pack.</p>}
      {!releasePinned && <p className="hint" role="status">Materials require a verified data release.</p>}
      {status && <p className="hint" role="status">{status}</p>}
    </section>}
    <section className="student-task">
      <div className="section-line">
        <h2>{lessonTitle || 'Seminar'}</h2>
        <small>{assignment ? 'Assignment' : 'Student preview'} · {date}</small>
      </div>
      <p>{learningObjective}</p>
      {!exercise ? <p className="hint" role="status">There are fewer than three distinct results in this selection. A different geography or question is needed.</p> :
        <Exercise {...{ exercise, choice, revealed, releaseHash, onOpenSeat, onCompare }} name="classroom-answer"
          choose={setChoice} reveal={() => setRevealed(true)}>
          <label className="teaching-reflection">What does this evidence show, and what can’t you conclude?
            <textarea rows="3" maxLength={1000} value={reflection} onChange={(e) => setReflection(e.target.value)}
              placeholder="Write one evidence-based sentence." />
          </label>
          <button type="button" className="btn" onClick={downloadFindings} disabled={!releasePinned}>
            <Download />Download my evidence note</button>
          <p className="hint">Your response stays in this tab. Download it before leaving.</p>
        </Exercise>}
      {assignment && status && <p className="hint" role="status">{status}</p>}
    </section>
  </div>;
}
