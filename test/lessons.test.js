import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { createLessonsHandler } from '../api/lessons.js';
import { createSubmitHandler } from '../api/submit.js';
import { normalizeNewLessons, normalizeQuestionImageUrl } from '../lib/lesson-input.js';
import { summarizeQuestionResponses } from '../lib/question-stats.js';
import { teacherSessionToken } from '../lib/teacher-auth.js';
import { createLessonTemplate, readLessonWorkbook } from '../ui/lesson-workbook.js';

const input = {
  grade: 4, title: 'Bài tập về bàn phím', minutes: 10,
  questions: [{ question: 'Đâu là phím cách?', options: ['Space', 'Enter', 'Shift', 'Tab'], correctIndex: 0, explanation: '' }]
};

function response() {
  return {
    setHeader() {},
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; }
  };
}

test('new lessons validate grade, answers, and duplicates before insertion', () => {
  const [lesson] = normalizeNewLessons([input]);
  assert.equal(lesson.id, 'lop-4-bai-tap-ve-ban-phim');
  assert.equal(lesson.timeLimitSeconds, 600);
  assert.equal(lesson.questions[0].correctIndex, 0);
  const [high] = normalizeNewLessons([{ ...input, title: 'A'.repeat(120), grade: 12 }]);
  assert.match(high.id, /^lop-12-/);
  assert.equal(high.id.length, 64);
  assert.throws(() => normalizeNewLessons([input, input]), /trùng/);
  assert.throws(() => normalizeNewLessons([{ ...input, grade: 2 }]), /khối/i);
  assert.throws(() => normalizeNewLessons([{ ...input, questions: [{ ...input.questions[0], correctIndex: 4 }] }]), /đáp án/i);
});

test('lesson API publishes question text without answer keys and protects creation', async t => {
  const previous = process.env.SESSION_SECRET;
  process.env.ADMIN_PASSWORD = 'test-admin-password';
  t.after(() => { delete process.env.ADMIN_PASSWORD; });
  process.env.SESSION_SECRET = 'test-lessons-secret';
  t.after(() => {
    if (previous === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previous;
  });
  const [lesson] = normalizeNewLessons([input]);
  let writes = 0;
  const sql = async (parts, ...values) => {
    if (parts.join('').includes('INSERT INTO quiz_lessons')) {
      writes++;
      assert.deepEqual(JSON.parse(values[0]), [{ ...lesson, authorName: 'Admin' }]);
      return [{ id: lesson.id }];
    }
    return [{ lesson }];
  };
  const handler = createLessonsHandler(() => sql);
  const detail = response();
  await handler({ method: 'GET', url: '/api/lessons?id=' + lesson.id }, detail);
  assert.equal(detail.code, 200);
  assert.deepEqual(detail.body.questions, [{ question: 'Đâu là phím cách?', options: ['Space', 'Enter', 'Shift', 'Tab'] }]);

  const create = { method: 'POST', headers: {}, body: { lessons: [input] } };
  const unauthorized = response();
  await handler(create, unauthorized);
  assert.equal(unauthorized.code, 401);
  assert.equal(writes, 0);

  const created = response();
  create.headers.cookie = 'teacher_session=' + teacherSessionToken('admin');
  await handler(create, created);
  assert.equal(created.code, 201);
  assert.equal(writes, 1);
  assert.deepEqual(created.body.ids, [lesson.id]);
});

test('lessons use the signed-in teacher name and ignore author fields in the request', async t => {
  const previous = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = 'author-test-secret';
  t.after(() => {
    if (previous === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previous;
  });
  const username = 'gv.an';
  const version = '123e4567-e89b-42d3-a456-426614174023';
  let displayName = 'Nguyễn Văn An';
  let stored;
  const sql = async (parts, ...values) => {
    const query = parts.join('?');
    if (query.includes('FROM teacher_accounts')) {
      return [{ display_name: displayName, active: true, classes: [], session_version: version }];
    }
    if (query.includes('FROM quiz_schools')) return values[0].map(id => ({ id }));
    if (query.includes('INSERT INTO quiz_lessons')) {
      stored = JSON.parse(values[0]);
      return stored.map(({ id }) => ({ id }));
    }
    return [{ lesson: stored[0] }];
  };
  const handler = createLessonsHandler(() => sql);
  const create = { method: 'POST', headers: { cookie: 'teacher_session=' + teacherSessionToken(username, version) },
    body: { authorName: 'Tên giả', lessons: [{ ...input, authorName: 'Tên giả' }, { ...input, title: 'Thực hành bàn phím' }] } };
  const added = response();
  await handler(create, added);
  assert.equal(added.code, 201);
  assert.deepEqual(stored.map(lesson => lesson.authorName), [displayName, displayName]);
  assert.equal(stored[0].lessonTitle, input.title);
  const detail = response();
  await handler({ method: 'GET', url: '/api/lessons?id=' + stored[0].id }, detail);
  assert.equal(detail.body.authorName, displayName);
  assert.equal(detail.body.lessonTitle, input.title);

  displayName = null;
  const fallback = response();
  await handler(create, fallback);
  assert.equal(fallback.code, 201);
  assert.ok(stored.every(lesson => lesson.authorName === username));
});

test('custom lessons can be managed, edited, hidden from students, and deleted only when unused', async t => {
  const settings = ['SESSION_SECRET', 'ADMIN_PASSWORD'];
  const previous = settings.map(name => process.env[name]);
  t.after(() => {
    settings.forEach((name, index) => {
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
    });
  });
  process.env.SESSION_SECRET = 'manage-lessons-secret';
  process.env.ADMIN_PASSWORD = 'manage-lessons-admin';

  const builtinRoot = normalizeNewLessons([{ ...input, grade: 5, title: 'Bài gốc hệ thống' }])[0];
  const builtin = {
    ...builtinRoot, id: builtinRoot.id + '-v2', lessonTitle: 'Bài gốc hệ thống (Bộ mới)',
    replacesLessonId: builtinRoot.id
  };
  builtinRoot.replacedByLessonId = builtin.id;
  const custom = {
    ...normalizeNewLessons([input])[0],
    authorName: 'Cô An',
    authorUsername: 'gv.an',
    schoolId: 'school-a'
  };
  const otherTeacherLesson = {
    ...normalizeNewLessons([{ ...input, title: 'Bài của người trùng tên' }])[0],
    authorName: custom.authorName,
    authorUsername: 'gv.khac',
    schoolId: 'school-b'
  };
  const sameSchoolLesson = {
    ...otherTeacherLesson,
    ...normalizeNewLessons([{ ...input, title: 'Bài của giáo viên cùng trường' }])[0],
    schoolId: 'school-a'
  };
  const sharedLesson = {
    ...custom,
    ...normalizeNewLessons([{ ...input, title: 'Bài dùng chung trước đây' }])[0],
    schoolId: null
  };
  const legacyLesson = {
    ...normalizeNewLessons([{ ...input, title: 'Bài cũ chỉ có tên hiển thị' }])[0],
    authorName: custom.authorName
  };
  const otherSystemLessons = [3, 4].map(grade => normalizeNewLessons([{
    ...input, grade, title: `Bài hệ thống lớp ${grade}`
  }])[0]);
  let hasAttempts = false;
  const store = new Map([builtinRoot, builtin, custom, otherTeacherLesson, sameSchoolLesson, sharedLesson, legacyLesson, ...otherSystemLessons].map(lesson => [lesson.id, lesson]));
  const sql = async (parts, ...values) => {
    const query = parts.join('?');
    if (query.includes('FROM teacher_accounts')) {
      return [{ active: true, session_version: '123e4567-e89b-42d3-a456-426614174023', classes: ['4A1'], school_id: 'school-a', display_name: 'Cô An', subject: 'Tin học' }];
    }
    if (query.includes('FROM quiz_schools')) return values[0].map(id => ({ id }));
    if (query.includes('ORDER BY position')) {
      return [...store.values()].map(item => ({
        id: item.id, grade: item.grade, lessonTitle: item.lessonTitle,
        authorName: item.authorName ?? null, authorUsername: item.authorUsername ?? null,
        hidden: Boolean(item.hidden), subjectBadge: item.subjectBadge,
        replacedByLessonId: item.replacedByLessonId, schoolId: item.schoolId,
        timeLimitSeconds: item.timeLimitSeconds, questionCount: item.questions.length
      }));
    }
    if (query.includes('SELECT document AS lesson FROM quiz_lessons')) {
      const found = store.get(values[0]);
      return found ? [{ lesson: found }] : [];
    }
    if (query.includes('UPDATE quiz_lessons SET document')) {
      const next = JSON.parse(values[0]);
      const id = values[1];
      if (!store.has(id)) return [];
      store.set(id, next);
      return [{ id }];
    }
    if (query.includes('DELETE FROM quiz_lessons')) {
      if (hasAttempts || !store.has(values[0])) return [];
      store.delete(values[0]);
      return [{ id: values[0] }];
    }
    if (query.includes('SELECT id FROM quiz_lessons WHERE id =')) {
      return store.has(values[0]) ? [{ id: values[0] }] : [];
    }
    assert.fail(query);
  };
  sql.transaction = async build => {
    const statements = build((parts, ...values) => ({ query: parts.join('?'), values }));
    const [, , archive, insert] = statements;
    assert.match(archive.query, /UPDATE quiz_lessons/);
    assert.match(insert.query, /INSERT INTO quiz_lessons/);
    const [document, oldId] = insert.values;
    const previous = store.get(oldId);
    if (previous.replacedByLessonId) return [[], [], [], []];
    const next = JSON.parse(document);
    for (const [id, item] of store) {
      if (id === oldId || item.replacedByLessonId === oldId) {
        store.set(id, { ...item, replacedByLessonId: next.id });
      }
    }
    store.set(next.id, next);
    return [[], [], [], [{ id: next.id }]];
  };

  const handler = createLessonsHandler(() => sql);
  const teacherCookie = { cookie: 'teacher_session=' + teacherSessionToken('gv.an', '123e4567-e89b-42d3-a456-426614174023') };
  const adminCookie = { cookie: 'teacher_session=' + teacherSessionToken('admin') };

  const send = async (method, url, body, headers = {}) => {
    const res = response();
    await handler({ method, url, body, headers }, res);
    return res;
  };

  // Only admin can edit the current system bank, and archived versions remain read-only.
  assert.equal((await send('PUT', '/api/lessons', { action: 'toggle-hidden', id: builtin.id, hidden: true }, teacherCookie)).code, 403);
  assert.equal((await send('DELETE', '/api/lessons?id=' + builtin.id, null, adminCookie)).code, 403);
  assert.equal((await send('GET', `/api/lessons?id=${builtin.id}&edit=1`, null, teacherCookie)).code, 403);
  assert.equal((await send('GET', `/api/lessons?id=${builtinRoot.id}&edit=1`, null, adminCookie)).code, 409);
  const adminList = await send('GET', '/api/lessons?manage=1', null, adminCookie);
  for (const lesson of otherSystemLessons) {
    assert.equal(adminList.body.lessons.find(item => item.id === lesson.id).editable, true);
    assert.equal((await send('GET', `/api/lessons?id=${lesson.id}&edit=1`, null, teacherCookie)).code, 403);
    const edit = await send('GET', `/api/lessons?id=${lesson.id}&edit=1`, null, adminCookie);
    assert.equal(edit.code, 200);
    assert.equal(edit.body.systemLesson, true);
    const saved = await send('PUT', '/api/lessons', {
      ...input, id: lesson.id, grade: lesson.grade, title: lesson.lessonTitle,
      questions: [{ ...input.questions[0], question: 'Câu hỏi đã sửa?' }]
    }, adminCookie);
    assert.equal(saved.code, 200);
    assert.match(saved.body.id, new RegExp(`^lop-${lesson.grade}-revision-`));
    assert.equal(store.get(saved.body.id).replacesLessonId, lesson.id);
    assert.deepEqual(store.get(lesson.id).questions, lesson.questions);
    assert.equal((await send('GET', `/api/lessons?id=${lesson.id}`)).body.redirectLessonId, saved.body.id);
  }
  const systemSummary = adminList.body.lessons.find(item => item.id === builtin.id);
  assert.equal(systemSummary.editable, true);
  assert.equal(systemSummary.systemLesson, true);
  assert.equal((await send('GET', `/api/lessons?id=${builtin.id}&edit=1`, null, adminCookie)).body.systemLesson, true);
  const systemInput = {
    ...input, id: builtin.id, grade: 5, title: builtin.lessonTitle,
    questions: [{ question: 'Phím nào xuống dòng?', options: ['Enter', 'Space', 'Shift', 'Tab'], correctIndex: 0 }]
  };
  assert.equal((await send('PUT', '/api/lessons', { ...systemInput, grade: 4 }, adminCookie)).code, 400);
  const updatedSystem = await send('PUT', '/api/lessons', systemInput, adminCookie);
  assert.equal(updatedSystem.code, 200);
  const currentSystemId = updatedSystem.body.id;
  assert.notEqual(currentSystemId, builtin.id);
  assert.equal(store.get(currentSystemId).replacesLessonId, builtinRoot.id);
  assert.equal(store.get(currentSystemId).questions[0].question, systemInput.questions[0].question);
  assert.deepEqual(store.get(builtin.id).questions, builtin.questions);
  assert.equal((await send('GET', `/api/lessons?id=${builtinRoot.id}`)).body.redirectLessonId, currentSystemId);
  assert.equal((await send('GET', `/api/lessons?id=${builtin.id}`)).body.redirectLessonId, currentSystemId);
  assert.equal((await send('PUT', '/api/lessons', systemInput, adminCookie)).code, 409);

  // Author can edit custom lesson and load edit details
  const teacherList = await send('GET', '/api/lessons?manage=1', null, teacherCookie);
  assert.deepEqual(teacherList.body.lessons.filter(item => item.editable).map(item => item.id), [custom.id]);
  assert.equal(teacherList.body.lessons.find(item => item.id === sameSchoolLesson.id).editable, false);
  for (const lesson of [otherTeacherLesson, sameSchoolLesson, sharedLesson, legacyLesson]) {
    const path = `/api/lessons?id=${lesson.id}&edit=1`;
    assert.equal(adminList.body.lessons.find(item => item.id === lesson.id).editable, true);
    assert.equal((await send('GET', path, null, adminCookie)).code, 200);
    assert.equal((await send('GET', path, null, teacherCookie)).code, 403);
    assert.equal((await send('PUT', '/api/lessons', { ...input, id: lesson.id }, teacherCookie)).code, 403);
  }
  const adminSave = await send('PUT', '/api/lessons', {
    ...input, id: otherTeacherLesson.id, title: 'Admin đã chỉnh câu hỏi'
  }, adminCookie);
  assert.equal(adminSave.code, 200);
  assert.equal(store.get(otherTeacherLesson.id).authorUsername, otherTeacherLesson.authorUsername);
  assert.equal(store.get(otherTeacherLesson.id).schoolId, otherTeacherLesson.schoolId);

  const detail = await send('GET', `/api/lessons?id=${custom.id}&edit=1`, null, teacherCookie);
  assert.equal(detail.code, 200);
  assert.equal(detail.body.questions[0].correctIndex, 0);

  const edited = await send('PUT', '/api/lessons', {
    id: custom.id, grade: 4, title: 'Bài tập về bàn phím (mới)', minutes: 20,
    questions: [{ question: 'Phím nào xuống dòng?', options: ['Enter', 'Space', 'Shift', 'Tab'], correctIndex: 0, explanation: 'Enter dùng để xuống dòng.' }]
  }, teacherCookie);
  assert.equal(edited.code, 200);
  assert.equal(store.get(custom.id).lessonTitle, 'Bài tập về bàn phím (mới)');

  // Hide from students while visible to manager
  assert.equal((await send('PUT', '/api/lessons', { action: 'toggle-hidden', id: custom.id, hidden: true }, teacherCookie)).code, 200);
  const publicList = await send('GET', '/api/lessons');
  assert.equal(publicList.body.lessons.some(item => item.id === custom.id), false);
  assert.equal((await send('GET', `/api/lessons?id=${custom.id}`)).code, 404);
  const managedList = await send('GET', '/api/lessons?manage=1', null, teacherCookie);
  assert.equal(managedList.body.lessons.find(item => item.id === custom.id).editable, true);
  assert.equal(managedList.body.lessons.find(item => item.id === custom.id).hidden, true);

  // Cannot delete when attempts exist, succeeds once unused
  hasAttempts = true;
  const blockedDelete = await send('DELETE', `/api/lessons?id=${custom.id}`, null, teacherCookie);
  assert.equal(blockedDelete.code, 409);
  assert.equal(blockedDelete.body.error, 'LESSON_HAS_ATTEMPTS');

  hasAttempts = false;
  assert.equal((await send('DELETE', `/api/lessons?id=${custom.id}`, null, teacherCookie)).code, 200);
  assert.equal(store.has(custom.id), false);
});

test('Excel template round-trips rows from multiple lessons and reports an invalid answer by row', async () => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await (await createLessonTemplate()).arrayBuffer());
  const sheet = workbook.getWorksheet('Câu hỏi');
  sheet.addRows([
    [4, 'Bàn phím', 10, 'Phím cách?', 'Space', 'Enter', 'Shift', 'Tab', 'A', ''],
    [3, 'Máy tính', 12, 'Thiết bị nghe âm thanh?', 'Loa', 'Chuột', 'Tủ', 'Ghế', 'Z', ''],
    [4, 'Bàn phím', 10, 'Phím xuống dòng?', 'Space', 'Enter', 'Shift', 'Tab', 'b', 'Dùng Enter.'],
    [10, 'Kiểu dữ liệu', 15, 'Đâu là số nguyên?', '3', '3.5', 'A', 'B', 'A', '']
  ]);
  const selectedFile = async () => new File([await workbook.xlsx.writeBuffer()], 'bai-hoc.xlsx');
  await assert.rejects(readLessonWorkbook(await selectedFile()), /Dòng 3: Đáp án đúng/);
  sheet.getCell('I3').value = 'A';
  const lessons = await readLessonWorkbook(await selectedFile());
  assert.deepEqual(lessons.map(lesson => [lesson.grade, lesson.minutes, lesson.questions.length]), [[4, 10, 2], [3, 12, 1], [10, 15, 1]]);
  assert.deepEqual(lessons[0].questions.map(question => question.correctIndex), [0, 1]);
});

test('question images validate safe sources, work with Excel hyperlinked URLs, and pass through API/stats', async () => {
  assert.equal(normalizeQuestionImageUrl('https://example.com/scratch.png'), 'https://example.com/scratch.png');
  assert.equal(normalizeQuestionImageUrl('/images/chuot.png'), '/images/chuot.png');
  assert.equal(normalizeQuestionImageUrl('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
  for (const unsafe of [
    'javascript:alert(1)',
    'http://example.com/insecure.png',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:text/html;base64,PGh0bWw+',
    '/images/../secret.png',
    'https://user:pass@example.com/a.png'
  ]) {
    assert.throws(() => normalizeQuestionImageUrl(unsafe), /Ảnh minh họa/);
  }

  const [lessonWithImg] = normalizeNewLessons([{
    ...input,
    title: 'Bài có hình ảnh',
    questions: [
      { ...input.questions[0], imageUrl: 'https://example.com/keyboard.png' },
      { question: 'Câu không có ảnh?', options: ['Một', 'Hai', 'Ba', 'Bốn'], correctIndex: 1, explanation: '' }
    ]
  }]);
  assert.equal(lessonWithImg.questions[0].imageUrl, 'https://example.com/keyboard.png');
  assert.equal('imageUrl' in lessonWithImg.questions[1], false);

  const stats = summarizeQuestionResponses(lessonWithImg, []);
  assert.equal(stats[0].imageUrl, 'https://example.com/keyboard.png');
  assert.equal('imageUrl' in stats[1], false);

  const handler = createLessonsHandler(() => async () => [{ lesson: lessonWithImg }]);
  const detail = response();
  await handler({ method: 'GET', url: '/api/lessons?id=' + lessonWithImg.id }, detail);
  assert.equal(detail.code, 200);
  assert.equal(detail.body.questions[0].imageUrl, 'https://example.com/keyboard.png');
  assert.equal('imageUrl' in detail.body.questions[1], false);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await (await createLessonTemplate()).arrayBuffer());
  const sheet = workbook.getWorksheet('Câu hỏi');
  sheet.addRow([
    4, 'Hình minh họa', 10, 'Đây là biểu tượng nào?', 'Word', 'Paint', 'Scratch', 'Excel',
    'C', 'Khối lệnh Scratch.',
    { text: 'https://example.com/cat.png', hyperlink: 'https://example.com/cat.png' }
  ]);
  const imported = await readLessonWorkbook(new File([await workbook.xlsx.writeBuffer()], 'hinh.xlsx'));
  assert.equal(imported[0].questions[0].imageUrl, 'https://example.com/cat.png');

  const legacyBook = new ExcelJS.Workbook();
  const legacySheet = legacyBook.addWorksheet('Câu hỏi');
  legacySheet.addRow(['Khối', 'Tên bài', 'Thời gian (phút)', 'Câu hỏi', 'Phương án A', 'Phương án B', 'Phương án C', 'Phương án D', 'Đáp án đúng', 'Giải thích']);
  legacySheet.addRow([3, 'Bài cũ 10 cột', 10, 'Phím nào xóa ký tự?', 'Backspace', 'Shift', 'Ctrl', 'Alt', 'A', '']);
  const legacyImported = await readLessonWorkbook(new File([await legacyBook.xlsx.writeBuffer()], 'cu.xlsx'));
  assert.equal(legacyImported[0].title, 'Bài cũ 10 cột');
});

test('custom lessons enforce school scoping on creation, listing, management, and submission', async t => {
  const settings = ['SESSION_SECRET', 'ADMIN_PASSWORD'];
  const previous = settings.map(name => process.env[name]);
  t.after(() => {
    settings.forEach((name, index) => {
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
    });
  });
  process.env.SESSION_SECRET = 'school-scope-secret';
  process.env.ADMIN_PASSWORD = 'school-scope-admin';

  const version = '123e4567-e89b-42d3-a456-426614174023';
  const stored = new Map();
  let additionalSchoolIds = ['school-c'];
  const globalLesson = normalizeNewLessons([{ ...input, title: 'Bài dùng chung' }])[0];
  stored.set(globalLesson.id, globalLesson);

  const sql = async (parts, ...values) => {
    const query = parts.join('?');
    if (query.includes('FROM teacher_accounts')) {
      return [{ active: true, session_version: version, school_id: 'school-a', additional_school_ids: additionalSchoolIds, classes: ['4A1'], display_name: 'Cô A' }];
    }
    if (query.includes('FROM quiz_schools')) {
      return ['school-a', 'school-b', 'school-c'].filter(id => values.flat().includes(id)).map(id => ({ id }));
    }
    if (query.includes('INSERT INTO quiz_lessons')) {
      const items = JSON.parse(values[0]);
      const author = values[1];
      for (const item of items) stored.set(item.id, author ? { ...item, authorUsername: author } : item);
      return items.map(({ id }) => ({ id }));
    }
    if (query.includes('ORDER BY position')) {
      return [...stored.values()].map(item => ({
        id: item.id, grade: item.grade, lessonTitle: item.lessonTitle,
        authorName: item.authorName ?? null, authorUsername: item.authorUsername ?? null,
        schoolId: item.schoolId ?? null, hidden: Boolean(item.hidden),
        subjectBadge: item.subjectBadge, timeLimitSeconds: item.timeLimitSeconds,
        questionCount: item.questions.length
      }));
    }
    if (query.includes('UPDATE quiz_lessons SET document')) {
      stored.set(values[1], JSON.parse(values[0]));
      return [{ id: values[1] }];
    }
    if (query.includes('SELECT document AS lesson FROM quiz_lessons')) {
      const found = stored.get(values[0]);
      return found ? [{ lesson: found }] : [];
    }
    assert.fail('Unexpected query: ' + query);
  };

  const lessonsHandler = createLessonsHandler(() => sql);
  const teacherHeaders = { cookie: 'teacher_session=' + teacherSessionToken('gv.a', version) };
  const adminHeaders = { cookie: 'teacher_session=' + teacherSessionToken('admin') };

  const sendLessons = async (method, url, body, headers = {}) => {
    const res = response();
    await lessonsHandler({ method, url, body, headers }, res);
    return res;
  };

  // Teacher cannot spoof another school, and created lessons pin to teacher's school
  assert.equal((await sendLessons('POST', '/api/lessons', { schoolId: 'school-b', lessons: [input] }, teacherHeaders)).code, 403);
  const createdTeacher = await sendLessons('POST', '/api/lessons', { lessons: [input] }, teacherHeaders);
  assert.equal(createdTeacher.code, 201);
  assert.equal(stored.get(createdTeacher.body.ids[0]).schoolId, 'school-a');

  const extraSchoolLesson = await sendLessons('POST', '/api/lessons', {
    schoolId: 'school-c', lessons: [{ ...input, title: 'Bài riêng trường C' }]
  }, teacherHeaders);
  assert.equal(extraSchoolLesson.code, 201);
  const extraSchoolLessonId = extraSchoolLesson.body.ids[0];
  assert.equal(stored.get(extraSchoolLessonId).schoolId, 'school-c');
  assert.equal((await sendLessons('POST', '/api/lessons', {
    schoolId: null, lessons: [{ ...input, title: 'Bài dùng chung trái quyền' }]
  }, teacherHeaders)).code, 400);
  const globalAdmin = await sendLessons('POST', '/api/lessons', {
    schoolId: null, lessons: [{ ...input, title: 'Bài chung do admin đăng' }]
  }, adminHeaders);
  assert.equal(globalAdmin.code, 201);
  assert.equal(stored.get(globalAdmin.body.ids[0]).schoolId, undefined);
  stored.delete(globalAdmin.body.ids[0]);

  const alternateSchoolEdit = await sendLessons('GET', `/api/lessons?id=${extraSchoolLessonId}&edit=1`, null, teacherHeaders);
  assert.equal(alternateSchoolEdit.code, 200);
  const saveToAssignedSchool = await sendLessons('PUT', '/api/lessons', {
    ...input, id: extraSchoolLessonId, title: 'Bài trường C đã sửa'
  }, teacherHeaders);
  assert.equal(saveToAssignedSchool.code, 200);
  assert.equal(stored.get(extraSchoolLessonId).schoolId, 'school-c');
  assert.equal((await sendLessons('PUT', '/api/lessons', {
    ...input, id: extraSchoolLessonId, schoolId: 'school-a'
  }, teacherHeaders)).code, 403);

  const publicC = await sendLessons('GET', '/api/lessons?schoolId=school-c');
  assert.ok(publicC.body.lessons.some(item => item.id === extraSchoolLessonId));
  const manageMain = await sendLessons('GET', '/api/lessons?manage=1&schoolId=school-a', null, teacherHeaders);
  assert.ok(!manageMain.body.lessons.some(item => item.id === extraSchoolLessonId));

  // Admin can scope a lesson strictly to school-b
  const createdAdmin = await sendLessons('POST', '/api/lessons', {
    schoolId: 'school-b',
    lessons: [{ ...input, title: 'Bài riêng trường B' }]
  }, adminHeaders);
  assert.equal(createdAdmin.code, 201);
  assert.equal(stored.get(createdAdmin.body.ids[0]).schoolId, 'school-b');

  // Public homepage listing filters by schoolId cleanly
  const listA = await sendLessons('GET', '/api/lessons?schoolId=school-a');
  assert.deepEqual(listA.body.lessons.map(item => item.id).sort(), [createdTeacher.body.ids[0], globalLesson.id].sort());
  const listB = await sendLessons('GET', '/api/lessons?schoolId=school-b');
  assert.deepEqual(listB.body.lessons.map(item => item.id).sort(), [createdAdmin.body.ids[0], globalLesson.id].sort());
  const listNoSchool = await sendLessons('GET', '/api/lessons');
  assert.deepEqual(listNoSchool.body.lessons.map(item => item.id), [globalLesson.id]);

  // Teacher manage listing excludes private lessons belonging to another school
  const manageA = await sendLessons('GET', '/api/lessons?manage=1', null, teacherHeaders);
  assert.equal(manageA.body.lessons.some(item => item.id === createdAdmin.body.ids[0]), false);
  assert.equal(manageA.body.lessons.find(item => item.id === extraSchoolLessonId).editable, true);
  additionalSchoolIds = [];
  assert.equal((await sendLessons('GET', `/api/lessons?id=${extraSchoolLessonId}&edit=1`, null, teacherHeaders)).code, 403);
  assert.equal((await sendLessons('POST', '/api/lessons', {
    schoolId: 'school-c', lessons: [input]
  }, teacherHeaders)).code, 403);

  // Submission handler blocks submitting a school-a lesson under school-b
  const submitHandler = createSubmitHandler(() => sql, async () => {});
  const badSubmit = response();
  await submitHandler({
    method: 'POST',
    body: { id: version, lessonId: createdTeacher.body.ids[0], schoolId: 'school-b', name: 'Học sinh', className: '4A1', answers: [0] }
  }, badSubmit);
  assert.equal(badSubmit.code, 403);
  assert.equal(badSubmit.body.error, 'SCHOOL_NOT_ALLOWED_FOR_LESSON');
});

test('multi-school publishing, title reuse, and admin-only copying respect school scope', async t => {
  const settings = ['SESSION_SECRET', 'ADMIN_PASSWORD'];
  const previous = settings.map(name => process.env[name]);
  t.after(() => {
    settings.forEach((name, index) => {
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
    });
  });
  process.env.SESSION_SECRET = 'multi-school-lesson-secret';
  process.env.ADMIN_PASSWORD = 'multi-school-lesson-admin';

  const version = '123e4567-e89b-42d3-a456-426614174023';
  const stored = new Map();
  const sql = async (parts, ...values) => {
    const query = parts.join('?');
    if (query.includes('FROM teacher_accounts')) {
      return [{ active: true, session_version: version, school_id: 'school-a', additional_school_ids: ['school-b'], classes: ['4A1'], display_name: 'Cô Multi' }];
    }
    if (query.includes('FROM quiz_schools')) {
      const schools = [
        { id: 'school-a', active: true, levels: ['primary'] },
        { id: 'school-b', active: true, levels: ['primary'] },
        { id: 'school-c', active: true, levels: ['primary'] },
        { id: 'school-d', active: false, levels: ['primary'] },
        { id: 'school-e', active: true, levels: ['middle'] }
      ];
      return schools.filter(school => values[0].includes(school.id));
    }
    if (query.includes('FROM quiz_lessons') && query.includes('WHERE id = ANY')) {
      const requested = values[0];
      const grades = values[1];
      const titles = values[2];
      return [...stored.values()]
        .filter(item => requested.includes(item.id) || (grades.includes(String(item.grade)) && titles.includes(item.lessonTitle.trim().toLowerCase())))
        .map(item => ({ id: item.id, grade: item.grade, lessonTitle: item.lessonTitle, schoolId: item.schoolId ?? null, schoolIds: item.schoolIds ?? null }));
    }
    if (query.includes('INSERT INTO quiz_lessons')) {
      const items = JSON.parse(values[0]);
      const author = values[1];
      for (const item of items) {
        if (stored.has(item.id)) {
          const dup = new Error('duplicate key');
          dup.code = '23505';
          throw dup;
        }
      }
      for (const item of items) stored.set(item.id, author ? { ...item, authorUsername: author } : item);
      return items.map(({ id }) => ({ id }));
    }
    if (query.includes('ORDER BY position')) {
      return [...stored.values()].map(item => ({
        id: item.id, grade: item.grade, lessonTitle: item.lessonTitle,
        authorName: item.authorName ?? null, authorUsername: item.authorUsername ?? null,
        schoolId: item.schoolId ?? null, schoolIds: item.schoolIds ?? null,
        hidden: Boolean(item.hidden), subjectBadge: item.subjectBadge,
        timeLimitSeconds: item.timeLimitSeconds, questionCount: item.questions.length
      }));
    }
    if (query.includes('UPDATE quiz_lessons SET document')) {
      stored.set(values[1], JSON.parse(values[0]));
      return [{ id: values[1] }];
    }
    if (query.includes('SELECT document AS lesson FROM quiz_lessons')) {
      const found = stored.get(values[0]);
      return found ? [{ lesson: found }] : [];
    }
    assert.fail('Unexpected query: ' + query);
  };

  const lessonsHandler = createLessonsHandler(() => sql);
  const teacherHeaders = { cookie: 'teacher_session=' + teacherSessionToken('gv.multi', version) };
  const adminHeaders = { cookie: 'teacher_session=' + teacherSessionToken('admin') };
  const send = async (method, url, body, headers = {}) => {
    const res = response();
    await lessonsHandler({ method, url, body, headers }, res);
    return res;
  };

  assert.equal((await send('POST', '/api/lessons', { schoolIds: ['school-a', 'school-x'], lessons: [input] }, teacherHeaders)).code, 403);
  assert.equal((await send('POST', '/api/lessons', { schoolIds: [], lessons: [input] }, teacherHeaders)).code, 400);

  const sharedAB = await send('POST', '/api/lessons', {
    schoolIds: ['school-a', 'school-b'],
    lessons: [{
      ...input, title: 'Bài chung 2 trường',
      questions: [{ ...input.questions[0], explanation: 'Phím dài nhất.', imageUrl: '/images/keyboard.png' }]
    }]
  }, teacherHeaders);
  assert.equal(sharedAB.code, 201);
  const abId = sharedAB.body.ids[0];
  assert.deepEqual(stored.get(abId).schoolIds, ['school-a', 'school-b']);
  assert.equal(stored.get(abId).schoolId, undefined);

  assert.ok((await send('GET', '/api/lessons?schoolId=school-a')).body.lessons.some(l => l.id === abId));
  assert.ok((await send('GET', '/api/lessons?schoolId=school-b')).body.lessons.some(l => l.id === abId));
  assert.ok(!(await send('GET', '/api/lessons?schoolId=school-c')).body.lessons.some(l => l.id === abId));
  assert.equal((await send('GET', '/api/lessons?manage=1&schoolId=ALL', null, teacherHeaders)).body.lessons.length, 1);

  // Teacher cannot drop an already attached school on PUT, but can expand a single-school lesson
  assert.equal((await send('PUT', '/api/lessons', { ...input, id: abId, schoolIds: ['school-a'] }, teacherHeaders)).code, 403);

  const singleA = await send('POST', '/api/lessons', { schoolId: 'school-a', lessons: [{ ...input, title: 'Bài mở rộng được' }] }, teacherHeaders);
  assert.equal(singleA.code, 201);
  const singleAId = singleA.body.ids[0];
  const expanded = await send('PUT', '/api/lessons', { ...input, id: singleAId, title: 'Bài mở rộng được', schoolIds: ['school-a', 'school-b'] }, teacherHeaders);
  assert.equal(expanded.code, 200);
  assert.deepEqual(stored.get(singleAId).schoolIds, ['school-a', 'school-b']);

  // Duplicate title in another school succeeds with disambiguated ID, while same school rejects as 409
  const lessonC = await send('POST', '/api/lessons', {
    schoolId: 'school-c',
    lessons: [{ ...input, title: 'Kiểm tra giữa kì' }]
  }, adminHeaders);
  assert.equal(lessonC.code, 201);

  const lessonAToo = await send('POST', '/api/lessons', {
    schoolId: 'school-a',
    lessons: [{ ...input, title: 'Kiểm tra giữa kì' }]
  }, teacherHeaders);
  assert.equal(lessonAToo.code, 201);
  assert.notEqual(lessonAToo.body.ids[0], lessonC.body.ids[0]);
  assert.equal(stored.get(lessonAToo.body.ids[0]).schoolId, 'school-a');

  const duplicateSameSchool = await send('POST', '/api/lessons', {
    schoolId: 'school-a',
    lessons: [{ ...input, title: 'Kiểm tra giữa kì' }]
  }, teacherHeaders);
  assert.equal(duplicateSameSchool.code, 409);

  const copyRequest = {
    action: 'copy', sourceId: abId, schoolId: 'school-c', title: 'Bài sao chép cho trường C'
  };
  const source = structuredClone(stored.get(abId));
  assert.equal((await send('POST', '/api/lessons', copyRequest)).code, 401);
  assert.equal((await send('POST', '/api/lessons', copyRequest, teacherHeaders)).code, 403);
  for (const schoolId of ['school-a', 'school-b', 'school-d', 'school-e', 'school-missing', null]) {
    assert.equal((await send('POST', '/api/lessons', { ...copyRequest, schoolId }, adminHeaders)).code, 400);
  }
  assert.equal((await send('POST', '/api/lessons', { ...copyRequest, sourceId: 'missing' }, adminHeaders)).code, 404);
  assert.equal((await send('POST', '/api/lessons', { ...copyRequest, title: '   ' }, adminHeaders)).code, 400);

  const copied = await send('POST', '/api/lessons', copyRequest, adminHeaders);
  assert.equal(copied.code, 201);
  assert.notEqual(copied.body.id, abId);
  const copy = stored.get(copied.body.id);
  assert.deepEqual(stored.get(abId), source);
  assert.equal(copy.schoolId, 'school-c');
  assert.equal(copy.schoolIds, undefined);
  assert.equal(copy.lessonTitle, copyRequest.title);
  assert.equal(copy.authorUsername, 'admin');
  assert.equal(copy.grade, source.grade);
  assert.equal(copy.timeLimitSeconds, source.timeLimitSeconds);
  assert.equal(copy.pointsPerQuestion, source.pointsPerQuestion);
  assert.deepEqual(copy.questions, source.questions);
  const publicA = await send('GET', '/api/lessons?schoolId=school-a');
  const publicC = await send('GET', '/api/lessons?schoolId=school-c');
  assert.equal(publicA.body.lessons.some(item => item.id === copy.id), false);
  assert.equal(publicC.body.lessons.some(item => item.id === copy.id), true);
  assert.equal(publicC.body.lessons.some(item => item.id === abId), false);

  assert.equal((await send('PUT', '/api/lessons', { action: 'toggle-hidden', id: abId, hidden: true }, adminHeaders)).code, 200);
  const hiddenCopy = await send('POST', '/api/lessons', { ...copyRequest, title: 'Bản sao của bài đang ẩn' }, adminHeaders);
  assert.equal(hiddenCopy.code, 201);
  assert.equal(stored.get(hiddenCopy.body.id).hidden, true);
  assert.equal((await send('PUT', '/api/lessons', { action: 'toggle-hidden', id: abId, hidden: false }, adminHeaders)).code, 200);

  // Submit rejects school-c on sharedAB lesson
  const submitHandler = createSubmitHandler(() => sql, async () => {});
  const blockedSubmit = response();
  await submitHandler({
    method: 'POST',
    body: { id: version, lessonId: abId, schoolId: 'school-c', name: 'An', className: '4A1', answers: [0] }
  }, blockedSubmit);
  assert.equal(blockedSubmit.code, 403);
  assert.equal(blockedSubmit.body.error, 'SCHOOL_NOT_ALLOWED_FOR_LESSON');
});
