import './compat.js';
import { lessonDisplayTitle, normalizeSearch } from './lesson-title.js';
import { flushPendingSubmissions, readPendingSubmissions } from './submission-queue.js';
(async function initializeHome() {
    const grid = document.getElementById('lessons');
    const tabs = document.querySelectorAll('.tab-btn');
    const searchInput = document.getElementById('search-lesson');
    const errorMessage = document.getElementById('error');
    const retryButton = document.getElementById('retry-lessons');
    const statusBadge = document.getElementById('storage-status');
    const pendingSyncBanner = document.getElementById('pending-sync-banner');
    const pendingSyncText = document.getElementById('pending-sync-text');
    const pendingSyncBtn = document.getElementById('pending-sync-btn');
    const homeSchool = document.getElementById('home-school');
    const LAST_SCHOOL_KEY = 'quiz-last-school-id';
    let loadedLessons = [];
    let currentGrade = 'all';
    let homeSchools = [];

    async function syncPendingQueue() {
      const queued = readPendingSubmissions();
      if (!queued.length) return;
      pendingSyncBanner.classList.remove('is-success');
      pendingSyncBanner.hidden = false;
      pendingSyncBtn.hidden = true;
      pendingSyncText.textContent = `📤 Đang gửi lại ${queued.length} kết quả bị gián đoạn trước đó...`;
      const flushResult = await flushPendingSubmissions();
      const succeeded = flushResult.succeeded;
      const remaining = flushResult.remaining;
      if (remaining.length) {
        pendingSyncBanner.classList.remove('is-success');
        pendingSyncText.textContent = `⚠️ Còn ${remaining.length} kết quả chưa gửi được do mất kết nối.`;
        pendingSyncBtn.hidden = false;
        pendingSyncBtn.disabled = false;
      } else if (succeeded.length) {
        pendingSyncBanner.classList.add('is-success');
        pendingSyncText.textContent = `✅ Đã tự động gửi lại ${succeeded.length} kết quả bị gián đoạn trước đó.`;
        pendingSyncBtn.hidden = true;
      } else {
        pendingSyncBanner.hidden = true;
      }
    }
    pendingSyncBtn.addEventListener('click', () => {
      pendingSyncBtn.disabled = true;
      syncPendingQueue();
    });
    window.addEventListener('online', syncPendingQueue);
    syncPendingQueue();

    // Kiểm tra trạng thái máy chủ
    try {
      const status = await (await fetch('/api/status')).json();
      statusBadge.innerHTML = status.ready
        ? '🟢 <strong>Hệ thống sẵn sàng:</strong> Kết quả nộp bài sẽ tự động gửi tới thầy/cô giáo.'
        : '🟡 <strong>Lưu ý:</strong> Máy chủ chưa sẵn sàng nhận kết quả. Hãy báo thầy/cô nếu em làm bài lúc này.';
    } catch {
      statusBadge.textContent = 'Chưa xác nhận được trạng thái lưu trữ.';
    }

    async function loadHomeSchools() {
      try {
        const res = await fetch('/api/schools', { cache: 'no-store' });
        if (!res.ok) throw new Error('SCHOOL_LOAD_FAILED');
        homeSchools = (await res.json()).schools || [];
        homeSchool.replaceChildren();
        if (!homeSchools.length) {
          homeSchool.add(new Option('Chưa có trường học', ''));
          homeSchool.disabled = true;
          return;
        }
        for (const school of homeSchools) {
          homeSchool.add(new Option(school.name, school.id));
        }
        let stored = '';
        try { stored = localStorage.getItem(LAST_SCHOOL_KEY) || ''; } catch {}
        const matched = homeSchools.find(school => school.id === stored) || homeSchools[0];
        homeSchool.value = matched.id;
        homeSchool.disabled = false;
        try { localStorage.setItem(LAST_SCHOOL_KEY, matched.id); } catch {}
      } catch {
        homeSchool.replaceChildren(new Option('Bài học dùng chung toàn hệ thống', ''));
        homeSchool.disabled = true;
      }
    }

    homeSchool.addEventListener('change', () => {
      try { if (homeSchool.value) localStorage.setItem(LAST_SCHOOL_KEY, homeSchool.value); } catch {}
      loadLessons();
    });

    retryButton.addEventListener('click', loadLessons);
    await loadHomeSchools();
    await loadLessons();

    function updateGradeTabCounts() {
      const counts = { all: loadedLessons.length, '3': 0, '4': 0, '5': 0 };
      for (const lesson of loadedLessons) {
        const key = String(lesson.grade);
        if (key in counts) counts[key] += 1;
      }
      tabs.forEach(btn => {
        const grade = btn.dataset.grade;
        const label = grade === 'all' ? 'Tất cả bài học' : `Lớp ${grade}`;
        btn.textContent = `${label} (${counts[grade] ?? 0})`;
      });
    }

    async function loadLessons() {
      retryButton.disabled = true;
      errorMessage.textContent = '';
      try {
        const schoolQuery = homeSchool.value ? `?schoolId=${encodeURIComponent(homeSchool.value)}` : '';
        const response = await fetch(`/api/lessons${schoolQuery}`);
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          if (payload.error === 'STORAGE_NOT_CONFIGURED') {
            statusBadge.innerHTML = '🟡 <strong>Lưu ý:</strong> Cơ sở dữ liệu bài học chưa được khởi tạo hoặc chưa kết nối.';
          }
          throw new Error('Không tải được danh sách bài học.');
        }
        loadedLessons = (await response.json()).lessons;
        retryButton.hidden = true;
        updateGradeTabCounts();
        renderLessons();
      } catch {
        errorMessage.textContent = 'Không tải được danh sách bài học. Em có thể thử lại.';
        retryButton.hidden = false;
      } finally {
        retryButton.disabled = false;
      }
    }

    function renderLessons() {
      const keyword = normalizeSearch(searchInput.value.trim());

      const filtered = loadedLessons.filter(lesson => {
        const matchGrade = currentGrade === 'all' || String(lesson.grade) === currentGrade;
        const matchText = !keyword || (
          normalizeSearch(lesson.lessonTitle).includes(keyword) ||
          normalizeSearch(lesson.subjectBadge).includes(keyword) ||
          normalizeSearch(lesson.authorName).includes(keyword)
        );
        return matchGrade && matchText;
      });

      grid.replaceChildren();

      if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'empty-msg';
        empty.textContent = 'Không tìm thấy bài học nào phù hợp.';
        grid.append(empty);
        return;
      }

      for (const lesson of filtered) {
        const card = document.createElement('a');
        card.className = 'card';
        card.href = `/quiz?bai=${encodeURIComponent(lesson.id)}`;

        const top = document.createElement('div');
        const tags = document.createElement('div');
        tags.className = 'card-tags';
        const tag = document.createElement('div');
        tag.className = 'tag';
        tag.textContent = lesson.subjectBadge || 'TIN HỌC TIỂU HỌC';
        tags.append(tag);
        const lessonSchools = Array.isArray(lesson.schoolIds) && lesson.schoolIds.length
          ? lesson.schoolIds
          : (lesson.schoolId ? [lesson.schoolId] : []);
        if (lessonSchools.length) {
          const schoolBadge = document.createElement('div');
          schoolBadge.className = 'tag tag-school';
          schoolBadge.textContent = lessonSchools.length > 1
            ? `🏫 Riêng ${lessonSchools.length} trường`
            : '🏫 Riêng trường';
          tags.append(schoolBadge);
        }

        const title = document.createElement('h2');
        title.textContent = lessonDisplayTitle(lesson);
        top.append(tags, title);

        const bottom = document.createElement('div');
        const meta = document.createElement('div');
        meta.className = 'meta';
        meta.textContent = `🎯 ${lesson.questionCount} câu hỏi • ⏱️ ${Math.ceil(lesson.timeLimitSeconds / 60)} phút`;

        const btn = document.createElement('div');
        btn.className = 'btn-start';
        btn.textContent = '🚀 Bắt đầu làm bài';

        bottom.append(meta, btn);
        card.append(top, bottom);
        grid.append(card);
      }
    }

    // Sự kiện chuyển Tab
    tabs.forEach(btn => {
      btn.addEventListener('click', () => {
        tabs.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentGrade = btn.dataset.grade;
        renderLessons();
      });
    });

    // Sự kiện tìm kiếm
    searchInput.addEventListener('input', renderLessons);

})();
