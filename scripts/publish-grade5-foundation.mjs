import { pathToFileURL } from 'node:url';
import { database } from '../lib/server.js';
import { normalizeLessonUpdate } from '../lib/lesson-input.js';
import { grade5Revisions } from './grade5-revised-data.mjs';
import { grade5FoundationLessons } from './grade5-foundation-data.mjs';

export async function publishGrade5Foundation(sql) {
  const [foundation, revisions] = await Promise.all([grade5FoundationLessons(), grade5Revisions()]);
  const previousByRoot = new Map(revisions.map(lesson => [lesson.replacesLessonId, lesson]));
  const items = foundation.map(lesson => {
    const previous = previousByRoot.get(lesson.id);
    const validated = normalizeLessonUpdate(lesson, previous);
    return { root: lesson.id, old: previous.id, next: `${lesson.id}-v3`,
      expected: previous.questions, questions: validated.questions };
  });
  const data = JSON.stringify(items);
  const total = items.length;

  const [, , archived, inserted, status] = await sql.transaction(tx => [
    tx`SET LOCAL lock_timeout = '5s'`,
    tx`LOCK TABLE quiz_lessons IN SHARE ROW EXCLUSIVE MODE`,
    tx`WITH incoming AS (
      SELECT item FROM jsonb_array_elements(${data}::jsonb) AS input(item)
    ), ready AS (
      SELECT item FROM incoming
      JOIN quiz_lessons AS root ON root.id = item->>'root'
      JOIN quiz_lessons AS current ON current.id = item->>'old'
      LEFT JOIN quiz_lessons AS next ON next.id = item->>'next'
      WHERE root.document->>'replacedByLessonId' = current.id
        AND current.document->>'replacesLessonId' = root.id
        AND current.document->>'replacedByLessonId' IS NULL
        AND current.document->>'grade' = '5'
        AND current.document->>'authorName' IS NULL
        AND current.document->'questions' = item->'expected'
        AND next.id IS NULL
    )
    UPDATE quiz_lessons AS previous
    SET document = previous.document || jsonb_build_object('replacedByLessonId', item->>'next') ||
      CASE WHEN previous.id = item->>'old' THEN jsonb_build_object(
        'archivedLessonTitle', previous.document->>'lessonTitle',
        'lessonTitle', (previous.document->>'lessonTitle') || ' [' || previous.id || ']'
      ) ELSE '{}'::jsonb END
    FROM ready
    WHERE (SELECT count(*) FROM ready) = ${total}
      AND previous.id IN (item->>'root', item->>'old')
    RETURNING previous.id`,
    tx`WITH pending AS (
      SELECT item, previous.document, previous.position
      FROM jsonb_array_elements(${data}::jsonb) AS input(item)
      JOIN quiz_lessons AS previous ON previous.id = item->>'old'
      JOIN quiz_lessons AS root ON root.id = item->>'root'
      LEFT JOIN quiz_lessons AS next ON next.id = item->>'next'
      WHERE previous.document->>'replacedByLessonId' = item->>'next'
        AND root.document->>'replacedByLessonId' = item->>'next'
        AND previous.document->>'archivedLessonTitle' IS NOT NULL
        AND next.id IS NULL
    )
    INSERT INTO quiz_lessons (id, document, position)
    SELECT item->>'next', document - 'replacedByLessonId' - 'archivedLessonTitle' || jsonb_build_object(
      'id', item->>'next',
      'lessonTitle', document->>'archivedLessonTitle',
      'questions', item->'questions'
    ), position
    FROM pending WHERE (SELECT count(*) FROM pending) = ${total}
    RETURNING id`,
    tx`SELECT count(*)::int AS total
      FROM jsonb_array_elements(${data}::jsonb) AS input(item)
      JOIN quiz_lessons AS current ON current.id = item->>'next'
      JOIN quiz_lessons AS previous ON previous.id = item->>'old'
      JOIN quiz_lessons AS root ON root.id = item->>'root'
      WHERE current.document->>'replacedByLessonId' IS NULL
        AND current.document->>'replacesLessonId' = root.id
        AND current.document->'questions' = item->'questions'
        AND previous.document->>'replacedByLessonId' = current.id
        AND root.document->>'replacedByLessonId' = current.id`
  ]);

  if (status[0]?.total !== total || (inserted.length && archived.length !== total * 2)) {
    throw new Error('GRADE_5_FOUNDATION_CONFLICT');
  }
  return { total, inserted: inserted.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await publishGrade5Foundation(database()));
  } catch (error) {
    console.error(error.code || (error.message === 'GRADE_5_FOUNDATION_CONFLICT'
      ? error.message : 'GRADE_5_FOUNDATION_PUBLISH_FAILED'));
    process.exitCode = 1;
  }
}
