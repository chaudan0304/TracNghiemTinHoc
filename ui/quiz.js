import './compat.js';
import { lessonDisplayTitle } from './lesson-title.js';
import { getScoreLevel } from '../lib/score-levels.js';
import { selectIncorrectQuestions } from '../lib/retry-questions.js';
import { classGrade, schoolSupportsGrade } from '../lib/education.js';
import { clearQuizDraft, loadQuizDraft, saveQuizDraft } from './quiz-draft.js';
import {
  flushPendingSubmissions, postSubmission, readPendingSubmissions,
  removePendingSubmission, savePendingSubmission
} from './submission-queue.js';
function createAttemptId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, value => ('0' + value.toString(16)).slice(-2)).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

async function initializeQuiz() {
    const LAST_SCHOOL_KEY = 'quiz-last-school-id';
    const schoolSelect = document.getElementById('student-school-input');
    let schools = [];
    let refreshSchoolSelection = () => {};
    async function loadSchools() {
      const status = document.getElementById('school-load-status');
      const reload = document.getElementById('school-reload');
      schoolSelect.disabled = true;
      reload.hidden = true;
      status.textContent = 'Đang tải danh sách trường…';
      try {
        const response = await fetch('/api/schools', { cache: 'no-store' });
        if (!response.ok) throw new Error('Không tải được danh sách trường.');
        const data = await response.json();
        schools = data.schools;
        schoolSelect.replaceChildren(new Option('Chọn trường của em', ''));
        for (const school of schools) schoolSelect.add(new Option(school.name, school.id));
        if (schools.length === 1) {
          schoolSelect.value = schools[0].id;
        } else {
          try {
            const lastSchoolId = localStorage.getItem(LAST_SCHOOL_KEY);
            if (lastSchoolId && schools.some(school => school.id === lastSchoolId)) {
              schoolSelect.value = lastSchoolId;
            }
          } catch {}
        }
        schoolSelect.disabled = !schools.length;
        status.textContent = schools.length ? '' : 'Chưa có trường đang nhận bài. Em hãy báo giáo viên.';
        refreshSchoolSelection();
      } catch {
        status.textContent = 'Không tải được trường học. Em hãy kiểm tra kết nối và tải lại.';
        reload.hidden = false;
      }
    }
    document.getElementById('school-reload').addEventListener('click', loadSchools);
    schoolSelect.addEventListener('change', clearFormError);
    await loadSchools();
    /**
     * =========================================================================
     * 0. KẾT NỐI ĐỒNG BỘ DỮ LIỆU TRỰC TUYẾN (Học sinh nộp bài -> Giáo viên xem)
     * =========================================================================
     */
    const lessonId = new URLSearchParams(location.search).get("bai") || "lop-4-bai-6";
    if (!/^[a-z0-9-]+$/.test(lessonId)) throw new Error("Mã bài học không hợp lệ");
    const lessonUrl = `/api/lessons?id=${encodeURIComponent(lessonId)}`;
    const lessonResponse = await fetch(lessonUrl);
    if (!lessonResponse.ok) throw new Error("Không tải được bài học");
    const lesson = await lessonResponse.json();
    function openCurrentVersion() {
      if (!lesson.redirectLessonId) return false;
      const updatedUrl = new URL(location.href);
      updatedUrl.searchParams.set('bai', lesson.redirectLessonId);
      location.replace(updatedUrl.href);
      return true;
    }
    if (lesson.redirectLessonId) {
      const draft = loadQuizDraft(lessonId, lesson.questions);
      if (!draft || (schools.length && !schools.some(school => school.id === draft.schoolId))) {
        openCurrentVersion();
        return;
      }
    }
    function allowedLessonSchools() {
      if (Array.isArray(lesson?.schoolIds) && lesson.schoolIds.length) return lesson.schoolIds;
      return lesson?.schoolId ? [lesson.schoolId] : [];
    }
    function applyLessonSchoolLock() {
      const lessonSchools = allowedLessonSchools();
      if (!schools.length) return;
      const matched = schools.filter(item => (!lessonSchools.length || lessonSchools.includes(item.id)) && schoolSupportsGrade(item, lesson.grade));
      if (!lessonSchools.length && matched.length === schools.length) return;
      const schoolStatus = document.getElementById('school-load-status');
      if (!matched.length) {
        schoolSelect.replaceChildren(new Option('Trường chưa mở nhận bài', ''));
        schoolSelect.disabled = true;
        schoolStatus.textContent = `Chưa có trường đang nhận bài cho khối ${lesson.grade}.`;
        return;
      }
      if (matched.length === 1) {
        schoolSelect.replaceChildren(new Option(matched[0].name, matched[0].id));
        schoolSelect.value = matched[0].id;
        schoolSelect.disabled = true;
        schoolStatus.textContent = lessonSchools.length === 1
          ? `🏫 Bài học dành riêng cho ${matched[0].name}.`
          : `🏫 Bài học áp dụng cho ${matched[0].name}.`;
        return;
      }
      let previous = schoolSelect.value;
      if (!matched.some(item => item.id === previous)) {
        try { previous = localStorage.getItem(LAST_SCHOOL_KEY) || ''; } catch { previous = ''; }
      }
      schoolSelect.replaceChildren(new Option('Chọn trường của em', ''));
      for (const item of matched) schoolSelect.add(new Option(item.name, item.id));
      if (matched.some(item => item.id === previous)) schoolSelect.value = previous;
      schoolSelect.disabled = false;
      schoolStatus.textContent = `🏫 Bài học áp dụng cho ${matched.length} trường trong danh sách.`;
    }
    applyLessonSchoolLock();
    document.getElementById('student-class-input').placeholder = `Ví dụ ${lesson.grade}A1`;
    if (!Array.isArray(lesson.questions) || !lesson.questions.length || lesson.questions.some(q => !Array.isArray(q.options))) throw new Error("Dữ liệu câu hỏi không hợp lệ");
    const displayTitle = lessonDisplayTitle(lesson);
    /**
     * =========================================================================
     * 1. CẤU HÌNH BÀI HỌC (20 câu trắc nghiệm • 10 phút • 0,5 điểm/câu)
     * =========================================================================
     */
    const LESSON_CONFIG = lesson;
    const QUESTIONS = lesson.questions;

    /**
     * Xáo trộn mảng tại chỗ (Fisher-Yates shuffle) và trả về chính mảng đó.
     */
    function shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const previous = arr[i];
        arr[i] = arr[j];
        arr[j] = previous;
      }
      return arr;
    }

    /**
     * Tạo bộ câu hỏi đã xáo trộn: thứ tự câu hỏi ngẫu nhiên,
     * đáp án trong mỗi câu cũng ngẫu nhiên, nhưng vẫn giữ ánh xạ
     * về chỉ số gốc (originalQuestionIndex, originalOptionIndices)
     * để chấm điểm và xem lại chính xác.
     */
    let shuffledQuestions = [];

    function buildShuffledQuestions() {
      const questionOrder = shuffle(QUESTIONS.map((_, i) => i));
      shuffledQuestions = questionOrder.map(origQIdx => {
        const q = QUESTIONS[origQIdx];
        // Tạo mảng chỉ số đáp án [0,1,2,3] rồi xáo trộn
        const optionOrder = shuffle(q.options.map((_, i) => i));
        return {
          originalQuestionIndex: origQIdx,
          question: q.question,
          ...(q.imageUrl ? { imageUrl: q.imageUrl } : {}),
          options: optionOrder.map(i => q.options[i]),
          // Ánh xạ: shuffledOptIdx -> originalOptIdx
          originalOptionIndices: optionOrder
        };
      });
    }

    /**
     * =========================================================================
     * 2. BỘ TẠO HIỆU ỨNG ÂM THANH (WEB AUDIO API)
     * =========================================================================
     */
    class SoundManager {
      constructor() {
        this.enabled = true;
        this.ctx = null;
      }

      initContext() {
        if (!this.ctx) {
          const AudioContextClass = window.AudioContext || window.webkitAudioContext;
          if (AudioContextClass) {
            this.ctx = new AudioContextClass();
          }
        }
        if (this.ctx && this.ctx.state === "suspended") {
          this.ctx.resume();
        }
      }

      toggle() {
        this.enabled = !this.enabled;
        if (this.enabled) {
          this.initContext();
          this.playClick();
        }
        return this.enabled;
      }

      playTone(freq, type, duration, startTimeOffset = 0, volume = 0.14) {
        if (!this.enabled) return;
        this.initContext();
        if (!this.ctx) return;

        const now = this.ctx.currentTime + startTimeOffset;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);

        gain.gain.setValueAtTime(volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(now);
        osc.stop(now + duration);
      }

      playClick() {
        this.playTone(580, "sine", 0.08, 0, 0.1);
      }

      playCorrect() {
        this.playTone(523.25, "triangle", 0.14, 0, 0.16);
        this.playTone(659.25, "triangle", 0.14, 0.09, 0.16);
        this.playTone(783.99, "triangle", 0.25, 0.18, 0.18);
      }

      playWrong() {
        this.playTone(260, "sawtooth", 0.18, 0, 0.11);
        this.playTone(210, "sawtooth", 0.24, 0.12, 0.11);
      }

      playVictory() {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((n, i) => {
          this.playTone(n, "triangle", 0.28, i * 0.11, 0.17);
        });
      }
    }

    const soundFX = new SoundManager();

    /**
     * =========================================================================
     * 3. TRẠNG THÁI TRÒ CHƠI & CÁC HÀM TIỆN ÍCH
     * =========================================================================
     */
    const state = {
      studentName: "",
      studentClass: "",
      schoolId: "",
      schoolName: "",
      currentIndex: 0,
      score: 0,
      answered: false,
      userAnswers: [],
      reviewVisible: false,
      reviewFilter: "all",
      timeLeft: LESSON_CONFIG.timeLimitSeconds,
      timerInterval: null,
      timedOut: false,
      submitted: false,
      retryMode: false
    };

    const OPTION_LABELS = ["A", "B", "C", "D"];

    function formatScoreVN(num) {
      return Number(num).toFixed(2).replace(/0$/, '').replace(".", ",");
    }

    function formatTimeMMSS(totalSeconds) {
      const safe = Math.max(0, Math.floor(totalSeconds));
      const mins = String(Math.floor(safe / 60)).padStart(2, "0");
      const secs = String(safe % 60).padStart(2, "0");
      return `${mins}:${secs}`;
    }

    function initApp() {
      document.title = `${displayTitle} - Chinh phục Tin học`;
      document.getElementById("header-subject-badge").textContent = LESSON_CONFIG.subjectBadge;
      document.getElementById("header-lesson-title").textContent = displayTitle;
      document.getElementById("welcome-main-title").textContent = LESSON_CONFIG.gameTitle;
      document.getElementById("welcome-lesson-subtitle").textContent = displayTitle;

      const totalQ = QUESTIONS.length;
      const mins = Math.floor(LESSON_CONFIG.timeLimitSeconds / 60);
      const maxScore = Math.round(totalQ * LESSON_CONFIG.pointsPerQuestion * 100) / 100;

      document.getElementById("info-card-questions").textContent = `${totalQ} câu trắc nghiệm`;
      document.getElementById("info-card-time").textContent = `${mins} phút (${LESSON_CONFIG.timeLimitSeconds} giây)`;
      document.getElementById("info-card-scoring").textContent = `${formatScoreVN(LESSON_CONFIG.pointsPerQuestion)} điểm / câu (Tối đa ${maxScore})`;

      const params = new URLSearchParams(window.location.search);
      if (params.get("giaovien") === "1" || params.get("teacher") === "1") {
        location.replace('/teacher');
      }
      refreshDraftBanner();
      syncPendingQueue();
      document.getElementById("screen-welcome").hidden = false;
    }

    function toggleSound() {
      const isOn = soundFX.toggle();
      const soundBtn = document.getElementById("sound-toggle-btn");
      document.getElementById("sound-icon").textContent = isOn ? "🔊" : "🔇";
      document.getElementById("sound-text").textContent = isOn ? "Âm thanh: Bật" : "Âm thanh: Tắt";
      soundBtn.setAttribute("aria-pressed", String(isOn));
      soundBtn.setAttribute("aria-label", isOn ? "Âm thanh: Bật (nhấn để tắt)" : "Âm thanh: Tắt (nhấn để bật)");
    }

    function showScreen(screenId) {
      ["screen-welcome", "screen-quiz", "screen-result"].forEach(id => {
        document.getElementById(id).classList.add("hidden");
      });
      document.getElementById(screenId).classList.remove("hidden");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function clearFormError() {
      document.getElementById("form-error-banner").classList.add("hidden");
    }

    function showFormError(message) {
      document.getElementById("form-error-text").textContent = message;
      document.getElementById("form-error-banner").classList.remove("hidden");
      soundFX.playWrong();
    }

    function startTimer() {
      stopTimer();
      updateTimerDisplay();

      state.timerInterval = setInterval(() => {
        state.timeLeft -= 1;
        updateTimerDisplay();

        if (state.timeLeft <= 0) {
          stopTimer();
          state.timedOut = true;
          showResults();
        } else if (state.timeLeft % 5 === 0) {
          persistActiveDraft();
        }
      }, 1000);
    }

    function stopTimer() {
      if (state.timerInterval) {
        clearInterval(state.timerInterval);
        state.timerInterval = null;
      }
    }

    function updateTimerDisplay() {
      const timerBox = document.getElementById("quiz-timer-box");
      const timerText = document.getElementById("quiz-timer-text");
      timerText.textContent = formatTimeMMSS(state.timeLeft);

      if (state.timeLeft <= 60) {
        timerBox.className = "bg-red-100 border border-red-400 text-red-700 font-black text-xs sm:text-sm px-3.5 py-1.5 rounded-xl flex items-center gap-1.5 timer-urgent";
      } else {
        timerBox.className = "bg-[#ecfdf5] border border-[#6ee7b7] text-[#065f46] font-black text-xs sm:text-sm px-3.5 py-1.5 rounded-xl flex items-center gap-1.5";
      }
    }

    /**
     * =========================================================================
     * 4. LOGIC LÀM BÀI TRẮC NGHIỆM (20 CÂU • 10 PHÚT • 0,5 ĐIỂM/CÂU)
     * =========================================================================
     */
    function startGame() {
      if (openCurrentVersion()) return;
      const nameInput = document.getElementById("student-name-input");
      const classInput = document.getElementById("student-class-input");

      const cleanName = nameInput.value.trim();
      const cleanClass = classInput.value.trim().toUpperCase();
      const school = schools.find(item => item.id === schoolSelect.value);
      const allowedSchools = allowedLessonSchools();
      if (!school || (allowedSchools.length && !allowedSchools.includes(school.id)) || !schoolSupportsGrade(school, lesson.grade)) {
        showFormError('Em hãy chọn trường học trước khi bắt đầu nhé!');
        schoolSelect.focus();
        return;
      }

      if (!cleanName) {
        showFormError("Em hãy nhập Họ và tên học sinh trước khi bấm Bắt đầu nhé!");
        nameInput.focus();
        return;
      }
      if (classGrade(cleanClass) !== lesson.grade) {
        showFormError(`Bài này dành cho khối ${lesson.grade}. Em hãy nhập lớp phù hợp, ví dụ ${lesson.grade}A1.`);
        classInput.focus();
        return;
      }

      clearFormError();
      try { localStorage.setItem(LAST_SCHOOL_KEY, school.id); } catch {}
      soundFX.initContext();
      soundFX.playClick();

      state.studentName = cleanName;
      state.studentClass = cleanClass;
      state.schoolId = school.id;
      state.schoolName = school.name;
      state.currentIndex = 0;
      state.score = 0;
      state.answered = false;
      state.userAnswers = [];
      state.reviewVisible = false;
      state.reviewFilter = "all";
      state.timeLeft = LESSON_CONFIG.timeLimitSeconds;
      state.timedOut = false;
      state.submitted = false;
      state.retryMode = false;

      buildShuffledQuestions();

      document.getElementById("quiz-student-badge").textContent = `👤 ${state.studentName} • Lớp ${state.studentClass} • ${state.schoolName}`;
      document.getElementById("review-container").classList.add("hidden");
      document.getElementById("toggle-review-text").textContent = "Xem lại bài làm";

      showScreen("screen-quiz");
      renderQuestion();
      persistActiveDraft();
      startTimer();
    }

    let pendingSubmission = null;

    function persistActiveDraft() {
      if (state.submitted || state.retryMode || !shuffledQuestions.length) return;
      if (document.getElementById("screen-quiz").classList.contains("hidden")) return;
      if (!state.studentName || !state.studentClass || !state.schoolId || state.timeLeft <= 0) return;
      saveQuizDraft(lessonId, {
        lessonId,
        studentName: state.studentName,
        studentClass: state.studentClass,
        schoolId: state.schoolId,
        schoolName: state.schoolName,
        currentIndex: state.currentIndex,
        timeLeft: Math.max(1, state.timeLeft),
        shuffledOrder: shuffledQuestions.map(q => q.originalQuestionIndex),
        optionOrders: shuffledQuestions.map(q => q.originalOptionIndices),
        userAnswers: shuffledQuestions.map((q, idx) => {
          const ans = state.userAnswers[idx];
          if (!ans) return null;
          return {
            selectedIndex: ans.selectedIndex,
            ...(ans.isCorrect !== undefined ? { isCorrect: ans.isCorrect } : {}),
            ...(q.correctIndex !== undefined ? { correctIndex: q.correctIndex, explanation: q.explanation || '' } : {})
          };
        }),
        savedAt: Date.now()
      });
    }

    function refreshDraftBanner() {
      const banner = document.getElementById('resume-draft-banner');
      if (!banner) return;
      const draft = loadQuizDraft(lessonId, QUESTIONS);
      if (!draft || !schools.some(s => s.id === draft.schoolId)) {
        banner.hidden = true;
        return;
      }
      const answeredCount = draft.userAnswers.filter(Boolean).length;
      document.getElementById('resume-draft-text').textContent =
        `💾 Phát hiện bài đang làm dở của ${draft.studentName} (Lớp ${draft.studentClass}) — đã làm ${answeredCount}/${QUESTIONS.length} câu, còn ${formatTimeMMSS(draft.timeLeft)}.`;
      banner.hidden = false;
    }

    function resumeDraft() {
      const draft = loadQuizDraft(lessonId, QUESTIONS);
      if (!draft) {
        refreshDraftBanner();
        return;
      }
      const school = schools.find(item => item.id === draft.schoolId);
      if (!school) {
        clearQuizDraft(lessonId);
        refreshDraftBanner();
        return;
      }
      clearFormError();
      try { localStorage.setItem(LAST_SCHOOL_KEY, school.id); } catch {}
      schoolSelect.value = school.id;
      document.getElementById('student-name-input').value = draft.studentName;
      document.getElementById('student-class-input').value = draft.studentClass;
      soundFX.initContext();
      soundFX.playClick();

      shuffledQuestions = draft.shuffledOrder.map((origQIdx, idx) => {
        const q = QUESTIONS[origQIdx];
        const optionOrder = draft.optionOrders[idx];
        const ans = draft.userAnswers[idx];
        const restored = {
          originalQuestionIndex: origQIdx,
          question: q.question,
          ...(q.imageUrl ? { imageUrl: q.imageUrl } : {}),
          options: optionOrder.map(i => q.options[i]),
          originalOptionIndices: optionOrder
        };
        if (ans && Number.isInteger(ans.correctIndex)) {
          restored.correctIndex = ans.correctIndex;
          restored.explanation = ans.explanation || '';
        }
        return restored;
      });

      state.studentName = draft.studentName;
      state.studentClass = draft.studentClass;
      state.schoolId = school.id;
      state.schoolName = school.name;
      state.userAnswers = Array.from({ length: shuffledQuestions.length }, (_, idx) => {
        const ans = draft.userAnswers[idx];
        if (!ans) return undefined;
        return {
          selectedIndex: ans.selectedIndex,
          ...(ans.isCorrect !== undefined ? { isCorrect: ans.isCorrect } : {})
        };
      });
      state.currentIndex = draft.currentIndex;
      state.answered = Boolean(state.userAnswers[state.currentIndex]);
      state.reviewVisible = false;
      state.reviewFilter = "all";
      state.timeLeft = draft.timeLeft;
      state.timedOut = false;
      state.submitted = false;
      state.retryMode = false;
      updateScore();

      document.getElementById('quiz-student-badge').textContent = `👤 ${state.studentName} • Lớp ${state.studentClass} • ${state.schoolName}`;
      document.getElementById('review-container').classList.add('hidden');
      document.getElementById('toggle-review-text').textContent = 'Xem lại bài làm';

      showScreen('screen-quiz');
      renderQuestion();
      startTimer();
    }

    function discardDraft() {
      soundFX.playClick();
      clearQuizDraft(lessonId);
      if (openCurrentVersion()) return;
      refreshDraftBanner();
    }

    function restartGame() {
      if (openCurrentVersion()) return;
      pendingSubmission = null;
      soundFX.playClick();
      stopTimer();
      refreshDraftBanner();
      syncPendingQueue();
      showScreen("screen-welcome");
    }

    function retryWrongQuestions() {
      const remaining = selectIncorrectQuestions(shuffledQuestions, state.userAnswers);
      if (!state.submitted || remaining.length === 0) return;
      pendingSubmission = null;
      soundFX.playClick();
      shuffledQuestions = shuffle([...remaining]);
      state.retryMode = true;
      state.currentIndex = 0;
      state.score = 0;
      state.answered = false;
      state.userAnswers = [];
      state.reviewVisible = false;
      state.reviewFilter = "all";
      state.timeLeft = LESSON_CONFIG.timeLimitSeconds;
      state.timedOut = false;
      state.submitted = false;
      document.getElementById('review-container').classList.add('hidden');
      document.getElementById('toggle-review-text').textContent = 'Xem lại bài làm';
      showScreen('screen-quiz');
      renderQuestion();
      startTimer();
    }

    function firstUnansweredIndex() {
      return shuffledQuestions.findIndex((_, index) => !state.userAnswers[index]);
    }

    function updateNavButtons() {
      const total = shuffledQuestions.length;
      const prevBtn = document.getElementById("prev-question-btn");
      const nextBtn = document.getElementById("next-question-btn");
      const nextLabel = document.getElementById("next-btn-label");
      const submitBtn = document.getElementById("submit-quiz-btn");
      const firstUnanswered = firstUnansweredIndex();
      const atLast = state.currentIndex >= total - 1;

      prevBtn.classList.toggle("hidden", state.currentIndex <= 0);
      nextBtn.classList.toggle("hidden", !state.answered);

      if (atLast && firstUnanswered !== -1) {
        nextLabel.textContent = `Về câu chưa làm (Câu ${firstUnanswered + 1})`;
      } else if (atLast) {
        nextLabel.textContent = "Hoàn thành & Xem điểm";
      } else {
        nextLabel.textContent = "Câu tiếp theo";
      }

      const showEarlySubmit = (firstUnanswered === -1 && !atLast) || (atLast && state.answered && firstUnanswered !== -1);
      submitBtn.classList.toggle("hidden", !showEarlySubmit);
    }

    function goToQuestion(idx) {
      if (idx < 0 || idx >= shuffledQuestions.length || idx === state.currentIndex || state.submitted) return;
      soundFX.playClick();
      state.currentIndex = idx;
      persistActiveDraft();
      renderQuestion();
    }

    function renderDotsBar() {
      const container = document.getElementById("quiz-dots-bar");
      container.innerHTML = "";

      shuffledQuestions.forEach((_, idx) => {
        const dot = document.createElement("button");
        dot.type = "button";
        const answerRecord = state.userAnswers[idx];
        const isCurrent = idx === state.currentIndex;

        let classes = "h-7 sm:h-8 rounded-md flex items-center justify-center text-[10px] sm:text-xs font-extrabold transition-all cursor-pointer ";
        let statusLabel = "Chưa trả lời";
        if (answerRecord?.isCorrect !== undefined) {
          classes += answerRecord.isCorrect
            ? "bg-[#10b981] text-white"
            : "bg-red-500 text-white";
          statusLabel = answerRecord.isCorrect ? "Đúng" : "Chưa đúng";
        } else if (answerRecord) {
          classes += "bg-amber-400 text-amber-950";
          statusLabel = "Đã chọn";
        } else if (isCurrent) {
          classes += "bg-[#a7f3d0] text-[#064e3b]";
        } else {
          classes += "bg-slate-100 text-slate-600 hover:bg-slate-200";
        }

        if (isCurrent) {
          classes += " ring-2 ring-[#064e3b] ring-offset-1";
          dot.setAttribute("aria-current", "step");
        }

        dot.className = classes;
        dot.textContent = idx + 1;
        dot.setAttribute("aria-label", `Câu ${idx + 1} (${statusLabel})`);
        dot.title = `Chuyển tới Câu ${idx + 1} (${statusLabel})`;
        dot.addEventListener("click", () => goToQuestion(idx));
        container.appendChild(dot);
      });
    }

    function renderQuestion() {
      const qObj = shuffledQuestions[state.currentIndex];
      const total = shuffledQuestions.length;
      const existingAnswer = state.userAnswers[state.currentIndex];
      state.answered = Boolean(existingAnswer);

      document.getElementById("quiz-progress-badge").textContent = `Câu ${state.currentIndex + 1} / ${total}`;
      document.getElementById("quiz-score-text").textContent = `Điểm luyện tập: ${formatScoreVN(state.score)}`;
      document.getElementById("question-number-pill").textContent = `Câu ${state.currentIndex + 1}`;
      document.getElementById("question-text").textContent = qObj.question;

      const imgWrap = document.getElementById("question-image-wrap");
      const imgEl = document.getElementById("question-image");
      if (qObj.imageUrl) {
        imgEl.src = qObj.imageUrl;
        imgEl.alt = `Hình minh họa Câu ${state.currentIndex + 1}`;
        imgWrap.classList.remove("hidden");
      } else {
        imgWrap.classList.add("hidden");
        imgEl.removeAttribute("src");
      }

      renderDotsBar();

      document.getElementById("feedback-box").classList.add("hidden");
      updateNavButtons();

      const optionsContainer = document.getElementById("options-container");
      optionsContainer.innerHTML = "";

      qObj.options.forEach((optText, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "option-card w-full text-left bg-white border-2 border-slate-200 rounded-2xl p-3.5 sm:p-4 flex items-center gap-3 cursor-pointer";
        btn.addEventListener("click", () => selectAnswer(idx));

        btn.innerHTML = `
          <span class="option-letter w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#ecfdf5] border border-[#6ee7b7] text-[#059669] font-black text-sm flex items-center justify-center shrink-0">
            ${OPTION_LABELS[idx]}
          </span>
          <span class="option-text min-w-0 break-words font-bold text-slate-800 text-xs sm:text-sm md:text-base leading-snug"></span>
        `;
        btn.querySelector(".option-text").textContent = optText;

        optionsContainer.appendChild(btn);
      });

      if (existingAnswer) {
        applyAnsweredUI(qObj, existingAnswer, optionsContainer.querySelectorAll("button"), false);
      }
    }

    function setQuestionFeedback(question, feedback) {
      question.correctIndex = question.originalOptionIndices.indexOf(feedback.correctIndex);
      question.explanation = feedback.explanation;
    }

    function updateScore() {
      const correctCount = state.userAnswers.filter(answer => answer?.isCorrect).length;
      state.score = Number((correctCount * LESSON_CONFIG.pointsPerQuestion).toFixed(2));
    }

    function applyAnsweredUI(qObj, answer, buttons, playSound) {
      const feedbackBox = document.getElementById("feedback-box");
      const feedbackIcon = document.getElementById("feedback-icon");
      const feedbackTitle = document.getElementById("feedback-title");
      const feedbackExplanation = document.getElementById("feedback-explanation");

      buttons.forEach(btn => { btn.disabled = true; btn.classList.add("cursor-default"); });
      feedbackBox.classList.remove("hidden", "bg-green-50", "border-green-400", "text-green-900", "bg-amber-50", "border-amber-400", "text-amber-950");

      if (qObj.correctIndex === undefined) {
        buttons.forEach((btn, idx) => {
          if (idx !== answer.selectedIndex) btn.classList.add("opacity-60");
        });
        feedbackBox.classList.add("bg-amber-50", "border-amber-400", "text-amber-950");
        feedbackIcon.textContent = "";
        feedbackTitle.textContent = "Em có thể tiếp tục và xem đáp án sau khi nộp bài.";
        feedbackExplanation.textContent = "";
        updateNavButtons();
        return;
      }

      const selectedIdx = answer.selectedIndex;
      const isCorrect = selectedIdx === qObj.correctIndex;
      answer.isCorrect = isCorrect;
      updateScore();
      document.getElementById("quiz-score-text").textContent = `Điểm luyện tập: ${formatScoreVN(state.score)}`;
      renderDotsBar();
      if (state.userAnswers[state.currentIndex] !== answer) return;

      if (playSound) {
        if (isCorrect) soundFX.playCorrect();
        else soundFX.playWrong();
      }

      buttons.forEach((btn, idx) => {
        const letterBadge = btn.querySelector(".option-letter");

        if (idx === qObj.correctIndex) {
          btn.classList.add("option-correct");
          letterBadge.className = "option-letter w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-green-600 text-white font-black text-sm flex items-center justify-center shrink-0";
          letterBadge.textContent = "✓";
        } else if (idx === selectedIdx && !isCorrect) {
          btn.classList.add("option-wrong");
          letterBadge.className = "option-letter w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-red-600 text-white font-black text-sm flex items-center justify-center shrink-0";
          letterBadge.textContent = "✕";
        } else {
          btn.classList.add("opacity-60");
        }
      });

      if (isCorrect) {
        feedbackBox.classList.add("bg-green-50", "border-green-400", "text-green-900");
        feedbackIcon.textContent = "🎉";
        feedbackTitle.textContent = `Chính xác! +${formatScoreVN(LESSON_CONFIG.pointsPerQuestion)} điểm`;
      } else {
        feedbackBox.classList.add("bg-amber-50", "border-amber-400", "text-amber-950");
        feedbackIcon.textContent = "💡";
        feedbackTitle.textContent = `Chưa đúng rồi! Đáp án đúng là ${OPTION_LABELS[qObj.correctIndex]}.`;
      }

      feedbackExplanation.textContent = qObj.explanation;
      updateNavButtons();
    }

    async function selectAnswer(selectedIdx) {
      if (state.answered) return;
      state.answered = true;

      const qObj = shuffledQuestions[state.currentIndex];
      const answer = { selectedIndex: selectedIdx };
      state.userAnswers[state.currentIndex] = answer;
      persistActiveDraft();

      const buttons = document.querySelectorAll("#options-container button");
      buttons.forEach(btn => { btn.disabled = true; });

      const feedbackBox = document.getElementById("feedback-box");
      const feedbackIcon = document.getElementById("feedback-icon");
      const feedbackTitle = document.getElementById("feedback-title");
      const feedbackExplanation = document.getElementById("feedback-explanation");
      feedbackBox.classList.remove("hidden", "bg-green-50", "border-green-400", "text-green-900", "bg-amber-50", "border-amber-400", "text-amber-950");

      if (qObj.correctIndex === undefined) {
        feedbackIcon.textContent = "";
        feedbackTitle.textContent = "Đang tải phản hồi...";
        feedbackExplanation.textContent = "";
        // Giữ luồng làm bài khi mạng chậm. Kết quả chính thức được chấm khi nộp.
        updateNavButtons();
        try {
          const response = await fetch(`${lessonUrl}&question=${qObj.originalQuestionIndex}`);
          if (!response.ok) throw new Error("Không tải được phản hồi");
          setQuestionFeedback(qObj, await response.json());
        } catch {
          if (!state.submitted && state.userAnswers[state.currentIndex] === answer) {
            feedbackTitle.textContent = "Em có thể tiếp tục và xem đáp án sau khi nộp bài.";
          }
          return;
        }
        if (!state.userAnswers.includes(answer) || state.submitted) return;
      }

      applyAnsweredUI(qObj, answer, buttons, true);
      persistActiveDraft();
    }

    function prevQuestion() {
      if (state.currentIndex > 0) goToQuestion(state.currentIndex - 1);
    }

    function nextQuestion() {
      soundFX.playClick();
      if (state.currentIndex < shuffledQuestions.length - 1) {
        state.currentIndex += 1;
        persistActiveDraft();
        renderQuestion();
      } else {
        const missing = firstUnansweredIndex();
        if (missing !== -1) {
          state.currentIndex = missing;
          persistActiveDraft();
          renderQuestion();
        } else {
          showResults();
        }
      }
    }

    function submitQuizEarly() {
      const missing = firstUnansweredIndex();
      if (missing !== -1 && !confirm('Em vẫn còn câu chưa trả lời. Em có chắc muốn nộp bài ngay không?')) {
        return;
      }
      soundFX.playClick();
      showResults();
    }

    async function showResults() {
      if (state.submitted) return;
      state.submitted = true;
      stopTimer();
      showScreen("screen-result");
      soundFX.playVictory();
      launchConfetti();

      const timeUsedSeconds = LESSON_CONFIG.timeLimitSeconds - Math.max(0, state.timeLeft);
      document.getElementById("result-student-name").textContent = state.studentName;
      document.getElementById("result-student-class").textContent = state.studentClass;
      document.getElementById("result-student-school").textContent = state.schoolName;
      document.getElementById("result-time-taken").textContent = formatTimeMMSS(timeUsedSeconds);
      document.getElementById("result-timeout-banner").classList.toggle("hidden", !state.timedOut);
      renderResults();

      const statusBanner = document.getElementById("result-submit-status");
      document.getElementById('resend-result-btn').hidden = true;
      if (state.retryMode) {
        statusBanner.textContent = '🎯 Lượt ôn lại chỉ để luyện tập, không ghi thêm vào bảng điểm.';
        statusBanner.className = 'mt-3 text-center text-xs font-extrabold text-[#047857]';
        return;
      }
      clearQuizDraft(lessonId);
      pendingSubmission = {
        payload: buildSubmission(state.studentName, state.studentClass, timeUsedSeconds),
        sending: false
      };
      savePendingSubmission({
        payload: pendingSubmission.payload,
        lessonTitle: displayTitle,
        schoolName: state.schoolName,
        savedAt: Date.now()
      });
      await sendPendingSubmission();
    }

    function renderResults() {
      const totalQuestions = shuffledQuestions.length;
      const maxScore = Math.round(totalQuestions * LESSON_CONFIG.pointsPerQuestion * 100) / 100;
      const waitingForScore = state.userAnswers.some(answer => answer && answer.isCorrect === undefined);
      const reviewReady = shuffledQuestions.every(question => question.correctIndex !== undefined);
      const correctCount = state.userAnswers.filter(answer => answer?.isCorrect).length;
      const finalScoreStr = formatScoreVN(state.score);

      document.getElementById("result-correct-count").textContent = waitingForScore ? "—" : `${correctCount} / ${totalQuestions}`;
      document.getElementById("result-score").textContent = waitingForScore ? "—" : `${finalScoreStr} / ${maxScore}`;
      const remaining = selectIncorrectQuestions(shuffledQuestions, state.userAnswers);
      const retryButton = document.getElementById('retry-wrong-btn');
      retryButton.classList.toggle('hidden', !reviewReady || remaining.length === 0);
      document.getElementById('retry-wrong-text').textContent = `Ôn lại ${remaining.length} câu chưa đúng`;
      document.getElementById('toggle-review-btn').disabled = !reviewReady;

      const starsEl = document.getElementById("result-stars");
      const titleEl = document.getElementById("result-title");
      const subtitleEl = document.getElementById("result-subtitle");

      const level = getScoreLevel(state.score);
      if (waitingForScore) {
        starsEl.textContent = "";
        titleEl.textContent = "Bài làm đã hoàn thành";
        subtitleEl.textContent = "Điểm sẽ xuất hiện sau khi bài được chấm.";
      } else if (level === 3) {
        starsEl.innerHTML = "⭐⭐⭐";
        titleEl.textContent = `Xuất sắc! Chúc mừng ${state.studentName}!`;
        subtitleEl.textContent = "Em đã nắm rất vững nội dung bài học!";
      } else if (level === 2) {
        starsEl.innerHTML = "⭐⭐<span class='opacity-30'>⭐</span>";
        titleEl.textContent = `Giỏi lắm! ${state.studentName} làm bài rất tốt!`;
        subtitleEl.textContent = "Em đã hiểu được nhiều nội dung quan trọng. Hãy xem lại các câu chưa đúng để đạt điểm 10 tối đa nhé!";
      } else if (level === 1) {
        starsEl.innerHTML = "⭐⭐<span class='opacity-30'>⭐</span>";
        titleEl.textContent = `Đạt! ${state.studentName} đã hoàn thành bài.`;
        subtitleEl.textContent = "Em hãy xem lại các câu chưa đúng và thử lại nhé!";
      } else {
        starsEl.innerHTML = "⭐<span class='opacity-30'>⭐⭐</span>";
        titleEl.textContent = `Hoàn thành! Cố gắng thêm nhé ${state.studentName}!`;
        subtitleEl.textContent = "Không sao cả! Em hãy đọc phần giải thích bên dưới và thử chinh phục lại từ đầu nhé!";
      }

      if (reviewReady) renderReviewList();
    }

    async function sendPendingSubmission() {
      const submission = pendingSubmission;
      if (!submission || submission.sending) return;
      const statusBanner = document.getElementById('result-submit-status');
      const resend = document.getElementById('resend-result-btn');
      submission.sending = true;
      resend.disabled = true;
      statusBanner.textContent = '📤 Đang gửi kết quả làm bài tới thầy/cô giáo...';
      statusBanner.className = 'mt-3 text-center text-xs font-extrabold text-[#047857]';

      const result = await postSubmission(submission.payload);
      if (result.ok || (!result.retryable && !result.gradeMismatch)) {
        removePendingSubmission(submission.payload.id);
      }
      if (pendingSubmission !== submission) return;
      submission.sending = false;
      resend.disabled = false;
      resend.hidden = result.ok || !result.retryable;
      if (result.ok) {
        pendingSubmission = null;
        shuffledQuestions.forEach((question, index) => {
          setQuestionFeedback(question, result.data.review[question.originalQuestionIndex]);
          const answer = state.userAnswers[index];
          if (answer) answer.isCorrect = answer.selectedIndex === question.correctIndex;
        });
        state.score = result.data.score;
        renderResults();
        statusBanner.textContent = '✅ Đã gửi kết quả thành công tới thầy/cô giáo!';
        statusBanner.className = 'mt-3 text-center text-xs font-extrabold text-[#059669]';
      } else {
        if (!result.retryable) pendingSubmission = null;
        statusBanner.textContent = result.gradeMismatch
          ? '⚠️ Trường hoặc lớp không phù hợp với bài. Em hãy báo giáo viên. Kết quả vẫn được lưu tạm trên máy.'
          : result.rateLimited
          ? '⚠️ Hệ thống đang bận. Em hãy chờ một lúc rồi bấm Gửi lại kết quả.'
          : result.retryable
            ? '⚠️ Chưa gửi được kết quả. Kết quả đã được lưu tạm trên máy; khi có mạng lại hệ thống sẽ tự gửi hoặc em bấm Gửi lại kết quả.'
            : '⚠️ Chưa gửi được kết quả. Em hãy chụp màn hình phiếu điểm và báo thầy/cô.';
        statusBanner.className = 'mt-3 text-center text-xs font-extrabold text-red-700';
      }
    }

    async function syncPendingQueue() {
      const banner = document.getElementById('pending-sync-banner');
      const text = document.getElementById('pending-sync-text');
      const btn = document.getElementById('pending-sync-btn');
      if (!banner) return;
      const excludeId = pendingSubmission?.payload?.id || null;
      const queued = readPendingSubmissions().filter(item => item.payload.id !== excludeId);
      if (!queued.length) {
        if (banner.dataset.state !== 'done') banner.hidden = true;
        return;
      }
      banner.className = 'mb-4 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3.5 text-xs sm:text-sm font-bold text-amber-950 flex flex-wrap items-center justify-between gap-2.5';
      banner.dataset.state = 'syncing';
      banner.hidden = false;
      btn.hidden = true;
      text.textContent = `📤 Đang gửi lại ${queued.length} kết quả bị gián đoạn trước đó...`;

      const flushResult = await flushPendingSubmissions({ excludeId });
      const succeeded = flushResult.succeeded;
      const remaining = flushResult.remaining;
      if (remaining.length) {
        banner.dataset.state = 'pending';
        btn.hidden = false;
        btn.disabled = false;
        text.textContent = flushResult.gradeMismatches
          ? `⚠️ Còn ${remaining.length} kết quả lưu trên máy. Có ${flushResult.gradeMismatches} kết quả cần giáo viên kiểm tra trường hoặc lớp.`
          : `⚠️ Còn ${remaining.length} kết quả chưa gửi được do mất kết nối.`;
      } else if (succeeded.length) {
        banner.dataset.state = 'done';
        banner.className = 'mb-4 rounded-2xl border-2 border-[#6ee7b7] bg-[#ecfdf5] p-3.5 text-xs sm:text-sm font-bold text-[#064e3b] flex flex-wrap items-center justify-between gap-2.5';
        btn.hidden = true;
        text.textContent = `✅ Đã tự động gửi lại ${succeeded.length} kết quả bị gián đoạn trước đó.`;
      } else {
        banner.hidden = true;
      }
    }

    function toggleReviewList() {
      soundFX.playClick();
      state.reviewVisible = !state.reviewVisible;
      const container = document.getElementById("review-container");
      const btnText = document.getElementById("toggle-review-text");

      if (state.reviewVisible) {
        container.classList.remove("hidden");
        btnText.textContent = "Ẩn chi tiết bài làm";
      } else {
        container.classList.add("hidden");
        btnText.textContent = "Xem lại bài làm";
      }
    }

    function setReviewFilter(mode) {
      state.reviewFilter = mode === "wrong" ? "wrong" : "all";
      renderReviewList();
    }

    function renderReviewList() {
      const list = document.getElementById("review-list");
      list.innerHTML = "";
      const allBtn = document.getElementById("review-filter-all");
      const wrongBtn = document.getElementById("review-filter-wrong");
      const isWrong = state.reviewFilter === "wrong";
      allBtn.setAttribute("aria-pressed", String(!isWrong));
      wrongBtn.setAttribute("aria-pressed", String(isWrong));
      allBtn.className = isWrong
        ? "px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition-colors text-[#065f46] hover:bg-[#d1fae5]"
        : "px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition-colors bg-[#059669] text-white";
      wrongBtn.className = isWrong
        ? "px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition-colors bg-[#059669] text-white"
        : "px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition-colors text-[#065f46] hover:bg-[#d1fae5]";

      const wrongCount = shuffledQuestions.filter((_, i) => state.userAnswers[i]?.isCorrect !== true).length;
      allBtn.textContent = `Tất cả (${shuffledQuestions.length})`;
      wrongBtn.textContent = `Chỉ xem câu sai (${wrongCount})`;

      const entries = shuffledQuestions
        .map((qObj, idx) => ({ qObj, idx }))
        .filter(entry => state.reviewFilter === "all" || state.userAnswers[entry.idx]?.isCorrect !== true);

      if (!entries.length) {
        const empty = document.createElement("div");
        empty.className = "rounded-2xl p-4 border-2 border-green-300 bg-green-50/70 text-sm font-extrabold text-green-900 text-center";
        empty.textContent = "🎉 Tuyệt vời! Em đã trả lời đúng tất cả các câu hỏi!";
        list.appendChild(empty);
        return;
      }

      entries.forEach(entry => {
        const qObj = entry.qObj;
        const idx = entry.idx;
        const ans = state.userAnswers[idx];
        const isCorrect = ans ? ans.isCorrect : false;
        const userChoiceText = ans
          ? `${OPTION_LABELS[ans.selectedIndex]}. ${qObj.options[ans.selectedIndex]}`
          : "Chưa trả lời (hết giờ)";
        const correctText = `${OPTION_LABELS[qObj.correctIndex]}. ${qObj.options[qObj.correctIndex]}`;

        const item = document.createElement("div");
        item.className = `rounded-2xl p-4 border-2 ${isCorrect ? "bg-green-50/70 border-green-300" : "bg-red-50/60 border-red-300"}`;

        item.innerHTML = `
          <div class="flex flex-wrap items-start justify-between gap-2 mb-1.5">
            <span class="review-question min-w-0 flex-1 break-words font-black text-xs sm:text-sm text-[#064e3b]"></span>
            <span class="text-xs font-extrabold px-2.5 py-0.5 rounded-full shrink-0 ${isCorrect ? "bg-green-200 text-green-900" : "bg-red-200 text-red-900"}">
              ${isCorrect ? `✓ Đúng (+${formatScoreVN(LESSON_CONFIG.pointsPerQuestion)})` : "✕ Sai"}
            </span>
          </div>
          ${qObj.imageUrl ? '<div class="mb-2 bg-white border border-slate-200 rounded-xl p-2 flex justify-center"><img class="review-image max-w-full max-h-48 rounded-lg object-contain"></div>' : ""}
          <p class="text-xs sm:text-sm font-bold text-slate-700 mb-1 break-words">
            • Em đã chọn: <span class="review-choice ${isCorrect ? "text-green-700" : "text-red-700"}"></span>
          </p>
          ${!isCorrect ? '<p class="text-xs sm:text-sm font-bold text-green-800 mb-1 break-words">• Đáp án đúng: <span class="review-correct"></span></p>' : ""}
          ${qObj.explanation ? '<p class="review-explanation text-xs text-slate-600 font-semibold italic mt-1 break-words"></p>' : ""}
        `;
        item.querySelector(".review-question").textContent = `Câu ${idx + 1}: ${qObj.question}`;
        if (qObj.imageUrl) {
          const img = item.querySelector(".review-image");
          img.src = qObj.imageUrl;
          img.alt = `Hình minh họa Câu ${idx + 1}`;
          img.loading = "lazy";
        }
        item.querySelector(".review-choice").textContent = userChoiceText;
        if (!isCorrect) item.querySelector(".review-correct").textContent = correctText;
        if (qObj.explanation) item.querySelector(".review-explanation").textContent = `💡 ${qObj.explanation}`;

        list.appendChild(item);
      });
    }

    /**
     * =========================================================================
     * 5. GỬI KẾT QUẢ LUYỆN TẬP
     * =========================================================================
     */
    function buildSubmission(name, className, timeUsedSeconds) {
      const answers = new Array(QUESTIONS.length).fill(null);
      shuffledQuestions.forEach((question, index) => {
        const answer = state.userAnswers[index];
        if (answer && answer.selectedIndex != null) {
          answers[question.originalQuestionIndex] = question.originalOptionIndices[answer.selectedIndex];
        }
      });
      return {
        id: createAttemptId(), lessonId, name, className, schoolId: state.schoolId, answers, includeReview: true,
        timeTakenSeconds: Math.max(0, Math.round(timeUsedSeconds))
      };
    }

    /**
     * =========================================================================
     * 6. HIỆU ỨNG PHÁO GIẤY CHÚC MỪNG HOÀN THÀNH
     * =========================================================================
     */
    function launchConfetti() {
      const canvas = document.getElementById("confetti-canvas");
      const ctx = canvas.getContext("2d");
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;

      const colors = ["#10b981", "#34d399", "#fbbf24", "#38bdf8", "#f472b6", "#a78bfa"];
      const pieces = Array.from({ length: 85 }, () => ({
        x: Math.random() * canvas.width,
        y: Math.random() * -canvas.height,
        w: 8 + Math.random() * 7,
        h: 5 + Math.random() * 6,
        color: colors[Math.floor(Math.random() * colors.length)],
        speedY: 2.5 + Math.random() * 3.5,
        speedX: -1.5 + Math.random() * 3,
        angle: Math.random() * Math.PI * 2,
        spin: -0.08 + Math.random() * 0.16
      }));

      let frames = 0;
      function animate() {
        frames += 1;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        pieces.forEach(p => {
          p.y += p.speedY;
          p.x += p.speedX;
          p.angle += p.spin;

          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        });

        if (frames < 170) {
          requestAnimationFrame(animate);
        } else {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
      }

      animate();
    }

    document.getElementById("sound-toggle-btn").addEventListener("click", toggleSound);
    document.getElementById("start-quiz-btn").addEventListener("click", startGame);
    document.getElementById("resume-draft-btn").addEventListener("click", resumeDraft);
    document.getElementById("discard-draft-btn").addEventListener("click", discardDraft);
    document.getElementById("pending-sync-btn").addEventListener("click", () => {
      document.getElementById("pending-sync-btn").disabled = true;
      syncPendingQueue();
    });
    document.getElementById("prev-question-btn").addEventListener("click", prevQuestion);
    document.getElementById("next-question-btn").addEventListener("click", nextQuestion);
    document.getElementById("submit-quiz-btn").addEventListener("click", submitQuizEarly);
    document.getElementById("review-filter-all").addEventListener("click", () => setReviewFilter("all"));
    document.getElementById("review-filter-wrong").addEventListener("click", () => setReviewFilter("wrong"));
    document.getElementById("resend-result-btn").addEventListener("click", sendPendingSubmission);
    document.getElementById("retry-wrong-btn").addEventListener("click", retryWrongQuestions);
    document.getElementById("toggle-review-btn").addEventListener("click", toggleReviewList);
    document.getElementById("restart-quiz-btn").addEventListener("click", restartGame);
    document.getElementById("student-name-input").addEventListener("input", clearFormError);
    document.getElementById("student-class-input").addEventListener("input", clearFormError);
    document.addEventListener("keydown", event => {
      if (event.ctrlKey || event.metaKey || event.altKey || state.submitted) return;
      if (document.getElementById("screen-quiz").classList.contains("hidden")) return;
      const tag = event.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const key = event.key.toLowerCase();
      if (!state.answered) {
        const keyMap = { "1": 0, "a": 0, "2": 1, "b": 1, "3": 2, "c": 2, "4": 3, "d": 3 };
        if (key in keyMap) {
          const optIdx = keyMap[key];
          if (optIdx < shuffledQuestions[state.currentIndex].options.length) {
            event.preventDefault();
            selectAnswer(optIdx);
          }
          return;
        }
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        prevQuestion();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        if (state.currentIndex < shuffledQuestions.length - 1) goToQuestion(state.currentIndex + 1);
      } else if (event.key === "Enter" && state.answered && tag !== "BUTTON") {
        event.preventDefault();
        nextQuestion();
      }
    });
    window.addEventListener("pagehide", persistActiveDraft);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") persistActiveDraft();
    });
    window.addEventListener("online", () => {
      if (pendingSubmission && !pendingSubmission.sending) sendPendingSubmission();
      syncPendingQueue();
    });
    window.addEventListener("beforeunload", event => {
      persistActiveDraft();
      const inActiveQuiz = !state.submitted && !state.retryMode &&
        !document.getElementById("screen-quiz").classList.contains("hidden") &&
        state.userAnswers.some(Boolean);
      if (inActiveQuiz || pendingSubmission !== null) {
        event.preventDefault();
        event.returnValue = "";
      }
    });

    refreshSchoolSelection = () => {
      applyLessonSchoolLock();
      refreshDraftBanner();
    };
    if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", initApp); else initApp();
}

initializeQuiz().catch(() => {
  document.getElementById('quiz-load-error').hidden = false;
});
