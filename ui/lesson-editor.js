import {
  LESSON_LIMITS, normalizeLessonUpdate, normalizeNewLessons, normalizeQuestionImageUrl
} from '../lib/lesson-input.js';
import { gradeSupported, schoolSupportsGrade } from '../lib/education.js';
import { fillGradeSelect } from './grade-controls.js';
import {
  clearLessonDraft, hasMeaningfulLessonDraft, loadLessonDraft, saveLessonDraft
} from './lesson-draft.js';

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
    reader.readAsDataURL(file);
  });
}

function loadBitmap(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Tệp ảnh không hợp lệ.')); };
    img.src = url;
  });
}

async function compressQuestionImage(file) {
  if (!file || !/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
    throw new Error('Chỉ hỗ trợ ảnh định dạng PNG, JPG, WebP hoặc GIF.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Ảnh gốc quá lớn (tối đa 10 MB trước khi nén).');
  }
  if (file.type === 'image/gif' || file.size <= 110 * 1024) {
    const direct = await readFileAsDataUrl(file);
    if (direct.length <= LESSON_LIMITS.imageDataUrlChars) return direct;
    if (file.type === 'image/gif') {
      throw new Error('Ảnh GIF quá lớn (cần ≤ 150 KB sau mã hóa).');
    }
  }
  const img = await loadBitmap(file);
  const maxDim = 900;
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width > maxDim || height > maxDim) {
    const scale = maxDim / Math.max(width, height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  for (const mime of ['image/webp', 'image/jpeg']) {
    for (const quality of [0.84, 0.72, 0.58, 0.44]) {
      const encoded = canvas.toDataURL(mime, quality);
      if (encoded.startsWith(`data:${mime};base64,`) && encoded.length <= LESSON_LIMITS.imageDataUrlChars) {
        return encoded;
      }
    }
  }
  throw new Error('Không nén được ảnh xuống dưới 150 KB. Hãy chọn ảnh nhẹ hơn.');
}

function readQuestionCard(card) {
  const get = name => card.querySelector(`[name="${name}"]`).value;
  const uploaded = card.dataset.uploadedImage || '';
  return {
    question: get('question'),
    options: ['a', 'b', 'c', 'd'].map(get),
    correctIndex: get('correct') === '' ? -1 : Number(get('correct')),
    explanation: get('explanation'),
    imageUrl: uploaded || get('imageUrl').trim()
  };
}

export function initializeLessonEditor(actions) {
  const byId = id => document.getElementById(id);
  const manual = byId('lesson-manual');
  const gradeSelect = manual.elements.namedItem('grade');
  fillGradeSelect(gradeSelect);
  const excel = byId('lesson-excel');
  const questions = byId('lesson-manual-questions');
  const add = byId('lesson-add-question');
  const manualSubmit = byId('lesson-manual-submit');
  const manualCancel = byId('lesson-manual-cancel');
  const manualMode = byId('lesson-mode-manual');
  const excelMode = byId('lesson-mode-excel');
  const file = byId('lesson-import-file');
  const preview = byId('lesson-import-preview');
  const importSubmit = byId('lesson-import-submit');
  const templateButton = byId('lesson-download-template');
  const status = byId('lesson-create-status');
  const draftBanner = byId('lesson-draft-banner');
  const draftText = byId('lesson-draft-text');
  const draftRestore = byId('lesson-draft-restore');
  const draftDiscard = byId('lesson-draft-discard');
  const scopeSelect = byId('lesson-scope-school');
  const scopeMulti = byId('lesson-scope-multi');
  const scopeHint = byId('lesson-scope-hint');
  const managedList = byId('managed-lessons-list');
  const managedStatus = byId('managed-lessons-status');
  const managedRefresh = byId('managed-lessons-refresh');
  const copyDialog = byId('lesson-copy-dialog');
  const copyForm = byId('lesson-copy-form');
  const copySource = byId('lesson-copy-source');
  const copySchool = byId('lesson-copy-school');
  const copyTitle = byId('lesson-copy-title');
  const copyError = byId('lesson-copy-error');
  const copyNotice = byId('lesson-copy-notice');
  const copySubmit = byId('lesson-copy-submit');
  const copyCancel = byId('lesson-copy-cancel');
  const supportsCopyModal = typeof copyDialog.showModal === 'function';
  let copyLesson = null;
  let copyTrigger = null;
  let suggestedCopyTitle = '';
  let imported = null;
  let editingLesson = null;
  let fileReadId = 0;
  let saving = false;
  let manualDirty = false;
  let draftTimer = null;
  let allowAutoReload = false;

  function lessonSchoolsOf(lesson) {
    if (!lesson) return [];
    if (Array.isArray(lesson.schoolIds) && lesson.schoolIds.length) return [...lesson.schoolIds];
    return lesson.schoolId ? [lesson.schoolId] : [];
  }

  function schoolNameOf(id, scope) {
    const school = scope?.schools?.find(item => item.id === id);
    return school ? school.name + (school.active ? '' : ' (đã ẩn)') : id;
  }

  function openCopyDialog(lesson, schools, button) {
    if (saving || !copyDialog.hidden) return;
    copyLesson = lesson;
    copyTrigger = button;
    copySource.textContent = `Khối ${lesson.grade} · ${lesson.lessonTitle}${lesson.hidden ? ' · Bài đang ẩn' : ''}`;
    copySchool.replaceChildren(new Option('Chọn trường', ''), ...schools.map(school => new Option(school.name, school.id)));
    copyTitle.value = '';
    suggestedCopyTitle = '';
    copyNotice.textContent = '';
    copyError.textContent = '';
    copyDialog.hidden = false;
    if (supportsCopyModal) copyDialog.showModal();
    else {
      copyDialog.classList.add('is-inline');
      copyDialog.setAttribute('open', '');
    }
    copySchool.focus();
  }

  function closeCopyDialog() {
    if (supportsCopyModal) copyDialog.close();
    else copyDialog.removeAttribute('open');
    copyDialog.hidden = true;
    copyLesson = null;
    copyTrigger?.focus();
    copyTrigger = null;
  }

  copyCancel.addEventListener('click', closeCopyDialog);
  copyDialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (!copySubmit.disabled) closeCopyDialog();
  });
  copySchool.addEventListener('change', () => {
    if (!copyLesson || !copySchool.value) return;
    const schoolName = copySchool.selectedOptions[0].textContent;
    const suffix = ` (bản sao - ${schoolName.slice(0, 70)})`;
    const title = copyLesson.lessonTitle.slice(0, copyTitle.maxLength - suffix.length).trim() + suffix;
    if (!copyTitle.value || copyTitle.value === suggestedCopyTitle) copyTitle.value = title;
    suggestedCopyTitle = title;
  });

  copyForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!copyLesson || saving || actions.getScope?.()?.role !== 'admin') return;
    const payload = { sourceId: copyLesson.id, schoolId: copySchool.value, title: copyTitle.value.trim() };
    const schoolName = copySchool.selectedOptions[0].textContent;
    const fields = [copySchool, copyTitle, copySubmit, copyCancel];
    saving = true;
    copyError.textContent = '';
    fields.forEach(field => { field.disabled = true; });
    try {
      await actions.copy(payload);
    } catch (error) {
      copyError.textContent = error.message;
      return;
    } finally {
      saving = false;
      fields.forEach(field => { field.disabled = false; });
    }
    closeCopyDialog();
    copyNotice.textContent = `Đã sao chép “${payload.title}” sang ${schoolName}.`;
    copyNotice.focus();
    await Promise.all([refreshManaged(), actions.refresh().catch(() => {
      copyNotice.textContent += ' Bấm Tải lại nếu danh sách chưa cập nhật.';
    })]);
  });

  function availableSchoolIds(scope) {
    const schools = scope?.schools || [];
    const allowed = scope?.role === 'admin' ? schools.map(school => school.id) : (scope?.publicationSchoolIds || []);
    const grades = manual.hidden ? (imported || []).map(lesson => lesson.grade) : [Number(gradeSelect.value)];
    const retained = editingLesson && editingLesson.grade === Number(gradeSelect.value) ? lessonSchoolsOf(editingLesson) : [];
    return allowed.filter(id => retained.includes(id) ||
      grades.every(grade => schoolSupportsGrade(schools.find(school => school.id === id), grade)));
  }

  function selectedScopeState() {
    if (!scopeSelect) return { isGlobal: true, schoolIds: [] };
    const val = scopeSelect.value;
    if (val === '') return { isGlobal: true, schoolIds: [] };
    const scope = actions.getScope ? actions.getScope() : null;
    if (val === 'ALL_ALLOWED') {
      return { isGlobal: false, schoolIds: availableSchoolIds(scope) };
    }
    if (val === 'CUSTOM') {
      const picked = scopeMulti
        ? [...scopeMulti.querySelectorAll('input[type="checkbox"]:checked')].map(box => box.value)
        : [];
      return { isGlobal: false, schoolIds: picked };
    }
    return { isGlobal: false, schoolIds: [val] };
  }

  function setStatus(message, kind = '') {
    status.textContent = message;
    status.dataset.kind = kind;
  }

  function readManualSnapshot() {
    const value = name => manual.elements.namedItem(name).value;
    const scopeState = selectedScopeState();
    return {
      editingId: editingLesson?.id || null,
      editingMeta: editingLesson ? {
        id: editingLesson.id,
        lessonTitle: editingLesson.lessonTitle,
        authorName: editingLesson.authorName ?? null,
        hidden: Boolean(editingLesson.hidden),
        systemLesson: Boolean(editingLesson.systemLesson),
        schoolId: editingLesson.schoolId ?? null,
        schoolIds: lessonSchoolsOf(editingLesson)
      } : null,
      grade: Number(value('grade')),
      title: value('title'),
      minutes: Number(value('minutes')),
      schoolId: scopeState.schoolIds.length === 1 ? scopeState.schoolIds[0] : '',
      schoolIds: scopeState.schoolIds,
      questions: [...questions.children].map(readQuestionCard)
    };
  }

  function refreshDraftBanner() {
    if (!draftBanner) return;
    const draft = loadLessonDraft();
    if (!draft || manualDirty) {
      draftBanner.hidden = true;
      return;
    }
    const modeLabel = draft.editingId ? 'Sửa bài' : 'Tạo bài mới';
    const nameLabel = (draft.title || draft.editingMeta?.lessonTitle || '').trim() || 'Chưa đặt tên';
    const savedAt = new Date(draft.savedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    draftText.textContent = `📝 Có bản nháp chưa lưu (${modeLabel}: “${nameLabel}”, ${draft.questions.length} câu, lưu lúc ${savedAt}).`;
    draftBanner.hidden = false;
  }

  function persistManualDraft() {
    clearTimeout(draftTimer);
    if (!manualDirty) return;
    const snapshot = readManualSnapshot();
    if (!hasMeaningfulLessonDraft(snapshot)) {
      manualDirty = false;
      clearLessonDraft();
      refreshDraftBanner();
      return;
    }
    saveLessonDraft(snapshot);
  }

  function showMode(isExcel) {
    manual.hidden = isExcel;
    excel.hidden = !isExcel;
    manualMode.setAttribute('aria-pressed', String(!isExcel));
    excelMode.setAttribute('aria-pressed', String(isExcel));
    setStatus('');
    syncScopeOptions();
    if (!isExcel) refreshDraftBanner();
  }
  manualMode.addEventListener('click', () => showMode(false));
  excelMode.addEventListener('click', () => {
    if (editingLesson) {
      if (manualDirty && !confirm('Thầy/cô đang sửa bài và có thay đổi chưa lưu. Hủy sửa để chuyển sang nhập Excel?')) return;
      resetManualForm(true);
    }
    showMode(true);
  });

  function numberQuestions() {
    const count = questions.children.length;
    [...questions.children].forEach((card, index) => {
      card.querySelector('legend').textContent = `Câu ${index + 1}`;
      const remove = card.querySelector('.lesson-remove-question');
      remove.setAttribute('aria-label', `Bỏ câu ${index + 1}`);
      remove.disabled = count === 1;
    });
    add.disabled = count >= LESSON_LIMITS.questions;
  }

  function updateCardImagePreview(card, value, isUploaded) {
    const previewRow = card.querySelector('.lesson-image-preview-row');
    const previewImg = card.querySelector('.lesson-image-preview');
    const imageStatus = card.querySelector('.lesson-image-status');
    const trimmed = String(value || '').trim();
    if (!trimmed) {
      previewRow.hidden = true;
      previewImg.removeAttribute('src');
      imageStatus.textContent = '';
      return;
    }
    try {
      const safe = normalizeQuestionImageUrl(trimmed);
      previewImg.src = safe;
      previewRow.hidden = false;
      imageStatus.textContent = isUploaded
        ? `Ảnh tải lên (${Math.max(1, Math.round(safe.length * 0.75 / 1024))} KB)`
        : 'Xem trước ảnh từ liên kết';
    } catch (error) {
      previewImg.removeAttribute('src');
      previewRow.hidden = false;
      imageStatus.textContent = error.message;
    }
  }

  function setCardImage(card, imageValue) {
    const urlInput = card.querySelector('[name="imageUrl"]');
    const fileInput = card.querySelector('[name="imageFile"]');
    const raw = String(imageValue || '').trim();
    fileInput.value = '';
    if (raw.startsWith('data:image/')) {
      card.dataset.uploadedImage = raw;
      urlInput.value = '';
      updateCardImagePreview(card, raw, true);
    } else {
      card.dataset.uploadedImage = '';
      urlInput.value = raw;
      updateCardImagePreview(card, raw, false);
    }
  }

  function addQuestion(focus = false, initial = null) {
    const card = byId('lesson-question-template').content.firstElementChild.cloneNode(true);
    card.dataset.uploadedImage = '';
    card.querySelector('.lesson-remove-question').addEventListener('click', () => {
      const next = card.nextElementSibling || card.previousElementSibling;
      card.remove();
      numberQuestions();
      manualDirty = true;
      persistManualDraft();
      next?.querySelector('input').focus();
    });
    const urlInput = card.querySelector('[name="imageUrl"]');
    const fileInput = card.querySelector('[name="imageFile"]');
    const clearImgBtn = card.querySelector('.lesson-image-clear');
    const previewImg = card.querySelector('.lesson-image-preview');
    const imageStatus = card.querySelector('.lesson-image-status');
    previewImg.addEventListener('error', () => {
      if (previewImg.getAttribute('src')) imageStatus.textContent = 'Không tải được ảnh từ đường dẫn này.';
    });
    urlInput.addEventListener('input', () => {
      card.dataset.uploadedImage = '';
      fileInput.value = '';
      updateCardImagePreview(card, urlInput.value, false);
    });
    fileInput.addEventListener('change', async () => {
      const selected = fileInput.files?.[0];
      if (!selected) return;
      try {
        imageStatus.textContent = 'Đang xử lý ảnh...';
        card.querySelector('.lesson-image-preview-row').hidden = false;
        const compressed = await compressQuestionImage(selected);
        setCardImage(card, compressed);
        manualDirty = true;
        persistManualDraft();
      } catch (error) {
        fileInput.value = '';
        imageStatus.textContent = error.message;
      }
    });
    clearImgBtn.addEventListener('click', () => {
      setCardImage(card, '');
      manualDirty = true;
      persistManualDraft();
    });
    if (initial) {
      card.querySelector('[name="question"]').value = initial.question || '';
      ['a', 'b', 'c', 'd'].forEach((key, index) => {
        card.querySelector(`[name="${key}"]`).value = initial.options?.[index] || '';
      });
      card.querySelector('[name="correct"]').value = Number.isInteger(initial.correctIndex) && initial.correctIndex >= 0
        ? String(initial.correctIndex) : '';
      card.querySelector('[name="explanation"]').value = initial.explanation || '';
      if (initial.imageUrl) setCardImage(card, initial.imageUrl);
    }
    questions.append(card);
    numberQuestions();
    if (focus) card.querySelector('input').focus();
  }

  function updateScopeView(available, lockedIds) {
    const isCustom = scopeSelect && scopeSelect.value === 'CUSTOM' && available.length >= 2 && !editingLesson?.systemLesson;
    if (scopeMulti) {
      scopeMulti.hidden = !isCustom;
      for (const box of scopeMulti.querySelectorAll('input[type="checkbox"]')) {
        box.disabled = Boolean(editingLesson?.systemLesson) || lockedIds.includes(box.value);
      }
    }
    if (!scopeHint) return;
    const scope = actions.getScope ? actions.getScope() : null;
    const isAdmin = scope?.role === 'admin';
    if (editingLesson?.systemLesson) {
      scopeHint.textContent = 'Bài học hệ thống luôn áp dụng chung cho tất cả trường.';
      scopeHint.hidden = false;
      return;
    }
    if (editingLesson && !isAdmin && lockedIds.length && available.length >= 2) {
      scopeHint.textContent = 'Bài đã lưu giữ nguyên trường đã gắn; có thể chọn “Tất cả trường” hoặc “Chọn nhiều trường” để mở rộng thêm.';
      scopeHint.hidden = false;
      return;
    }
    if (scopeSelect?.value === 'ALL_ALLOWED') {
      scopeHint.textContent = `Bài học sẽ hiển thị cho học sinh ở cả ${available.length} trường được cấp quyền.`;
      scopeHint.hidden = false;
      return;
    }
    if (isCustom) {
      const state = selectedScopeState();
      scopeHint.textContent = state.schoolIds.length
        ? `Đang chọn ${state.schoolIds.length} trường áp dụng bài học.`
        : 'Hãy đánh dấu ít nhất một trường.';
      scopeHint.hidden = false;
      return;
    }
    scopeHint.hidden = true;
    scopeHint.textContent = '';
  }

  function syncScopeOptions(preferredScope = null) {
    manual.elements.namedItem('grade').disabled = Boolean(editingLesson?.systemLesson);
    if (!scopeSelect) return;
    const scope = actions.getScope ? actions.getScope() : null;
    const isAdmin = scope?.role === 'admin';
    const available = availableSchoolIds(scope);
    const lockedIds = !isAdmin && editingLesson ? lessonSchoolsOf(editingLesson) : [];
    const currentState = selectedScopeState();

    let targetIds;
    if (editingLesson?.systemLesson) {
      targetIds = [];
    } else if (preferredScope === '' || (Array.isArray(preferredScope) && !preferredScope.length)) {
      if (isAdmin) {
        targetIds = [];
      } else if (lockedIds.length) {
        targetIds = [...lockedIds];
      } else if (scope?.activeSchoolId && available.includes(scope.activeSchoolId)) {
        targetIds = [scope.activeSchoolId];
      } else {
        targetIds = [...available];
      }
    } else if (Array.isArray(preferredScope)) {
      targetIds = preferredScope.filter(id => available.includes(id));
    } else if (typeof preferredScope === 'string' && preferredScope) {
      targetIds = available.includes(preferredScope) ? [preferredScope] : (isAdmin ? [] : [...available]);
    } else if (isAdmin) {
      targetIds = currentState.isGlobal ? [] : currentState.schoolIds.filter(id => available.includes(id));
    } else if (currentState.schoolIds.length) {
      targetIds = currentState.schoolIds.filter(id => available.includes(id));
    } else if (scope?.activeSchoolId && available.includes(scope.activeSchoolId)) {
      targetIds = [scope.activeSchoolId];
    } else {
      targetIds = [...available];
    }
    for (const id of lockedIds) {
      if (available.includes(id) && !targetIds.includes(id)) targetIds.push(id);
    }

    scopeSelect.replaceChildren();
    if (isAdmin) {
      scopeSelect.add(new Option('Dùng chung tất cả trường', ''));
      for (const id of available) scopeSelect.add(new Option(schoolNameOf(id, scope), id));
      if (available.length >= 2) scopeSelect.add(new Option('Chọn nhiều trường cụ thể…', 'CUSTOM'));
      if (targetIds.length === 0) scopeSelect.value = '';
      else if (targetIds.length === 1) scopeSelect.value = targetIds[0];
      else scopeSelect.value = 'CUSTOM';
      scopeSelect.disabled = Boolean(editingLesson?.systemLesson);
    } else {
      if (available.length >= 2) {
        scopeSelect.add(new Option(`Tất cả trường phù hợp (${available.length} trường)`, 'ALL_ALLOWED'));
      } else if (!available.length) {
        scopeSelect.add(new Option('Chưa có trường phù hợp với khối đã chọn', ''));
      }
      for (const id of available) {
        if (editingLesson && lockedIds.length && !(lockedIds.length === 1 && lockedIds[0] === id)) continue;
        scopeSelect.add(new Option(schoolNameOf(id, scope), id));
      }
      if (available.length >= 2) {
        scopeSelect.add(new Option('Chọn nhiều trường cụ thể…', 'CUSTOM'));
      }
      if (available.length >= 2 && available.every(id => targetIds.includes(id))) {
        scopeSelect.value = 'ALL_ALLOWED';
      } else if (targetIds.length === 1 && [...scopeSelect.options].some(opt => opt.value === targetIds[0])) {
        scopeSelect.value = targetIds[0];
      } else if (available.length >= 2) {
        scopeSelect.value = 'CUSTOM';
      } else {
        scopeSelect.value = available[0] || '';
      }
      scopeSelect.disabled = available.length < 2;
    }

    if (scopeMulti) {
      scopeMulti.replaceChildren();
      for (const id of available) {
        const label = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.value = id;
        box.checked = targetIds.includes(id) || lockedIds.includes(id);
        box.disabled = Boolean(editingLesson?.systemLesson) || lockedIds.includes(id);
        box.addEventListener('change', () => {
          manualDirty = true;
          persistManualDraft();
          updateScopeView(available, lockedIds);
        });
        const text = document.createElement('span');
        text.textContent = schoolNameOf(id, scope);
        label.append(box, text);
        scopeMulti.append(label);
      }
    }
    updateScopeView(available, lockedIds);
  }

  function resetManualForm(clearSavedDraft = false) {
    clearTimeout(draftTimer);
    editingLesson = null;
    manualDirty = false;
    manual.elements.namedItem('title').value = '';
    manual.elements.namedItem('grade').value = '3';
    manual.elements.namedItem('minutes').value = '15';
    syncScopeOptions('');
    questions.replaceChildren();
    addQuestion();
    manualSubmit.textContent = 'Lưu bài học';
    manualCancel.hidden = true;
    if (clearSavedDraft) clearLessonDraft();
    refreshDraftBanner();
  }

  addQuestion();
  refreshDraftBanner();
  add.addEventListener('click', () => {
    addQuestion(true);
    manualDirty = true;
    persistManualDraft();
  });
  manual.addEventListener('input', () => {
    manualDirty = true;
    if (draftBanner) draftBanner.hidden = true;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(persistManualDraft, 250);
  });
  manual.addEventListener('change', () => {
    manualDirty = true;
    persistManualDraft();
  });
  scopeSelect?.addEventListener('change', () => {
    const scope = actions.getScope ? actions.getScope() : null;
    const isAdmin = scope?.role === 'admin';
    const available = availableSchoolIds(scope);
    const lockedIds = !isAdmin && editingLesson ? lessonSchoolsOf(editingLesson) : [];
    if (scopeMulti && scopeSelect.value === 'CUSTOM') {
      const anyChecked = scopeMulti.querySelector('input[type="checkbox"]:checked');
      if (!anyChecked && scope?.activeSchoolId) {
        const box = scopeMulti.querySelector(`input[value="${scope.activeSchoolId}"]`);
        if (box) box.checked = true;
      }
    }
    updateScopeView(available, lockedIds);
    if (manualDirty) persistManualDraft();
  });
  draftRestore?.addEventListener('click', () => {
    const draft = loadLessonDraft();
    if (!draft) {
      refreshDraftBanner();
      return;
    }
    editingLesson = draft.editingMeta || (draft.editingId ? { id: draft.editingId, lessonTitle: draft.title } : null);
    manual.elements.namedItem('title').value = draft.title || '';
    manual.elements.namedItem('grade').value = String(gradeSupported(Number(draft.grade)) ? draft.grade : 3);
    manual.elements.namedItem('minutes').value = String(Number(draft.minutes) > 0 ? draft.minutes : 15);
    const preferred = Array.isArray(draft.schoolIds) && draft.schoolIds.length ? draft.schoolIds : (draft.schoolId ?? '');
    syncScopeOptions(preferred);
    questions.replaceChildren();
    for (const question of draft.questions) addQuestion(false, question);
    manualSubmit.textContent = editingLesson ? 'Cập nhật bài học' : 'Lưu bài học';
    manualCancel.hidden = !editingLesson;
    manualDirty = true;
    draftBanner.hidden = true;
    setStatus('Đã khôi phục bản nháp chưa lưu.');
    manual.elements.namedItem('title').focus();
  });
  draftDiscard?.addEventListener('click', () => {
    clearLessonDraft();
    refreshDraftBanner();
    setStatus('Đã xóa bản nháp.');
  });
  manualCancel.addEventListener('click', () => {
    if (manualDirty && !confirm('Thầy/cô muốn hủy các thay đổi chưa lưu?')) return;
    resetManualForm(true);
    setStatus('');
  });
  window.addEventListener('pagehide', persistManualDraft);
  window.addEventListener('beforeunload', event => {
    if (allowAutoReload || saving) return;
    persistManualDraft();
    if (manualDirty && hasMeaningfulLessonDraft(readManualSnapshot())) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  async function refreshManaged() {
    syncScopeOptions();
    if (!actions.listManaged) return;
    managedRefresh.disabled = true;
    managedStatus.textContent = 'Đang tải bài học có thể chỉnh sửa...';
    try {
      const data = await actions.listManaged();
      const editable = (data.lessons || []).filter(item => item.editable);
      if (!editable.length) {
        managedList.replaceChildren();
        managedStatus.textContent = 'Bạn chưa có bài học nào có thể chỉnh sửa.';
        return;
      }
      const openGrades = new Set([...managedList.querySelectorAll('details[open]')].map(group => group.dataset.grade));
      const scope = actions.getScope?.();
      const listsByGrade = new Map();
      for (const lesson of editable) {
        const grade = Number(lesson.grade);
        if (!listsByGrade.has(grade)) {
          const list = document.createElement('ul');
          list.className = 'managed-lesson-list';
          listsByGrade.set(grade, list);
        }
        const item = document.createElement('li');
        item.className = 'managed-lesson-item';
        const meta = document.createElement('div');
        meta.className = 'managed-lesson-meta';
        const titleRow = document.createElement('div');
        titleRow.className = 'managed-lesson-title';
        const titleText = document.createElement('span');
        titleText.textContent = lesson.lessonTitle;
        titleRow.append(titleText);
        if (lesson.hidden) {
          const badge = document.createElement('span');
          badge.className = 'managed-lesson-badge';
          badge.textContent = 'Đã ẩn';
          titleRow.append(badge);
        }
        const lessonSchools = lessonSchoolsOf(lesson);
        if (lessonSchools.length) {
          const schoolBadge = document.createElement('span');
          schoolBadge.className = 'managed-lesson-badge';
          if (lessonSchools.length === 1) {
            schoolBadge.textContent = `🏫 ${schoolNameOf(lessonSchools[0], scope)}`;
          } else {
            const names = lessonSchools.map(id => schoolNameOf(id, scope));
            schoolBadge.textContent = names.length <= 2 ? `🏫 ${names.join(' · ')}` : `🏫 ${names.length} trường`;
            schoolBadge.title = names.join(', ');
          }
          titleRow.append(schoolBadge);
        }
        const sub = document.createElement('div');
        sub.className = 'managed-lesson-sub';
        sub.textContent = `${lesson.questionCount} câu · ${Math.ceil(lesson.timeLimitSeconds / 60)} phút${lesson.authorName ? ' · ' + lesson.authorName : ''}`;
        meta.append(titleRow, sub);

        const controls = document.createElement('div');
        controls.className = 'managed-lesson-actions';
        if (!lesson.hidden) {
          const openLink = document.createElement('a');
          openLink.className = 'btn btn-secondary';
          openLink.href = `/quiz?bai=${encodeURIComponent(lesson.id)}`;
          openLink.textContent = 'Mở bài';
          controls.append(openLink);
        }

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-secondary';
        editBtn.textContent = 'Sửa';
        editBtn.addEventListener('click', () => startEdit(lesson.id));
        controls.append(editBtn);

        if (scope?.role === 'admin' && actions.copy && lessonSchools.length) {
          const copySchools = scope.schools.filter(school => (
            school.active && !lessonSchools.includes(school.id) && schoolSupportsGrade(school, grade)
          ));
          if (copySchools.length) {
            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'btn btn-secondary';
            copyBtn.textContent = 'Sao chép';
            copyBtn.setAttribute('aria-haspopup', 'dialog');
            copyBtn.setAttribute('aria-controls', copyDialog.id);
            copyBtn.addEventListener('click', () => openCopyDialog(lesson, copySchools, copyBtn));
            controls.append(copyBtn);
          }
        }

        if (!lesson.systemLesson) {
          const hideBtn = document.createElement('button');
          hideBtn.type = 'button';
          hideBtn.className = 'btn btn-secondary';
          hideBtn.textContent = lesson.hidden ? 'Hiện bài' : 'Ẩn bài';
          hideBtn.addEventListener('click', async () => {
            if (saving) return;
            saving = true;
            hideBtn.disabled = true;
            try {
              await actions.update(JSON.stringify({ action: 'toggle-hidden', id: lesson.id, hidden: !lesson.hidden }));
              await Promise.all([refreshManaged(), actions.refresh()]);
              setStatus(lesson.hidden ? `Đã hiển thị lại bài “${lesson.lessonTitle}”.` : `Đã ẩn bài “${lesson.lessonTitle}” khỏi trang học sinh.`);
            } catch (error) {
              setStatus(error.message, 'error');
            } finally {
              saving = false;
              hideBtn.disabled = false;
            }
          });

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn-danger';
          delBtn.textContent = 'Xóa';
          delBtn.addEventListener('click', async () => {
            if (saving || !confirm(`Thầy/cô muốn xóa bài “${lesson.lessonTitle}”? Chỉ xóa được nếu chưa có học sinh nộp bài.`)) return;
            saving = true;
            delBtn.disabled = true;
            try {
              await actions.remove(lesson.id);
              if (editingLesson?.id === lesson.id) resetManualForm(true);
              await Promise.all([refreshManaged(), actions.refresh()]);
              setStatus(`Đã xóa bài “${lesson.lessonTitle}”.`);
            } catch (error) {
              setStatus(error.message, 'error');
            } finally {
              saving = false;
              delBtn.disabled = false;
            }
          });

          controls.append(hideBtn, delBtn);
        }
        item.append(meta, controls);
        listsByGrade.get(grade).append(item);
      }
      const grades = [...listsByGrade.keys()].sort((firstGrade, secondGrade) => firstGrade - secondGrade);
      const groups = grades.map(grade => {
        const list = listsByGrade.get(grade);
        const group = document.createElement('details');
        group.className = 'managed-lesson-group';
        group.dataset.grade = String(grade);
        group.open = openGrades.has(group.dataset.grade);
        const summary = document.createElement('summary');
        summary.textContent = `Khối ${grade} · ${list.children.length} bài học`;
        group.append(summary, list);
        return group;
      });
      managedList.replaceChildren(...groups);
      managedStatus.textContent = `Có ${editable.length} bài học có thể chỉnh sửa.`;
    } catch (error) {
      managedStatus.textContent = error.message;
    } finally {
      managedRefresh.disabled = false;
    }
  }

  async function startEdit(id) {
    if (saving || !actions.loadOne) return;
    if (manualDirty && editingLesson?.id !== id && !confirm('Thầy/cô đang có nội dung soạn chưa lưu. Thay thế bằng nội dung bài học này?')) return;
    setStatus('Đang tải nội dung bài học...');
    try {
      const detail = await actions.loadOne(id);
      manualDirty = false;
      showMode(false);
      editingLesson = detail;
      manual.elements.namedItem('title').value = detail.lessonTitle;
      manual.elements.namedItem('grade').value = String(detail.grade);
      manual.elements.namedItem('minutes').value = String(Math.max(1, Math.round(detail.timeLimitSeconds / 60)));
      const detailSchools = lessonSchoolsOf(detail);
      syncScopeOptions(detailSchools.length ? detailSchools : '');
      questions.replaceChildren();
      for (const question of detail.questions) addQuestion(false, question);
      manualSubmit.textContent = 'Cập nhật bài học';
      manualCancel.hidden = false;
      if (draftBanner) draftBanner.hidden = true;
      setStatus(`Đang sửa bài “${detail.lessonTitle}”. Bấm Cập nhật bài học để lưu.`);
      manual.elements.namedItem('title').focus();
    } catch (error) {
      setStatus(error.message, 'error');
    }
  }

  managedRefresh.addEventListener('click', refreshManaged);

  async function publish(lessons, form, onSuccess) {
    if (saving) return;
    const fields = [...form.elements].filter(element => !element.disabled);
    try {
      if (editingLesson && form === manual) {
        normalizeLessonUpdate(lessons[0], editingLesson);
      } else {
        normalizeNewLessons(lessons);
      }
      const scopeState = selectedScopeState();
      const scope = actions.getScope?.();
      if (scope?.role === 'teacher' && !scopeState.schoolIds.length) {
        throw new Error('Hãy chọn ít nhất một trường được cấp quyền đăng bài.');
      }
      if (scopeState.isGlobal && scopeSelect?.value === 'CUSTOM') {
        throw new Error('Hãy đánh dấu ít nhất một trường hoặc chọn Dùng chung tất cả trường.');
      }
      if (scopeSelect?.value === 'CUSTOM' && !scopeState.schoolIds.length) {
        throw new Error('Hãy đánh dấu ít nhất một trường.');
      }
      const schoolScopeFields = scopeState.isGlobal
        ? { schoolId: null, schoolIds: [] }
        : (scopeState.schoolIds.length === 1
          ? { schoolId: scopeState.schoolIds[0], schoolIds: scopeState.schoolIds }
          : { schoolIds: scopeState.schoolIds });
      const payload = editingLesson && form === manual
        ? { ...lessons[0], id: editingLesson.id, hidden: Boolean(editingLesson.hidden), ...schoolScopeFields }
        : { lessons, ...schoolScopeFields };
      const body = JSON.stringify(payload);
      if (new Blob([body]).size > LESSON_LIMITS.bytes) throw new Error('Nội dung nhập quá lớn. Hãy chia thành nhiều lượt.');
      saving = true;
      const scopeWasDisabled = scopeSelect?.disabled ?? true;
      if (scopeSelect) scopeSelect.disabled = true;
      const multiBoxes = scopeMulti ? [...scopeMulti.querySelectorAll('input[type="checkbox"]')] : [];
      const multiWasDisabled = multiBoxes.map(box => box.disabled);
      multiBoxes.forEach(box => { box.disabled = true; });
      fields.forEach(element => { element.disabled = true; });
      setStatus(editingLesson && form === manual ? 'Đang cập nhật bài học...' : 'Đang lưu bài học...');
      let ids;
      let updatedHidden = false;
      try {
        if (editingLesson && form === manual) {
          const updated = await actions.update(body);
          ids = [updated.id];
          updatedHidden = Boolean(updated.hidden);
        } else {
          ids = (await actions.save(body)).ids;
        }
      } finally {
        fields.forEach(element => { element.disabled = false; });
        if (scopeSelect && !scopeWasDisabled) scopeSelect.disabled = false;
        multiBoxes.forEach((box, idx) => { box.disabled = multiWasDisabled[idx]; });
      }
      const wasEditing = editingLesson && form === manual;
      onSuccess();
      let message = wasEditing ? 'Đã cập nhật bài học.' : `Đã lưu ${ids.length} bài học.`;
      try {
        await Promise.all([actions.refresh(), refreshManaged()]);
      } catch {
        message += ' Hãy tải lại trang giáo viên để cập nhật danh sách.';
      }
      setStatus(message);
      if (ids.length === 1 && !updatedHidden) {
        const link = document.createElement('a');
        link.href = `/quiz?bai=${encodeURIComponent(ids[0])}`;
        link.textContent = 'Mở bài học';
        status.append(link);
      }
    } catch (error) {
      setStatus(error.message, 'error');
    } finally {
      saving = false;
    }
  }

  manual.addEventListener('submit', event => {
    event.preventDefault();
    const value = name => manual.elements.namedItem(name).value;
    const scopeState = selectedScopeState();
    const input = {
      grade: Number(value('grade')),
      title: value('title'),
      minutes: Number(value('minutes')),
      schoolId: scopeState.schoolIds.length === 1 ? scopeState.schoolIds[0] : '',
      schoolIds: scopeState.schoolIds,
      questions: [...questions.children].map(readQuestionCard)
    };
    publish([input], manual, () => resetManualForm(true));
  });
  gradeSelect.addEventListener('change', () => syncScopeOptions());

  templateButton.addEventListener('click', async () => {
    templateButton.disabled = true;
    try {
      const tools = await actions.loadWorkbookTools();
      actions.download(await tools.createLessonTemplate(), 'mau-nhap-bai-hoc.xlsx');
    } catch (error) {
      setStatus(error.message, 'error');
    } finally {
      templateButton.disabled = false;
    }
  });

  function clearImport() {
    imported = null;
    importSubmit.disabled = true;
    preview.replaceChildren();
  }

  file.addEventListener('change', async () => {
    const readId = ++fileReadId;
    clearImport();
    setStatus('');
    if (!file.files.length) return;
    const selected = file.files[0];
    setStatus('Đang đọc tệp Excel...');
    try {
      const tools = await actions.loadWorkbookTools();
      const lessons = await tools.readLessonWorkbook(selected);
      if (readId !== fileReadId) return;
      imported = lessons;
      syncScopeOptions();
      for (const lesson of lessons) {
        const row = document.createElement('li');
        row.textContent = `Lớp ${lesson.grade} · ${lesson.title} · ${lesson.questions.length} câu · ${lesson.minutes} phút`;
        preview.append(row);
      }
      importSubmit.disabled = false;
      setStatus(`Đã đọc ${lessons.length} bài. Kiểm tra danh sách rồi bấm Lưu.`);
    } catch (error) {
      if (readId === fileReadId) setStatus(error.message, 'error');
    }
  });

  excel.addEventListener('submit', event => {
    event.preventDefault();
    if (!imported) return;
    publish(imported, excel, () => {
      file.value = '';
      clearImport();
    });
  });

  refreshManaged.syncScopeOptions = syncScopeOptions;
  refreshManaged.refreshDraftBanner = refreshDraftBanner;
  refreshManaged.prepareReload = () => {
    persistManualDraft();
    allowAutoReload = true;
  };
  return refreshManaged;
}
