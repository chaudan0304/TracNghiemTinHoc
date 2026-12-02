const STORAGE_KEY = 'quiz-pending-submissions-v1';
const MAX_PENDING_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PENDING_ITEMS = 20;
const gradeErrors = ['CLASS_GRADE_MISMATCH', 'SCHOOL_GRADE_MISMATCH'];
let activeFlush = null;

function defaultStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

function readRaw(storage, key) {
  if (!storage) return null;
  try { return storage.getItem(key); } catch { return null; }
}

function writeRaw(storage, key, value) {
  if (!storage) return;
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {}
}

function isValidEntry(entry, now) {
  return Boolean(
    entry && typeof entry === 'object' &&
    entry.payload && typeof entry.payload === 'object' &&
    typeof entry.payload.id === 'string' && entry.payload.id &&
    typeof entry.payload.lessonId === 'string' && entry.payload.lessonId &&
    Array.isArray(entry.payload.answers) &&
    Number.isFinite(entry.savedAt) && now - entry.savedAt <= MAX_PENDING_AGE_MS
  );
}

export function readPendingSubmissions(storage = defaultStorage(), now = Date.now()) {
  const raw = readRaw(storage, STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      writeRaw(storage, STORAGE_KEY, null);
      return [];
    }
    const valid = parsed.filter(entry => isValidEntry(entry, now)).slice(-MAX_PENDING_ITEMS);
    if (valid.length !== parsed.length) {
      writeRaw(storage, STORAGE_KEY, valid.length ? JSON.stringify(valid) : null);
    }
    return valid;
  } catch {
    writeRaw(storage, STORAGE_KEY, null);
    return [];
  }
}

export function savePendingSubmission(entry, storage = defaultStorage(), now = Date.now()) {
  const nextEntry = { ...entry, savedAt: Number.isFinite(entry?.savedAt) ? entry.savedAt : now };
  if (!isValidEntry(nextEntry, now)) return false;
  const current = readPendingSubmissions(storage, now).filter(item => item.payload.id !== nextEntry.payload.id);
  current.push(nextEntry);
  writeRaw(storage, STORAGE_KEY, JSON.stringify(current.slice(-MAX_PENDING_ITEMS)));
  return true;
}

export function removePendingSubmission(id, storage = defaultStorage(), now = Date.now()) {
  if (!id) return;
  const current = readPendingSubmissions(storage, now);
  const next = current.filter(item => item.payload.id !== id);
  if (next.length !== current.length) {
    writeRaw(storage, STORAGE_KEY, next.length ? JSON.stringify(next) : null);
  }
}

export async function postSubmission(payload, fetchImpl = globalThis.fetch) {
  try {
    const response = await fetchImpl('/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const rateLimited = response.status === 429;
    const data = response.ok ? await response.json() : null;
    const failure = !response.ok && response.status === 400 && response.json
      ? await response.json().catch(() => null)
      : null;
    const gradeMismatch = gradeErrors.includes(failure?.error);
    return { ok: response.ok, data, gradeMismatch, rateLimited, retryable: rateLimited || response.status >= 500, status: response.status };
  } catch (error) {
    console.error('Không thể gửi kết quả:', error);
    return { ok: false, data: null, rateLimited: false, retryable: true, status: 0 };
  }
}

export function flushPendingSubmissions(options = {}) {
  const excludeId = options.excludeId ?? null;
  const storage = options.storage !== undefined ? options.storage : defaultStorage();
  const fetchImpl = options.fetchImpl !== undefined ? options.fetchImpl : globalThis.fetch;
  const now = options.now !== undefined ? options.now : Date.now();
  const run = async () => {
    const entries = readPendingSubmissions(storage, now);
    const succeeded = [];
    const dropped = [];
    const remaining = [];
    let gradeMismatches = 0;
    for (const entry of entries) {
      if (excludeId && entry.payload.id === excludeId) {
        remaining.push(entry);
        continue;
      }
      const result = await postSubmission(entry.payload, fetchImpl);
      if (result.ok) {
        removePendingSubmission(entry.payload.id, storage, now);
        succeeded.push(entry);
      } else if (result.gradeMismatch) {
        gradeMismatches++;
        remaining.push(entry);
      } else if (!result.retryable) {
        removePendingSubmission(entry.payload.id, storage, now);
        dropped.push(entry);
      } else {
        remaining.push(entry);
      }
    }
    return { succeeded, dropped, remaining, gradeMismatches };
  };

  if (storage === defaultStorage() && fetchImpl === globalThis.fetch) {
    if (!activeFlush) {
      activeFlush = run().finally(() => { activeFlush = null; });
    }
    return activeFlush;
  }
  return run();
}
