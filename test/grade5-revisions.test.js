import assert from 'node:assert/strict';
import test from 'node:test';
import { grade5Revisions } from '../scripts/grade5-revised-data.mjs';
import { grade } from '../lib/server.js';

test('21 grade 5 revisions each have 20 valid questions and balanced answer positions', async () => {
  const revisions = await grade5Revisions();
  assert.equal(revisions.length, 21);
  assert.equal(new Set(revisions.map(lesson => lesson.replacesLessonId)).size, 21);
  for (const lesson of revisions) {
    assert.equal(lesson.id, lesson.replacesLessonId + '-v2');
    assert.equal(lesson.grade, 5);
    assert.equal(lesson.questions.length, 20);
    assert.equal(new Set(lesson.questions.map(entry => entry.question)).size, 20, lesson.id);
    const counts = [0, 0, 0, 0];
    for (const item of lesson.questions) {
      assert.equal(item.options.length, 4, item.question);
      assert.equal(new Set(item.options).size, 4, item.question);
      assert.ok(item.options.every(option => option.trim()), item.question);
      assert.ok(item.explanation.trim(), item.question);
      counts[item.correctIndex]++;
    }
    assert.deepEqual(counts, [5, 5, 5, 5]);
    assert.equal(grade(lesson, lesson.questions.map(item => item.correctIndex)).score, 10);
  }
});
