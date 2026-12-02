import { database, ensureTableOnce, grade, json, loginClientKey } from '../lib/server.js';
import { getLessonSchoolIds, loadLesson, questionFeedback, validLessonId } from '../lib/lesson-store.js';
import { DEFAULT_SCHOOL_ID, validSchoolId } from '../lib/schools.js';
import { currentAcademicYear } from '../lib/academic-year.js';
import { classGrade, schoolSupportsGrade } from '../lib/education.js';

async function existingSubmissionMatches(sql, { id, lessonId, name, className, schoolId, answers }) {
  const [existing] = await sql`SELECT lesson_id, student_name, original_student_name, class_name, original_class_name, answers, school_id FROM quiz_attempts WHERE id = ${id}`;
  return Boolean(existing && (existing.school_id ?? DEFAULT_SCHOOL_ID) === schoolId && existing.lesson_id === lessonId &&
    (existing.original_student_name ?? existing.student_name) === name.trim() &&
    (existing.original_class_name ?? existing.class_name) === className.trim() &&
    JSON.stringify(existing.answers) === JSON.stringify(answers));
}

export function createSubmitHandler(getDatabase = database, prepare = ensureTableOnce) {
return async function handler(request, response) {
  if (request.method !== 'POST') return json(response, 405, { error: 'METHOD_NOT_ALLOWED' });
  try {
    const { id, lessonId, name, className, answers, timeTakenSeconds, includeReview } = request.body || {};
    if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || typeof name !== 'string' || !name.trim() || name.length > 100 || typeof className !== 'string' || !className.trim() || className.length > 30) return json(response, 400, { error: 'INVALID_SUBMISSION' });
    const schoolId = request.body.schoolId ?? DEFAULT_SCHOOL_ID;
    if (!validSchoolId(schoolId)) return json(response, 400, { error: 'INVALID_SCHOOL' });
    const duration = Number.isInteger(timeTakenSeconds) && timeTakenSeconds >= 0 && timeTakenSeconds <= 86400 ? timeTakenSeconds : null;
    if (!validLessonId(lessonId)) return json(response, 400, { error: 'INVALID_LESSON' });
    const sql = getDatabase();
    const lesson = await loadLesson(sql, lessonId);
    const allowedSchools = getLessonSchoolIds(lesson);
    if (allowedSchools.length && !allowedSchools.includes(schoolId)) {
      return json(response, 403, { error: 'SCHOOL_NOT_ALLOWED_FOR_LESSON' });
    }
    const result = grade(lesson, answers);
    await prepare(sql);
    const [school] = await sql`SELECT id, levels FROM quiz_schools WHERE id = ${schoolId} AND active = true`;
    if (!school) return json(response, 400, { error: 'SCHOOL_NOT_AVAILABLE' });
    const submission = { id, lessonId, name, className, schoolId, answers };
    const resultBody = { id, ...result, ...(includeReview === true ? { review: lesson.questions.map(questionFeedback) } : {}) };
    const eligibilityError = !schoolSupportsGrade(school, lesson.grade) ? 'SCHOOL_GRADE_MISMATCH'
      : classGrade(className) !== lesson.grade ? 'CLASS_GRADE_MISMATCH' : '';
    if (eligibilityError) {
      if (await existingSubmissionMatches(sql, submission)) return json(response, 200, resultBody);
      return json(response, 400, { error: eligibilityError });
    }
    const clientKey = loginClientKey(request, `${process.env.SESSION_SECRET || 'quiz-submit'}:${lessonId}`);
    const [limit] = await sql`INSERT INTO submission_limits (client_key, attempts) VALUES (${clientKey}, 1)
      ON CONFLICT (client_key) DO UPDATE SET
        attempts = CASE WHEN submission_limits.window_start < now() - interval '15 minutes' THEN 1 ELSE submission_limits.attempts + 1 END,
        window_start = CASE WHEN submission_limits.window_start < now() - interval '15 minutes' THEN now() ELSE submission_limits.window_start END
      RETURNING attempts`;
    if (limit.attempts > 300) {
      response.setHeader('Retry-After', '900');
      return json(response, 429, { error: 'TOO_MANY_SUBMISSIONS' });
    }
    const academicYear = currentAcademicYear();
    const inserted = await sql`INSERT INTO quiz_attempts (id, lesson_id, student_name, class_name, answers, correct_count, total_questions, score, time_taken_seconds, academic_year, school_id)
      VALUES (${id}, ${lessonId}, ${name.trim()}, ${className.trim()}, ${JSON.stringify(answers)}::jsonb, ${result.correctCount}, ${result.totalQuestions}, ${result.score}, ${duration}, ${academicYear}, ${schoolId})
      ON CONFLICT (id) DO NOTHING RETURNING id`;
    if (inserted.length === 0 && !await existingSubmissionMatches(sql, submission)) {
      return json(response, 409, { error: 'SUBMISSION_ID_CONFLICT' });
    }
    return json(response, 200, resultBody);
  } catch (error) {
    if (error.message === 'DATABASE_NOT_CONFIGURED' || error.code === '42P01') return json(response, 503, { error: 'STORAGE_NOT_CONFIGURED' });
    if (error.message === 'LESSON_NOT_FOUND') return json(response, 404, { error: 'LESSON_NOT_FOUND' });
    if (error.message.startsWith('INVALID_')) return json(response, 400, { error: error.message });
    console.error('Quiz submission failed', error);
    return json(response, 500, { error: 'SERVER_ERROR' });
  }
}
}

export default createSubmitHandler();

