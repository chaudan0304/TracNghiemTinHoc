import { database, ensureTableOnce, json } from '../lib/server.js';
import { authenticateTeacher, clearTeacherSession, loginTeacher } from '../lib/teacher-auth.js';
import { handleTeacherAccounts, updateTeacherProfile } from '../lib/teacher-accounts.js';
import { listLessons, loadLesson } from '../lib/lesson-store.js';
import { EXCELLENT_SCORE, GOOD_SCORE, PASS_SCORE } from '../lib/score-levels.js';
import { VN_ACCENT_FROM, VN_ACCENT_TO, normalizeVnSearch } from '../lib/vn-search.js';
import { summarizeQuestionResponses } from '../lib/question-stats.js';
import { DEFAULT_SCHOOL_ID, handleSchools, validSchoolId } from '../lib/schools.js';
import { migrateSchools } from '../lib/school-migration.js';
import { currentAcademicYear, parseAcademicYearFilter } from '../lib/academic-year.js';
import { buildAttemptReview } from '../lib/attempt-detail.js';
import { buildGradebookStudents, resolveGradebookCatalog } from '../lib/gradebook.js';
import { validLessonId } from '../lib/lesson-store.js';

export function createTeacherHandler(getDatabase = database, prepare = ensureTableOnce) {
return async function handler(request, response) {
  const action = request.method === 'POST' ? request.body?.action : null;
  const isMerge = action === 'merge-students';
  const isEdit = action === 'edit-student';
  try {
    if (action === 'logout') return clearTeacherSession(response);
    if (action === 'login') return await loginTeacher(request, response, getDatabase, prepare);
    const identity = await authenticateTeacher(request, getDatabase);
    if (!identity) return json(response, 401, { error: 'UNAUTHORIZED' });
    if (action === 'update-profile') {
      if (identity.role !== 'teacher') return json(response, 403, { error: 'FORBIDDEN' });
      return await updateTeacherProfile(request, response, getDatabase(), identity);
    }

    const params = request.method === 'GET' ? new URL(request.url, 'https://local.invalid').searchParams : null;
    const type = params?.get('type') || '';
    const schoolRequest = type === 'schools' || ['create-school', 'update-school', 'migrate-schools'].includes(action);
    const accountRequest = type === 'accounts' || action === 'create-account' || action === 'update-account';
    if (identity.role !== 'admin' &&
        ((schoolRequest && request.method !== 'GET') || accountRequest || type === 'student-history' || isMerge ||
          (isEdit && !identity.canEditStudents) || request.method === 'DELETE')) {
      return json(response, 403, { error: 'FORBIDDEN' });
    }
    if (accountRequest) return await handleTeacherAccounts(request, response, getDatabase());
    if (action === 'migrate-schools') return json(response, 200, await migrateSchools(getDatabase()));
    if (schoolRequest) return await handleSchools(request, response, getDatabase(), identity.role === 'admin' ? null : identity.schoolId);
    const requestedSchool = params?.get('schoolId') || request.body?.schoolId;
    if (requestedSchool !== undefined && requestedSchool !== null && !validSchoolId(requestedSchool)) {
      return json(response, 400, { error: 'INVALID_SCHOOL' });
    }
    if (identity.role !== 'admin' && requestedSchool && requestedSchool !== identity.schoolId) {
      return json(response, 403, { error: 'FORBIDDEN' });
    }
    const schoolId = identity.role === 'admin' ? (requestedSchool || DEFAULT_SCHOOL_ID) : identity.schoolId;
    let yearFilter;
    try {
      yearFilter = parseAcademicYearFilter(params?.get('academicYear') ?? request.body?.academicYear);
    } catch (error) {
      if (error.message === 'INVALID_ACADEMIC_YEAR') return json(response, 400, { error: 'INVALID_ACADEMIC_YEAR' });
      throw error;
    }
    const targetYear = yearFilter?.year ?? null;
    const yearStart = yearFilter?.start ?? null;
    const yearEnd = yearFilter?.end ?? null;
    if (type === 'student-history') {
      const before = params.get('before');
      if (before !== null && !/^[1-9]\d{0,17}$/.test(before)) {
        return json(response, 400, { error: 'INVALID_FILTER' });
      }
      const sql = getDatabase();
      const rows = await sql`SELECT id::text AS id, changed_at, actor_username, action,
        previous_name, previous_class, current_name, current_class, attempt_count
        FROM quiz_student_history
        WHERE (${before}::bigint IS NULL OR quiz_student_history.id < ${before}::bigint)
        AND COALESCE(to_jsonb(quiz_student_history)->>'school_id', 'quynh-loc') = ${schoolId}
        ORDER BY quiz_student_history.id DESC LIMIT 51`;
      const entries = rows.slice(0, 50);
      return json(response, 200, { entries, nextBefore: rows.length > 50 ? entries.at(-1).id : null });
    }
    if (request.method === 'POST' && !isMerge && !isEdit) {
      return json(response, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    if (isMerge) {
      const { sourceName, targetName, className } = request.body;
      if (!validMergeValue(sourceName, 100) || !validMergeValue(targetName, 100) ||
          !validMergeValue(className, 30) || sourceName === targetName) {
        return json(response, 400, { error: 'INVALID_STUDENT_MERGE' });
      }
    }
    if (isEdit) {
      const { sourceName, className, targetName, targetClass } = request.body;
      if (!validMergeValue(sourceName, 100) || !validMergeValue(className, 30) ||
          !validMergeValue(targetName, 100) || !validMergeValue(targetClass, 30) ||
          (sourceName === targetName.trim() && className === targetClass.trim())) {
        return json(response, 400, { error: 'INVALID_STUDENT_EDIT' });
      }
      if (identity.classes !== null &&
          ![className, targetClass].every(value => identity.classes.includes(value.trim().toUpperCase()))) {
        return json(response, 403, { error: 'FORBIDDEN' });
      }
    }

    const sql = getDatabase();
    await prepare(sql);
    const scope = identity.classes === null ? null : JSON.stringify(identity.classes);
    if (request.method === 'GET' && type === 'academic-years') {
      const years = await sql`SELECT COALESCE(
        academic_year,
        (EXTRACT(YEAR FROM (submitted_at AT TIME ZONE 'Asia/Ho_Chi_Minh' - interval '7 months'))::int)::text
          || '-' || (EXTRACT(YEAR FROM (submitted_at AT TIME ZONE 'Asia/Ho_Chi_Minh' - interval '7 months'))::int + 1)::text
      ) AS academic_year,
      COUNT(*)::int AS attempt_count
      FROM quiz_attempts
      WHERE school_id = ${schoolId}
      AND COALESCE(jsonb_exists(${scope}::jsonb, upper(btrim(class_name))), true)
      GROUP BY 1
      ORDER BY 1 DESC`;
      return json(response, 200, { currentYear: currentAcademicYear(), years });
    }
    if (isEdit) {
      const { sourceName, className, targetName, targetClass } = request.body;
      const [, , [result]] = await sql.transaction(tx => [
        tx`LOCK TABLE quiz_attempts IN SHARE ROW EXCLUSIVE MODE`,
        tx`SELECT set_config('quiz.audit_actor', ${identity.username}, true), set_config('quiz.audit_action', 'edit-student', true)`,
        tx`WITH target AS (
          SELECT EXISTS (
            SELECT 1 FROM quiz_attempts
            WHERE student_name = ${targetName.trim()} AND class_name = ${targetClass.trim()} AND school_id = ${schoolId}
              AND (${targetYear}::text IS NULL OR academic_year = ${targetYear} OR (academic_year IS NULL AND submitted_at >= ${yearStart}::timestamptz AND submitted_at < ${yearEnd}::timestamptz))
          ) AS already_exists
        ), updated AS (
          UPDATE quiz_attempts AS source
          SET student_name = ${targetName.trim()}, class_name = ${targetClass.trim()},
            original_student_name = COALESCE(source.original_student_name, source.student_name),
            original_class_name = COALESCE(source.original_class_name, source.class_name)
          FROM target
          WHERE source.student_name = ${sourceName} AND source.class_name = ${className} AND source.school_id = ${schoolId}
            AND (${targetYear}::text IS NULL OR source.academic_year = ${targetYear} OR (source.academic_year IS NULL AND source.submitted_at >= ${yearStart}::timestamptz AND source.submitted_at < ${yearEnd}::timestamptz))
            AND NOT target.already_exists
          RETURNING source.id
        ) SELECT (SELECT COUNT(*)::int FROM updated) AS updated_count, already_exists AS target_exists
          FROM target`
      ]);
      if (result.target_exists) return json(response, 409, { error: 'STUDENT_EDIT_DUPLICATE' });
      if (!result.updated_count) return json(response, 409, { error: 'STUDENT_EDIT_CHANGED' });
      return json(response, 200, { updatedCount: result.updated_count });
    }
    if (isMerge) {
      const { sourceName, targetName, className } = request.body;
      // Serialize merges and keep the selected target in place while moving its classmate's attempts.
      const [, , [result]] = await sql.transaction(tx => [
        tx`LOCK TABLE quiz_attempts IN SHARE ROW EXCLUSIVE MODE`,
        tx`SELECT set_config('quiz.audit_actor', ${identity.username}, true), set_config('quiz.audit_action', 'merge-students', true)`,
        tx`WITH moved AS (
          UPDATE quiz_attempts AS source
          SET student_name = ${targetName}, original_student_name = COALESCE(source.original_student_name, source.student_name)
          WHERE source.student_name = ${sourceName} AND source.class_name = ${className} AND source.school_id = ${schoolId}
            AND (${targetYear}::text IS NULL OR source.academic_year = ${targetYear} OR (source.academic_year IS NULL AND source.submitted_at >= ${yearStart}::timestamptz AND source.submitted_at < ${yearEnd}::timestamptz))
            AND EXISTS (
              SELECT 1 FROM quiz_attempts AS target
              WHERE target.student_name = ${targetName} AND target.class_name = source.class_name AND target.school_id = source.school_id
                AND (${targetYear}::text IS NULL OR target.academic_year = ${targetYear} OR (target.academic_year IS NULL AND target.submitted_at >= ${yearStart}::timestamptz AND target.submitted_at < ${yearEnd}::timestamptz))
            )
          RETURNING source.id
        ) SELECT COUNT(*)::int AS merged_count FROM moved`
      ]);
      if (!result.merged_count) return json(response, 409, { error: 'STUDENT_MERGE_CHANGED' });
      return json(response, 200, { mergedCount: result.merged_count });
    }
    if (request.method === 'GET') {
      const classFilter = params.get('className') || '';
      const requestedClass = classFilter.trim();
      if (identity.classes !== null && requestedClass && !((type === 'ranking' || type === 'gradebook') && requestedClass === 'ALL') &&
          !identity.classes.includes(requestedClass.toUpperCase())) {
        return json(response, 403, { error: 'FORBIDDEN' });
      }
      if (type === 'attempt-detail') {
        const attemptId = String(params.get('attemptId') || '');
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(attemptId)) {
          return json(response, 400, { error: 'INVALID_ID' });
        }
        const [attempt] = await sql`SELECT id, lesson_id, student_name, class_name, answers,
          correct_count, total_questions, score, time_taken_seconds, submitted_at
          FROM quiz_attempts
          WHERE id = ${attemptId}
            AND school_id = ${schoolId}
            AND COALESCE(jsonb_exists(${scope}::jsonb, upper(btrim(class_name))), true)`;
        if (!attempt) return json(response, 404, { error: 'ATTEMPT_NOT_FOUND' });
        let lesson = null;
        try {
          lesson = await loadLesson(sql, attempt.lesson_id);
        } catch (error) {
          if (error.message !== 'LESSON_NOT_FOUND') throw error;
        }
        return json(response, 200, buildAttemptReview(attempt, lesson));
      }
      if (type === 'gradebook') {
        const grade = params.get('grade') || '';
        const scoring = params.get('scoring') || 'max';
        const className = requestedClass;
        const rawLessonIds = params.get('lessonIds');
        if (!/^[345]$/.test(grade) || !['max', 'latest'].includes(scoring) || className.length > 30) {
          return json(response, 400, { error: 'INVALID_FILTER' });
        }
        let requestedIds = null;
        if (rawLessonIds !== null && rawLessonIds.trim() !== '') {
          requestedIds = rawLessonIds.split(',').map(item => item.trim()).filter(Boolean);
          if (!requestedIds.length || requestedIds.length > 100 || !requestedIds.every(validLessonId)) {
            return json(response, 400, { error: 'INVALID_LESSON' });
          }
        }
        const catalog = await listLessons(sql);
        const { selectedLessons, selectedIds, aliasMap } = resolveGradebookCatalog(catalog, grade, requestedIds, schoolId);
        if (!selectedIds.length) {
          return json(response, 200, { grade, scoring, lessons: [], students: [] });
        }
        const selectedJson = JSON.stringify(selectedIds);
        const aliasJson = JSON.stringify(aliasMap);
        const records = await sql`SELECT student_name, class_name, mapped_lesson_id AS lesson_id,
          MAX(score)::float AS max_score,
          (ARRAY_AGG(score ORDER BY submitted_at DESC, id DESC))[1]::float AS latest_score
          FROM quiz_attempts
          CROSS JOIN LATERAL (SELECT COALESCE(${aliasJson}::jsonb ->> lesson_id, lesson_id) AS mapped_lesson_id) AS mapped
          WHERE school_id = ${schoolId}
            AND (${targetYear}::text IS NULL OR academic_year = ${targetYear} OR (academic_year IS NULL AND submitted_at >= ${yearStart}::timestamptz AND submitted_at < ${yearEnd}::timestamptz))
            AND COALESCE(jsonb_exists(${scope}::jsonb, upper(btrim(class_name))), true)
            AND (${className} = '' OR ${className} = 'ALL' OR class_name = ${className})
            AND jsonb_exists(${selectedJson}::jsonb, mapped_lesson_id)
          GROUP BY student_name, class_name, mapped_lesson_id`;
        return json(response, 200, {
          grade,
          scoring,
          lessons: selectedLessons,
          students: buildGradebookStudents(records, selectedLessons, scoring)
        });
      }
      if (type === 'student-attempts') {
        const studentName = params.get('studentName') || '';
        const className = classFilter;
        const offset = Number(params.get('offset') ?? '0');
        if (!studentName.trim() || studentName.length > 100 || !className.trim() ||
            className.length > 30 || !Number.isSafeInteger(offset) || offset < 0) {
          return json(response, 400, { error: 'INVALID_FILTER' });
        }

        const pageSize = 50;
        const rows = await sql`SELECT id, lesson_id, correct_count, total_questions, score, time_taken_seconds, submitted_at
          FROM quiz_attempts WHERE student_name = ${studentName} AND class_name = ${className}
          AND school_id = ${schoolId}
          AND (${targetYear}::text IS NULL OR academic_year = ${targetYear} OR (academic_year IS NULL AND submitted_at >= ${yearStart}::timestamptz AND submitted_at < ${yearEnd}::timestamptz))
          AND COALESCE(jsonb_exists(${scope}::jsonb, upper(btrim(class_name))), true)
          ORDER BY submitted_at DESC, id DESC LIMIT ${pageSize + 1} OFFSET ${offset}`;
        return json(response, 200, { rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize });
      }
      if (type === 'ranking') {
        const mode = params.get('mode') || (classFilter ? 'student' : 'class');
        const className = requestedClass;
        if (className.length > 30) return json(response, 400, { error: 'INVALID_FILTER' });

        const { gradeTotals, lessonIdsByGrade, aliases } = await loadRankingCatalog(sql, schoolId);
        const catalog = JSON.stringify(lessonIdsByGrade);
        const revisions = JSON.stringify(aliases);

        if (mode === 'student') {
          if (params.has('offset')) {
            const studentOffset = Number(params.get('offset') ?? '0');
            const studentLimit = Number(params.get('limit') ?? '100');
            const gradeFilter = params.get('grade') || 'ALL';
            const searchQuery = params.get('search')?.trim() || '';
            if (!Number.isSafeInteger(studentOffset) || studentOffset < 0 ||
                !Number.isInteger(studentLimit) || studentLimit < 1 || studentLimit > 100 ||
                !['ALL', '3', '4', '5'].includes(gradeFilter) || searchQuery.length > 100) {
              return json(response, 400, { error: 'INVALID_FILTER' });
            }
            const searchNorm = normalizeVnSearch(searchQuery);
            const [row] = await sql`WITH student_agg AS (
              SELECT student_name,
                class_name,
                COUNT(DISTINCT progress_lesson_id) FILTER (
                  WHERE jsonb_exists(${catalog}::jsonb -> COALESCE(substring(class_name FROM '^[^0-9]*([345])'), 'all'), progress_lesson_id)
                )::int AS completed_lessons,
                COUNT(*)::int AS total_attempts,
                COALESCE(ROUND(AVG(score), 1), 0)::float AS avg_score,
                COALESCE(MAX(score), 0)::float AS max_score,
                COALESCE(ROUND(AVG(time_taken_seconds)), 0)::int AS avg_time_seconds,
                AVG(time_taken_seconds) AS raw_avg_time,
                MAX(submitted_at) AS latest_submission
              FROM quiz_attempts
              CROSS JOIN LATERAL (SELECT COALESCE(${revisions}::jsonb ->> lesson_id, lesson_id) AS progress_lesson_id) AS progress
              WHERE (${className} = '' OR ${className} = 'ALL' OR class_name = ${className})
                AND (${gradeFilter} = 'ALL' OR substring(class_name FROM '^[^0-9]*([345])') = ${gradeFilter})
                AND (${searchNorm} = '' OR position(${searchNorm} in translate(lower(student_name), ${VN_ACCENT_FROM}, ${VN_ACCENT_TO})) > 0)
                AND school_id = ${schoolId}
                AND (${targetYear}::text IS NULL OR academic_year = ${targetYear} OR (academic_year IS NULL AND submitted_at >= ${yearStart}::timestamptz AND submitted_at < ${yearEnd}::timestamptz))
                AND COALESCE(jsonb_exists(${scope}::jsonb, upper(btrim(class_name))), true)
              GROUP BY student_name, class_name
            ), summary AS (
              SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE avg_score >= ${EXCELLENT_SCORE})::int AS good,
                COUNT(*) FILTER (WHERE avg_score >= ${GOOD_SCORE} AND avg_score < ${EXCELLENT_SCORE})::int AS fair,
                COUNT(*) FILTER (WHERE avg_score >= ${PASS_SCORE} AND avg_score < ${GOOD_SCORE})::int AS pass,
                COUNT(*) FILTER (WHERE avg_score < ${PASS_SCORE})::int AS low
              FROM student_agg
            )
            SELECT summary.total, summary.good, summary.fair, summary.pass, summary.low,
              COALESCE((
                SELECT json_agg(page_row ORDER BY row_rank) FROM (
                  SELECT ROW_NUMBER() OVER (ORDER BY avg_score DESC, raw_avg_time ASC NULLS LAST, student_name ASC, class_name ASC)::int AS row_rank,
                    json_build_object(
                      'student_name', student_name,
                      'class_name', class_name,
                      'completed_lessons', completed_lessons,
                      'total_attempts', total_attempts,
                      'avg_score', avg_score,
                      'max_score', max_score,
                      'avg_time_seconds', avg_time_seconds,
                      'latest_submission', latest_submission
                    ) AS page_row
                  FROM student_agg
                  ORDER BY avg_score DESC, raw_avg_time ASC NULLS LAST, student_name ASC, class_name ASC
                  LIMIT ${studentLimit} OFFSET ${studentOffset}
                ) AS paged
              ), '[]'::json) AS students
            FROM summary`;
            const students = Array.isArray(row?.students) ? row.students : [];
            const total = Number(row?.total) || 0;
            return json(response, 200, {
              students,
              total,
              hasMore: studentOffset + students.length < total,
              summary: {
                good: Number(row?.good) || 0,
                fair: Number(row?.fair) || 0,
                pass: Number(row?.pass) || 0,
                low: Number(row?.low) || 0
              },
              gradeTotals
            });
          }

          const students = await sql`SELECT student_name,
            class_name,
            COUNT(DISTINCT progress_lesson_id) FILTER (
              WHERE jsonb_exists(${catalog}::jsonb -> COALESCE(substring(class_name FROM '^[^0-9]*([345])'), 'all'), progress_lesson_id)
            )::int AS completed_lessons,
            COUNT(*)::int AS total_attempts,
            COALESCE(ROUND(AVG(score), 1), 0)::float AS avg_score,
            COALESCE(MAX(score), 0)::float AS max_score,
            COALESCE(ROUND(AVG(time_taken_seconds)), 0)::int AS avg_time_seconds,
            MAX(submitted_at) AS latest_submission
            FROM quiz_attempts
            CROSS JOIN LATERAL (SELECT COALESCE(${revisions}::jsonb ->> lesson_id, lesson_id) AS progress_lesson_id) AS progress
            WHERE (${className} = '' OR ${className} = 'ALL' OR class_name = ${className})
            AND school_id = ${schoolId}
            AND (${targetYear}::text IS NULL OR academic_year = ${targetYear} OR (academic_year IS NULL AND submitted_at >= ${yearStart}::timestamptz AND submitted_at < ${yearEnd}::timestamptz))
          AND COALESCE(jsonb_exists(${scope}::jsonb, upper(btrim(class_name))), true)
            GROUP BY student_name, class_name
            ORDER BY avg_score DESC,
              AVG(time_taken_seconds) ASC NULLS LAST, student_name ASC, class_name ASC`;
          return json(response, 200, { students, gradeTotals });
        }

        const classes = await sql`SELECT class_name,
          COUNT(DISTINCT student_name)::int AS student_count,
          COUNT(DISTINCT progress_lesson_id) FILTER (
            WHERE jsonb_exists(${catalog}::jsonb -> COALESCE(substring(class_name FROM '^[^0-9]*([345])'), 'all'), progress_lesson_id)
          )::int AS completed_lessons,
          COUNT(*)::int AS total_attempts,
          COALESCE(ROUND(AVG(score), 1), 0)::float AS avg_score,
          COALESCE(MAX(score), 0)::float AS max_score,
          COUNT(*) FILTER (WHERE score >= ${EXCELLENT_SCORE})::int AS good_count,
          MAX(submitted_at) AS latest_submission
          FROM quiz_attempts
          CROSS JOIN LATERAL (SELECT COALESCE(${revisions}::jsonb ->> lesson_id, lesson_id) AS progress_lesson_id) AS progress
          WHERE school_id = ${schoolId}
          AND (${targetYear}::text IS NULL OR academic_year = ${targetYear} OR (academic_year IS NULL AND submitted_at >= ${yearStart}::timestamptz AND submitted_at < ${yearEnd}::timestamptz))
          AND COALESCE(jsonb_exists(${scope}::jsonb, upper(btrim(class_name))), true)
          GROUP BY class_name
          ORDER BY (COUNT(*) FILTER (WHERE score >= ${EXCELLENT_SCORE}))::numeric / COUNT(*) DESC,
            avg_score DESC, class_name ASC`;
        return json(response, 200, { classes, gradeTotals });
      }

      const lessonId = params.get('lessonId') || '';
      const offset = Number(params.get('offset') ?? '0');
      if (!/^[a-z0-9-]{1,64}$/.test(lessonId)) return json(response, 400, { error: 'INVALID_LESSON' });
      if (type === 'classes') {
        const classes = await sql`SELECT DISTINCT class_name FROM quiz_attempts
          WHERE lesson_id = ${lessonId}
          AND school_id = ${schoolId}
          AND (${targetYear}::text IS NULL OR academic_year = ${targetYear} OR (academic_year IS NULL AND submitted_at >= ${yearStart}::timestamptz AND submitted_at < ${yearEnd}::timestamptz))
          AND COALESCE(jsonb_exists(${scope}::jsonb, upper(btrim(class_name))), true)
          ORDER BY class_name`;
        return json(response, 200, { classes: classes.map(row => row.class_name) });
      }
      const className = classFilter;
      const search = params.get('search')?.trim() || '';
      if (className.length > 30 || search.length > 100 || !Number.isSafeInteger(offset) || offset < 0) {
        return json(response, 400, { error: 'INVALID_FILTER' });
      }
      if (params.get('questionStats') === '1') {
        const lesson = await loadLesson(sql, lessonId);
        const counts = await sql`SELECT (item.ordinal - 1)::int AS question_index,
          item.answer AS answer, COUNT(*)::int AS count
          FROM quiz_attempts AS attempt
          CROSS JOIN LATERAL jsonb_array_elements_text(attempt.answers) WITH ORDINALITY AS item(answer, ordinal)
          WHERE attempt.lesson_id = ${lessonId}
          AND (${className} = '' OR attempt.class_name = ${className})
          AND (${search} = '' OR position(lower(${search}) in lower(attempt.student_name)) > 0)
          AND attempt.school_id = ${schoolId}
          AND (${targetYear}::text IS NULL OR attempt.academic_year = ${targetYear} OR (attempt.academic_year IS NULL AND attempt.submitted_at >= ${yearStart}::timestamptz AND attempt.submitted_at < ${yearEnd}::timestamptz))
          AND COALESCE(jsonb_exists(${scope}::jsonb, upper(btrim(attempt.class_name))), true)
          GROUP BY item.ordinal, item.answer`;
        return json(response, 200, { questions: summarizeQuestionResponses(lesson, counts) });
      }
      if (params.get('stats') === '1') {
        const [row] = await sql`SELECT COUNT(*)::int AS total,
          COALESCE(ROUND(AVG(score), 1), 0) AS avg,
          COALESCE(MAX(score), 0) AS max,
          COUNT(*) FILTER (WHERE score >= ${EXCELLENT_SCORE})::int AS good_count
          FROM quiz_attempts WHERE lesson_id = ${lessonId}
          AND (${className} = '' OR class_name = ${className})
          AND (${search} = '' OR position(lower(${search}) in lower(student_name)) > 0)
          AND school_id = ${schoolId}
          AND (${targetYear}::text IS NULL OR academic_year = ${targetYear} OR (academic_year IS NULL AND submitted_at >= ${yearStart}::timestamptz AND submitted_at < ${yearEnd}::timestamptz))
          AND COALESCE(jsonb_exists(${scope}::jsonb, upper(btrim(class_name))), true)`;
        return json(response, 200, { stats: {
          total: row.total,
          avg: Number(row.avg),
          max: Number(row.max),
          goodRatio: row.total ? Math.round(row.good_count * 100 / row.total) : 0
        } });
      }
      const rows = await sql`SELECT id, lesson_id, student_name, class_name, correct_count, total_questions, score, time_taken_seconds, submitted_at
        FROM quiz_attempts WHERE lesson_id = ${lessonId}
        AND (${className} = '' OR class_name = ${className})
        AND (${search} = '' OR position(lower(${search}) in lower(student_name)) > 0)
        AND school_id = ${schoolId}
        AND (${targetYear}::text IS NULL OR academic_year = ${targetYear} OR (academic_year IS NULL AND submitted_at >= ${yearStart}::timestamptz AND submitted_at < ${yearEnd}::timestamptz))
          AND COALESCE(jsonb_exists(${scope}::jsonb, upper(btrim(class_name))), true)
        ORDER BY submitted_at DESC, id DESC LIMIT 100 OFFSET ${offset}`;
      return json(response, 200, { rows });
    }
    if (request.method === 'DELETE') {
      const id = String(request.body?.id || '');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return json(response, 400, { error: 'INVALID_ID' });
      await sql`DELETE FROM quiz_attempts WHERE id = ${id} AND school_id = ${schoolId}`;
      return json(response, 200, { ok: true });
    }
    return json(response, 405, { error: 'METHOD_NOT_ALLOWED' });
  } catch (error) {
    if (error.code === '23505') return json(response, 409, { error: 'SCHOOL_ALREADY_EXISTS' });
    if (error.message === 'DATABASE_NOT_CONFIGURED' || error.code === '42P01') return json(response, 503, { error: 'STORAGE_NOT_CONFIGURED' });
    if (error.message === 'LESSON_NOT_FOUND') return json(response, 404, { error: 'LESSON_NOT_FOUND' });
    console.error('Teacher API failed', error);
    return json(response, 500, { error: 'SERVER_ERROR' });
  }
}
}

function validMergeValue(value, maxLength) {
  return typeof value === 'string' && value.length <= maxLength && Boolean(value.trim());
}

async function loadRankingCatalog(sql, schoolId = null) {
  const lessons = await listLessons(sql);
  const lessonIdsByGrade = { '3': [], '4': [], '5': [], all: [] };
  const aliases = Object.fromEntries(lessons.filter(lesson => lesson.replacesLessonId).map(lesson => [lesson.id, lesson.replacesLessonId]));
  for (const { id, grade, replacesLessonId, hidden, schoolId: lessonSchoolId } of lessons) {
    if (replacesLessonId || hidden || (lessonSchoolId && schoolId && lessonSchoolId !== schoolId)) continue;
    lessonIdsByGrade.all.push(id);
    lessonIdsByGrade[grade]?.push(id);
  }
  const gradeTotals = Object.fromEntries(Object.entries(lessonIdsByGrade).map(([grade, lessons]) => [grade, lessons.length]));
  return { gradeTotals, lessonIdsByGrade, aliases };
}

export default createTeacherHandler();

