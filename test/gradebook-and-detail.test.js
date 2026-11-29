import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAttemptReview } from '../lib/attempt-detail.js';
import { buildGradebookStudents, resolveGradebookCatalog } from '../lib/gradebook.js';
import { createTeacherHandler } from '../api/teacher.js';
import { teacherSessionToken } from '../lib/teacher-auth.js';
import { seedCatalog, seedLesson } from './seed-fixtures.js';

function response() {
  return {
    headers: {}, code: 200, body: null,
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('buildAttemptReview maps student choices, unanswered slots, images, and missing lessons', () => {
  const attempt = {
    id: '123e4567-e89b-42d3-a456-426614174099',
    lesson_id: 'lop-4-custom',
    student_name: 'Nguyễn An',
    class_name: '4A1',
    answers: [1, null, 2],
    correct_count: 1,
    total_questions: 3,
    score: '3.33',
    time_taken_seconds: 95,
    submitted_at: '2026-11-29T10:00:00Z'
  };
  const lesson = {
    id: 'lop-4-custom',
    grade: 4,
    lessonTitle: 'Bài kiểm tra',
    questions: [
      { question: 'Q1', imageUrl: 'https://example.com/a.png', options: ['A', 'B', 'C', 'D'], correctIndex: 1, explanation: 'Right' },
      { question: 'Q2', options: ['A', 'B', 'C', 'D'], correctIndex: 0, explanation: '' },
      { question: 'Q3', options: ['A', 'B', 'C', 'D'], correctIndex: 3, explanation: 'Wrong' }
    ]
  };

  const review = buildAttemptReview(attempt, lesson);
  assert.equal(review.lessonMissing, false);
  assert.equal(review.items[0].isCorrect, true);
  assert.equal(review.items[0].imageUrl, 'https://example.com/a.png');
  assert.equal(review.items[1].selectedIndex, null);
  assert.equal(review.items[1].isCorrect, false);
  assert.equal(review.items[2].selectedIndex, 2);
  assert.equal(review.items[2].isCorrect, false);

  const missing = buildAttemptReview(attempt, null);
  assert.equal(missing.lessonMissing, true);
  assert.deepEqual(missing.items, []);
});

test('gradebook helpers alias replaced lessons and aggregate max vs latest scores accurately', () => {
  const catalog = [
    { id: 'lop-5-bai-1', grade: 5, lessonTitle: 'Bài 1 (cũ)', hidden: false, replacedByLessonId: 'lop-5-bai-1-v2' },
    { id: 'lop-5-bai-1-v2', grade: 5, lessonTitle: 'Bài 1', hidden: false, replacesLessonId: 'lop-5-bai-1' },
    { id: 'lop-5-bai-2', grade: 5, lessonTitle: 'Bài 2', hidden: false },
    { id: 'lop-5-hidden', grade: 5, lessonTitle: 'Ẩn', hidden: true }
  ];
  const resolved = resolveGradebookCatalog(catalog, '5');
  assert.deepEqual(resolved.selectedIds, ['lop-5-bai-1-v2', 'lop-5-bai-2']);
  assert.deepEqual(resolved.aliasMap, { 'lop-5-bai-1': 'lop-5-bai-1-v2' });

  const records = [
    { student_name: 'Bình', class_name: '5A2', lesson_id: 'lop-5-bai-1-v2', max_score: 9.5, latest_score: 8.0 },
    { student_name: 'An', class_name: '5A1', lesson_id: 'lop-5-bai-1-v2', max_score: 10, latest_score: 7.5 },
    { student_name: 'An', class_name: '5A1', lesson_id: 'lop-5-bai-2', max_score: 8, latest_score: 8 }
  ];
  const maxRows = buildGradebookStudents(records, resolved.selectedLessons, 'max');
  assert.equal(maxRows[0].studentName, 'An');
  assert.equal(maxRows[0].completedCount, 2);
  assert.equal(maxRows[0].averageScore, 9);
  assert.equal(maxRows[1].averageScore, 9.5);

  const latestRows = buildGradebookStudents(records, resolved.selectedLessons, 'latest');
  assert.equal(latestRows[0].averageScore, 7.75);
});

test('teacher API serves attempt-detail and gradebook with strict scope and validation', async t => {
  const previous = { secret: process.env.SESSION_SECRET, admin: process.env.ADMIN_PASSWORD };
  process.env.SESSION_SECRET = 'detail-gradebook-secret';
  process.env.ADMIN_PASSWORD = 'detail-gradebook-admin';
  t.after(() => {
    if (previous.secret === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = previous.secret;
    if (previous.admin === undefined) delete process.env.ADMIN_PASSWORD; else process.env.ADMIN_PASSWORD = previous.admin;
  });

  const version = '123e4567-e89b-42d3-a456-426614174023';
  const teacherHeaders = { cookie: `teacher_session=${teacherSessionToken('gv.an', version)}` };
  const adminHeaders = { cookie: `teacher_session=${teacherSessionToken('admin')}` };

  const lesson4 = seedLesson('lop-4-bai-6');
  const sql = async (parts, ...values) => {
    const query = parts.join('?');
    if (query.includes('FROM teacher_accounts')) {
      return [{ active: true, session_version: version, school_id: 'school-a', classes: ['4A1'], can_edit_students: false }];
    }
    if (query.includes('FROM quiz_lessons') && query.includes('WHERE id =')) {
      return [{ lesson: lesson4 }];
    }
    if (query.includes('FROM quiz_lessons')) {
      return seedCatalog();
    }
    if (query.includes('FROM quiz_attempts') && query.includes('WHERE id =')) {
      if (values[0] !== version) return [];
      return [{
        id: version,
        lesson_id: 'lop-4-bai-6',
        student_name: 'Minh Khôi',
        class_name: '4A1',
        answers: lesson4.questions.map(q => q.correctIndex),
        correct_count: lesson4.questions.length,
        total_questions: lesson4.questions.length,
        score: 10,
        time_taken_seconds: 120,
        submitted_at: '2026-11-29T10:00:00Z'
      }];
    }
    if (query.includes('MAX(score)::float AS max_score')) {
      assert.ok(values.includes('["4A1"]'));
      return [{ student_name: 'Minh Khôi', class_name: '4A1', lesson_id: 'lop-4-bai-6', max_score: 10, latest_score: 9.5 }];
    }
    assert.fail('Unexpected query: ' + query);
  };

  const handler = createTeacherHandler(() => sql, async () => {});

  const badDetail = response();
  await handler({ method: 'GET', headers: adminHeaders, url: '/api/teacher?type=attempt-detail&attemptId=bad' }, badDetail);
  assert.equal(badDetail.code, 400);

  const okDetail = response();
  await handler({ method: 'GET', headers: teacherHeaders, url: `/api/teacher?type=attempt-detail&attemptId=${version}` }, okDetail);
  assert.equal(okDetail.code, 200);
  assert.equal(okDetail.body.items.length, 20);
  assert.equal(okDetail.body.items[0].isCorrect, true);

  const forbiddenGradebook = response();
  await handler({ method: 'GET', headers: teacherHeaders, url: '/api/teacher?type=gradebook&grade=4&className=4A2' }, forbiddenGradebook);
  assert.equal(forbiddenGradebook.code, 403);

  const scopedTeacherGradebook = response();
  await handler({
    method: 'GET',
    headers: teacherHeaders,
    url: '/api/teacher?type=gradebook&grade=4&className=ALL&scoring=latest&lessonIds=lop-4-bai-6'
  }, scopedTeacherGradebook);
  assert.equal(scopedTeacherGradebook.code, 200);
  assert.equal(scopedTeacherGradebook.body.students[0].averageScore, 9.5);
});

test('gradebook supports multi-school lesson scopes and separates same-named classes across schools', () => {
  const catalog = [
    { id: 'lop-4-global', grade: 4, lessonTitle: 'Bài chung', hidden: false },
    { id: 'lop-4-ab', grade: 4, lessonTitle: 'Bài A+B', hidden: false, schoolIds: ['school-a', 'school-b'] },
    { id: 'lop-4-c', grade: 4, lessonTitle: 'Bài riêng C', hidden: false, schoolId: 'school-c' }
  ];
  const resolved = resolveGradebookCatalog(catalog, '4', null, ['school-a', 'school-b']);
  assert.deepEqual(resolved.selectedIds, ['lop-4-global', 'lop-4-ab']);

  const students = buildGradebookStudents([
    { school_id: 'school-a', student_name: 'Nguyễn An', class_name: '4A1', lesson_id: 'lop-4-global', max_score: 10, latest_score: 10 },
    { school_id: 'school-b', student_name: 'Nguyễn An', class_name: '4A1', lesson_id: 'lop-4-global', max_score: 7.5, latest_score: 7.5 }
  ], resolved.selectedLessons, 'max');
  assert.equal(students.length, 2);
  assert.deepEqual(students.map(s => [s.schoolId, s.averageScore]), [['school-a', 10], ['school-b', 7.5]]);
});
