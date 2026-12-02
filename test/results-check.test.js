import test from 'node:test';
import assert from 'node:assert/strict';
import { createTeacherHandler } from '../api/teacher.js';
import { teacherSessionToken } from '../lib/teacher-auth.js';

test('the results check returns only the latest ID, under the same filters and permissions as the results list', async t => {
  const previous = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = 'results-check-test-secret';
  t.after(() => {
    if (previous === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previous;
  });

  const username = 'gv.an';
  const version = '123e4567-e89b-42d3-a456-426614174023';
  const cookie = 'teacher_session=' + teacherSessionToken(username, version);
  const resultsQueries = [];
  let latestRows = [{ id: 'a-new-attempt', student_name: 'Nguyễn An' }];
  const sql = async (parts, ...values) => {
    const text = parts.join('?');
    if (text.includes('FROM teacher_accounts')) return [{ active: true, session_version: version, classes: ['4A1'] }];
    resultsQueries.push({ text, values });
    return latestRows;
  };
  const handler = createTeacherHandler(() => sql, async () => {});
  const filters = 'lessonId=lop-4-bai-6&schoolId=quynh-loc&academicYear=2026-2027&className=4A1&search=An';
  async function get(query, headers = { cookie }) {
    const response = {
      setHeader() {},
      status(code) { this.code = code; return this; },
      json(data) { this.data = data; }
    };
    await handler({ method: 'GET', url: '/api/teacher?' + query, headers }, response);
    return response;
  }

  assert.equal((await get('type=results-check&' + filters, {})).code, 401);
  assert.equal((await get('type=results-check&' + filters.replace('4A1', '4A2'))).code, 403);
  assert.equal((await get('type=results-check&' + filters.replace('quynh-loc', 'another-school'))).code, 403);
  assert.deepEqual((await get(filters)).data.rows, latestRows);
  assert.deepEqual((await get('type=results-check&offset=100&' + filters)).data, { latestId: 'a-new-attempt' });

  const [list, check] = resultsQueries;
  assert.match(check.text, /ORDER BY submitted_at DESC, id DESC LIMIT \? OFFSET \?/);
  assert.equal(check.text, list.text);
  assert.deepEqual(check.values.slice(0, -2), list.values.slice(0, -2));
  assert.deepEqual(check.values.slice(-2), [1, 0]);
  assert.deepEqual(list.values.slice(-2), [100, 0]);

  latestRows = [];
  assert.deepEqual((await get('type=results-check&' + filters)).data, { latestId: null });
});
