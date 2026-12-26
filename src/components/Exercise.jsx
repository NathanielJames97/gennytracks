import React, { useEffect, useRef } from 'react';
import { ArrowLeftRight, Check, Eye } from 'lucide-react';
import { num, pct } from '../lib/analysis';
import TeachingMap, { optionLetter } from './TeachingMap';

export function AnswerOptions({ name, label, options, choice, choose, revealed, lettered, answer }) {
  return <fieldset className="answer-options" disabled={revealed}>
    <legend className="sr-only">{label}</legend>
    {options.map((item, i) => <label key={item.id} className={revealed && item.id === answer ? 'correct-option' : ''}>
      {lettered && <b aria-hidden>{optionLetter(i)}</b>}
      <span><strong>{item.name}</strong><small>{[item.group || item.country, item.id].filter(Boolean).join(' · ')}</small></span>
      {revealed && item.id === answer && <Check aria-label="Published answer" />}
      <input type="radio" name={name} value={item.id} checked={item.id === choice} onChange={() => choose(item.id)} />
    </label>)}
  </fieldset>;
}

export default function Exercise({ exercise, name, choice, choose, revealed, reveal, onOpenSeat, onCompare,
  boundaries, releaseHash, children }) {
  const ref = useRef(null);
  useEffect(() => {
    if (revealed) ref.current?.focus({ preventScroll: false });
  }, [revealed]);
  const answer = exercise.options.find(({ id }) => id === exercise.answerId);
  const options = exercise.options;
  const correct = choice === answer.id;
  const turnout = exercise.metricId === 'highest-turnout';
  return <>
    <div className={'exercise-layout' + (boundaries ? ' with-map' : '')}>
      <section className="exercise-choices">
        <h2>{exercise.prompt}</h2>
        <AnswerOptions {...{ name, options, choice, choose, revealed }} label="Choose a constituency" lettered={Boolean(boundaries)} answer={answer.id} />
        {!revealed && <button type="button" className="btn primary" disabled={!choice} onClick={reveal}><Eye />Reveal published evidence</button>}
      </section>
      {boundaries && <TeachingMap {...{ boundaries, options, choice }} choose={!revealed ? choose : null} />}
    </div>
    {revealed && <section className="exercise-results" ref={ref} tabIndex={-1}>
      <h3 role="status">{correct ? 'Correct. ' : 'Published answer · '}{answer.name} · {answer.valueLabel}</h3>
      <p>{exercise.explanation}</p>
      <div className="table-wrap">
        <table>
          <caption className="sr-only">Published 2024 results for each choice</caption>
          <thead><tr><th scope="col">Constituency</th><th scope="col">Nation</th>
            <th scope="col" className="num">Majority</th><th scope="col" className="num">Turnout</th>
            <th scope="col" className="num">Electorate</th><th scope="col" className="num">Valid votes</th></tr></thead>
          <tbody>{options.map((option) => <tr key={option.id} className={option.id === answer.id ? 'answer-row' : ''}>
            <th scope="row"><button type="button" className="link" onClick={() => onOpenSeat(option.id)}>{option.name}</button></th>
            <td>{option.country}</td><td className={'num' + (turnout ? '' : ' focus-value')}>{num(option.majority)} votes</td>
            <td className={'num' + (turnout ? ' focus-value' : '')}>{pct(option.turnout)}</td>
            <td className="num">{num(option.electorate)}</td><td className="num">{num(option.validVotes)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <button type="button" className="btn" onClick={() => onCompare(options.map((item) => item.id))}>
        <ArrowLeftRight />Compare these {options.length} seats</button>
      <details><summary>Source, coverage and method</summary>
        <p>Declared results on 2024 boundaries · <a href={exercise.source.url} target="_blank" rel="noreferrer">{exercise.source.label}</a> · {exercise.source.licence}</p>
        <p>{exercise.missingPolicy}</p>
        <p>Included nations · {(exercise.coverage.countries || exercise.coverage.includedCountries).join(', ')}</p>
        {exercise.coverage.excludedCountries.length > 0 && <p>Outside this sample · {exercise.coverage.excludedCountries.join(', ')}</p>}
        <p className="hint">{exercise.releaseId} · {exercise.methodVersion} · SHA-256 {releaseHash}</p>
      </details>
      {children}
    </section>}
  </>;
}
