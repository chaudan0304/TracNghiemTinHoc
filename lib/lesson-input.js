import { gradeSupported } from './education.js';

export const LESSON_LIMITS = {
  lessons: 20,
  questions: 100,
  batchQuestions: 500,
  bytes: 2 * 1024 * 1024,
  imageUrlChars: 500,
  imageDataUrlChars: 200 * 1024
};

export class LessonInputError extends Error {}

function requiredText(value, maxLength, label, optional = false) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (typeof value !== 'string' || (!optional && !trimmed) || trimmed.length > maxLength || trimmed.includes('\0')) {
    throw new LessonInputError(`${label} ${optional ? 'phải có tối đa' : 'phải có từ 1 đến'} ${maxLength} ký tự.`);
  }
  return trimmed;
}

export function normalizeLessonTitle(value, label = 'Tên bài') {
  return requiredText(value, 160, label);
}

/**
 * Validates an optional question illustration image as a safe relative asset path,
 * HTTPS URL, or bounded raster data URL (excluding SVG to prevent script injection).
 */
export function normalizeQuestionImageUrl(value, label = 'Ảnh minh họa') {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.includes('\0')) {
    throw new LessonInputError(`${label}: Đường dẫn ảnh không hợp lệ.`);
  }
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/[\r\n\t]/.test(trimmed)) {
    throw new LessonInputError(`${label}: Đường dẫn ảnh không được chứa ký tự điều khiển.`);
  }
  if (/^\/(images|assets)\/[a-zA-Z0-9][a-zA-Z0-9._\/-]*$/.test(trimmed) && !trimmed.includes('..')) {
    if (trimmed.length > LESSON_LIMITS.imageUrlChars) {
      throw new LessonInputError(`${label}: Đường dẫn ảnh quá dài.`);
    }
    return trimmed;
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+=*$/i.test(trimmed)) {
    if (trimmed.length > LESSON_LIMITS.imageDataUrlChars) {
      throw new LessonInputError(`${label}: Ảnh tải lên quá lớn (tối đa khoảng 150 KB mỗi câu).`);
    }
    return trimmed;
  }
  if (trimmed.startsWith('https://')) {
    if (trimmed.length > LESSON_LIMITS.imageUrlChars) {
      throw new LessonInputError(`${label}: Liên kết ảnh tối đa ${LESSON_LIMITS.imageUrlChars} ký tự.`);
    }
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new LessonInputError(`${label}: Liên kết ảnh không hợp lệ.`);
    }
    if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
      throw new LessonInputError(`${label}: Liên kết ảnh phải là URL https:// hợp lệ.`);
    }
    return trimmed;
  }
  throw new LessonInputError(`${label}: Chỉ hỗ trợ liên kết https://, đường dẫn /images/... hoặc ảnh PNG/JPG/WebP tải lên.`);
}

function validateLessonFields(item, index) {
  const label = `Bài ${index + 1}`;
  if (!gradeSupported(item?.grade)) throw new LessonInputError(`${label}: Khối phải từ 3 đến 12.`);
  const title = normalizeLessonTitle(item.title, `${label}: Tên bài`);
  if (!Number.isInteger(item.minutes) || item.minutes < 1 || item.minutes > 120) {
    throw new LessonInputError(`${label}: Thời gian phải là số nguyên từ 1 đến 120 phút.`);
  }
  if (!Array.isArray(item.questions) || !item.questions.length || item.questions.length > LESSON_LIMITS.questions) {
    throw new LessonInputError(`${label}: Cần từ 1 đến ${LESSON_LIMITS.questions} câu hỏi.`);
  }
  const prefix = `lop-${item.grade}-`;
  const slug = title.toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64 - prefix.length).replace(/-$/, '');
  if (!slug) throw new LessonInputError(`${label}: Tên bài cần có chữ cái hoặc chữ số.`);
  return {
    id: prefix + slug,
    grade: item.grade,
    lessonTitle: title,
    timeLimitSeconds: item.minutes * 60,
    subjectBadge: `TIN HỌC LỚP ${item.grade}`,
    gameTitle: `CHINH PHỤC TIN HỌC LỚP ${item.grade}`,
    pointsPerQuestion: 10 / item.questions.length,
    questions: item.questions.map((question, questionIndex) => {
      const prefix = `${label} (${title}), câu ${questionIndex + 1}`;
      const text = requiredText(question?.question, 500, `${prefix}: Câu hỏi`);
      if (!Array.isArray(question.options) || question.options.length !== 4) {
        throw new LessonInputError(`${prefix}: Cần đủ 4 phương án.`);
      }
      const options = question.options.map((option, i) => requiredText(option, 300, `${prefix}: Phương án ${'ABCD'[i]}`));
      if (new Set(options).size !== 4) throw new LessonInputError(`${prefix}: Các phương án đang bị trùng.`);
      if (!Number.isInteger(question.correctIndex) || question.correctIndex < 0 || question.correctIndex > 3) {
        throw new LessonInputError(`${prefix}: Đáp án đúng phải là A, B, C hoặc D.`);
      }
      const explanation = requiredText(question.explanation ?? '', 1000, `${prefix}: Giải thích`, true);
      const imageUrl = normalizeQuestionImageUrl(question.imageUrl, `${prefix}: Ảnh minh họa`);
      return {
        question: text,
        options,
        correctIndex: question.correctIndex,
        explanation,
        ...(imageUrl ? { imageUrl } : {})
      };
    })
  };
}

export function normalizeNewLessons(input) {
  if (!Array.isArray(input) || !input.length || input.length > LESSON_LIMITS.lessons) {
    throw new LessonInputError(`Mỗi lần lưu từ 1 đến ${LESSON_LIMITS.lessons} bài học.`);
  }
  const ids = new Set();
  let totalQuestions = 0;
  return input.map((item, index) => {
    const normalized = validateLessonFields(item, index);
    totalQuestions += normalized.questions.length;
    if (totalQuestions > LESSON_LIMITS.batchQuestions) {
      throw new LessonInputError(`Mỗi lần lưu tối đa ${LESSON_LIMITS.batchQuestions} câu hỏi.`);
    }
    if (ids.has(normalized.id)) {
      throw new LessonInputError(`Bài ${index + 1}: Tên bài “${normalized.lessonTitle}” tạo mã trùng với một bài trong danh sách.`);
    }
    ids.add(normalized.id);
    return normalized;
  });
}

export function normalizeLessonUpdate(item, existing) {
  const normalized = validateLessonFields(item, 0);
  const updated = {
    ...existing,
    ...normalized,
    id: existing.id
  };
  if (typeof item?.hidden === 'boolean') {
    if (item.hidden) updated.hidden = true;
    else delete updated.hidden;
  }
  return updated;
}
