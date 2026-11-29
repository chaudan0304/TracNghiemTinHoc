import assert from 'node:assert/strict';
import test from 'node:test';
import { currentAcademicYear, parseAcademicYearFilter } from '../lib/academic-year.js';
import { createSubmitHandler } from '../api/submit.js';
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

test('currentAcademicYear computes Vietnam Aug-Jul boundaries accurately', () => {
  assert.equal(currentAcademicYear(new Date('2026-07-31T16:59:59.000Z')), '2025-2026');
  assert.equal(currentAcademicYear(new Date('2026-07-31T17:00:00.000Z')), '2026-2027');
  assert.equal(currentAcademicYear(new Date('2026-01-15T03:00:00.000Z')), '2025-2026');
  assert.equal(currentAcademicYear(new Date('2026-11-29T08:00:00.000Z')), '2026-2027');
});

test('parseAcademicYearFilter validates input and builds UTC+7 boundaries', () => {
  assert.equal(parseAcademicYearFilter(undefined), null);
  assert.equal(parseAcademicYearFilter(null), null);
  assert.equal(parseAcademicYearFilter(''), null);
  assert.equal(parseAcademicYearFilter('ALL'), null);

  assert.deepEqual(parseAcademicYearFilter('2025-2026'), {
    year: '2025-2026',
    start: '2025-07-31T17:00:00.000Z',
    end: '2026-07-31T17:00:00.000Z'
  });

  for (const invalid of ['2025-2027', '2025', 'bad-year', '2019-2020', '2101-2102', 2025]) {
    assert.throws(() => parseAcademicYearFilter(invalid), /INVALID_ACADEMIC_YEAR/);
  }
});

test('submission stores the current academic year before school_id', async () => {
  const id = '123e4567-e89b-42d3-a456-426614174011';
  let capturedValues;
  const sql = async (parts, ...values) => {
    const query = parts.join('?');
    if (query.includes('FROM quiz_schools')) return [{ id: values[0] }];
    if (query.includes('FROM quiz_lessons')) return [{ lesson: seedLesson(values[0]) }];
    if (query.includes('INSERT INTO submission_limits')) return [{ attempts: 1 }];
    if (query.includes('INSERT INTO quiz_attempts')) {
      capturedValues = values;
      return [{ id }];
    }
    throw new Error('Unexpected query: ' + query);
  };
  const handler = createSubmitHandler(() => sql, async () => {});
  const res = response();
  await handler({
    method: 'POST',
    body: { id, lessonId: 'lop-4-on-tap-may-tinh', name: 'An', className: '4A1', answers: [0, 2, 1, 2, 1] }
  }, res);
  assert.equal(res.code, 200);
  assert.equal(capturedValues[9], currentAcademicYear());
  assert.equal(capturedValues[10], 'quynh-loc');
});

test('teacher API lists academic years, validates year filters, and scopes reads and edits', async t => {
  const previous = { secret: process.env.SESSION_SECRET, admin: process.env.ADMIN_PASSWORD };
  process.env.SESSION_SECRET = 'year-test-secret';
  process.env.ADMIN_PASSWORD = 'year-test-admin-password';
  t.after(() => {
    if (previous.secret === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = previous.secret;
    if (previous.admin === undefined) delete process.env.ADMIN_PASSWORD; else process.env.ADMIN_PASSWORD = previous.admin;
  });

  const headers = { cookie: `teacher_session=${teacherSessionToken('admin')}` };
  const calls = [];
  const sql = async (parts, ...values) => {
    const query = parts.join('?');
    if (query.includes('FROM quiz_lessons')) return seedCatalog();
    calls.push({ query, values });
    if (query.includes('GROUP BY 1')) {
      return [{ academic_year: '2026-2027', attempt_count: 5 }, { academic_year: '2025-2026', attempt_count: 42 }];
    }
    if (query.includes('AS total,')) return [{ total: 10, avg: '8.2', max: '10', good_count: 4 }];
    return [];
  };
  sql.transaction = async build => {
    const queries = build((parts, ...values) => ({ text: parts.join('?'), values }));
    calls.push({ query: queries[2].text, values: queries[2].values });
    return [[], [], [{ updated_count: 2, target_exists: false, merged_count: 1 }]];
  };

  const handler = createTeacherHandler(() => sql, async () => {});

  const badGet = response();
  await handler({ method: 'GET', headers, url: '/api/teacher?lessonId=lop-4-bai-6&academicYear=2025-2027' }, badGet);
  assert.equal(badGet.code, 400);
  assert.equal(badGet.body.error, 'INVALID_ACADEMIC_YEAR');

  const badPost = response();
  await handler({
    method: 'POST', headers,
    body: { action: 'edit-student', academicYear: 'bad', sourceName: 'A', targetName: 'B', className: '4A1', targetClass: '4A1' }
  }, badPost);
  assert.equal(badPost.code, 400);
  assert.equal(calls.length, 0);

  const listYears = response();
  await handler({ method: 'GET', headers, url: '/api/teacher?type=academic-years' }, listYears);
  assert.equal(listYears.code, 200);
  assert.equal(listYears.body.currentYear, currentAcademicYear());
  assert.equal(listYears.body.years.length, 2);

  const start = '2025-07-31T17:00:00.000Z';
  const end = '2026-07-31T17:00:00.000Z';
  for (const url of [
    '/api/teacher?lessonId=lop-4-bai-6&academicYear=2025-2026',
    '/api/teacher?lessonId=lop-4-bai-6&stats=1&academicYear=2025-2026',
    '/api/teacher?type=ranking&academicYear=2025-2026',
    '/api/teacher?type=ranking&mode=student&academicYear=2025-2026',
    '/api/teacher?type=student-attempts&studentName=An&className=4A1&academicYear=2025-2026'
  ]) {
    const res = response();
    await handler({ method: 'GET', headers, url }, res);
    assert.equal(res.code, 200, url);
    const last = calls.at(-1);
    assert.ok(last.values.includes('2025-2026'), url);
    assert.ok(last.values.includes(start), url);
    assert.ok(last.values.includes(end), url);
  }

  const scopedEdit = response();
  await handler({
    method: 'POST', headers,
    body: { action: 'edit-student', academicYear: '2025-2026', sourceName: 'A', targetName: 'B', className: '4A1', targetClass: '4A1' }
  }, scopedEdit);
  assert.equal(scopedEdit.code, 200);
  assert.deepEqual(calls.at(-1).values.filter(v => v === '2025-2026').length, 4);

  const scopedMerge = response();
  await handler({
    method: 'POST', headers,
    body: { action: 'merge-students', academicYear: '2025-2026', sourceName: 'A', targetName: 'B', className: '4A1' }
  }, scopedMerge);
  assert.equal(scopedMerge.code, 200);
  assert.deepEqual(calls.at(-1).values.filter(v => v === '2025-2026').length, 4);
});
