const LESSON_DRAFT_KEY = 'teacher-lesson-draft-v1';
const MAX_LESSON_DRAFT_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function defaultStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function hasMeaningfulLessonDraft(draft) {
  if (!draft || typeof draft !== 'object') return false;
  if (typeof draft.editingId === 'string' && draft.editingId.trim()) return true;
  if (typeof draft.title === 'string' && draft.title.trim()) return true;
  if (!Array.isArray(draft.questions)) return false;
  if (draft.questions.length > 1) return true;
  return draft.questions.some(q => (
    q && typeof q === 'object' && (
      (typeof q.question === 'string' && q.question.trim()) ||
      (typeof q.explanation === 'string' && q.explanation.trim()) ||
      (typeof q.imageUrl === 'string' && q.imageUrl.trim()) ||
      (Array.isArray(q.options) && q.options.some(opt => typeof opt === 'string' && opt.trim())) ||
      (Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex <= 3)
    )
  ));
}

export function clearLessonDraft(storage = defaultStorage()) {
  if (!storage) return;
  try { storage.removeItem(LESSON_DRAFT_KEY); } catch {}
}

export function saveLessonDraft(draft, storage = defaultStorage(), now = Date.now()) {
  if (!storage) return false;
  if (!hasMeaningfulLessonDraft(draft)) {
    clearLessonDraft(storage);
    return false;
  }
  try {
    storage.setItem(LESSON_DRAFT_KEY, JSON.stringify({ ...draft, savedAt: now }));
    return true;
  } catch {
    return false;
  }
}

export function loadLessonDraft(storage = defaultStorage(), now = Date.now()) {
  if (!storage) return null;
  let raw;
  try { raw = storage.getItem(LESSON_DRAFT_KEY); } catch { return null; }
  if (!raw) return null;
  try {
    const draft = JSON.parse(raw);
    if (
      !draft || typeof draft !== 'object' ||
      !Number.isFinite(draft.savedAt) ||
      now - draft.savedAt < -60000 ||
      now - draft.savedAt > MAX_LESSON_DRAFT_AGE_MS ||
      !Array.isArray(draft.questions) || draft.questions.length === 0 || draft.questions.length > 100 ||
      !draft.questions.every(q => q && typeof q === 'object' && Array.isArray(q.options) && q.options.length === 4) ||
      !hasMeaningfulLessonDraft(draft)
    ) {
      clearLessonDraft(storage);
      return null;
    }
    return draft;
  } catch {
    clearLessonDraft(storage);
    return null;
  }
}
