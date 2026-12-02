import { SCHOOL_LEVELS, schoolSupportsGrade } from '../lib/education.js';

export function fillGradeSelect(select, options = {}) {
  const schools = options.schools || [];
  const levels = options.levels || SCHOOL_LEVELS;
  const allLabel = options.allLabel;
  const previous = select.value;
  select.replaceChildren();
  if (allLabel) select.add(new Option(allLabel, 'ALL'));
  for (const level of levels) {
    const grades = level.grades.filter(grade => !schools.length || schools.some(school => schoolSupportsGrade(school, grade)));
    if (!grades.length) continue;
    const group = document.createElement('optgroup');
    group.label = level.label;
    for (const grade of grades) group.append(new Option(`Khối ${grade}`, String(grade)));
    select.append(group);
  }
  if (Array.from(select.options).some(option => option.value === previous)) select.value = previous;
}
