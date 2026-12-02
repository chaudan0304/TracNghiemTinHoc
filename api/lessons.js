import { randomUUID } from 'node:crypto';
import { database, json } from '../lib/server.js';
import { authenticateTeacher } from '../lib/teacher-auth.js';
import { findSchoolsByIds, validSchoolId } from '../lib/schools.js';
import { schoolSupportsGrade } from '../lib/education.js';
import { LESSON_LIMITS, LessonInputError, normalizeLessonTitle, normalizeLessonUpdate, normalizeNewLessons } from '../lib/lesson-input.js';
import { createLessons, deleteLessonIfUnused, getLessonSchoolIds, listLessons, loadLesson, questionFeedback, reviseSystemLesson, updateLesson, validLessonId, withLessonSchoolScope } from '../lib/lesson-store.js';

function isSystemLesson(lesson) {
  return !lesson.authorUsername && !lesson.authorName;
}

function canManageCustomLesson(teacher, lesson) {
  if (isSystemLesson(lesson)) return false;
  if (teacher.role === 'admin') return true;
  const targets = getLessonSchoolIds(lesson);
  return Boolean(lesson.authorUsername) && lesson.authorUsername === teacher.username &&
    targets.length > 0 && targets.every(id => teacher.publicationSchoolIds.includes(id));
}

function hasLessonEditAccess(teacher, lesson) {
  return teacher.role === 'admin' || canManageCustomLesson(teacher, lesson);
}

async function resolveLessonSchoolIds(sql, teacher, rawSchoolId, rawSchoolIds, grades, existingLesson = null) {
  const fallbackIds = getLessonSchoolIds(existingLesson);
  let chosen;
  if (rawSchoolIds !== undefined) {
    if (rawSchoolIds === null || (Array.isArray(rawSchoolIds) && !rawSchoolIds.length)) {
      if (teacher.role !== 'admin') throw new LessonInputError('Hãy chọn ít nhất một trường được cấp quyền đăng bài.');
      chosen = [];
    } else if (!Array.isArray(rawSchoolIds) || !rawSchoolIds.every(validSchoolId)) {
      throw new LessonInputError(teacher.role !== 'admin' ? 'Hãy chọn một trường được cấp quyền đăng bài.' : 'Mã trường học không hợp lệ.');
    } else {
      chosen = [...new Set(rawSchoolIds)];
    }
  } else if (rawSchoolId === undefined) {
    chosen = fallbackIds.length ? fallbackIds : (teacher.role !== 'admin' ? [teacher.schoolId] : []);
  } else if (!rawSchoolId) {
    if (teacher.role !== 'admin') throw new LessonInputError('Hãy chọn một trường được cấp quyền đăng bài.');
    chosen = [];
  } else if (!validSchoolId(rawSchoolId)) {
    throw new LessonInputError(teacher.role !== 'admin' ? 'Hãy chọn một trường được cấp quyền đăng bài.' : 'Mã trường học không hợp lệ.');
  } else {
    chosen = [rawSchoolId];
  }

  if (teacher.role !== 'admin') {
    if (chosen.some(id => !teacher.publicationSchoolIds.includes(id))) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }
    if (fallbackIds.some(id => !chosen.includes(id))) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }
  }

  const schools = await findSchoolsByIds(sql, chosen);
  if (schools.length !== chosen.length) throw new LessonInputError('Không tìm thấy trường học đã chọn.');
  for (const school of schools) {
    const incompatibleGrade = grades.find(grade => !schoolSupportsGrade(school, grade) &&
      (existingLesson?.grade !== grade || !fallbackIds.includes(school.id)));
    if (incompatibleGrade) {
      throw new LessonInputError(`${school.name || school.id} không có khối ${incompatibleGrade}. Hãy chọn trường hoặc khối khác.`);
    }
  }
  return chosen;
}

function publicLessonSummary(lesson) {
  const schoolIds = getLessonSchoolIds(lesson);
  return {
    id: lesson.id,
    grade: lesson.grade,
    lessonTitle: lesson.lessonTitle,
    authorName: lesson.authorName ?? null,
    schoolId: schoolIds.length === 1 ? schoolIds[0] : null,
    schoolIds,
    subjectBadge: lesson.subjectBadge,
    timeLimitSeconds: lesson.timeLimitSeconds,
    questionCount: lesson.questionCount
  };
}

async function copySchoolLesson(sql, response, teacher, { sourceId, schoolId, title }) {
  if (!validLessonId(sourceId)) throw new LessonInputError('Mã bài học nguồn không hợp lệ.');
  if (!validSchoolId(schoolId)) throw new LessonInputError('Hãy chọn trường nhận bản sao.');
  const lessonTitle = normalizeLessonTitle(title);
  const source = await loadLesson(sql, sourceId);
  if (source.replacedByLessonId) return json(response, 409, { error: 'LESSON_REPLACED' });
  const sourceSchools = getLessonSchoolIds(source);
  if (!sourceSchools.length || sourceSchools.includes(schoolId)) {
    throw new LessonInputError('Hãy chọn một trường khác với các trường đang dùng bài gốc.');
  }
  const [school] = await findSchoolsByIds(sql, [schoolId]);
  if (!school?.active) throw new LessonInputError('Trường nhận bản sao không tồn tại hoặc đã ngừng hoạt động.');
  if (!schoolSupportsGrade(school, source.grade)) {
    throw new LessonInputError(`Trường đã chọn không có khối ${source.grade}.`);
  }
  const { grade, subjectBadge, gameTitle, timeLimitSeconds, pointsPerQuestion, questions } = source;
  const lesson = {
    id: `lop-${grade}-copy-${randomUUID()}`,
    grade, lessonTitle, subjectBadge, gameTitle, timeLimitSeconds, pointsPerQuestion, questions,
    authorName: teacher.displayName,
    schoolId,
    ...(source.hidden ? { hidden: true } : {})
  };
  const [created] = await createLessons(sql, [lesson], teacher.username);
  return json(response, 201, { id: created.id });
}

export function createLessonsHandler(getDatabase = database) {
  return async function handler(request, response) {
    try {
      if (request.method === 'POST') {
        const teacher = await authenticateTeacher(request, getDatabase);
        if (!teacher) return json(response, 401, { error: 'UNAUTHORIZED' });
        if (request.body?.action === 'copy') {
          if (teacher.role !== 'admin') return json(response, 403, { error: 'FORBIDDEN' });
          return await copySchoolLesson(getDatabase(), response, teacher, request.body);
        }
        const input = request.body?.lessons;
        if (Buffer.byteLength(JSON.stringify(input ?? null)) > LESSON_LIMITS.bytes) {
          throw new LessonInputError('Nội dung nhập quá lớn. Hãy chia thành nhiều lượt.');
        }
        const sql = getDatabase();
        const normalized = normalizeNewLessons(input);
        const lessonSchoolIds = await resolveLessonSchoolIds(sql, teacher, request.body?.schoolId, request.body?.schoolIds, normalized.map(lesson => lesson.grade));
        const lessons = normalized.map(lesson => withLessonSchoolScope({
          ...lesson,
          authorName: teacher.displayName
        }, lessonSchoolIds));
        let rows;
        try {
          rows = await createLessons(sql, lessons, teacher.username);
        } catch (error) {
          if (error.code === '23505' && lessonSchoolIds.length > 0) {
            const baseIds = lessons.map(item => item.id);
            const existing = await sql`SELECT id, (document->>'grade')::int AS grade,
              document->>'lessonTitle' AS "lessonTitle",
              document->>'schoolId' AS "schoolId",
              document->'schoolIds' AS "schoolIds"
              FROM quiz_lessons
              WHERE id = ANY(${baseIds}::text[])
                OR (document->>'grade' = ANY(${lessons.map(item => String(item.grade))}::text[])
                  AND lower(btrim(document->>'lessonTitle')) = ANY(${lessons.map(item => item.lessonTitle.trim().toLowerCase())}::text[]))`;
            const conflicts = new Set();
            for (const item of existing) {
              const matchedBatch = lessons.find(entry => (
                entry.id === item.id ||
                (String(entry.grade) === String(item.grade) &&
                  entry.lessonTitle.trim().toLowerCase() === String(item.lessonTitle || '').trim().toLowerCase())
              ));
              if (!matchedBatch) continue;
              const existingSchools = getLessonSchoolIds(item);
              if (!existingSchools.length || existingSchools.some(id => lessonSchoolIds.includes(id))) {
                throw error;
              }
              conflicts.add(matchedBatch.id);
            }
            if (!conflicts.size) throw error;
            const retried = lessons.map(item => (conflicts.has(item.id)
              ? { ...item, id: `${item.id.slice(0, 57)}-${randomUUID().slice(0, 6)}` }
              : item));
            rows = await createLessons(sql, retried, teacher.username);
          } else {
            throw error;
          }
        }
        return json(response, 201, { ids: rows.map(row => row.id) });
      }
      if (request.method === 'PUT') {
        const teacher = await authenticateTeacher(request, getDatabase);
        if (!teacher) return json(response, 401, { error: 'UNAUTHORIZED' });
        const body = request.body || {};
        if (!validLessonId(body.id)) return json(response, 400, { error: 'INVALID_LESSON' });
        const sql = getDatabase();
        const existing = await loadLesson(sql, body.id);
        if (!hasLessonEditAccess(teacher, existing)) return json(response, 403, { error: 'FORBIDDEN' });
        if (existing.replacedByLessonId) return json(response, 409, { error: 'LESSON_REPLACED' });
        const systemLesson = isSystemLesson(existing);
        if (systemLesson && body.action === 'toggle-hidden') return json(response, 403, { error: 'FORBIDDEN' });

        let nextLesson;
        if (body.action === 'toggle-hidden' && typeof body.hidden === 'boolean') {
          nextLesson = { ...existing };
          if (body.hidden) nextLesson.hidden = true;
          else delete nextLesson.hidden;
        } else {
          if (Buffer.byteLength(JSON.stringify(body)) > LESSON_LIMITS.bytes) {
            throw new LessonInputError('Nội dung nhập quá lớn.');
          }
          if (systemLesson) {
            const hasSchoolChange = (body.schoolId !== undefined && (body.schoolId || null) !== (existing.schoolId || null)) ||
              (body.schoolIds !== undefined && Array.isArray(body.schoolIds) && body.schoolIds.length > 0);
            if (body.grade !== existing.grade || hasSchoolChange) {
              throw new LessonInputError('Không thể đổi khối hoặc phạm vi trường của bài học hệ thống.');
            }
            nextLesson = normalizeLessonUpdate({ ...body, hidden: Boolean(existing.hidden) }, existing);
            const id = await reviseSystemLesson(sql, existing, nextLesson);
            if (!id) return json(response, 409, { error: 'LESSON_REPLACED' });
            return json(response, 200, { id, hidden: Boolean(existing.hidden), schoolId: existing.schoolId ?? null, schoolIds: [] });
          }
          const normalized = normalizeLessonUpdate(body, existing);
          const lessonSchoolIds = await resolveLessonSchoolIds(sql, teacher, body.schoolId, body.schoolIds, [normalized.grade], existing);
          nextLesson = withLessonSchoolScope(normalized, lessonSchoolIds);
        }
        await updateLesson(sql, body.id, nextLesson);
        const updatedSchools = getLessonSchoolIds(nextLesson);
        return json(response, 200, {
          id: body.id,
          hidden: Boolean(nextLesson.hidden),
          schoolId: updatedSchools.length === 1 ? updatedSchools[0] : null,
          schoolIds: updatedSchools
        });
      }
      if (request.method === 'DELETE') {
        const teacher = await authenticateTeacher(request, getDatabase);
        if (!teacher) return json(response, 401, { error: 'UNAUTHORIZED' });
        const params = new URL(request.url, 'https://local.invalid').searchParams;
        const id = params.get('id') || request.body?.id;
        if (!validLessonId(id)) return json(response, 400, { error: 'INVALID_LESSON' });
        const sql = getDatabase();
        const existing = await loadLesson(sql, id);
        if (!canManageCustomLesson(teacher, existing)) return json(response, 403, { error: 'FORBIDDEN' });
        const outcome = await deleteLessonIfUnused(sql, id);
        if (!outcome.deleted) return json(response, 409, { error: 'LESSON_HAS_ATTEMPTS' });
        return json(response, 200, { ok: true });
      }
      if (request.method !== 'GET') return json(response, 405, { error: 'METHOD_NOT_ALLOWED' });
      const params = new URL(request.url, 'https://local.invalid').searchParams;
      const id = params.get('id');
      const question = params.get('question');
      if (id === null && question === null) {
        const rows = await listLessons(getDatabase());
        const requestedSchool = params.get('schoolId');
        const managing = params.get('manage') === '1';
        if (requestedSchool && !(managing && requestedSchool === 'ALL') && !validSchoolId(requestedSchool)) {
          return json(response, 400, { error: 'INVALID_SCHOOL' });
        }
        if (managing) {
          const teacher = await authenticateTeacher(request, getDatabase);
          if (!teacher) return json(response, 401, { error: 'UNAUTHORIZED' });
          const assigned = teacher.role === 'teacher' ? teacher.publicationSchoolIds : null;
          if (assigned && requestedSchool && requestedSchool !== 'ALL' && !assigned.includes(requestedSchool)) {
            return json(response, 403, { error: 'FORBIDDEN' });
          }
          return json(response, 200, {
            lessons: rows
              .filter(lesson => {
                const targets = getLessonSchoolIds(lesson);
                if (!targets.length) return true;
                if (requestedSchool && requestedSchool !== 'ALL') return targets.includes(requestedSchool);
                return !assigned || targets.some(schoolId => assigned.includes(schoolId));
              })
              .map(lesson => ({
                ...publicLessonSummary(lesson),
                hidden: Boolean(lesson.hidden),
                replacedByLessonId: lesson.replacedByLessonId ?? null,
                createdAt: lesson.createdAt ?? null,
                editable: !lesson.replacedByLessonId && hasLessonEditAccess(teacher, lesson),
                systemLesson: isSystemLesson(lesson)
              }))
          });
        }
        const [school] = requestedSchool ? await findSchoolsByIds(getDatabase(), [requestedSchool]) : [];
        return json(response, 200, {
          lessons: rows
            .filter(lesson => {
              if (lesson.hidden || lesson.replacedByLessonId) return false;
              if (!schoolSupportsGrade(school, lesson.grade)) return false;
              const targets = getLessonSchoolIds(lesson);
              return !targets.length || (requestedSchool && targets.includes(requestedSchool));
            })
            .map(publicLessonSummary)
        });
      }
      if (!validLessonId(id)) return json(response, 400, { error: 'INVALID_LESSON' });
      if (question !== null && !/^\d{1,3}$/.test(question)) return json(response, 400, { error: 'INVALID_QUESTION' });

      const sql = getDatabase();
      if (question !== null) {
        const [row] = await sql`SELECT document->'questions'->${Number(question)}::int AS question
          FROM quiz_lessons WHERE id = ${id}`;
        if (!row?.question) return json(response, 404, { error: 'QUESTION_NOT_FOUND' });
        return json(response, 200, questionFeedback(row.question));
      }
      const lesson = await loadLesson(sql, id);
      const targets = getLessonSchoolIds(lesson);
      if (params.get('edit') === '1') {
        const teacher = await authenticateTeacher(request, getDatabase);
        if (!teacher) return json(response, 401, { error: 'UNAUTHORIZED' });
        if (!hasLessonEditAccess(teacher, lesson)) return json(response, 403, { error: 'FORBIDDEN' });
        if (lesson.replacedByLessonId) return json(response, 409, { error: 'LESSON_REPLACED' });
        return json(response, 200, {
          id: lesson.id,
          grade: lesson.grade,
          lessonTitle: lesson.lessonTitle,
          authorName: lesson.authorName ?? null,
          schoolId: targets.length === 1 ? targets[0] : null,
          schoolIds: targets,
          timeLimitSeconds: lesson.timeLimitSeconds,
          hidden: Boolean(lesson.hidden),
          systemLesson: isSystemLesson(lesson),
          questions: lesson.questions
        });
      }
      if (lesson.hidden) return json(response, 404, { error: 'LESSON_NOT_FOUND' });
      return json(response, 200, {
        id: lesson.id, grade: lesson.grade, lessonTitle: lesson.lessonTitle, authorName: lesson.authorName ?? null,
        ...(targets.length === 1 ? { schoolId: targets[0] } : {}),
        ...(targets.length ? { schoolIds: targets } : {}),
        ...(lesson.replacedByLessonId ? { redirectLessonId: lesson.replacedByLessonId } : {}),
        subjectBadge: lesson.subjectBadge, gameTitle: lesson.gameTitle,
        timeLimitSeconds: lesson.timeLimitSeconds, pointsPerQuestion: lesson.pointsPerQuestion,
        questions: lesson.questions.map(({ question, options, imageUrl }) => ({
          question,
          options,
          ...(imageUrl ? { imageUrl } : {})
        }))
      });
    } catch (error) {
      if (error.status === 403) return json(response, 403, { error: 'FORBIDDEN' });
      if (error instanceof LessonInputError) return json(response, 400, { error: 'INVALID_LESSONS', message: error.message });
      if (error.code === '23505') return json(response, 409, { error: 'LESSON_ALREADY_EXISTS' });
      if (error.message === 'LESSON_NOT_FOUND') return json(response, 404, { error: 'LESSON_NOT_FOUND' });
      if (error.message === 'DATABASE_NOT_CONFIGURED' || error.code === '42P01') {
        return json(response, 503, { error: 'STORAGE_NOT_CONFIGURED' });
      }
      console.error('Lesson API failed', error);
      return json(response, 500, { error: 'SERVER_ERROR' });
    }
  };
}

export default createLessonsHandler();
