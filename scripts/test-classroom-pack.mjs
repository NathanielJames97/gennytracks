import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  CLASSROOM_SESSION_METHOD, classroomAssignmentUrl, classroomWorksheetMarkdown, makeClassroomExercise,
} from '../src/lib/discovery.js';

const dataDirectory = new URL('../public/data/', import.meta.url);
const release = JSON.parse(await readFile(new URL('research-release.json', dataDirectory), 'utf8'));
const released2024 = JSON.parse(await readFile(new URL('lab-releases/v1/2024.json', dataDirectory), 'utf8'));
const exercise = makeClassroomExercise(released2024.results, '2026-12-07', release.releaseId, {
  scope: 'UK', metricId: 'smallest-majority',
});
assert.equal(exercise.options.length, 3);
assert.equal(new Set(exercise.options.map((option) => option.country)).size, 3);

const title = 'Comparing close contests';
const objective = 'Explain what a winning majority measures and why it does not prove a cause.';
const student = classroomWorksheetMarkdown(exercise, { releaseHash: release.contentHash, lessonTitle: title, learningObjective: objective });
const lecturer = classroomWorksheetMarkdown(exercise, { releaseHash: release.contentHash, lessonTitle: title, learningObjective: objective, answerKey: true });
assert.match(student, /Duration:\*\* 50 minutes/);
assert.match(student, /0–5 min/);
assert.match(student, /40–50 min/);
assert.match(student, /Comparing close contests/);
assert.match(student, /Explain what a winning majority measures/);
assert.match(student, /classroom-seminar-sequence-50m-v1/);
assert.doesNotMatch(student, /Lecturer answer and evidence/);
assert.equal(student.includes(exercise.explanation), false);
for (const option of exercise.options) assert.ok(student.includes(option.name), `Student pack omitted ${option.name}`);
assert.match(lecturer, /Lecturer answer and evidence/);
assert.ok(lecturer.includes(exercise.options.find((option) => option.id === exercise.answerId).name));
assert.ok(lecturer.includes(exercise.explanation));
assert.ok(lecturer.includes(release.contentHash));

const assignment = new URL(classroomAssignmentUrl('https://example.test/?view=compare&storyDraft=private&scenario=%7B%7D', {
  date: exercise.date, releaseId: release.releaseId, releaseHash: release.contentHash,
  scope: 'UK', metricId: 'smallest-majority', lessonTitle: title, learningObjective: objective,
}));
assert.equal(assignment.searchParams.get('classTitle'), title);
assert.equal(assignment.searchParams.get('classObjective'), objective);
assert.equal(assignment.searchParams.get('classSessionMethod'), CLASSROOM_SESSION_METHOD);
assert.equal(assignment.searchParams.get('dataRelease'), release.releaseId);
assert.equal(assignment.searchParams.get('dataHash'), release.contentHash);
assert.equal(assignment.searchParams.has('storyDraft'), false);
assert.equal(assignment.searchParams.has('scenario'), false);

assert.throws(() => classroomAssignmentUrl('https://example.test/', {
  date: exercise.date, releaseId: release.releaseId, releaseHash: release.contentHash,
  lessonTitle: 'x'.repeat(161),
}), /complete data release pin/);

console.log(`Classroom pack checks passed (${exercise.options.map((option) => option.country).join(', ')}; student answer key excluded; lecturer key included; exact release pin preserved).`);
