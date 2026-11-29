const DRAFT_PREFIX = 'quiz-draft-v1:';
const MAX_DRAFT_AGE_MS = 24 * 60 * 60 * 1000;

function defaultStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

function isPermutation(values, length) {
  if (!Array.isArray(values) || values.length !== length) return false;
  const seen = new Set();
  for (const item of values) {
    if (!Number.isInteger(item) || item < 0 || item >= length || seen.has(item)) return false;
    seen.add(item);
  }
  return true;
}

export function saveQuizDraft(lessonId, draft, storage = defaultStorage()) {
  if (!storage || !lessonId || !draft) return false;
  try {
    storage.setItem(DRAFT_PREFIX + lessonId, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearQuizDraft(lessonId, storage = defaultStorage()) {
  if (!storage || !lessonId) return;
  try { storage.removeItem(DRAFT_PREFIX + lessonId); } catch {}
}

export function loadQuizDraft(lessonId, questions, storage = defaultStorage(), now = Date.now()) {
  if (!storage || !lessonId || !Array.isArray(questions) || !questions.length) return null;
  let raw;
  try { raw = storage.getItem(DRAFT_PREFIX + lessonId); } catch { return null; }
  if (!raw) return null;
  try {
    const draft = JSON.parse(raw);
    const total = questions.length;
    if (
      !draft || typeof draft !== 'object' ||
      draft.lessonId !== lessonId ||
      !Number.isFinite(draft.savedAt) ||
      now - draft.savedAt < -60000 ||
      now - draft.savedAt > MAX_DRAFT_AGE_MS ||
      typeof draft.studentName !== 'string' || !draft.studentName.trim() ||
      typeof draft.studentClass !== 'string' || !draft.studentClass.trim() ||
      typeof draft.schoolId !== 'string' || !draft.schoolId.trim() ||
      !Number.isFinite(draft.timeLeft) || draft.timeLeft <= 0 ||
      !isPermutation(draft.shuffledOrder, total) ||
      !Array.isArray(draft.optionOrders) || draft.optionOrders.length !== total ||
      !Array.isArray(draft.userAnswers) || draft.userAnswers.length > total
    ) {
      clearQuizDraft(lessonId, storage);
      return null;
    }

    for (let i = 0; i < total; i++) {
      const origQ = questions[draft.shuffledOrder[i]];
      const optOrder = draft.optionOrders[i];
      if (!origQ || !isPermutation(optOrder, origQ.options.length)) {
        clearQuizDraft(lessonId, storage);
        return null;
      }
      const answer = draft.userAnswers[i];
      if (answer !== null && answer !== undefined) {
        if (typeof answer !== 'object' || !Number.isInteger(answer.selectedIndex) ||
            answer.selectedIndex < 0 || answer.selectedIndex >= optOrder.length) {
          clearQuizDraft(lessonId, storage);
          return null;
        }
      }
    }

    return {
      ...draft,
      currentIndex: Number.isInteger(draft.currentIndex) && draft.currentIndex >= 0 && draft.currentIndex < total
        ? draft.currentIndex
        : 0
    };
  } catch {
    clearQuizDraft(lessonId, storage);
    return null;
  }
}
