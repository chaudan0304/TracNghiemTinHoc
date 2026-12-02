import assert from 'node:assert/strict';
import test from 'node:test';
import {
  flushPendingSubmissions, readPendingSubmissions, removePendingSubmission, savePendingSubmission
} from '../ui/submission-queue.js';
import { clearQuizDraft, loadQuizDraft, saveQuizDraft } from '../ui/quiz-draft.js';
import {
  clearLessonDraft, hasMeaningfulLessonDraft, loadLessonDraft, saveLessonDraft
} from '../ui/lesson-draft.js';

function createMemoryStorage() {
  const data = new Map();
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    removeItem(key) { data.delete(key); }
  };
}

test('submission queue saves, deduplicates, prunes stale entries, and flushes selectively', async () => {
  const storage = createMemoryStorage();
  const now = 1_700_000_000_000;
  const expiredAt = now - 8 * 24 * 60 * 60 * 1000;

  assert.equal(savePendingSubmission({
    payload: { id: 'old-1', lessonId: 'lop-4-bai-1', answers: [0] },
    savedAt: expiredAt
  }, storage, expiredAt), true);

  assert.equal(savePendingSubmission({
    payload: { id: 'retry-ok', lessonId: 'lop-4-bai-1', answers: [1] },
    savedAt: now
  }, storage, now), true);

  assert.equal(savePendingSubmission({
    payload: { id: 'retry-fail-transient', lessonId: 'lop-4-bai-2', answers: [2] },
    savedAt: now
  }, storage, now), true);

  assert.equal(savePendingSubmission({
    payload: { id: 'drop-invalid', lessonId: 'lop-4-bai-3', answers: [3] },
    savedAt: now
  }, storage, now), true);

  assert.equal(savePendingSubmission({
    payload: { id: 'excluded-current', lessonId: 'lop-4-bai-4', answers: [0] },
    savedAt: now
  }, storage, now), true);

  // Deduplicates matching id instead of duplicating queue entries
  savePendingSubmission({
    payload: { id: 'retry-ok', lessonId: 'lop-4-bai-1', answers: [0] },
    savedAt: now + 100
  }, storage, now + 100);

  const read = readPendingSubmissions(storage, now + 100);
  assert.deepEqual(read.map(e => e.payload.id), ['retry-fail-transient', 'drop-invalid', 'excluded-current', 'retry-ok']);

  const outcomes = new Map([
    ['retry-ok', { status: 200, ok: true, json: async () => ({ score: 10 }) }],
    ['retry-fail-transient', new Error('offline')],
    ['drop-invalid', { status: 400, ok: false }]
  ]);

  const result = await flushPendingSubmissions({
    excludeId: 'excluded-current',
    storage,
    now: now + 100,
    fetchImpl: async (_url, options) => {
      const payload = JSON.parse(options.body);
      const outcome = outcomes.get(payload.id);
      if (outcome instanceof Error) throw outcome;
      return outcome;
    }
  });

  assert.deepEqual(result.succeeded.map(e => e.payload.id), ['retry-ok']);
  assert.deepEqual(result.dropped.map(e => e.payload.id), ['drop-invalid']);
  assert.deepEqual(result.remaining.map(e => e.payload.id), ['retry-fail-transient', 'excluded-current']);

  removePendingSubmission('excluded-current', storage, now + 100);
  assert.deepEqual(readPendingSubmissions(storage, now + 100).map(e => e.payload.id), ['retry-fail-transient']);

  const blocked = await flushPendingSubmissions({
    storage,
    now: now + 100,
    fetchImpl: async () => ({ status: 400, ok: false, json: async () => ({ error: 'CLASS_GRADE_MISMATCH' }) })
  });
  assert.equal(blocked.gradeMismatches, 1);
  assert.deepEqual(blocked.dropped, []);
  assert.deepEqual(readPendingSubmissions(storage, now + 100).map(e => e.payload.id), ['retry-fail-transient']);
});

test('quiz draft validates permutations, answers, and expiration', () => {
  const storage = createMemoryStorage();
  const questions = [
    { question: 'Q1', options: ['A', 'B', 'C', 'D'] },
    { question: 'Q2', options: ['A', 'B', 'C', 'D'] }
  ];
  const now = 1_700_000_000_000;
  const draft = {
    lessonId: 'lop-4-bai-1',
    studentName: 'Nguyễn Minh Khôi',
    studentClass: '4A1',
    schoolId: 'quynh-loc',
    schoolName: 'Trường Tiểu học Quỳnh Lộc',
    currentIndex: 1,
    timeLeft: 420,
    shuffledOrder: [1, 0],
    optionOrders: [[2, 0, 3, 1], [1, 2, 0, 3]],
    userAnswers: [{ selectedIndex: 2, isCorrect: true, correctIndex: 2, explanation: 'Ok' }, null],
    savedAt: now
  };

  saveQuizDraft('lop-4-bai-1', draft, storage);
  assert.deepEqual(loadQuizDraft('lop-4-bai-1', questions, storage, now + 60_000).studentName, 'Nguyễn Minh Khôi');
  assert.equal(loadQuizDraft('lop-4-bai-1', questions.slice(0, 1), storage, now + 60_000), null);

  // Corrupted or non-permutation draft is discarded safely
  saveQuizDraft('lop-4-bai-1', { ...draft, optionOrders: [[0, 0, 1, 2], [0, 1, 2, 3]] }, storage);
  assert.equal(loadQuizDraft('lop-4-bai-1', questions, storage, now + 60_000), null);

  saveQuizDraft('lop-4-bai-1', draft, storage);
  assert.equal(loadQuizDraft('lop-4-bai-1', questions, storage, now + 25 * 3600 * 1000), null);

  saveQuizDraft('lop-4-bai-1', { ...draft, currentIndex: 99 }, storage);
  assert.equal(loadQuizDraft('lop-4-bai-1', questions, storage, now + 1000).currentIndex, 0);

  clearQuizDraft('lop-4-bai-1', storage);
  assert.equal(loadQuizDraft('lop-4-bai-1', questions, storage, now + 1000), null);
});

test('teacher lesson draft ignores blank forms, restores meaningful drafts, and expires cleanly', () => {
  const storage = createMemoryStorage();
  const now = 1_700_000_000_000;

  const blank = {
    editingId: null, grade: 3, title: '  ', minutes: 15,
    questions: [{ question: '', options: ['', '', '', ''], correctIndex: -1, explanation: '' }]
  };
  assert.equal(hasMeaningfulLessonDraft(blank), false);
  assert.equal(hasMeaningfulLessonDraft({
    ...blank,
    questions: [{ question: '', options: ['', '', '', ''], correctIndex: -1, explanation: '', imageUrl: 'https://example.com/a.png' }]
  }), true);
  assert.equal(saveLessonDraft(blank, storage, now), false);
  assert.equal(loadLessonDraft(storage, now), null);

  const meaningful = {
    editingId: 'lop-4-bai-moi',
    editingMeta: { id: 'lop-4-bai-moi', lessonTitle: 'Bài mới', authorName: 'Cô Lan', hidden: false },
    grade: 4,
    title: 'Bài mới sửa',
    minutes: 10,
    questions: [{ question: 'Câu 1?', options: ['A', 'B', 'C', 'D'], correctIndex: 0, explanation: '' }]
  };
  assert.equal(saveLessonDraft(meaningful, storage, now), true);
  const restored = loadLessonDraft(storage, now + 3600_000);
  assert.equal(restored.title, 'Bài mới sửa');
  assert.equal(restored.editingMeta.authorName, 'Cô Lan');

  assert.equal(loadLessonDraft(storage, now + 8 * 24 * 3600 * 1000), null);
  clearLessonDraft(storage);
  assert.equal(loadLessonDraft(storage, now), null);
});
