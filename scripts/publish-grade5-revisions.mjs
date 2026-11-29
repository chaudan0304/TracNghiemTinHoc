import { pathToFileURL } from 'node:url';
import { database } from '../lib/server.js';
import { grade5Revisions } from './grade5-revised-data.mjs';

export async function publishGrade5Revisions(sql) {
  const revisions = await grade5Revisions();
  const documents = JSON.stringify(revisions);
  const invalid = await sql`SELECT item->>'id' AS id
    FROM jsonb_array_elements(${documents}::jsonb) AS incoming(item)
    LEFT JOIN quiz_lessons AS parent ON parent.id = item->>'replacesLessonId'
    LEFT JOIN quiz_lessons AS revision ON revision.id = item->>'id'
    WHERE (parent.document->>'grade') IS DISTINCT FROM '5'
      OR (revision.id IS NOT NULL AND revision.document IS DISTINCT FROM item)`;
  if (invalid.length) throw new Error('GRADE_5_REVISION_CONFLICT');
  const [, , inserted, linked] = await sql.transaction(tx => [
    tx`SET LOCAL lock_timeout = '5s'`,
    tx`LOCK TABLE quiz_lessons IN SHARE ROW EXCLUSIVE MODE`,
    tx`INSERT INTO quiz_lessons (id, document, position)
      SELECT item->>'id', item, parent.position
      FROM jsonb_array_elements(${documents}::jsonb) AS revision(item)
      JOIN quiz_lessons AS parent ON parent.id = revision.item->>'replacesLessonId'
      WHERE (parent.document->>'grade')::int = 5
        AND (parent.document->>'replacedByLessonId' IS NULL
          OR parent.document->>'replacedByLessonId' = revision.item->>'id')
      ON CONFLICT (id) DO NOTHING RETURNING id`,
    tx`UPDATE quiz_lessons AS parent
      SET document = jsonb_set(parent.document, '{replacedByLessonId}', to_jsonb(revision.id), true)
      FROM quiz_lessons AS revision
      WHERE parent.id = revision.document->>'replacesLessonId'
        AND revision.id IN (SELECT item->>'id' FROM jsonb_array_elements(${documents}::jsonb) AS input(item))
        AND parent.document->>'replacedByLessonId' IS NULL
      RETURNING parent.id`
  ]);
  const [result] = await sql`SELECT count(*)::int AS total FROM quiz_lessons AS parent JOIN quiz_lessons AS revision
    ON revision.id = parent.document->>'replacedByLessonId'
      AND parent.id = revision.document->>'replacesLessonId'
    WHERE revision.id IN (SELECT item->>'id' FROM jsonb_array_elements(${documents}::jsonb) AS input(item))`;
  if (result.total !== revisions.length) throw new Error('GRADE_5_REVISIONS_INCOMPLETE');
  return { total: result.total, inserted: inserted.length, linked: linked.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(await publishGrade5Revisions(database()));
}
