import assert from 'node:assert/strict';
import test from 'node:test';
import { grade5Revisions } from '../scripts/grade5-revised-data.mjs';
import { grade5FoundationLessons } from '../scripts/grade5-foundation-data.mjs';
import { normalizeLessonUpdate } from '../lib/lesson-input.js';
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

test('grade 5 foundation sets cover all 21 existing books with 20 clear and gradable items each', async () => {
  const lessons = await grade5FoundationLessons();
  const revisions = await grade5Revisions();
  assert.deepEqual(lessons.map(lesson => lesson.id), revisions.map(lesson => lesson.replacesLessonId));
  for (const lesson of lessons) {
    assert.equal(lesson.questions.length, 20, lesson.id);
    assert.equal(new Set(lesson.questions.map(item => item.question)).size, 20, lesson.id);
    const validated = normalizeLessonUpdate(lesson, lesson);
    const positions = [0, 0, 0, 0];
    for (const item of validated.questions) {
      assert.ok(item.explanation, item.question);
      assert.doesNotMatch(item.question, /ví dụ trên|lồng khối|vòng lặp trong cùng|ít nhất.*vừa/i);
      positions[item.correctIndex]++;
    }
    assert.deepEqual(positions, [5, 5, 5, 5]);
    assert.equal(grade(validated, validated.questions.map(item => item.correctIndex)).score, 10);
  }
});
