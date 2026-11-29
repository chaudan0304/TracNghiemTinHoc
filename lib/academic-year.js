const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const ACADEMIC_YEAR_START_MONTH = 8;

/**
 * Computes the Vietnamese academic year string (Aug-Jul, UTC+7) for a given date.
 */
export function currentAcademicYear(date = new Date()) {
  const vn = new Date(date.getTime() + VN_OFFSET_MS);
  const year = vn.getUTCFullYear();
  const month = vn.getUTCMonth() + 1;
  const startYear = month >= ACADEMIC_YEAR_START_MONTH ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

/**
 * Validates and converts an academicYear query/body value into SQL filter bounds,
 * returning null when no year restriction is requested ('ALL' or empty).
 */
export function parseAcademicYearFilter(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw new Error('INVALID_ACADEMIC_YEAR');
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'ALL') return null;
  const match = /^(\d{4})-(\d{4})$/.exec(trimmed);
  if (!match) throw new Error('INVALID_ACADEMIC_YEAR');
  const startYear = Number(match[1]);
  const endYear = Number(match[2]);
  if (startYear < 2020 || startYear > 2100 || endYear !== startYear + 1) {
    throw new Error('INVALID_ACADEMIC_YEAR');
  }
  const start = new Date(Date.UTC(startYear, ACADEMIC_YEAR_START_MONTH - 1, 1) - VN_OFFSET_MS).toISOString();
  const end = new Date(Date.UTC(endYear, ACADEMIC_YEAR_START_MONTH - 1, 1) - VN_OFFSET_MS).toISOString();
  return { year: `${startYear}-${endYear}`, start, end };
}
