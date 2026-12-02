export const SCHOOL_LEVELS = [
  { id: 'primary', label: 'Tiểu học', grades: [3, 4, 5] },
  { id: 'middle', label: 'THCS', grades: [6, 7, 8, 9] },
  { id: 'high', label: 'THPT', grades: [10, 11, 12] }
];

export const GRADES = [].concat(...SCHOOL_LEVELS.map(level => level.grades));
export const gradeSupported = grade => GRADES.includes(grade);
export const gradeFilterValid = value => GRADES.some(grade => String(grade) === value);
export const CLASS_GRADE_PATTERN = '^[^0-9]*(1[0-2]|[3-9])([^0-9]|$)';
const classGradePattern = new RegExp(CLASS_GRADE_PATTERN);

export function classGrade(name) {
  return Number(classGradePattern.exec(String(name ?? ''))?.[1]) || null;
}

export function schoolSupportsGrade(school, grade) {
  return !school?.levels?.length || SCHOOL_LEVELS.some(level => school.levels.includes(level.id) && level.grades.includes(grade));
}
