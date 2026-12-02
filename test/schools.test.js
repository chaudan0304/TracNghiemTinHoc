import test from 'node:test';
import assert from 'node:assert/strict';
import { createTeacherHandler } from '../api/teacher.js';
import { createSubmitHandler } from '../api/submit.js';
import { createSchoolsHandler } from '../api/schools.js';
import { teacherSessionToken } from '../lib/teacher-auth.js';
import { ensureSchoolsOnce } from '../lib/schools.js';
import { ensureTable, ensureTableOnce } from '../lib/server.js';
import { ensureTeacherAccounts } from '../lib/teacher-accounts.js';
import { handleTeacherAccounts } from '../lib/teacher-accounts.js';
import { seedLesson, seedCatalog } from './seed-fixtures.js';

process.env.SESSION_SECRET = 'school-tests-secret';
process.env.ADMIN_PASSWORD = 'school-tests-password';
const version = '123e4567-e89b-42d3-a456-426614174023';
function response() {
  return { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
}
const admin = { cookie: 'teacher_session=' + teacherSessionToken('admin') };

test('legacy attempts and teacher accounts receive the Quynh Loc default through additive schema changes', async () => {
  const queries = [];
  const sql = async (parts, ...values) => { queries.push({ text: parts.join('?'), values }); return []; };
  await ensureTable(sql);
  await ensureTeacherAccounts(sql);
  assert.equal(queries.filter(q => /ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'quynh-loc'/.test(q.text)).length, 2);
  assert.ok(queries.some(q => /ADD COLUMN IF NOT EXISTS academic_year text/.test(q.text)));
  assert.ok(queries.some(q => q.values.includes('Trường Tiểu học Quỳnh Lộc')));
  assert.ok(queries.every(q => !/DELETE FROM|UPDATE quiz_attempts|SET score|DROP TABLE/.test(q.text)));
});

test('every result read scopes the selected school before aggregating or paginating', async () => {
  for (const suffix of [
    'lessonId=lop-4-bai-6', 'lessonId=lop-4-bai-6&type=classes',
    'lessonId=lop-4-bai-6&stats=1', 'lessonId=lop-4-bai-6&questionStats=1',
    'type=ranking', 'type=ranking&mode=student&className=4A1',
    'type=student-attempts&studentName=An&className=4A1',
    'type=attempt-detail&attemptId=' + version,
    'type=gradebook&grade=4',
    'type=academic-years',
    'type=student-history'
  ]) {
    let scopedQueries = 0;
    const sql = async (parts, ...values) => {
      const query = parts.join('?');
      if (query.includes('FROM quiz_lessons')) {
        return query.includes('WHERE') ? [{ lesson: seedLesson('lop-4-bai-6') }] : seedCatalog();
      }
      if (query.includes('FROM quiz_attempts') || query.includes('FROM quiz_student_history')) {
        assert.match(query, /school_id/);
        assert.ok(values.includes('school-b'), suffix);
        scopedQueries++;
      }
      if (query.includes('WHERE id = ?') && query.includes('FROM quiz_attempts')) {
        return [{ id: version, lesson_id: 'lop-4-bai-6', student_name: 'An', class_name: '4A1', answers: [], correct_count: 0, total_questions: 20, score: 0 }];
      }
      if (query.includes('AS total,')) return [{ total: 0, avg: 0, max: 0, good_count: 0 }];
      return [];
    };
    const result = response();
    await createTeacherHandler(() => sql, async () => {})({
      method: 'GET', url: '/api/teacher?' + suffix + '&schoolId=school-b', headers: admin
    }, result);
    assert.equal(result.code, 200, suffix);
    assert.equal(scopedQueries, 1, suffix);
  }
});

test('teacher cannot read, edit or administer another school with the same class name', async () => {
  let dataQueries = 0;
  const sql = async parts => {
    if (parts.join('?').includes('FROM teacher_accounts')) return [{
      active: true, session_version: version, school_id: 'school-a', additional_school_ids: ['school-b'], classes: ['4A1'], can_edit_students: true
    }];
    dataQueries++;
    return [];
  };
  const handler = createTeacherHandler(() => sql, async () => {});
  const headers = { cookie: 'teacher_session=' + teacherSessionToken('gv.an', version) };
  for (const request of [
    { method: 'GET', url: '/api/teacher?lessonId=lop-4-bai-6&className=4A1&schoolId=school-b' },
    { method: 'POST', body: { action: 'edit-student', schoolId: 'school-b', sourceName: 'An', targetName: 'An mới', className: '4A1', targetClass: '4A1' } },
    { method: 'POST', body: { action: 'create-school', name: 'Trường khác' } },
    { method: 'POST', body: { action: 'update-school', id: 'school-a', name: 'Trường sửa', active: true } },
    { method: 'POST', body: { action: 'migrate-schools' } }
  ]) {
    const result = response();
    await handler({ ...request, headers }, result);
    assert.equal(result.code, 403);
  }
  assert.equal(dataQueries, 0);
});

test('a teacher sees and edits results only for assigned classes in the selected teaching school', async () => {
  let scopedReads = 0;
  const sql = async (parts, ...values) => {
    const query = parts.join('?');
    if (query.includes('FROM teacher_accounts')) return [{
      active: true, session_version: version, school_id: 'school-a', classes: ['4A1'], can_edit_students: true,
      additional_school_ids: ['school-b', 'school-c'], additional_school_classes: { 'school-b': ['5A2'] }
    }];
    if (query.includes('FROM quiz_attempts')) {
      scopedReads++;
      const emptySchool = values.includes('school-c');
      assert.ok(values.includes(emptySchool ? '[]' : '["5A2"]'));
      assert.ok(emptySchool || values.includes('school-b'));
      assert.match(query, /jsonb_exists/);
    }
    return [];
  };
  const handler = createTeacherHandler(() => sql, async () => {});
  const headers = { cookie: 'teacher_session=' + teacherSessionToken('gv.an', version) };
  const send = async (method, url, body) => {
    const res = response();
    await handler({ method, url, body, headers }, res);
    return res.code;
  };
  assert.equal(await send('GET', '/api/teacher?lessonId=lop-4-bai-6&className=5A2&schoolId=school-b'), 200);
  assert.equal(await send('GET', '/api/teacher?lessonId=lop-4-bai-6&className=4A1&schoolId=school-b'), 403);
  assert.equal(await send('GET', '/api/teacher?lessonId=lop-4-bai-6&schoolId=school-c'), 200);
  assert.equal(await send('GET', '/api/teacher?type=academic-years&schoolId=school-c'), 200);
  assert.equal(await send('GET', '/api/teacher?lessonId=lop-4-bai-6&className=5A2&schoolId=school-c'), 403);
  assert.equal(await send('GET', '/api/teacher?lessonId=lop-4-bai-6&schoolId=school-other'), 403);
  assert.equal(await send('POST', '/api/teacher', { action: 'edit-student', schoolId: 'school-b',
    sourceName: 'An', targetName: 'An moi', className: '5A2', targetClass: '4A1' }), 403);
  assert.equal(await send('POST', '/api/teacher', { action: 'edit-student', schoolId: 'school-c',
    sourceName: 'An', targetName: 'An moi', className: '5A2', targetClass: '5A2' }), 403);
  assert.equal(scopedReads, 3);
});

test('teachers save their own class list for one granted school, including schools with no classes yet', async () => {
  const account = {
    active: true, session_version: version, school_id: 'school-a', classes: ['4A1'],
    additional_school_ids: ['school-b', 'school-c'], additional_school_classes: { 'school-c': ['5A2'] }
  };
  let writes = 0;
  const sql = async (parts, ...values) => {
    const query = parts.join('?');
    if (query.includes('FROM teacher_accounts')) return [account];
    if (query.includes('UPDATE teacher_accounts')) {
      writes++;
      assert.match(query, /WHERE username = \? AND session_version = \? AND active/);
      assert.ok(values.includes('gv.an'));
      assert.ok(values.includes(version));
      const schoolId = values.find(value => account.additional_school_ids.includes(value) || value === account.school_id);
      assert.match(query, schoolId === account.school_id ? /AND COALESCE/ : /ANY\(additional_school_ids\)/);
      const classes = JSON.parse(values.find(value => typeof value === 'string' && value.startsWith('[')));
      if (schoolId === account.school_id) account.classes = classes;
      else if (classes.length) account.additional_school_classes[schoolId] = classes;
      else delete account.additional_school_classes[schoolId];
      return [{ username: 'gv.an' }];
    }
    return [];
  };
  const handler = createTeacherHandler(() => sql, async () => {});
  const headers = { cookie: 'teacher_session=' + teacherSessionToken('gv.an', version) };
  const send = async (request, requestHeaders = headers) => {
    const res = response();
    await handler({ ...request, headers: requestHeaders }, res);
    return res;
  };
  const save = (schoolId, classes, extra, requestHeaders) => send({ method: 'POST',
    body: { action: 'update-teaching-classes', schoolId, classes, ...extra } }, requestHeaders);
  const read = (schoolId, className) => send({ method: 'GET',
    url: '/api/teacher?type=student-attempts&studentName=An&schoolId=' + schoolId + '&className=' + className });

  assert.equal((await save('school-other', ['4A1'])).code, 403);
  assert.equal((await save('ALL', ['4A1'])).code, 400);
  assert.equal((await save('school-b', [''])).code, 400);
  assert.equal((await save('school-b', ['4A1'], { username: 'gv.other' })).code, 400);
  assert.equal((await save('school-b', ['4A1'], {}, admin)).code, 403);
  assert.equal((await save('school-b', ['4A1'], {}, {})).code, 401);
  assert.equal(writes, 0);

  assert.equal((await read('school-b', '4A2')).code, 403);
  const added = await save('school-b', [' 4a2 ', '4A2']);
  assert.equal(added.code, 200);
  assert.deepEqual(added.body, { schoolId: 'school-b', classes: ['4A2'] });
  assert.deepEqual(account.classes, ['4A1']);
  assert.deepEqual(account.additional_school_classes, { 'school-b': ['4A2'], 'school-c': ['5A2'] });
  assert.equal((await read('school-b', '4A2')).code, 200);
  assert.equal((await read('school-b', '4A1')).code, 403);

  assert.equal((await save('school-a', ['3A1'])).code, 200);
  assert.deepEqual(account.classes, ['3A1']);
  assert.equal((await read('school-a', '4A1')).code, 403);
  assert.equal((await read('school-a', '3A1')).code, 200);
  assert.equal((await save('school-b', [])).code, 200);
  assert.deepEqual(account.additional_school_classes, { 'school-c': ['5A2'] });
  assert.deepEqual(account.additional_school_ids, ['school-b', 'school-c']);
  assert.equal((await read('school-b', '4A2')).code, 403);
  assert.equal(writes, 3);
});

test('account updates store the selected school and keep passwords when left unchanged', async () => {
  let update;
  const sql = async (parts, ...values) => {
    const query = parts.join('?');
    if (query.includes('FROM quiz_schools WHERE id = ANY')) return values[0].filter(id => id !== 'unknown').map(id => ({ id }));
    if (query.includes('UPDATE teacher_accounts')) { update = { query, values }; return [{ username: 'gv.an' }]; }
    return [];
  };
  const body = { action: 'update-account', username: 'gv.an', subject: 'Tin học', schoolId: 'school-b', additionalSchoolIds: ['school-c', 'school-c'],
    additionalSchoolClasses: { 'school-c': ['5a1', '5A1'] },
    classes: ['3a1'], active: true, canEditStudents: false, displayName: 'Giáo viên A' };
  const saved = response();
  await handleTeacherAccounts({ method: 'POST', body }, saved, sql);
  assert.equal(saved.code, 200);
  assert.match(update.query, /school_id = COALESCE/);
  assert.ok(update.values.includes('school-b'));
  assert.match(update.query, /additional_school_ids = array_remove/);
  assert.ok(update.values.some(value => Array.isArray(value) && value.join() === 'school-c'));
  assert.ok(update.values.includes('["3A1"]'));
  assert.ok(update.values.includes('{"school-c":["5A1"]}'));
  assert.match(update.query, /password_hash = COALESCE/);
  update = null;
  const unknown = response();
  await handleTeacherAccounts({ method: 'POST', body: { ...body, schoolId: 'unknown' } }, unknown, sql);
  assert.equal(unknown.code, 400);
  assert.equal(update, null);
  const invalidAdditional = response();
  await handleTeacherAccounts({ method: 'POST', body: { ...body, additionalSchoolIds: ['unknown'] } }, invalidAdditional, sql);
  assert.equal(invalidAdditional.code, 400);
  assert.equal(update, null);
  const removed = response();
  await handleTeacherAccounts({ method: 'POST', body: { ...body, additionalSchoolIds: [], additionalSchoolClasses: {} } }, removed, sql);
  assert.equal(removed.code, 200);
  assert.ok(update.values.some(value => Array.isArray(value) && value.length === 0));
});

test('student list returns active schools while school edits preserve stable identifiers', async () => {
  const calls = [];
  const sql = async (parts, ...values) => {
    const query = parts.join('?');
    calls.push({ query, values });
    if (query.includes('SELECT id, name, levels FROM quiz_schools')) {
      assert.match(query, /WHERE active = true/);
      return [{ id: 'school-a', name: 'Trường A', levels: ['primary'] }];
    }
    if (query.includes('UPDATE quiz_schools')) return [{ id: 'school-a', name: 'Trường đổi tên', active: false }];
    return [];
  };
  const publicResult = response();
  await createSchoolsHandler(() => sql)({ method: 'GET' }, publicResult);
  assert.equal(publicResult.code, 200);
  assert.deepEqual(publicResult.body.schools, [{ id: 'school-a', name: 'Trường A', levels: ['primary'] }]);
  const updated = response();
  await createTeacherHandler(() => sql, async () => {})({
    method: 'POST', headers: admin, body: { action: 'update-school', id: 'school-a', name: 'Trường đổi tên', active: false, levels: ['middle', 'high'] }
  }, updated);
  assert.equal(updated.code, 200);
  const mutation = calls.find(q => q.query.includes('UPDATE quiz_schools SET name'));
  assert.match(mutation.query, /WHERE id = \?/);
  assert.deepEqual(mutation.values, ['Trường đổi tên', false, ['middle', 'high'], 'school-a']);
});

test('retry cannot reuse an attempt id under another school and unavailable schools reject new submissions', async () => {
  const body = { id: version, lessonId: 'lop-4-bai-6', name: 'An', className: '4A1', schoolId: 'school-b', answers: [] };
  let active = true;
  let inserts = 0;
  const sql = async (parts, ...values) => {
    const query = parts.join('?');
    if (query.includes('FROM quiz_lessons')) return [{ lesson: seedLesson(values[0]) }];
    if (query.includes('FROM quiz_schools')) return active ? [{ id: 'school-b' }] : [];
    if (query.includes('INSERT INTO submission_limits')) return [{ attempts: 1 }];
    if (query.includes('INSERT INTO quiz_attempts')) { inserts++; assert.equal(values.at(-1), 'school-b'); return []; }
    if (query.includes('SELECT lesson_id')) return [{ ...body, lesson_id: body.lessonId, student_name: 'An', class_name: '4A1', school_id: 'school-a' }];
    throw new Error('Unexpected query');
  };
  const handler = createSubmitHandler(() => sql, async () => {});
  const retry = response();
  await handler({ method: 'POST', body }, retry);
  assert.equal(retry.code, 409);
  active = false;
  const unavailable = response();
  await handler({ method: 'POST', body: { ...body, id: '123e4567-e89b-42d3-a456-426614174024' } }, unavailable);
  assert.equal(unavailable.code, 400);
  assert.equal(unavailable.body.error, 'SCHOOL_NOT_AVAILABLE');
  assert.equal(inserts, 1);
});

test('schema ensureOnce helpers cache successful initialization per client and recover on errors', async () => {
  let failOnce = true;
  let calls = 0;
  const sql = async () => {
    calls++;
    if (failOnce) { failOnce = false; throw new Error('transient'); }
    return [];
  };
  await assert.rejects(ensureSchoolsOnce(sql), /transient/);
  const afterFailure = calls;
  await Promise.all([ensureSchoolsOnce(sql), ensureSchoolsOnce(sql)]);
  const afterSuccess = calls;
  await ensureSchoolsOnce(sql);
  assert.equal(calls, afterSuccess);
  assert.ok(afterSuccess > afterFailure);

  let tableCalls = 0;
  const tableSql = async () => { tableCalls++; return []; };
  await Promise.all([ensureTableOnce(tableSql), ensureTableOnce(tableSql)]);
  const firstRun = tableCalls;
  await ensureTableOnce(tableSql);
  assert.equal(tableCalls, firstRun);
});

test('multi-school teacher reads ALL assigned schools at once while isolating classes and rejecting ALL mutations', async () => {
  const queries = [];
  const sql = async (parts, ...values) => {
    const query = parts.join('?');
    if (query.includes('FROM teacher_accounts')) {
      return [{
        active: true,
        session_version: version,
        school_id: 'school-a',
        classes: ['4A1'],
        can_edit_students: true,
        additional_school_ids: ['school-b', 'school-c'],
        additional_school_classes: { 'school-b': ['5A2'] }
      }];
    }
    if (query.includes('FROM quiz_lessons') && query.includes('WHERE')) {
      return [{ lesson: seedLesson('lop-4-bai-6') }];
    }
    if (query.includes('FROM quiz_lessons')) return seedCatalog();
    queries.push({ query, values });
    if (query.includes('WITH student_agg AS')) {
      assert.match(query, /ROW_NUMBER\(\) OVER \(\s*ORDER BY avg_score DESC, ranking_avg_time_seconds ASC NULLS LAST, student_name ASC, class_name ASC, school_id ASC\s*\)/);
      return [{
        total: 1, good: 1, fair: 0, pass: 0, low: 0,
        students: [{ school_id: 'school-b', student_name: 'Bình', class_name: '5A2', completed_lessons: 5, total_attempts: 5, avg_score: 9.5, max_score: 10, avg_time_seconds: 120, latest_submission: '2026-11-29T10:00:00Z' }]
      }];
    }
    if (query.includes('COUNT(DISTINCT student_name)::int')) {
      return [{ school_id: 'school-b', class_name: '5A2', student_count: 10, completed_lessons: 5, total_attempts: 15, avg_score: 8.8, max_score: 10, good_count: 10, latest_submission: '2026-11-29T10:00:00Z' }];
    }
    if (query.includes('SELECT DISTINCT school_id, class_name')) {
      return [{ school_id: 'school-a', class_name: '4A1' }, { school_id: 'school-b', class_name: '5A2' }];
    }
    if (query.includes('SELECT id, school_id, lesson_id') && query.includes('WHERE id =')) {
      return [{ id: version, school_id: 'school-b', lesson_id: 'lop-4-bai-6', student_name: 'Bình', class_name: '5A2', answers: [], correct_count: 10, total_questions: 20, score: 5, submitted_at: '2026-11-29T10:00:00Z' }];
    }
    if (query.includes('FROM quiz_student_history')) {
      return [{ id: '1', school_id: 'school-b', actor_username: 'admin', action: 'edit-student', previous_name: 'A', previous_class: '5A2', current_name: 'B', current_class: '5A2', attempt_count: 2 }];
    }
    return [];
  };

  const handler = createTeacherHandler(() => sql, async () => {});
  const teacherHeaders = { cookie: 'teacher_session=' + teacherSessionToken('gv.multi', version) };
  const send = async (method, url, body, headers = teacherHeaders) => {
    const res = response();
    await handler({ method, url, body, headers }, res);
    return res;
  };

  const years = await send('GET', '/api/teacher?type=academic-years&schoolId=ALL');
  assert.equal(years.code, 200);
  const yearScopeValues = queries.at(-1).values;
  assert.deepEqual(yearScopeValues[0], ['school-a', 'school-b']);
  assert.ok(yearScopeValues.includes(JSON.stringify({ 'school-a': ['4A1'], 'school-b': ['5A2'] })));

  assert.equal((await send('GET', '/api/teacher?lessonId=lop-4-bai-6&schoolId=ALL')).code, 200);
  assert.equal((await send('GET', '/api/teacher?lessonId=lop-4-bai-6&schoolId=ALL&className=4A1&classSchoolId=school-a')).code, 200);
  assert.equal((await send('GET', '/api/teacher?lessonId=lop-4-bai-6&schoolId=ALL&className=4A1&classSchoolId=school-b')).code, 403);
  assert.equal((await send('GET', '/api/teacher?lessonId=lop-4-bai-6&schoolId=ALL&classSchoolId=school-c')).code, 403);

  const classesRes = await send('GET', '/api/teacher?type=classes&lessonId=lop-4-bai-6&schoolId=ALL');
  assert.equal(classesRes.code, 200);
  assert.deepEqual(classesRes.body.scopedClasses, [
    { schoolId: 'school-a', className: '4A1' },
    { schoolId: 'school-b', className: '5A2' }
  ]);

  const classRank = await send('GET', '/api/teacher?type=ranking&schoolId=ALL');
  assert.equal(classRank.code, 200);
  assert.ok(classRank.body.gradeTotalsBySchool['school-a']);
  assert.ok(classRank.body.gradeTotalsBySchool['school-b']);
  assert.equal(classRank.body.classes[0].school_id, 'school-b');

  const studentRank = await send('GET', '/api/teacher?type=ranking&mode=student&offset=0&limit=50&schoolId=ALL');
  assert.equal(studentRank.code, 200);
  assert.equal(studentRank.body.students[0].school_id, 'school-b');

  const detail = await send('GET', `/api/teacher?type=attempt-detail&attemptId=${version}&schoolId=ALL`);
  assert.equal(detail.code, 200);
  assert.equal(detail.body.attempt.schoolId, 'school-b');

  assert.equal((await send('POST', '/api/teacher', { action: 'edit-student', schoolId: 'ALL', sourceName: 'An', targetName: 'An2', className: '4A1', targetClass: '4A1' })).code, 400);
  assert.equal((await send('DELETE', '/api/teacher', { id: version, schoolId: 'ALL' }, admin)).code, 400);

  const adminHistory = await send('GET', '/api/teacher?type=student-history&schoolId=ALL', null, admin);
  assert.equal(adminHistory.code, 200);
  assert.equal(adminHistory.body.entries[0].school_id, 'school-b');
});
