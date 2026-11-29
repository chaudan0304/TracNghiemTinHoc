import { getLessonSchoolIds } from './lesson-store.js';

function matchesSchoolScope(lesson, scopeSchools) {
  if (!scopeSchools) return true;
  const targets = getLessonSchoolIds(lesson);
  return !targets.length || targets.some(id => scopeSchools.includes(id));
}

/**
 * Resolves the selected gradebook lessons and maps older replaced lesson IDs
 * onto their current active replacement so progress stays unified across versions.
 */
export function resolveGradebookCatalog(catalog, grade, requestedIds = null, schoolId = null) {
  const scopeSchools = Array.isArray(schoolId) ? schoolId : (schoolId ? [schoolId] : null);
  const byId = new Map(catalog.map(lesson => [lesson.id, lesson]));
  const activeForGrade = catalog.filter(
    lesson => String(lesson.grade) === String(grade) && !lesson.hidden && !lesson.replacedByLessonId &&
      matchesSchoolScope(lesson, scopeSchools)
  );

  let selectedLessons;
  if (Array.isArray(requestedIds) && requestedIds.length > 0) {
    const picked = [];
    const seen = new Set();
    for (const id of requestedIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const lesson = byId.get(id);
      if (lesson && String(lesson.grade) === String(grade) && matchesSchoolScope(lesson, scopeSchools)) {
        picked.push(lesson);
      }
    }
    selectedLessons = picked;
  } else {
    selectedLessons = activeForGrade;
  }

  const selectedSet = new Set(selectedLessons.map(lesson => lesson.id));
  const aliasMap = {};
  for (const lesson of catalog) {
    if (lesson.replacedByLessonId && selectedSet.has(lesson.replacedByLessonId) && !selectedSet.has(lesson.id)) {
      aliasMap[lesson.id] = lesson.replacedByLessonId;
    }
    if (lesson.replacesLessonId && selectedSet.has(lesson.replacesLessonId) && !selectedSet.has(lesson.id)) {
      aliasMap[lesson.id] = lesson.replacesLessonId;
    }
  }

  return {
    selectedLessons: selectedLessons.map(lesson => ({
      id: lesson.id,
      grade: lesson.grade,
      lessonTitle: lesson.lessonTitle
    })),
    selectedIds: selectedLessons.map(lesson => lesson.id),
    aliasMap
  };
}

/**
 * Aggregates per-(school, student, class, lesson) scores into sorted student gradebook rows.
 */
export function buildGradebookStudents(records, selectedLessons, scoring = 'max') {
  const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
  const students = new Map();

  for (const row of records) {
    const school = row.school_id || '';
    const key = `${school}\0${row.class_name}\0${row.student_name}`;
    if (!students.has(key)) {
      students.set(key, {
        ...(row.school_id ? { schoolId: row.school_id } : {}),
        studentName: row.student_name,
        className: row.class_name,
        scores: {}
      });
    }
    const student = students.get(key);
    const rawScore = scoring === 'latest' ? row.latest_score : row.max_score;
    const numeric = Number(rawScore);
    if (!Number.isFinite(numeric)) continue;
    const prev = student.scores[row.lesson_id];
    if (prev === undefined || (scoring !== 'latest' && numeric > prev) || scoring === 'latest') {
      student.scores[row.lesson_id] = numeric;
    }
  }

  const list = [...students.values()].map(student => {
    const values = selectedLessons
      .map(lesson => student.scores[lesson.id])
      .filter(value => typeof value === 'number' && Number.isFinite(value));
    const completedCount = values.length;
    const averageScore = completedCount
      ? Number((values.reduce((sum, value) => sum + value, 0) / completedCount).toFixed(2))
      : null;
    return {
      ...student,
      completedCount,
      averageScore
    };
  });

  list.sort((a, b) => collator.compare(a.className, b.className) ||
    collator.compare(a.studentName, b.studentName) ||
    collator.compare(a.schoolId || '', b.schoolId || ''));
  return list;
}
