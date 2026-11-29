import { randomUUID } from 'node:crypto';
import { validSchoolId } from './schools.js';

export function validLessonId(id) {
  return typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id);
}

/**
 * Extracts normalized, deduplicated school IDs assigned to a lesson, or `[]` when global.
 */
export function getLessonSchoolIds(lesson) {
  if (!lesson || typeof lesson !== 'object') return [];
  const list = [];
  if (Array.isArray(lesson.schoolIds)) {
    for (const id of lesson.schoolIds) {
      if (validSchoolId(id) && !list.includes(id)) list.push(id);
    }
  }
  if (validSchoolId(lesson.schoolId) && !list.includes(lesson.schoolId)) {
    list.push(lesson.schoolId);
  }
  return list;
}

/**
 * Applies school scope cleanly using `schoolId` for a single school or `schoolIds` for multiple.
 */
export function withLessonSchoolScope(lesson, schoolIds) {
  const next = { ...lesson };
  delete next.schoolId;
  delete next.schoolIds;
  if (schoolIds.length === 1) next.schoolId = schoolIds[0];
  else if (schoolIds.length > 1) next.schoolIds = schoolIds;
  return next;
}

export async function listLessons(sql) {
  return sql`SELECT id, (document->>'grade')::int AS grade,
    COALESCE(document->>'archivedLessonTitle', document->>'lessonTitle') AS "lessonTitle",
    document->>'authorName' AS "authorName",
    document->>'authorUsername' AS "authorUsername",
    document->>'replacesLessonId' AS "replacesLessonId",
    document->>'replacedByLessonId' AS "replacedByLessonId",
    created_at AS "createdAt",
    document->>'schoolId' AS "schoolId",
    document->'schoolIds' AS "schoolIds",
    COALESCE((document->>'hidden')::boolean, false) AS hidden,
    document->>'subjectBadge' AS "subjectBadge", (document->>'timeLimitSeconds')::int AS "timeLimitSeconds",
    jsonb_array_length(document->'questions') AS "questionCount"
    FROM quiz_lessons ORDER BY position, created_at, id`;
}

export async function loadLesson(sql, id) {
  if (!validLessonId(id)) throw new Error('INVALID_LESSON');
  const [row] = await sql`SELECT document AS lesson FROM quiz_lessons WHERE id = ${id}`;
  if (!row) throw new Error('LESSON_NOT_FOUND');
  const lesson = row.lesson;
  return lesson.archivedLessonTitle ? { ...lesson, lessonTitle: lesson.archivedLessonTitle } : lesson;
}

export async function createLessons(sql, lessons, authorUsername = null) {
  return sql`WITH items AS (
      SELECT item FROM jsonb_array_elements(${JSON.stringify(lessons)}::jsonb) AS entry(item)
    )
    INSERT INTO quiz_lessons (id, document)
    SELECT item->>'id',
      CASE WHEN ${authorUsername}::text IS NULL THEN item
        ELSE item || jsonb_build_object('authorUsername', ${authorUsername}::text) END
    FROM items
    RETURNING id`;
}

export async function updateLesson(sql, id, lesson) {
  const [row] = await sql`UPDATE quiz_lessons SET document = ${JSON.stringify(lesson)}::jsonb
    WHERE id = ${id} RETURNING id`;
  if (!row) throw new Error('LESSON_NOT_FOUND');
  return row;
}

export async function reviseSystemLesson(sql, existing, lesson) {
  const id = `lop-${existing.grade}-revision-${randomUUID()}`;
  const revision = { ...lesson, id, replacesLessonId: existing.replacesLessonId || existing.id };
  const [, , , inserted] = await sql.transaction(tx => [
    tx`SET LOCAL lock_timeout = '5s'`,
    tx`LOCK TABLE quiz_lessons IN SHARE ROW EXCLUSIVE MODE`,
    // Reserve the visible title for the new revision and flatten links from all older versions.
    tx`WITH active AS (
      SELECT id FROM quiz_lessons WHERE id = ${existing.id}
        AND document->>'replacedByLessonId' IS NULL
        AND document->>'grade' = ${String(existing.grade)}
        AND NULLIF(document->>'authorName', '') IS NULL
        AND NULLIF(document->>'authorUsername', '') IS NULL
    )
    UPDATE quiz_lessons AS previous
    SET document = previous.document || jsonb_build_object('replacedByLessonId', ${id}::text) ||
      CASE WHEN previous.id = active.id THEN jsonb_build_object(
        'archivedLessonTitle', previous.document->>'lessonTitle',
        'lessonTitle', (previous.document->>'lessonTitle') || ' [' || previous.id || ']'
      ) ELSE '{}'::jsonb END
    FROM active
    WHERE previous.id = active.id OR previous.document->>'replacedByLessonId' = active.id`,
    tx`INSERT INTO quiz_lessons (id, document, position)
      SELECT revision.document->>'id', revision.document, previous.position
      FROM quiz_lessons AS previous
      CROSS JOIN (SELECT ${JSON.stringify(revision)}::jsonb AS document) AS revision
      WHERE previous.id = ${existing.id}
        AND previous.document->>'replacedByLessonId' = revision.document->>'id'
      RETURNING id`
  ]);
  return inserted[0]?.id ?? null;
}

export async function deleteLessonIfUnused(sql, id) {
  const [deleted] = await sql`DELETE FROM quiz_lessons
    WHERE id = ${id} AND NOT EXISTS (SELECT 1 FROM quiz_attempts WHERE lesson_id = ${id})
    RETURNING id`;
  if (deleted) return { deleted: true };
  const [exists] = await sql`SELECT id FROM quiz_lessons WHERE id = ${id}`;
  if (!exists) throw new Error('LESSON_NOT_FOUND');
  return { deleted: false, reason: 'IN_USE' };
}

export function questionFeedback(question) {
  return { correctIndex: question.correctIndex, explanation: question.explanation };
}
