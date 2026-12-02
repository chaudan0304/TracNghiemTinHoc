import './compat.js';
import { currentAcademicYear } from '../lib/academic-year.js';
import { classGrade, GRADES, gradeFilterValid, SCHOOL_LEVELS, schoolSupportsGrade } from '../lib/education.js';
import { fillGradeSelect } from './grade-controls.js';
import { EXCELLENT_SCORE, GOOD_SCORE, PASS_SCORE, getScoreLevel } from '../lib/score-levels.js';
    import { csvCell } from '../lib/csv.js';
    import { initializeLessonEditor } from './lesson-editor.js';
    import { initializeTeacherAccounts } from './teacher-access.js';
    import { initializeSchools } from './schools.js';
    import { initializeStudentHistory } from './student-history.js';
    import { lessonDisplayTitle, normalizeSearch } from './lesson-title.js';
    import { createTableSorter } from './table-sort.js';
    const loginSection = document.getElementById('login-section');
    const dashboardSection = document.getElementById('dashboard-section');
    const loginForm = document.getElementById('login-form');
    const loginError = document.getElementById('login-error');
    const accountMenu = document.getElementById('teacher-account-menu');
    const avatar = document.getElementById('teacher-avatar');
    const accountName = document.getElementById('teacher-account-name');
    const accountDetails = document.getElementById('teacher-account-details');
    const avatarInitials = document.getElementById('teacher-avatar-initials');
    const logoutBtn = document.getElementById('teacher-logout');
    const personalEdit = document.getElementById('teacher-personal-edit');
    const personalForm = document.getElementById('teacher-personal-form');
    const personalCancel = document.getElementById('teacher-personal-cancel');
    const personalStatus = document.getElementById('teacher-personal-status');
    const personalName = personalForm.elements.namedItem('displayName');
    const personalSubject = personalForm.elements.namedItem('subject');
    const passwordFields = document.getElementById('teacher-password-fields');
    const classesEdit = document.getElementById('teacher-classes-edit');
    const classesAccountEdit = document.getElementById('teacher-classes-account-edit');
    const classesDialog = document.getElementById('teacher-classes-dialog');
    const classesForm = document.getElementById('teacher-classes-form');
    const classesSchool = classesForm.elements.namedItem('schoolId');
    const classesInput = classesForm.elements.namedItem('classes');
    const classesCancel = document.getElementById('teacher-classes-cancel');
    const classesSave = document.getElementById('teacher-classes-save');
    const classesStatus = document.getElementById('teacher-classes-status');
    const supportsClassesModal = typeof classesDialog.showModal === 'function';

    // Tab buttons & Views
    const tabLessonsBtn = document.getElementById('tab-lessons-btn');
    const tabRankingBtn = document.getElementById('tab-ranking-btn');
    const tabCreateBtn = document.getElementById('tab-create-btn');
    const tabAccountsBtn = document.getElementById('tab-accounts-btn');
    const tabHistoryBtn = document.getElementById('tab-student-history-btn');
    const modeSwitch = document.getElementById('teacher-mode-switch');
    const viewModeBtn = document.getElementById('teacher-view-mode');
    const editModeBtn = document.getElementById('teacher-edit-mode');
    const viewLessons = document.getElementById('view-lessons');
    const viewRanking = document.getElementById('view-ranking');
    const viewCreate = document.getElementById('view-create');
    const viewAccounts = document.getElementById('view-accounts');
    const viewHistory = document.getElementById('view-student-history');
    let teacherIdentity = null;
    let editingMode = false;

    // View 1 (Lessons) Elements
    const lessonGrade = document.getElementById('lesson-grade');
    const lessonSearch = document.getElementById('lesson-search');
    const lessonSelect = document.getElementById('lesson-select');
    const selectedLessonName = document.getElementById('selected-lesson-name');
    const questionStatsStatus = document.getElementById('question-stats-status');
    const questionStatsList = document.getElementById('question-stats-list');
    const questionStatsBody = document.getElementById('question-stats-body');
    const questionStatsToggle = document.getElementById('question-stats-toggle');
    function setQuestionStatsVisible(visible) {
      questionStatsBody.hidden = !visible;
      questionStatsToggle.setAttribute('aria-expanded', String(visible));
      questionStatsToggle.textContent = visible ? 'Ẩn thống kê' : 'Hiện thống kê';
    }
    try {
      setQuestionStatsVisible(localStorage.getItem('teacher-question-stats-hidden') !== '1');
    } catch {
      setQuestionStatsVisible(true);
    }
    questionStatsToggle.addEventListener('click', () => {
      const visible = questionStatsBody.hidden;
      setQuestionStatsVisible(visible);
      try { localStorage.setItem('teacher-question-stats-hidden', visible ? '0' : '1'); } catch {}
    });
    const classFilter = document.getElementById('class-filter');
    const searchInput = document.getElementById('search-input');
    const academicYearSelect = document.getElementById('result-academic-year');
    const resultLevelField = document.getElementById('result-level-field');
    const resultLevel = document.getElementById('result-level');
    const refreshBtn = document.getElementById('refresh-btn');
    const exportBtn = document.getElementById('export-btn');
    const loadMoreBtn = document.getElementById('load-more-btn');
    const rowsEl = document.getElementById('rows');
    const tableStatus = document.getElementById('table-status');

    // View 2 (Ranking) Elements
    const modeClassesBtn = document.getElementById('mode-classes-btn');
    const modeStudentsBtn = document.getElementById('mode-students-btn');
    const rankingGradeFilter = document.getElementById('ranking-grade-filter');
    const rankingClassContainer = document.getElementById('ranking-class-container');
    const rankingClassSelect = document.getElementById('ranking-class-select');
    const rankingSearchContainer = document.getElementById('ranking-search-container');
    const rankingSearchInput = document.getElementById('ranking-search-input');
    const rankingRefreshBtn = document.getElementById('ranking-refresh-btn');
    const rankingExportBtn = document.getElementById('ranking-export-btn');
    const classesTableContainer = document.getElementById('classes-table-container');
    const classesRankingRows = document.getElementById('classes-ranking-rows');
    const studentsTableContainer = document.getElementById('students-table-container');
    const studentsRankingRows = document.getElementById('students-ranking-rows');
    const rankingStudentsMoreBtn = document.getElementById('ranking-students-more');
    const studentScoreSummary = document.getElementById('student-score-summary');
    const studentScoreSummaryTotal = document.getElementById('student-score-summary-total');
    const studentScoreLevels = [
      { min: EXCELLENT_SCORE, countElement: document.getElementById('student-score-good') },
      { min: GOOD_SCORE, countElement: document.getElementById('student-score-fair') },
      { min: PASS_SCORE, countElement: document.getElementById('student-score-pass') },
      { min: -Infinity, countElement: document.getElementById('student-score-low') }
    ];
    const rankingStatus = document.getElementById('ranking-status');
    const editDialog = document.getElementById('student-edit-dialog');
    const editForm = document.getElementById('student-edit-form');
    const editSourceLabel = document.getElementById('student-edit-source');
    const editName = document.getElementById('student-edit-name');
    const editClass = document.getElementById('student-edit-class');
    const editClassChoice = document.getElementById('student-edit-class-choice');
    const editClassLabel = document.getElementById('student-edit-class-label');
    const editStatus = document.getElementById('student-edit-status');
    const editCancel = document.getElementById('student-edit-cancel');
    const editSubmit = document.getElementById('student-edit-submit');
    let editSource = null;

    const mergeDialog = document.getElementById('student-merge-dialog');
    const mergeForm = document.getElementById('student-merge-form');
    const mergeSourceLabel = document.getElementById('student-merge-source');
    const mergeTarget = document.getElementById('student-merge-target');
    const mergeStatus = document.getElementById('student-merge-status');
    const mergeCancel = document.getElementById('student-merge-cancel');
    const mergeSubmit = document.getElementById('student-merge-submit');
    const mergeFeedback = document.getElementById('student-merge-feedback');
    let mergeSource = null;

    const attemptsDialog = document.getElementById('student-attempts-dialog');
    const attemptsTitle = document.getElementById('student-attempts-title');
    const attemptsStatus = document.getElementById('student-attempts-status');
    const attemptsTable = document.getElementById('student-attempts-table');
    const attemptsRows = attemptsTable.tBodies[0];
    const attemptsMore = document.getElementById('student-attempts-more');
    const attemptDetailDialog = document.getElementById('attempt-detail-dialog');
    const attemptDetailTitle = document.getElementById('attempt-detail-title');
    const attemptDetailMeta = document.getElementById('attempt-detail-meta');
    const attemptDetailFilterAll = document.getElementById('attempt-detail-filter-all');
    const attemptDetailFilterWrong = document.getElementById('attempt-detail-filter-wrong');
    const attemptDetailStatus = document.getElementById('attempt-detail-status');
    const attemptDetailList = document.getElementById('attempt-detail-list');

    const openGradebookBtn = document.getElementById('open-gradebook-btn');
    const rankingGradebookBtn = document.getElementById('ranking-gradebook-btn');
    const gradebookDialog = document.getElementById('gradebook-dialog');
    const gradebookForm = document.getElementById('gradebook-form');
    const gradebookGrade = document.getElementById('gradebook-grade');
    const gradebookClass = document.getElementById('gradebook-class');
    const gradebookScoring = document.getElementById('gradebook-scoring');
    const gradebookFormat = document.getElementById('gradebook-format');
    const gradebookLessonCount = document.getElementById('gradebook-lesson-count');
    const gradebookLessonList = document.getElementById('gradebook-lesson-list');
    const gradebookSelectAll = document.getElementById('gradebook-select-all');
    const gradebookClearAll = document.getElementById('gradebook-clear-all');
    const gradebookStatus = document.getElementById('gradebook-status');
    const gradebookCancel = document.getElementById('gradebook-cancel');
    const gradebookSubmit = document.getElementById('gradebook-export-submit');
    let currentAttemptDetail = null;
    let attemptDetailFilter = 'all';

    const rankStatClasses = document.getElementById('rank-stat-classes');
    const rankStatStudents = document.getElementById('rank-stat-students');
    const rankStatTopClass = document.getElementById('rank-stat-top-class');

    let allRows = [];
    let lessonCatalog = [];
    let lessonSearchTimer;
    let resultsRequestId = 0;
    let currentLessonData = null;
    let offset = 0;
    let statsRequestId = 0;
    let searchTimer;
    const RESULTS_PAGE_SIZE = 100;
    const RESULTS_CHECK_INTERVAL_MS = 15_000;
    let resultsCheckTimer;
    let checkingResults = false;
    let loadedResultFilters = null;

    // Ranking State
    let currentTab = 'lessons';
    let rankingMode = 'classes';
    let rawClassRankings = [];
    let rawStudentRankings = [];
    let studentRankingRequest = 0;
    let studentRankingLoaded = false;
    let studentRankingOffset = 0;
    let studentRankingTotal = 0;
    let studentRankingHasMore = false;
    let studentRankingSummary = { good: 0, fair: 0, pass: 0, low: 0 };
    const STUDENT_PAGE_SIZE = 100;
    const tableSortCollator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
    let rankingGradeTotals = {};
    let rankingGlobalGradeTotals = null;
    let rankingGradeTotalsBySchool = null;
    let isRankingLoaded = false;
    let rankingSearchTimer;
    let dashboardScopeVersion = 0;

    async function api(url, options = {}) {
      const scopeVersion = dashboardScopeVersion;
      const schoolId = teacherIdentity ? schoolManagement.id : '';
      const academicYear = teacherIdentity ? academicYearSelect.value : '';
      let schoolScoped = false;
      let yearScoped = false;
      if (url.startsWith('/api/teacher') && schoolId) {
        const target = new URL(url, location.origin);
        const type = target.searchParams.get('type');
        if (!['schools', 'accounts'].includes(type)) {
          if (!options.method || options.method === 'GET') {
            const explicitSchool = target.searchParams.has('schoolId');
            if (!explicitSchool) target.searchParams.set('schoolId', schoolId);
            if (academicYear && !target.searchParams.has('academicYear') &&
                !['academic-years', 'student-history', 'attempt-detail'].includes(type)) {
              target.searchParams.set('academicYear', academicYear);
              yearScoped = true;
            }
            url = target.pathname + target.search;
            schoolScoped = true;
          } else if (options.body) {
            const body = JSON.parse(options.body);
            if (['edit-student', 'merge-students'].includes(body.action) || options.method === 'DELETE') {
              const nextBody = { ...body, schoolId: body.schoolId || schoolId };
              if (['edit-student', 'merge-students'].includes(body.action) && academicYear && academicYear !== 'ALL') {
                nextBody.academicYear = academicYear;
                yearScoped = true;
              }
              options = { ...options, body: JSON.stringify(nextBody) };
              schoolScoped = true;
            }
          }
        }
      }
      const res = await fetch(url, {
        ...options,
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
      });
      const data = await res.json().catch(() => ({}));
      if (schoolScoped && schoolId !== schoolManagement.id) throw new Error('Trường đang xem đã thay đổi. Hãy tải lại bảng.');
      if (schoolScoped && (!options.method || options.method === 'GET') && scopeVersion !== dashboardScopeVersion) {
        throw new Error('Phạm vi xem kết quả đã thay đổi. Hãy tải lại bảng.');
      }
      if (yearScoped && academicYear !== academicYearSelect.value) throw new Error('Năm học đang xem đã thay đổi. Hãy tải lại bảng.');
      if (!res.ok) {
        const errorMap = {
          INVALID_SCHOOL: 'Hãy kiểm tra trường học và tên trường (tối đa 180 ký tự).',
          INVALID_SCHOOL_LEVELS: 'Hãy chọn ít nhất một cấp học cho trường.',
          INVALID_CLASS_LEVEL: 'Có lớp thuộc khối ngoài cấp học của trường. Hãy kiểm tra danh sách lớp.',
          INVALID_ACADEMIC_YEAR: 'Năm học đã chọn không hợp lệ.',
          SCHOOL_NOT_FOUND: 'Không tìm thấy trường học. Hãy tải lại danh sách.',
          SCHOOL_ALREADY_EXISTS: 'Tên trường đã có trong danh sách. Hãy chọn Sửa để cập nhật.',
          INVALID_PASSWORD: 'Tên đăng nhập hoặc mật khẩu chưa đúng, hoặc tài khoản đã bị khóa.',
          INVALID_PROFILE: 'Kiểm tra tên hiển thị và môn dạy trước khi lưu.',
          INVALID_TEACHING_CLASSES: 'Nhập tối đa 80 lớp, mỗi tên lớp tối đa 30 ký tự.',
          INVALID_CURRENT_PASSWORD: 'Mật khẩu hiện tại chưa đúng.',
          FORBIDDEN: 'Tài khoản của thầy/cô không có quyền thực hiện thao tác này.',
          INVALID_TEACHER_ACCOUNT: 'Kiểm tra tên đăng nhập, tên hiển thị, môn dạy và lớp phụ trách. Tên đăng nhập dùng 3–40 ký tự chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.',
          INVALID_ACCOUNT_PASSWORD: 'Mật khẩu cần từ 12 đến 128 ký tự.',
          TEACHER_ACCOUNT_EXISTS: 'Tên đăng nhập này đã được sử dụng.',
          TEACHER_ACCOUNT_NOT_FOUND: 'Không tìm thấy tài khoản giáo viên.',
          INVALID_STUDENT_MERGE: 'Hãy chọn hai tên khác nhau trong cùng lớp.',
          INVALID_STUDENT_EDIT: 'Hãy nhập họ tên và lớp hợp lệ.',
          LESSON_ALREADY_EXISTS: 'Tên hoặc mã bài đã có trong khối. Hãy kiểm tra và đổi tên bài trùng trước khi lưu lại.',
          LESSON_REPLACED: 'Bài học đã có phiên bản mới. Hãy tải lại danh sách rồi mở bài đang dùng để sửa.',
          LESSON_HAS_ATTEMPTS: 'Bài học này đã có học sinh nộp bài nên không thể xóa. Thầy/cô hãy chọn Ẩn bài nếu muốn tạm ẩn khỏi trang học sinh.',
          LESSON_NOT_FOUND: 'Không tìm thấy bài học.',
          ATTEMPT_NOT_FOUND: 'Không tìm thấy lượt làm bài này.',
          INVALID_ID: 'Mã lượt làm bài không hợp lệ.',
          SCHOOL_NOT_ALLOWED_FOR_LESSON: 'Bài học này chỉ dành cho một trường học khác.',
          STUDENT_EDIT_DUPLICATE: 'Lớp này đã có học sinh mang tên đó. Hãy kiểm tra lại họ tên và lớp. Nếu là cùng một em trong cùng lớp, hãy dùng Gộp tên.',
          STUDENT_EDIT_CHANGED: 'Danh sách đã thay đổi. Hãy đóng hộp thoại và tải lại bảng.',
          STUDENT_MERGE_CHANGED: 'Danh sách đã thay đổi. Hãy đóng hộp thoại, tải lại bảng và kiểm tra lại hai tên.',
          TOO_MANY_ATTEMPTS: 'Đã thử sai quá nhiều lần. Vui lòng thử lại sau 15 phút.',
          STORAGE_NOT_CONFIGURED: 'Cơ sở dữ liệu chưa được kết nối.',
          TEACHER_LOGIN_NOT_CONFIGURED: 'Mật khẩu giáo viên chưa được cấu hình.',
          UNAUTHORIZED: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
        };
        if (data.error === 'UNAUTHORIZED' && teacherIdentity) {
          loadManagedLessons.prepareReload?.();
          teacherIdentity = null;
          showLogin();
          location.reload();
        }
        throw new Error(errorMap[data.error] || data.message || 'Có lỗi xảy ra, vui lòng thử lại.');
      }
      return data;
    }

    /* ========================================================
       TAB SWITCHING
       ======================================================== */
    function switchTab(tab) {
      if ((tab === 'accounts' || tab === 'history') && teacherIdentity?.role !== 'admin') return;
      if (canEditStudentInfo() && !editingMode && (tab === 'create' || tab === 'accounts')) return;
      const previousTab = currentTab;
      currentTab = tab;
      for (const entry of [
        { name: 'lessons', button: tabLessonsBtn, view: viewLessons },
        { name: 'ranking', button: tabRankingBtn, view: viewRanking },
        { name: 'create', button: tabCreateBtn, view: viewCreate },
        { name: 'accounts', button: tabAccountsBtn, view: viewAccounts },
        { name: 'history', button: tabHistoryBtn, view: viewHistory }
      ]) {
        entry.button.classList.toggle('active', entry.name === tab);
        entry.view.hidden = entry.name !== tab;
      }
      if (previousTab !== tab) scheduleResultsCheck(0);
      if (tab === 'ranking' && !isRankingLoaded) fetchRankingData();
      if (tab === 'create') {
        loadManagedLessons.refreshDraftBanner?.();
        loadManagedLessons();
      }
      if (tab === 'accounts') loadTeacherAccounts();
      if (tab === 'history') loadStudentHistory();
    }

    tabLessonsBtn.addEventListener('click', () => switchTab('lessons'));
    tabRankingBtn.addEventListener('click', () => switchTab('ranking'));
    tabCreateBtn.addEventListener('click', () => switchTab('create'));
    tabAccountsBtn.addEventListener('click', () => switchTab('accounts'));
    tabHistoryBtn.addEventListener('click', () => switchTab('history'));
    viewModeBtn.addEventListener('click', () => setEditingMode(false));
    editModeBtn.addEventListener('click', () => setEditingMode(true));

    function setEditingMode(enabled) {
      const canSwitchModes = canEditStudentInfo();
      editingMode = canSwitchModes && enabled;
      const viewMode = canSwitchModes && !editingMode;
      modeSwitch.hidden = !canSwitchModes;
      dashboardSection.classList.toggle('view-mode', viewMode);
      viewModeBtn.setAttribute('aria-pressed', String(!editingMode));
      editModeBtn.setAttribute('aria-pressed', String(editingMode));
      if (viewMode && (currentTab === 'create' || currentTab === 'accounts')) switchTab('lessons');
    }
    const loadTeacherAccounts = initializeTeacherAccounts(api, tableSortCollator);
    async function loadAcademicYears(preservePrevious = false) {
      const schoolId = schoolManagement.id;
      const scopeVersion = dashboardScopeVersion;
      const previous = preservePrevious ? academicYearSelect.value : '';
      const fallback = currentAcademicYear();
      let currentYear = fallback;
      let years = [];
      try {
        const data = await api('/api/teacher?type=academic-years');
        currentYear = data.currentYear || fallback;
        years = Array.isArray(data.years) ? data.years : [];
      } catch {
        years = [];
      }
      if (scopeVersion !== dashboardScopeVersion || schoolId !== schoolManagement.id) return;
      academicYearSelect.replaceChildren();
      const countMap = new Map(years.map(item => [item.academic_year, Number(item.attempt_count) || 0]));
      const orderedYears = Array.from(new Set([currentYear, ...years.map(item => item.academic_year)]))
        .sort((a, b) => b.localeCompare(a));
      for (const year of orderedYears) {
        const count = countMap.get(year) || 0;
        const tag = year === currentYear ? `hiện tại${count ? ` · ${count} lượt` : ''}` : `${count} lượt`;
        academicYearSelect.add(new Option(`Năm học ${year} (${tag})`, year));
      }
      academicYearSelect.add(new Option('Tất cả năm học', 'ALL'));

      const currentHasData = (countMap.get(currentYear) || 0) > 0;
      const latestWithData = orderedYears.find(year => (countMap.get(year) || 0) > 0);
      if (previous && (previous === 'ALL' || orderedYears.includes(previous))) {
        academicYearSelect.value = previous;
      } else if (currentHasData || !latestWithData) {
        academicYearSelect.value = currentYear;
      } else {
        academicYearSelect.value = latestWithData;
      }
    }

    function resetDashboardResultsState() {
      dashboardScopeVersion++;
      isRankingLoaded = false;
      studentRankingRequest++;
      studentRankingLoaded = false;
      studentRankingOffset = 0;
      studentRankingTotal = 0;
      studentRankingHasMore = false;
      rankingGlobalGradeTotals = null;
      rankingGradeTotalsBySchool = null;
      rawClassRankings = [];
      rawStudentRankings = [];
      allRows = [];
      loadedResultFilters = null;
      currentLessonData = null;
      resultsRequestId++;
      statsRequestId++;
      studentScoreSummary.hidden = rankingStudentsMoreBtn.hidden = loadMoreBtn.hidden = true;
      for (const id of ['stat-total', 'stat-avg', 'stat-max']) document.getElementById(id).textContent = '0';
      document.getElementById('stat-good-ratio').textContent = '0%';
      rankStatClasses.textContent = rankStatStudents.textContent = '0';
      rankStatTopClass.textContent = '—';
      for (const container of [rowsEl, classesRankingRows, studentsRankingRows, questionStatsList]) container.replaceChildren();
      for (const dialog of [editDialog, mergeDialog, attemptsDialog, attemptDetailDialog, gradebookDialog]) {
        if (dialog?.open) dialog.close();
      }
      updateClassFilterOptions([]);
    }

    const schoolManagement = initializeSchools(api, refreshSchoolResults);

    function updateResultGradeOptions() {
      const ids = schoolManagement.isAll ? schoolManagement.allowedIds : [schoolManagement.id];
      const schools = schoolManagement.list.filter(school => ids.includes(school.id));
      const available = SCHOOL_LEVELS.filter(level => schools.some(school => schoolSupportsGrade(school, level.grades[0])));
      const current = resultLevel.value;
      resultLevel.replaceChildren(new Option('Tất cả các cấp', ''),
        ...available.map(level => new Option(level.label, level.id)));
      if (available.some(level => level.id === current)) resultLevel.value = current;
      resultLevelField.hidden = available.length < 2;
      const levels = available.filter(level => !resultLevel.value || level.id === resultLevel.value);
      fillGradeSelect(lessonGrade, { schools, levels });
      fillGradeSelect(rankingGradeFilter, { schools, levels, allLabel: 'Tất cả các khối' });
      fillGradeSelect(gradebookGrade, { schools, levels });
    }
    resultLevel.addEventListener('change', refreshSchoolResults);
    document.addEventListener('schools-updated', refreshSchoolResults);

    async function refreshSchoolResults() {
      renderAccount(teacherIdentity);
      updateResultGradeOptions();
      loadManagedLessons.syncScopeOptions?.(null);
      resetDashboardResultsState();
      const scopeVersion = dashboardScopeVersion;
      await loadAcademicYears(true);
      if (scopeVersion !== dashboardScopeVersion) return;
      try {
        await loadLessonList();
        if (scopeVersion !== dashboardScopeVersion) return;
        fetchResults(true);
      } catch (error) {
        if (scopeVersion !== dashboardScopeVersion) return;
        tableStatus.textContent = error.message;
      }
      if (currentTab === 'ranking') fetchRankingData();
      if (currentTab === 'history') loadStudentHistory();
    }

    function classesForSchool(schoolId, identity = teacherIdentity) {
      return identity?.classesBySchool?.[schoolId] || (schoolId === identity?.schoolId ? identity?.classes : null) || [];
    }

    function encodeScopedClass(schoolId, className) {
      return schoolManagement.isAll && schoolId && className && className !== 'ALL'
        ? `${schoolId}|${className}`
        : (className || 'ALL');
    }

    function parseScopedClass(rawValue) {
      if (!rawValue || rawValue === 'ALL') return { classSchoolId: null, className: 'ALL' };
      if (schoolManagement.isAll) {
        const sep = rawValue.indexOf('|');
        if (sep > 0) {
          return { classSchoolId: rawValue.slice(0, sep), className: rawValue.slice(sep + 1) };
        }
      }
      return { classSchoolId: null, className: rawValue };
    }

    academicYearSelect.addEventListener('change', () => {
      resetDashboardResultsState();
      fetchResults(true);
      if (currentTab === 'ranking') fetchRankingData();
    });
    const loadStudentHistory = initializeStudentHistory(api, schoolManagement, tableSortCollator);

    /* ========================================================
       RANKING & PROGRESS LOGIC
       ======================================================== */
    function getGrade(className) {
      const grade = classGrade(className);
      return grade ? String(grade) : null;
    }

    function inRankingGrade(className, selectedGrade) {
      const grade = getGrade(className);
      const level = SCHOOL_LEVELS.find(item => item.id === resultLevel.value);
      return (!level || level.grades.includes(Number(grade))) && (selectedGrade === 'ALL' || grade === selectedGrade);
    }

    function getTotalLessons(className, schoolId = null) {
      const g = getGrade(className) || 'all';
      if (schoolManagement.isAll) {
        return rankingGradeTotalsBySchool?.[schoolId]?.[g]
          ?? rankingGlobalGradeTotals?.[g]
          ?? rankingGradeTotals[g]
          ?? 0;
      }
      return rankingGradeTotals[g] ?? 0;
    }

    function switchRankingMode(mode) {
      rankingMode = mode;
      mergeFeedback.hidden = true;
      if (mode === 'classes') {
        modeClassesBtn.classList.add('active');
        modeStudentsBtn.classList.remove('active');
        classesTableContainer.hidden = false;
        studentsTableContainer.hidden = true;
        rankingStudentsMoreBtn.hidden = true;
        studentScoreSummary.hidden = true;
        rankingClassContainer.hidden = true;
        rankingSearchContainer.hidden = true;
        renderClassesTable();
      } else {
        modeStudentsBtn.classList.add('active');
        modeClassesBtn.classList.remove('active');
        classesTableContainer.hidden = true;
        studentsTableContainer.hidden = false;
        rankingClassContainer.hidden = false;
        rankingSearchContainer.hidden = false;
        fetchStudentRankingData();
      }
    }

    modeClassesBtn.addEventListener('click', () => switchRankingMode('classes'));
    modeStudentsBtn.addEventListener('click', () => switchRankingMode('students'));

    function updateRankingSummaryCards(selectedGrade) {
      const classesInScope = rawClassRankings.filter(c => inRankingGrade(c.class_name, selectedGrade));
      const lessonsEl = document.getElementById('rank-stat-lessons');
      const level = SCHOOL_LEVELS.find(item => item.id === resultLevel.value);
      const gradeKeys = selectedGrade === 'ALL' ? (level?.grades || ['all']) : [selectedGrade];
      const totalLessons = totals => gradeKeys.reduce((sum, key) => sum + (totals?.[key] ?? 0), 0);
      if (schoolManagement.isAll && rankingGradeTotalsBySchool) {
        const counts = schoolManagement.allowedIds
          .map(id => totalLessons(rankingGradeTotalsBySchool[id] ?? rankingGlobalGradeTotals));
        if (counts.length) {
          const min = Math.min(...counts);
          const max = Math.max(...counts);
          lessonsEl.textContent = min === max ? `${min} bài` : `${min}–${max} bài`;
        } else {
          lessonsEl.textContent = `${totalLessons(rankingGradeTotals)} bài`;
        }
      } else {
        lessonsEl.textContent = `${totalLessons(rankingGradeTotals)} bài`;
      }
      rankStatClasses.textContent = classesInScope.length;
      const totalStudents = classesInScope.reduce((sum, c) => sum + (Number(c.student_count) || 0), 0);
      rankStatStudents.textContent = totalStudents;

      let topClass = null;
      let topProgress = -1;
      for (const classRanking of classesInScope) {
        const total = getTotalLessons(classRanking.class_name, classRanking.school_id);
        if (!total || !getGrade(classRanking.class_name)) continue;
        const progress = classRanking.completed_lessons / total;
        if (progress > topProgress) {
          topClass = classRanking;
          topProgress = progress;
        }
      }
      if (topClass) {
        const topTotal = getTotalLessons(topClass.class_name, topClass.school_id);
        const topSchool = schoolManagement.isAll && topClass.school_id ? ` · ${schoolManagement.label(topClass.school_id)}` : '';
        rankStatTopClass.textContent = `Lớp ${topClass.class_name}${topSchool} (${topClass.completed_lessons}/${topTotal} bài - ${Math.round(topProgress * 100)}%)`;
      } else {
        rankStatTopClass.textContent = '--';
      }
    }

    async function fetchRankingData() {
      const scopeVersion = dashboardScopeVersion;
      try {
        rankingStatus.textContent = 'Đang tải bảng xếp hạng và tiến độ các lớp...';
        const data = await api('/api/teacher?type=ranking');
        rawClassRankings = data.classes || [];
        rankingGradeTotals = data.gradeTotals;
        rankingGlobalGradeTotals = data.globalGradeTotals || null;
        rankingGradeTotalsBySchool = data.gradeTotalsBySchool || null;
        for (const option of rankingGradeFilter.options) {
          if (option.value !== 'ALL') {
            option.textContent = `Khối ${option.value} (${rankingGradeTotals[option.value]} bài)`;
          }
        }
        isRankingLoaded = true;
        updateRankingSummaryCards(rankingGradeFilter.value);

        // Cập nhật dropdown lớp cho bảng vàng học sinh
        const currentSelectedClass = rankingClassSelect.value;
        rankingClassSelect.replaceChildren();
        const allOption = document.createElement('option');
        allOption.value = 'ALL';
        allOption.textContent = allClassesLabel();
        rankingClassSelect.append(allOption);

        const sortedClasses = [...rawClassRankings].sort((a, b) => (
          tableSortCollator.compare(a.class_name, b.class_name) ||
          tableSortCollator.compare(schoolManagement.label(a.school_id), schoolManagement.label(b.school_id))
        ));
        for (const c of sortedClasses.filter(item => inRankingGrade(item.class_name, 'ALL'))) {
          const opt = document.createElement('option');
          opt.value = encodeScopedClass(c.school_id, c.class_name);
          const g = getGrade(c.class_name);
          const schoolSuffix = schoolManagement.isAll && c.school_id ? ` · ${schoolManagement.label(c.school_id)}` : '';
          opt.textContent = `Lớp ${c.class_name}${schoolSuffix}${g ? ' (Khối ' + g + ')' : ''}`;
          rankingClassSelect.append(opt);
        }
        if ([...rankingClassSelect.options].some(opt => opt.value === currentSelectedClass)) {
          rankingClassSelect.value = currentSelectedClass;
        }

        if (rankingMode === 'classes') {
          renderClassesTable();
        } else {
          fetchStudentRankingData();
        }
      } catch (err) {
        if (scopeVersion !== dashboardScopeVersion) return;
        rankingStatus.textContent = 'Không thể tải bảng xếp hạng: ' + err.message;
        if (err.message.includes('đăng nhập lại') || err.message.includes('hết hạn')) {
          showLogin();
        }
      }
    }

    async function fetchStudentRankingData(reset = true) {
      const request = ++studentRankingRequest;
      if (reset) {
        studentRankingLoaded = false;
        studentRankingOffset = 0;
        studentRankingTotal = 0;
        studentRankingHasMore = false;
        rawStudentRankings = [];
        studentsRankingRows.replaceChildren();
        rankingStudentsMoreBtn.hidden = true;
        studentScoreSummary.hidden = true;
      } else {
        rankingStudentsMoreBtn.disabled = true;
      }
      try {
        rankingStatus.textContent = 'Đang tải bảng vàng học sinh...';
        const parsedClass = parseScopedClass(rankingClassSelect.value || 'ALL');
        const params = new URLSearchParams({
          type: 'ranking',
          mode: 'student',
          offset: String(studentRankingOffset),
          limit: String(STUDENT_PAGE_SIZE),
          grade: rankingGradeFilter.value,
          level: resultLevel.value,
          className: parsedClass.className,
          search: rankingSearchInput.value.trim()
        });
        if (parsedClass.classSchoolId) params.set('classSchoolId', parsedClass.classSchoolId);
        const data = await api(`/api/teacher?${params}`);
        if (request !== studentRankingRequest || rankingMode !== 'students') return;
        const pageStudents = data.students || [];
        rawStudentRankings = reset ? pageStudents : [...rawStudentRankings, ...pageStudents];
        studentRankingOffset += pageStudents.length;
        studentRankingTotal = Number(data.total ?? rawStudentRankings.length);
        studentRankingHasMore = Boolean(data.hasMore);
        if (data.summary) studentRankingSummary = data.summary;
        if (data.globalGradeTotals) rankingGlobalGradeTotals = data.globalGradeTotals;
        if (data.gradeTotalsBySchool) rankingGradeTotalsBySchool = data.gradeTotalsBySchool;
        studentRankingLoaded = true;
        renderStudentsTable();
      } catch (err) {
        if (request !== studentRankingRequest || rankingMode !== 'students') return;
        rankingStatus.textContent = 'Lỗi tải danh sách học sinh: ' + err.message;
      } finally {
        if (request === studentRankingRequest) rankingStudentsMoreBtn.disabled = false;
      }
    }

    function renderProgressBar(completed, total) {
      const percent = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
      const isFull = percent === 100;
      return `
        <div style="display: flex; flex-direction: column; gap: 4px;">
          <div style="display: flex; justify-content: space-between; font-size: 0.85rem; font-weight: 800;">
            <span><strong style="color: var(--primary-dark);">${completed}</strong> / ${total} bài</span>
            <span style="color: ${isFull ? '#059669' : '#0369a1'};">${percent}%${isFull ? ' 🎉' : ''}</span>
          </div>
          <div class="progress-track" style="height: 9px;">
            <div class="progress-fill ${isFull ? 'full' : ''}" style="width: ${percent}%;"></div>
          </div>
        </div>
      `;
    }

    function renderRankBadge(idx) {
      if (idx === 0) return '<span class="rank-badge rank-1">🥇 1</span>';
      if (idx === 1) return '<span class="rank-badge rank-2">🥈 2</span>';
      if (idx === 2) return '<span class="rank-badge rank-3">🥉 3</span>';
      return `<span class="rank-badge rank-normal">#${idx + 1}</span>`;
    }

    const classTableSort = createTableSorter(
      classesRankingRows, tableSortCollator, 'good', -1, ['class', 'school', 'grade'], renderClassesTable
    );
    const resultTableSort = createTableSorter(rowsEl, tableSortCollator, 'submitted', -1, ['name', 'class', 'school', 'duration']);
    const attemptTableSort = createTableSorter(attemptsRows, tableSortCollator, 'submitted', -1, ['lesson', 'duration']);
    const studentTableSort = createTableSorter(
      studentsRankingRows, tableSortCollator, 'avg_score', -1, ['student_name', 'class_name', 'school_name', 'avg_time_seconds'], renderStudentsTable
    );

    function durationSortValue(seconds) {
      return seconds == null ? null : Number(seconds);
    }

    function getSortedClassRows(selectedGrade) {
      const showSchool = schoolManagement.isAll;
      const classes = rawClassRankings.filter(c => inRankingGrade(c.class_name, selectedGrade));
      classes.sort((first, second) => tableSortCollator.compare(first.class_name, second.class_name) ||
        tableSortCollator.compare(first.school_id || '', second.school_id || ''));
      const rows = classes.map((entry, position) => {
        const grade = getGrade(entry.class_name);
        const totalLessons = getTotalLessons(entry.class_name, entry.school_id);
        const schoolName = showSchool ? schoolManagement.label(entry.school_id) : '';
        const good = entry.total_attempts > 0 ? entry.good_count / entry.total_attempts : 0;
        return {
          entry, grade, totalLessons, schoolName, position,
          values: {
            class: entry.class_name,
            school: schoolName,
            grade: grade ? Number(grade) : null,
            students: Number(entry.student_count),
            progress: totalLessons > 0 ? Math.min(1, entry.completed_lessons / totalLessons) : null,
            attempts: Number(entry.total_attempts),
            average: Number(entry.avg_score),
            maximum: Number(entry.max_score),
            good
          }
        };
      });
      return classTableSort.order(rows, row => row);
    }

    function renderClassesTable() {
      const selectedGrade = rankingGradeFilter.value;
      const showSchool = schoolManagement.isAll;
      const classSchoolHeading = document.getElementById('ranking-class-school-heading');
      if (classSchoolHeading) classSchoolHeading.hidden = !showSchool;
      updateRankingSummaryCards(selectedGrade);
      const ordered = getSortedClassRows(selectedGrade);

      classesRankingRows.replaceChildren();

      if (!ordered.length) {
        rankingStatus.textContent = rawClassRankings.length
          ? 'Không có lớp nào thuộc khối đã chọn.'
          : 'Chưa có lớp nào nộp bài luyện tập.';
        return;
      }
      rankingStatus.textContent = `Hiển thị bảng xếp hạng ${ordered.length} lớp.`;

      ordered.forEach((row, idx) => {
        const c = row.entry;
        const grade = row.grade;
        const tr = document.createElement('tr');
        const goodRatio = Math.round(row.values.good * 100);

        tr.innerHTML = `
          <td style="text-align: center;">${renderRankBadge(idx)}</td>
          <td>
            <div style="font-weight: 900; font-size: 1.05rem; color: var(--primary-dark);">Lớp ${escapeHtml(c.class_name)}</div>
          </td>
          ${showSchool ? `<td style="font-weight: 700; color: var(--text);">${escapeHtml(row.schoolName)}</td>` : ''}
          <td>${grade ? `<span class="grade-chip">Khối ${grade}</span>` : '<span style="color: var(--muted);">--</span>'}</td>
          <td style="text-align: center; font-weight: 800;">${c.student_count} em</td>
          <td>${renderProgressBar(c.completed_lessons, row.totalLessons)}</td>
          <td style="text-align: center; font-weight: 700; color: var(--muted);">${c.total_attempts}</td>
          <td style="text-align: center;">
            <span class="score-cell" style="color: ${Number(c.avg_score) >= EXCELLENT_SCORE ? '#059669' : Number(c.avg_score) >= GOOD_SCORE ? '#b45309' : '#b91c1c'};">
              ${Number(c.avg_score).toFixed(1)}
            </span>
          </td>
          <td style="text-align: center; font-weight: 800; color: #047857;">⭐ ${formatScore(c.max_score)}</td>
          <td style="text-align: center; font-weight: 800; color: ${goodRatio >= 70 ? '#059669' : '#b45309'};">${goodRatio}%</td>
          <td style="text-align: center;">
            <button type="button" class="btn btn-secondary view-students-btn" style="padding: 6px 12px; font-size: 0.82rem;">
              👁️ Xem học sinh
            </button>
          </td>
        `;

        const viewBtn = tr.querySelector('.view-students-btn');
        viewBtn.onclick = () => {
          rankingClassSelect.value = encodeScopedClass(c.school_id, c.class_name);
          switchRankingMode('students');
        };

        classesRankingRows.append(tr);
      });
    }

    function getSortedStudentRows(sourceStudents = rawStudentRankings) {
      const showSchool = schoolManagement.isAll;
      const rows = sourceStudents.map((student, index) => {
        const total = getTotalLessons(student.class_name, student.school_id);
        return {
          student,
          position: index, // The API already orders equal averages by fastest time across pages.
          values: {
            student_name: student.student_name,
            class_name: student.class_name,
            school_name: showSchool ? schoolManagement.label(student.school_id) : '',
            progress: total > 0 ? Math.min(1, student.completed_lessons / total) : null,
            total_attempts: Number(student.total_attempts),
            avg_score: Number(student.avg_score),
            max_score: Number(student.max_score),
            avg_time_seconds: durationSortValue(student.avg_time_seconds),
            latest_submission: Date.parse(student.latest_submission)
          }
        };
      });
      return studentTableSort.order(rows, row => row);
    }

    function renderStudentScoreSummary() {
      const keys = ['good', 'fair', 'pass', 'low'];
      studentScoreLevels.forEach((entry, index) => {
        entry.countElement.textContent = studentRankingSummary?.[keys[index]] ?? 0;
      });
      studentScoreSummaryTotal.textContent = `Tổng cộng ${studentRankingTotal} học sinh theo bộ lọc hiện tại.`;
      studentScoreSummary.hidden = false;
    }

    function renderStudentsTable() {
      if (rankingMode !== 'students' || !studentRankingLoaded) return;
      const showSchool = schoolManagement.isAll;
      const studentSchoolHeading = document.getElementById('ranking-student-school-heading');
      if (studentSchoolHeading) studentSchoolHeading.hidden = !showSchool;
      const ordered = getSortedStudentRows();
      renderStudentScoreSummary();
      studentsRankingRows.replaceChildren();

      if (!ordered.length) {
        rankingStudentsMoreBtn.hidden = true;
        rankingStatus.textContent = (rankingClassSelect.value !== 'ALL' || rankingGradeFilter.value !== 'ALL' || rankingSearchInput.value.trim())
          ? 'Không tìm thấy học sinh nào phù hợp bộ lọc.'
          : 'Chưa có dữ liệu học sinh nộp bài.';
        return;
      }
      rankingStudentsMoreBtn.hidden = !studentRankingHasMore;
      rankingStatus.textContent = studentRankingHasMore
        ? `Hiển thị ${ordered.length} / ${studentRankingTotal} học sinh trong bảng vàng. Sắp xếp áp dụng cho danh sách đã tải.`
        : `Hiển thị bảng vàng ${ordered.length} học sinh.`;
      const studentsPerClass = new Map();
      for (const student of rawStudentRankings) {
        const key = `${student.school_id || ''}|${student.class_name}`;
        studentsPerClass.set(key, (studentsPerClass.get(key) || 0) + 1);
      }

      ordered.forEach((row, index) => {
        const s = row.student;
        const tr = document.createElement('tr');
        const totalLessons = getTotalLessons(s.class_name, s.school_id);
        const classGroupKey = `${s.school_id || ''}|${s.class_name}`;
        const schoolName = showSchool ? schoolManagement.label(s.school_id) : '';

        tr.innerHTML = `
          <td style="text-align: center;">${renderRankBadge(index)}</td>
          <td class="student-name-cell">
            <div class="student-name">${escapeHtml(s.student_name)}</div>
            ${canEditStudentInfo() ? `<div class="student-row-actions" data-edit-mode>
              <button type="button" class="student-row-action" data-edit-student aria-haspopup="dialog"
                aria-label="Sửa thông tin ${escapeHtml(s.student_name)}, lớp ${escapeHtml(s.class_name)}">Sửa</button>
              ${teacherIdentity.role === 'admin' ? `<button type="button" class="student-row-action" data-merge-student aria-haspopup="dialog"
                aria-label="Gộp tên ${escapeHtml(s.student_name)}, lớp ${escapeHtml(s.class_name)}"
                ${!studentRankingHasMore && studentsPerClass.get(classGroupKey) < 2 ? 'hidden' : ''}>Gộp tên</button>` : ''}
            </div>` : ''}
          </td>
          <td class="student-class-cell">
            <span style="font-weight: 800; color: var(--primary);">Lớp ${escapeHtml(s.class_name)}</span>
          </td>
          ${showSchool ? `<td style="font-weight: 700; color: var(--text);">${escapeHtml(schoolName)}</td>` : ''}
          <td>${renderProgressBar(s.completed_lessons, totalLessons)}</td>
          <td style="text-align: center;">
            <button type="button" class="btn btn-secondary" aria-haspopup="dialog"
              data-student-attempts aria-label="Xem ${s.total_attempts} lượt làm của ${escapeHtml(s.student_name)}, lớp ${escapeHtml(s.class_name)}">${s.total_attempts} lượt</button>
          </td>
          <td style="text-align: center;">
            <span class="score-cell" style="color: ${Number(s.avg_score) >= EXCELLENT_SCORE ? '#059669' : Number(s.avg_score) >= GOOD_SCORE ? '#b45309' : '#b91c1c'};">
              ${Number(s.avg_score).toFixed(1)}
            </span>
          </td>
          <td style="text-align: center; font-weight: 800; color: #047857;">⭐ ${formatScore(s.max_score)}</td>
          <td style="text-align: center; font-weight: 700; color: #047857;">${formatDuration(s.avg_time_seconds)}</td>
          <td style="color: var(--muted); font-size: 0.88rem;">${s.latest_submission ? new Date(s.latest_submission).toLocaleString('vi-VN') : '--'}</td>
        `;

        tr.querySelector('[data-student-attempts]').addEventListener('click', () => showStudentAttempts(s));
        tr.querySelector('[data-edit-student]')?.addEventListener('click', () => openStudentEdit(s));
        tr.querySelector('[data-merge-student]')?.addEventListener('click', () => openStudentMerge(s));
        studentsRankingRows.append(tr);
      });
    }

    function canEditStudentInfo() {
      return teacherIdentity?.role === 'admin' || teacherIdentity?.canEditStudents === true;
    }

    function editClassField() {
      return teacherIdentity?.role === 'admin' ? editClass : editClassChoice;
    }

    function openStudentEdit(student) {
      if (!editingMode || !canEditStudentInfo()) return;
      const targetSchoolId = student.school_id || schoolManagement.id;
      editSource = { ...student, schoolId: targetSchoolId };
      editName.value = student.student_name;
      const isAdmin = teacherIdentity.role === 'admin';
      editClass.hidden = editClass.disabled = !isAdmin;
      editClassChoice.hidden = editClassChoice.disabled = isAdmin;
      if (!isAdmin) {
        const currentClass = student.class_name.trim().toUpperCase();
        const values = [student.class_name, ...classesForSchool(targetSchoolId).filter(value => value !== currentClass)];
        editClassChoice.replaceChildren(...values.map(value => new Option(value, value)));
      }
      const field = editClassField();
      field.value = student.class_name;
      editClassLabel.htmlFor = field.id;
      const yearScope = academicYearLabel() ? ` (${academicYearLabel().toLowerCase()})` : '';
      const schoolLabel = schoolManagement.isAll && student.school_id ? ` · ${schoolManagement.label(student.school_id)}` : '';
      editSourceLabel.textContent = `Thay đổi áp dụng cho ${student.total_attempts} lượt làm${yearScope} của “${student.student_name}” (lớp ${student.class_name}${schoolLabel}).`;
      editStatus.textContent = '';
      editSubmit.disabled = true;
      mergeFeedback.hidden = true;
      editDialog.showModal();
    }

    function updateEditSubmit() {
      const targetName = editName.value.trim();
      const targetClass = editClassField().value.trim();
      editSubmit.disabled = !targetName || !targetClass ||
        (targetName === editSource.student_name && targetClass === editSource.class_name);
    }

    editForm.addEventListener('input', updateEditSubmit);
    editClassChoice.addEventListener('change', updateEditSubmit);
    editCancel.addEventListener('click', () => editDialog.close());
    editDialog.addEventListener('cancel', event => {
      if (editCancel.disabled) event.preventDefault();
    });

    editForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (editSubmit.disabled || (!schoolManagement.isAll && editSource?.schoolId !== schoolManagement.id)) return;
      const targetName = editName.value.trim();
      const classField = editClassField();
      const targetClass = classField.value.trim();
      editName.disabled = classField.disabled = editCancel.disabled = editSubmit.disabled = true;
      editStatus.textContent = 'Đang lưu thay đổi…';
      try {
        const data = await api('/api/teacher', {
          method: 'POST',
          body: JSON.stringify({
            action: 'edit-student',
            schoolId: editSource.schoolId,
            sourceName: editSource.student_name,
            className: editSource.class_name,
            targetName,
            targetClass
          })
        });
        const scopedTargetClass = encodeScopedClass(editSource.schoolId, targetClass);
        if (rankingClassSelect.value !== 'ALL' && rankingClassSelect.value !== targetClass && rankingClassSelect.value !== scopedTargetClass) {
          rankingClassSelect.value = 'ALL';
        }
        if (rankingGradeFilter.value !== 'ALL' && rankingGradeFilter.value !== getGrade(targetClass)) {
          rankingGradeFilter.value = 'ALL';
        }
        if (!targetName.toLowerCase().includes(rankingSearchInput.value.trim().toLowerCase())) {
          rankingSearchInput.value = '';
        }
        editDialog.close();
        mergeFeedback.hidden = false;
        mergeFeedback.textContent = `Đã cập nhật ${data.updatedCount} lượt làm của “${targetName}” (lớp ${targetClass}).`;
        await Promise.all([fetchRankingData(), fetchResults()]);
      } catch (error) {
        editStatus.textContent = error.message;
      } finally {
        editName.disabled = classField.disabled = editCancel.disabled = false;
        updateEditSubmit();
      }
    });

    async function openStudentMerge(student) {
      const targetSchoolId = student.school_id || schoolManagement.id;
      mergeSource = { ...student, schoolId: targetSchoolId };
      const yearScope = academicYearLabel() ? ` (${academicYearLabel().toLowerCase()})` : '';
      const schoolLabel = schoolManagement.isAll && student.school_id ? ` · ${schoolManagement.label(student.school_id)}` : '';
      mergeSourceLabel.textContent = `Chuyển ${student.total_attempts} lượt làm${yearScope} của “${student.student_name}” (lớp ${student.class_name}${schoolLabel}) sang tên thầy/cô chọn. Điểm và đáp án của từng lượt được giữ nguyên.`;
      mergeTarget.replaceChildren(new Option('Chọn tên đúng…', ''));
      mergeFeedback.hidden = true;
      mergeSubmit.disabled = true;

      let pool = rawStudentRankings;
      if (studentRankingHasMore) {
        mergeTarget.disabled = true;
        mergeStatus.textContent = 'Đang tải danh sách học sinh cùng lớp…';
        mergeDialog.showModal();
        try {
          const data = await api(`/api/teacher?schoolId=${encodeURIComponent(targetSchoolId)}&type=ranking&mode=student&className=${encodeURIComponent(student.class_name)}`);
          pool = data.students || [];
          mergeStatus.textContent = '';
        } catch (error) {
          mergeStatus.textContent = error.message;
          pool = rawStudentRankings;
        } finally {
          mergeTarget.disabled = false;
        }
      } else {
        mergeStatus.textContent = '';
        mergeDialog.showModal();
      }

      const classmates = pool
        .filter(item => (!item.school_id || !student.school_id || item.school_id === student.school_id) &&
          item.class_name === student.class_name && item.student_name !== student.student_name)
        .sort((a, b) => tableSortCollator.compare(a.student_name, b.student_name));
      for (const item of classmates) {
        mergeTarget.append(new Option(`${item.student_name} (${item.total_attempts} lượt)`, item.student_name));
      }
      if (!classmates.length && !mergeStatus.textContent) {
        mergeStatus.textContent = 'Không tìm thấy học sinh nào khác trong cùng lớp.';
      }
    }

    mergeTarget.addEventListener('change', () => {
      mergeSubmit.disabled = !mergeTarget.value;
    });

    mergeCancel.addEventListener('click', () => mergeDialog.close());
    mergeDialog.addEventListener('cancel', event => {
      if (mergeCancel.disabled) event.preventDefault();
    });

    mergeForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (mergeSubmit.disabled || (!schoolManagement.isAll && mergeSource?.schoolId !== schoolManagement.id)) return;
      const targetName = mergeTarget.value;
      const sourceName = mergeSource.student_name;
      const className = mergeSource.class_name;
      mergeTarget.disabled = true;
      mergeCancel.disabled = true;
      mergeSubmit.disabled = true;
      mergeStatus.textContent = 'Đang gộp lượt làm…';
      try {
        const data = await api('/api/teacher', {
          method: 'POST',
          body: JSON.stringify({ action: 'merge-students', schoolId: mergeSource.schoolId, sourceName, targetName, className })
        });
        if (!targetName.toLowerCase().includes(rankingSearchInput.value.trim().toLowerCase())) {
          rankingSearchInput.value = '';
        }
        mergeDialog.close();
        mergeFeedback.hidden = false;
        mergeFeedback.textContent = `Đã chuyển ${data.mergedCount} lượt làm từ “${sourceName}” sang “${targetName}” (lớp ${className}).`;
        await Promise.all([fetchRankingData(), fetchResults()]);
      } catch (error) {
        mergeStatus.textContent = error.message;
      } finally {
        mergeTarget.disabled = false;
        mergeCancel.disabled = false;
        mergeSubmit.disabled = !mergeTarget.value;
      }
    });

    function showStudentAttempts(student) {
      const targetSchoolId = student.school_id || schoolManagement.id;
      const schoolLabel = schoolManagement.isAll && student.school_id ? ` · ${schoolManagement.label(student.school_id)}` : '';
      attemptsTitle.textContent = `Lượt làm của ${student.student_name} · Lớp ${student.class_name}${schoolLabel}`;
      attemptsRows.replaceChildren();
      attemptsTable.hidden = true;
      attemptsMore.hidden = true;
      const controller = new AbortController();
      attemptsDialog.addEventListener('close', () => controller.abort(), { once: true });
      attemptsDialog.showModal();

      async function loadPage() {
        attemptsMore.disabled = true;
        attemptsStatus.textContent = 'Đang tải lượt làm…';
        const params = new URLSearchParams({
          schoolId: targetSchoolId,
          type: 'student-attempts',
          studentName: student.student_name,
          className: student.class_name,
          offset: String(attemptsRows.rows.length)
        });

        try {
          const data = await api(`/api/teacher?${params}`, { signal: controller.signal });
          if (controller.signal.aborted) return;
          for (const attempt of data.rows) {
            const title = lessonCatalog.find(lesson => lesson.id === attempt.lesson_id)?.title || attempt.lesson_id;
            const position = attemptsRows.rows.length;
            const row = attemptsRows.insertRow();
            row.insertCell().setAttribute('data-row-number', '');
            attemptTableSort.add(row, {
              lesson: title,
              score: Number(attempt.score),
              correct: Number(attempt.correct_count),
              duration: durationSortValue(attempt.time_taken_seconds),
              submitted: Date.parse(attempt.submitted_at)
            }, position);
            const values = [
              title,
              formatScore(attempt.score),
              `${attempt.correct_count}/${attempt.total_questions}`,
              formatDuration(attempt.time_taken_seconds),
              new Date(attempt.submitted_at).toLocaleString('vi-VN')
            ];
            for (const value of values) row.insertCell().textContent = value;
            const detailCell = row.insertCell();
            detailCell.style.textAlign = 'center';
            const detailBtn = document.createElement('button');
            detailBtn.type = 'button';
            detailBtn.className = 'btn btn-secondary btn-compact';
            detailBtn.textContent = 'Xem bài';
            detailBtn.setAttribute('aria-haspopup', 'dialog');
            detailBtn.disabled = !attempt.id;
            detailBtn.addEventListener('click', () => showAttemptDetail(attempt.id, attempt.school_id || targetSchoolId));
            detailCell.append(detailBtn);
          }
          attemptTableSort.apply();
          const loaded = attemptsRows.rows.length;
          attemptsTable.hidden = loaded === 0;
          attemptsStatus.textContent = loaded ? `Đã tải ${loaded} lượt làm.` : 'Chưa có lượt làm.';
          attemptsMore.textContent = 'Xem thêm';
          attemptsMore.hidden = !data.hasMore;
          if (data.hasMore) attemptsStatus.textContent += ' Sắp xếp áp dụng cho các lượt đã tải.';
        } catch (error) {
          if (controller.signal.aborted) return;
          attemptsStatus.textContent = `Không tải được lượt làm. ${error.message}`;
          attemptsMore.textContent = 'Thử lại';
          attemptsMore.hidden = false;
        } finally {
          if (!controller.signal.aborted) attemptsMore.disabled = false;
        }
      }

      attemptsMore.onclick = loadPage;
      loadPage();
    }

    function renderAttemptDetailList() {
      attemptDetailList.replaceChildren();
      if (!currentAttemptDetail) return;
      const items = currentAttemptDetail.items || [];
      const wrongCount = items.filter(item => !item.isCorrect).length;
      attemptDetailFilterAll.textContent = `Tất cả (${items.length})`;
      attemptDetailFilterWrong.textContent = `Câu sai / bỏ trống (${wrongCount})`;
      attemptDetailFilterAll.classList.toggle('active', attemptDetailFilter === 'all');
      attemptDetailFilterWrong.classList.toggle('active', attemptDetailFilter === 'wrong');
      attemptDetailFilterAll.setAttribute('aria-pressed', String(attemptDetailFilter === 'all'));
      attemptDetailFilterWrong.setAttribute('aria-pressed', String(attemptDetailFilter === 'wrong'));

      if (currentAttemptDetail.lessonMissing) {
        attemptDetailStatus.textContent = 'Không tìm thấy nội dung bài học gốc (có thể bài học đã bị xóa) nên chỉ xem được điểm tổng kết.';
        return;
      }

      const visible = attemptDetailFilter === 'wrong'
        ? items.filter(item => !item.isCorrect)
        : items;

      if (!visible.length) {
        attemptDetailStatus.textContent = 'Học sinh trả lời đúng toàn bộ câu hỏi trong lượt này!';
        return;
      }
      attemptDetailStatus.textContent = `Hiển thị ${visible.length} / ${items.length} câu hỏi.`;

      for (const item of visible) {
        const card = document.createElement('article');
        card.className = `attempt-detail-card${item.isCorrect ? '' : ' is-wrong'}`;

        const header = document.createElement('div');
        header.className = 'attempt-detail-header';
        const title = document.createElement('span');
        title.textContent = `Câu ${item.questionIndex + 1}. ${item.question}`;
        const badge = document.createElement('span');
        badge.className = `badge ${item.isCorrect ? 'badge-excellent' : item.selectedIndex === null ? 'badge-pass' : 'badge-low'}`;
        badge.textContent = item.isCorrect ? '✓ Đúng' : item.selectedIndex === null ? '○ Bỏ trống' : '✕ Sai';
        header.append(title, badge);
        card.append(header);

        if (item.imageUrl) {
          const img = document.createElement('img');
          img.className = 'question-stat-image';
          img.src = item.imageUrl;
          img.alt = `Hình minh họa câu ${item.questionIndex + 1}`;
          img.loading = 'lazy';
          card.append(img);
        }

        const options = document.createElement('div');
        options.className = 'attempt-detail-options';
        item.options.forEach((optText, idx) => {
          const line = document.createElement('div');
          line.className = 'attempt-detail-option';
          const isChosen = item.selectedIndex === idx;
          const isRight = item.correctIndex === idx;
          if (isRight) line.classList.add('is-correct');
          else if (isChosen) line.classList.add('is-selected-wrong');
          const tags = [];
          if (isChosen) tags.push('Em chọn');
          if (isRight) tags.push('Đáp án đúng');
          line.textContent = `${'ABCD'[idx]}. ${optText}${tags.length ? ` (${tags.join(' · ')})` : ''}`;
          options.append(line);
        });
        card.append(options);

        if (item.explanation) {
          const exp = document.createElement('p');
          exp.className = 'attempt-detail-explanation';
          exp.textContent = `💡 ${item.explanation}`;
          card.append(exp);
        }
        attemptDetailList.append(card);
      }
    }

    attemptDetailFilterAll.addEventListener('click', () => {
      attemptDetailFilter = 'all';
      renderAttemptDetailList();
    });
    attemptDetailFilterWrong.addEventListener('click', () => {
      attemptDetailFilter = 'wrong';
      renderAttemptDetailList();
    });

    async function showAttemptDetail(attemptId, attemptSchoolId = null) {
      if (!attemptId) return;
      currentAttemptDetail = null;
      attemptDetailFilter = 'all';
      attemptDetailTitle.textContent = 'Đang tải chi tiết bài làm…';
      attemptDetailMeta.textContent = '';
      attemptDetailStatus.textContent = 'Đang tải đáp án của học sinh…';
      attemptDetailList.replaceChildren();
      const controller = new AbortController();
      attemptDetailDialog.addEventListener('close', () => controller.abort(), { once: true });
      attemptDetailDialog.showModal();
      try {
        const params = new URLSearchParams({ type: 'attempt-detail', attemptId });
        if (attemptSchoolId) params.set('schoolId', attemptSchoolId);
        const data = await api(`/api/teacher?${params}`, {
          signal: controller.signal
        });
        if (controller.signal.aborted) return;
        currentAttemptDetail = data;
        const attempt = data.attempt;
        const catalogMatch = lessonCatalog.find(item => item.id === attempt.lessonId);
        const lessonLabel = catalogMatch ? catalogMatch.title : attempt.lessonTitle;
        const resolvedSchool = attempt.schoolId || attemptSchoolId;
        const schoolLabel = schoolManagement.isAll && resolvedSchool ? ` · ${schoolManagement.label(resolvedSchool)}` : '';
        attemptDetailTitle.textContent = `${attempt.studentName} · Lớp ${attempt.className}${schoolLabel}`;
        attemptDetailMeta.textContent = [
          lessonLabel,
          `Điểm: ${formatScore(attempt.score)} (${attempt.correctCount}/${attempt.totalQuestions} câu đúng)`,
          `Làm trong: ${formatDuration(attempt.timeTakenSeconds)}`,
          `Nộp lúc: ${new Date(attempt.submittedAt).toLocaleString('vi-VN')}`
        ].join('  •  ');
        renderAttemptDetailList();
      } catch (error) {
        if (!controller.signal.aborted) {
          attemptDetailStatus.textContent = error.message;
        }
      }
    }

    // Ranking Event Listeners
    rankingGradeFilter.addEventListener('change', () => {
      updateRankingSummaryCards(rankingGradeFilter.value);
      if (rankingMode === 'classes') renderClassesTable();
      else fetchStudentRankingData(true);
    });

    rankingStudentsMoreBtn.addEventListener('click', () => {
      fetchStudentRankingData(false);
    });

    rankingClassSelect.addEventListener('change', () => {
      if (rankingMode === 'students') fetchStudentRankingData(true);
    });

    rankingSearchInput.addEventListener('input', () => {
      clearTimeout(rankingSearchTimer);
      rankingSearchTimer = setTimeout(() => fetchStudentRankingData(true), 250);
    });

    rankingRefreshBtn.addEventListener('click', () => {
      fetchRankingData();
    });

    const scriptPromises = new Map();
    function loadGlobalScript(src, globalName) {
      if (!scriptPromises.has(src)) {
        scriptPromises.set(src, new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = src;
          script.onload = () => {
            if (window[globalName]) resolve(window[globalName]);
            else reject(new Error('Không thể khởi tạo công cụ xử lý tệp.'));
          };
          script.onerror = () => reject(new Error('Không thể tải công cụ xử lý tệp.'));
          document.head.append(script);
        }).catch(error => {
          scriptPromises.delete(src);
          throw error;
        }));
      }
      return scriptPromises.get(src);
    }

    function loadWorkbookTools() {
      return loadGlobalScript('/assets/lesson-workbook.js', 'QuizLessonWorkbook');
    }

    function academicYearLabel() {
      const value = academicYearSelect.value;
      if (!value) return '';
      return value === 'ALL' ? 'Tất cả năm học' : `Năm học ${value}`;
    }

    function academicYearSlug() {
      const value = academicYearSelect.value;
      return value && value !== 'ALL' ? `_Nam_${value}` : '';
    }

    async function downloadReport(format, filename, title, scope, rows, preserveSchoolColumn = false) {
      const schoolName = schoolManagement.name;
      scope = [schoolName, academicYearLabel(), scope].filter(Boolean).join(' · ');
      filename = schoolName + '-' + filename + academicYearSlug();
      let blob;
      if (format === 'csv') {
        if (!preserveSchoolColumn) {
          rows = [rows[0].concat('Trường học'), ...rows.slice(1).map(row => row.concat(schoolName))];
        }
        const csv = '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
        blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      } else {
        const exporter = await loadGlobalScript('/assets/report-export.js', 'QuizReportExport');
        blob = await exporter.createReportFile(format, { title, scope, rows });
      }
      downloadFile(blob, `${filename}.${format}`);
    }

    function downloadFile(blob, filename) {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }

    rankingExportBtn.addEventListener('click', async () => {
      try {
        const format = document.getElementById('ranking-export-format').value;
        rankingExportBtn.disabled = true;
        rankingExportBtn.textContent = 'Đang xuất…';
        const showSchool = schoolManagement.isAll;

        if (rankingMode === 'classes') {
          const selectedGrade = rankingGradeFilter.value;
          const ordered = getSortedClassRows(selectedGrade);

          const header = ['Hạng', 'Lớp', ...(showSchool ? ['Trường học'] : []), 'Khối', 'Sĩ số tham gia', 'Số bài hoàn thành', 'Tổng số bài khối', 'Tiến độ (%)', 'Tổng lượt làm', 'Điểm trung bình', 'Điểm cao nhất', 'Tỉ lệ Xuất sắc (>=9đ)', 'Lần nộp gần nhất'];
          const lines = [
            header,
            ...ordered.map((row, index) => {
              const c = row.entry;
              const percent = Math.round((row.values.progress ?? 0) * 100);
              const goodRatio = Math.round(row.values.good * 100);
              return [
                index + 1,
                c.class_name,
                ...(showSchool ? [row.schoolName] : []),
                row.grade ? `Khối ${row.grade}` : '',
                c.student_count,
                c.completed_lessons,
                row.totalLessons,
                `${percent}%`,
                c.total_attempts,
                exportScore(c.avg_score, format),
                exportScore(c.max_score, format),
                `${goodRatio}%`,
                c.latest_submission ? new Date(c.latest_submission).toLocaleString('vi-VN') : '--'
              ];
            })
          ];

          const allGrades = selectedGrade === 'ALL';
          const levelLabel = SCHOOL_LEVELS.find(level => level.id === resultLevel.value)?.label;
          await downloadReport(format, `Bang_Xep_Hang_Tien_Do_Cac_Lop_${allGrades ? (levelLabel || 'Toan_Truong') : 'Khoi_' + selectedGrade}`,
            'Bảng xếp hạng tiến độ các lớp', allGrades ? (levelLabel || 'Tất cả khối') : `Khối ${selectedGrade}`, lines, showSchool);
        } else {
          const parsedClass = parseScopedClass(rankingClassSelect.value || 'ALL');
          const selectedClass = parsedClass.className;
          let filtered;
          if (studentRankingHasMore) {
            const allStudents = [];
            for (let page = 0; ; page += STUDENT_PAGE_SIZE) {
              const params = new URLSearchParams({
                type: 'ranking',
                mode: 'student',
                offset: String(page),
                limit: String(STUDENT_PAGE_SIZE),
                grade: rankingGradeFilter.value,
                level: resultLevel.value,
                className: selectedClass || 'ALL',
                search: rankingSearchInput.value.trim()
              });
              if (parsedClass.classSchoolId) params.set('classSchoolId', parsedClass.classSchoolId);
              const pageData = await api(`/api/teacher?${params}`);
              const chunk = pageData.students || [];
              allStudents.push(...chunk);
              if (!pageData.hasMore || !chunk.length) break;
            }
            filtered = getSortedStudentRows(allStudents);
          } else {
            filtered = getSortedStudentRows();
          }

          const header = ['Hạng', 'Họ và tên', 'Lớp', ...(showSchool ? ['Trường học'] : []), 'Khối', 'Số bài hoàn thành', 'Tổng số bài khối', 'Tiến độ (%)', 'Tổng lượt làm', 'Điểm trung bình', 'Điểm cao nhất', 'Thời gian làm TB', 'Lần nộp gần nhất'];
          const lines = [
            header,
            ...filtered.map((row, index) => {
              const s = row.student;
              const g = getGrade(s.class_name);
              const totalLessons = getTotalLessons(s.class_name, s.school_id);
              const percent = totalLessons > 0 ? Math.round((s.completed_lessons / totalLessons) * 100) : 0;
              return [
                index + 1,
                s.student_name,
                s.class_name,
                ...(showSchool ? [schoolManagement.label(s.school_id)] : []),
                g ? `Khối ${g}` : '',
                s.completed_lessons,
                totalLessons,
                `${percent}%`,
                s.total_attempts,
                exportScore(s.avg_score, format),
                exportScore(s.max_score, format),
                formatDuration(s.avg_time_seconds),
                s.latest_submission ? new Date(s.latest_submission).toLocaleString('vi-VN') : '--'
              ];
            })
          ];

          const allClasses = selectedClass === 'ALL';
          const classScopeLabel = allClasses
            ? allClassesLabel()
            : `Lớp ${selectedClass}${parsedClass.classSchoolId ? ` (${schoolManagement.label(parsedClass.classSchoolId)})` : ''}`;
          const scope = [classScopeLabel];
          if (rankingGradeFilter.value !== 'ALL') scope.push(`Khối ${rankingGradeFilter.value}`);
          if (rankingSearchInput.value.trim()) scope.push(`Tìm kiếm “${rankingSearchInput.value.trim()}”`);
          await downloadReport(format, `Bang_Vang_Hoc_Sinh_${allClasses ? 'Toan_Bo' : 'Lop_' + selectedClass}`,
            'Bảng xếp hạng học sinh', scope.join(' · '), lines, showSchool);
        }
      } catch (err) {
        alert('Lỗi xuất file: ' + err.message);
      } finally {
        rankingExportBtn.disabled = false;
        rankingExportBtn.textContent = '📥 Xuất file';
      }
    });

    function renderLessonOptions() {
      const selectedId = lessonSelect.value;
      const keyword = normalizeSearch(lessonSearch.value.trim());
      const matches = lessonCatalog.filter(lesson =>
        lesson.grade === lessonGrade.value &&
        (!keyword || normalizeSearch(lesson.title).includes(keyword))
      );
      lessonSelect.replaceChildren();
      lessonSelect.disabled = matches.length === 0;
      if (!matches.length) {
        const empty = document.createElement('option');
        empty.value = '';
        empty.textContent = 'Không tìm thấy bài';
        lessonSelect.append(empty);
        selectedLessonName.textContent = '';
        return;
      }
      for (const lesson of matches) {
        const option = document.createElement('option');
        option.value = lesson.id;
        option.textContent = lesson.title;
        lessonSelect.append(option);
      }
      if (matches.some(lesson => lesson.id === selectedId)) lessonSelect.value = selectedId;
      updateSelectedLessonName();
    }

    function updateSelectedLessonName() {
      selectedLessonName.textContent = lessonSelect.value
        ? `Bài đang xem: ${lessonSelect.selectedOptions[0].textContent}`
        : '';
    }

    async function loadLessonList() {
      const schoolId = schoolManagement.id;
      const schoolParam = schoolId ? `&schoolId=${encodeURIComponent(schoolId)}` : '';
      const data = await api(`/api/lessons?manage=1${schoolParam}`);
      if (schoolId !== schoolManagement.id) return;
      const active = data.lessons.filter(lesson => !lesson.hidden && !lesson.replacedByLessonId);
      const previous = data.lessons.filter(lesson => lesson.replacedByLessonId);
      lessonCatalog = [...active, ...previous].map(lesson => {
        const lessonSchools = Array.isArray(lesson.schoolIds) && lesson.schoolIds.length
          ? lesson.schoolIds
          : (lesson.schoolId ? [lesson.schoolId] : []);
        const schoolSuffix = schoolManagement.isAll && lessonSchools.length
          ? ` [${lessonSchools.length <= 2 ? lessonSchools.map(id => schoolManagement.label(id)).join(', ') : `${lessonSchools.length} trường`}]`
          : '';
        return {
          id: lesson.id, grade: String(lesson.grade),
          previous: Boolean(lesson.replacedByLessonId),
          schoolId: lesson.schoolId ?? null,
          schoolIds: lessonSchools,
          title: lessonDisplayTitle(lesson) + schoolSuffix + (lesson.replacedByLessonId
            ? ` (Bộ cũ${lesson.createdAt ? ' · ' + new Date(lesson.createdAt).toLocaleString('vi-VN') : ''})`
            : '')
        };
      });
      renderLessonOptions();
    }

    const loadManagedLessons = initializeLessonEditor({
      save: body => api('/api/lessons', { method: 'POST', body }),
      copy: payload => api('/api/lessons', { method: 'POST', body: JSON.stringify({ action: 'copy', ...payload }) }),
      update: body => api('/api/lessons', { method: 'PUT', body }),
      remove: id => api(`/api/lessons?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
      listManaged: () => api('/api/lessons?manage=1'),
      loadOne: id => api(`/api/lessons?id=${encodeURIComponent(id)}&edit=1`),
      getScope: () => ({
        role: teacherIdentity?.role,
        schoolId: teacherIdentity?.schoolId || schoolManagement.id,
        activeSchoolId: schoolManagement.isAll ? null : schoolManagement.id,
        publicationSchoolIds: teacherIdentity?.publicationSchoolIds,
        schools: schoolManagement.list
      }),
      refresh: async () => {
        isRankingLoaded = false;
        studentRankingLoaded = false;
        if (currentTab === 'ranking') fetchRankingData();
        await loadLessonList();
      },
      loadWorkbookTools,
      download: downloadFile
    });

    async function fetchStats(background = false) {
      const requestId = ++statsRequestId;
      const lessonId = lessonSelect.value;
      if (!lessonId) return;
      const params = resultFilters(lessonId);
      params.set('stats', '1');
      if (!background) {
        questionStatsStatus.textContent = 'Đang tải thống kê từng câu...';
        questionStatsList.replaceChildren();
      }
      try {
        const stats = (await api(`/api/teacher?${params}`)).stats;
        if (requestId !== statsRequestId) return;
        document.getElementById('stat-total').textContent = stats.total;
        document.getElementById('stat-avg').textContent = Number(stats.avg).toFixed(1);
        document.getElementById('stat-max').textContent = formatScore(stats.max);
        document.getElementById('stat-good-ratio').textContent = `${stats.goodRatio}%`;
        params.delete('stats');
        params.set('questionStats', '1');
        const questions = (await api(`/api/teacher?${params}`)).questions;
        if (requestId !== statsRequestId) return;
        renderQuestionStats(questions);
      } catch (error) {
        if (requestId === statsRequestId) {
          questionStatsStatus.textContent = 'Không tải được thống kê từng câu.';
          console.error('Không tải được thống kê:', error);
        }
      }
    }

    function renderQuestionStats(questions) {
      questionStatsList.replaceChildren();
      const attempted = questions.filter(q => q.total > 0);
      if (!attempted.length) {
        questionStatsStatus.textContent = 'Chưa có lượt làm phù hợp bộ lọc.';
        return;
      }
      questionStatsStatus.textContent = `Đã thống kê ${attempted.length} câu; xếp theo số lượt trả lời sai.`;
      attempted.sort((a, b) => b.wrongCount - a.wrongCount || a.questionIndex - b.questionIndex);
      for (const q of attempted) {
        const card = document.createElement('article');
        card.style.cssText = 'background:#f8fffb;border:1px solid #cdebdc;border-radius:14px;padding:14px;';
        const title = document.createElement('h4');
        title.style.cssText = 'margin:0 0 8px;color:#064e3b;font-size:.96rem;';
        title.textContent = `Câu ${q.questionIndex + 1}. ${q.question}`;
        const summary = document.createElement('p');
        summary.style.cssText = 'margin:0 0 9px;color:#334155;font-size:.86rem;font-weight:700;';
        summary.textContent = `${q.wrongCount}/${q.total} lượt sai • ${q.correctCount} đúng • ${q.unansweredCount} bỏ trống`;
        const bar = document.createElement('div');
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', `Tỉ lệ trả lời sai: ${Math.round(q.wrongCount * 100 / q.total)} phần trăm`);
        bar.style.cssText = 'height:8px;background:#dceee5;border-radius:999px;overflow:hidden;margin-bottom:9px;';
        const fill = document.createElement('div');
        fill.style.cssText = `height:100%;width:${q.wrongCount * 100 / q.total}%;background:#e05a47;`;
        bar.append(fill);
        const options = document.createElement('div');
        options.style.cssText = 'display:grid;gap:4px;font-size:.84rem;color:#334155;';
        q.options.forEach((option, index) => {
          const line = document.createElement('div');
          line.textContent = `${'ABCD'[index]}. ${option} — ${q.optionCounts[index]} lượt chọn${index === q.correctIndex ? ' (đáp án đúng)' : ''}`;
          if (index === q.correctIndex) line.style.color = '#047857';
          options.append(line);
        });
        card.append(title);
        if (q.imageUrl) {
          const img = document.createElement('img');
          img.className = 'question-stat-image';
          img.src = q.imageUrl;
          img.alt = `Ảnh minh họa câu ${q.questionIndex + 1}`;
          img.loading = 'lazy';
          card.append(img);
        }
        card.append(summary, bar, options);
        questionStatsList.append(card);
      }
    }

    function updateClassFilterOptions(items, scopedItems = null) {
      const currentSelected = classFilter.value;
      classFilter.replaceChildren();
      const allOpt = document.createElement('option');
      allOpt.value = 'ALL';
      allOpt.textContent = allClassesLabel();
      classFilter.append(allOpt);

      if (schoolManagement.isAll && Array.isArray(scopedItems)) {
        const seen = new Set();
        const entries = [];
        for (const item of scopedItems) {
          if (!item?.className) continue;
          const value = encodeScopedClass(item.schoolId, item.className);
          if (seen.has(value)) continue;
          seen.add(value);
          entries.push({ value, label: `Lớp ${item.className} · ${schoolManagement.label(item.schoolId)}`, item });
        }
        entries.sort((a, b) => (
          tableSortCollator.compare(a.item.className, b.item.className) ||
          tableSortCollator.compare(a.label, b.label)
        ));
        for (const entry of entries) classFilter.add(new Option(entry.label, entry.value));
        if (entries.some(entry => entry.value === currentSelected)) classFilter.value = currentSelected;
        return;
      }

      const classes = Array.from(new Set(items.filter(Boolean))).sort();
      for (const cls of classes) {
        const opt = document.createElement('option');
        opt.value = cls;
        opt.textContent = `Lớp ${cls}`;
        classFilter.append(opt);
      }
      if (classes.includes(currentSelected)) {
        classFilter.value = currentSelected;
      }
    }

    async function fetchClassOptions(lessonId, requestId) {
      const data = await api(`/api/teacher?type=classes&lessonId=${encodeURIComponent(lessonId)}`);
      if (requestId === resultsRequestId && lessonSelect.value === lessonId) {
        updateClassFilterOptions(data.classes || [], data.scopedClasses || null);
      }
    }

    function resultSortValues(row, schoolName) {
      return {
        name: row.student_name,
        class: row.class_name,
        school: schoolName,
        correct: Number(row.correct_count),
        score: Number(row.score),
        level: getScoreLevel(Number(row.score)),
        duration: durationSortValue(row.time_taken_seconds),
        submitted: Date.parse(row.submitted_at)
      };
    }

    function renderTable() {
      const showSchool = schoolManagement.isAll;
      const resultSchoolHeading = document.getElementById('result-school-heading');
      if (resultSchoolHeading) resultSchoolHeading.hidden = !showSchool;
      rowsEl.replaceChildren();

      if (!allRows.length) {
        tableStatus.textContent = (classFilter.value !== 'ALL' || searchInput.value.trim()) ? 'Không có học sinh nào phù hợp với bộ lọc.' : 'Chưa có kết quả nộp bài cho bài học này.';
        return;
      }
      tableStatus.textContent = `Hiển thị ${allRows.length} lượt nộp bài.`;
      if (!loadMoreBtn.hidden) tableStatus.textContent += ' Sắp xếp áp dụng cho các lượt đã tải.';

      allRows.forEach((r, idx) => {
        const tr = document.createElement('tr');
        const schoolName = showSchool ? schoolManagement.label(r.school_id) : '';
        const sortValues = resultSortValues(r, schoolName);

        // STT
        const tdIdx = document.createElement('td');
        tdIdx.setAttribute('data-row-number', '');

        // Tên
        const tdName = document.createElement('td');
        tdName.innerHTML = `<strong>${escapeHtml(r.student_name)}</strong>`;

        // Lớp
        const tdClass = document.createElement('td');
        tdClass.textContent = r.class_name;

        // Trường
        const tdSchool = showSchool ? document.createElement('td') : null;
        if (tdSchool) tdSchool.textContent = schoolName;

        // Câu đúng
        const tdCorrect = document.createElement('td');
        tdCorrect.textContent = `${r.correct_count} / ${r.total_questions}`;

        // Điểm
        const tdScore = document.createElement('td');
        tdScore.className = 'score-cell';
        tdScore.textContent = formatScore(r.score);

        // Xếp loại badge
        const tdBadge = document.createElement('td');
        const badge = document.createElement('span');
        badge.className = 'badge';
        const scoreLevel = sortValues.level;
        if (scoreLevel === 3) {
          badge.className += ' badge-excellent';
          badge.textContent = 'Xuất sắc';
        } else if (scoreLevel === 2) {
          badge.className += ' badge-good';
          badge.textContent = 'Khá';
        } else if (scoreLevel === 1) {
          badge.className += ' badge-pass';
          badge.textContent = 'Đạt';
        } else {
          badge.className += ' badge-low';
          badge.textContent = 'Cần cố gắng';
        }
        tdBadge.append(badge);

        // Thời gian làm bài
        const tdDuration = document.createElement('td');
        tdDuration.style.color = '#047857';
        tdDuration.style.fontWeight = '700';
        tdDuration.textContent = formatDuration(r.time_taken_seconds);

        // Thời gian nộp
        const tdTime = document.createElement('td');
        tdTime.style.color = 'var(--muted)';
        tdTime.textContent = new Date(r.submitted_at).toLocaleString('vi-VN');

        tr.append(tdIdx, tdName, tdClass);
        if (tdSchool) tr.append(tdSchool);
        tr.append(tdCorrect, tdScore, tdBadge, tdDuration, tdTime);
        const tdDetail = document.createElement('td');
        tdDetail.style.textAlign = 'center';
        const detailBtn = document.createElement('button');
        detailBtn.type = 'button';
        detailBtn.className = 'btn btn-secondary btn-compact';
        detailBtn.textContent = 'Xem bài';
        detailBtn.setAttribute('aria-haspopup', 'dialog');
        detailBtn.disabled = !r.id;
        detailBtn.addEventListener('click', () => showAttemptDetail(r.id, r.school_id || schoolManagement.id));
        tdDetail.append(detailBtn);
        tr.append(tdDetail);
        if (teacherIdentity?.role === 'admin') {
          const tdAction = document.createElement('td');
          tdAction.setAttribute('data-edit-mode', '');
          tdAction.style.textAlign = 'center';
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn-danger';
          delBtn.textContent = '🗑️ Xóa';
          delBtn.title = 'Xóa lượt nộp này';
          delBtn.onclick = async () => {
            if (!confirm(`Thầy/cô có chắc muốn xóa lượt làm bài của em "${r.student_name}" (Lớp ${r.class_name})?`)) return;
            try {
              await api('/api/teacher', {
                method: 'DELETE',
                body: JSON.stringify({ id: r.id, schoolId: r.school_id || schoolManagement.id })
              });
              await fetchResults();
              if (isRankingLoaded) await fetchRankingData();
            } catch (err) {
              alert('Không thể xóa: ' + err.message);
            }
          };
          tdAction.append(delBtn);
          tr.append(tdAction);
        }

        resultTableSort.add(tr, sortValues, idx);
        rowsEl.append(tr);
      });
      resultTableSort.apply();
    }

    function resultFilters(lessonId = lessonSelect.value) {
      const parsedClass = parseScopedClass(classFilter.value);
      const params = new URLSearchParams({ lessonId, search: searchInput.value.trim() });
      if (parsedClass.className !== 'ALL') params.set('className', parsedClass.className);
      if (parsedClass.classSchoolId) params.set('classSchoolId', parsedClass.classSchoolId);
      return params;
    }

    function canCheckResults() {
      return teacherIdentity && !dashboardSection.hidden && currentTab === 'lessons'
        && !document.hidden && lessonSelect.value;
    }

    function scheduleResultsCheck(delay = RESULTS_CHECK_INTERVAL_MS) {
      clearTimeout(resultsCheckTimer);
      if (canCheckResults() && !checkingResults) {
        resultsCheckTimer = setTimeout(checkForNewResults, delay);
      }
    }

    async function checkForNewResults() {
      if (!canCheckResults() || checkingResults) return;
      const params = resultFilters();
      if (loadMoreBtn.disabled || loadedResultFilters !== params.toString()) {
        scheduleResultsCheck();
        return;
      }
      const requestId = resultsRequestId;
      params.set('type', 'results-check');
      checkingResults = true;
      try {
        const data = await api('/api/teacher?' + params);
        if (!canCheckResults() || requestId !== resultsRequestId || loadMoreBtn.disabled) return;
        if (data.latestId && data.latestId !== allRows[0]?.id) {
          await fetchResults(true, classFilter.value === 'ALL', true);
        }
      } catch {
        // Keep the displayed results if a background request fails.
      } finally {
        checkingResults = false;
        scheduleResultsCheck();
      }
    }

    document.addEventListener('visibilitychange', () => scheduleResultsCheck(0));

    async function fetchResults(reset = true, refreshClassOptions = reset, background = false) {
      const requestId = ++resultsRequestId;
      try {
        clearTimeout(resultsCheckTimer);
        loadMoreBtn.disabled = true;
        if (reset && !background) {
          clearTimeout(searchTimer);
          ++statsRequestId;
          loadedResultFilters = null;
          offset = 0;
          allRows = [];
          rowsEl.replaceChildren();
          loadMoreBtn.hidden = true;
        }
        const lessonId = lessonSelect.value;
        if (!lessonId) {
          ++statsRequestId;
          rowsEl.replaceChildren();
          loadMoreBtn.hidden = true;
          tableStatus.textContent = 'Không tìm thấy bài học phù hợp.';
          for (const id of ['stat-total', 'stat-avg', 'stat-max']) document.getElementById(id).textContent = '0';
          document.getElementById('stat-good-ratio').textContent = '0%';
          questionStatsList.replaceChildren();
          questionStatsStatus.textContent = '';
          return;
        }

        if (!background) tableStatus.textContent = 'Đang tải danh sách kết quả...';
        if (refreshClassOptions && !background) await fetchClassOptions(lessonId, requestId);
        if (requestId !== resultsRequestId) return;
        const params = resultFilters(lessonId);
        const filters = params.toString();
        if (reset && !background) fetchStats();
        // Rebuild any previously loaded pages before replacing the displayed table.
        const nextRows = new Map((reset ? [] : allRows).map(row => [row.id, row]));
        let nextOffset = reset ? 0 : offset;
        let hasMore;
        do {
          params.set('offset', String(nextOffset));
          const data = await api('/api/teacher?' + params);
          if (requestId !== resultsRequestId || (background && !canCheckResults())) return;
          for (const row of data.rows) nextRows.set(row.id, row);
          nextOffset += data.rows.length;
          hasMore = data.rows.length === RESULTS_PAGE_SIZE;
        } while (background && hasMore && nextRows.size < allRows.length);

        allRows = [...nextRows.values()];
        loadedResultFilters = filters;
        offset = allRows.length;
        loadMoreBtn.hidden = !hasMore;

        renderTable();
        if (background) {
          const updates = [fetchStats(true)];
          if (refreshClassOptions) updates.push(fetchClassOptions(lessonId, requestId).catch(() => {}));
          await Promise.all(updates);
        }
      } catch (e) {
        if (requestId !== resultsRequestId || background) return;
        tableStatus.textContent = e.message;
        if (e.message.includes('đăng nhập lại') || e.message.includes('hết hạn')) {
          showLogin();
        }
      } finally {
        if (requestId === resultsRequestId) {
          loadMoreBtn.disabled = false;
          scheduleResultsCheck();
        }
      }
    }

    async function showDashboard(identity) {
      teacherIdentity = identity;
      await schoolManagement.load(identity);
      updateResultGradeOptions();
      loadManagedLessons.syncScopeOptions?.('');
      await loadAcademicYears(false);
      tabAccountsBtn.hidden = identity.role !== 'admin';
      tabHistoryBtn.hidden = identity.role !== 'admin';
      document.getElementById('result-actions-heading').hidden = identity.role !== 'admin';
      setEditingMode(false);
      switchTab('lessons');
      updateClassFilterOptions([]);
      loginSection.hidden = true;
      dashboardSection.hidden = false;
      renderAccount(identity);
      personalForm.hidden = true;
      personalEdit.hidden = identity.role !== 'teacher';
      personalStatus.textContent = '';
      classesEdit.hidden = classesAccountEdit.hidden = identity.role !== 'teacher';
      classesStatus.textContent = '';
      accountMenu.open = false;
      accountMenu.hidden = false;
    }

    function renderAccount(identity) {
      const name = identity.displayName || identity.username;
      const words = name.trim().split(/\s+/);
      const first = Array.from(words[0]);
      const initials = words.length > 1 ? first[0] + Array.from(words[words.length - 1])[0] : first.slice(0, 2).join('');
      accountName.textContent = name;
      const details = name === identity.username ? [] : [['Tên đăng nhập', identity.username]];
      if (identity.role === 'admin') {
        details.push(['Vai trò', 'Quản trị viên'], ['Phạm vi', 'Tất cả các trường và lớp']);
      } else {
        if (schoolManagement.name) details.push(['Đang xem', schoolManagement.name]);
        const pubIds = Array.isArray(identity.publicationSchoolIds) && identity.publicationSchoolIds.length
          ? identity.publicationSchoolIds
          : [identity.schoolId];
        if (pubIds.length > 1) {
          const schoolSummary = pubIds.map(id => {
            const cls = identity.classesBySchool?.[id];
            return `${schoolManagement.label(id)} (${cls?.length ? cls.join(', ') : 'chưa có lớp'})`;
          }).join(' • ');
          details.push([`Quản lý (${pubIds.length} trường)`, schoolSummary]);
        }
        details.push(['Môn dạy', identity.subject]);
        if (!schoolManagement.isAll) {
          details.push(['Lớp phụ trách', classesForSchool(schoolManagement.id, identity).join(', ') || 'Chưa được giao lớp']);
        }
        details.push(['Quyền học sinh', identity.canEditStudents ? 'Chỉnh sửa' : 'Chỉ xem']);
      }
      accountDetails.replaceChildren();
      for (const detail of details) {
        const label = document.createElement('dt');
        const value = document.createElement('dd');
        label.textContent = detail[0];
        value.textContent = detail[1];
        accountDetails.append(label, value);
      }
      avatarInitials.textContent = initials.toLocaleUpperCase('vi');
      avatar.setAttribute('aria-label', `Tài khoản ${name}`);
    }

    personalEdit.addEventListener('click', () => {
      personalForm.reset();
      passwordFields.open = false;
      personalName.value = teacherIdentity.displayName === teacherIdentity.username ? '' : teacherIdentity.displayName;
      personalSubject.value = teacherIdentity.subject;
      personalStatus.textContent = '';
      personalEdit.hidden = true;
      personalForm.hidden = false;
      personalName.focus();
    });

    function closePersonalForm() {
      personalForm.reset();
      personalForm.hidden = true;
      personalEdit.hidden = false;
      personalEdit.focus();
    }
    personalCancel.addEventListener('click', closePersonalForm);

    personalForm.addEventListener('submit', async event => {
      event.preventDefault();
      const controls = Array.from(personalForm.elements);
      if (personalName.disabled) return;
      const data = {
        action: 'update-profile', displayName: personalName.value, subject: personalSubject.value
      };
      const currentPassword = personalForm.elements.namedItem('currentPassword').value;
      const newPassword = personalForm.elements.namedItem('newPassword').value;
      const confirmPassword = personalForm.elements.namedItem('confirmPassword').value;
      if (passwordFields.open && (currentPassword || newPassword || confirmPassword)) {
        if (!currentPassword || newPassword.length < 12 || newPassword !== confirmPassword) {
          personalStatus.textContent = 'Nhập mật khẩu hiện tại và xác nhận mật khẩu mới có ít nhất 12 ký tự.';
          return;
        }
        data.currentPassword = currentPassword;
        data.newPassword = newPassword;
      }
      controls.forEach(control => { control.disabled = true; });
      personalStatus.textContent = 'Đang lưu…';
      try {
        const updated = await api('/api/teacher', { method: 'POST', body: JSON.stringify(data) });
        if (updated.passwordChanged) {
          loadManagedLessons.prepareReload?.();
          personalForm.reset();
          location.reload();
          return;
        }
        teacherIdentity.displayName = updated.displayName;
        teacherIdentity.subject = updated.subject;
        renderAccount(teacherIdentity);
        closePersonalForm();
        personalStatus.textContent = 'Đã lưu thông tin.';
      } catch (error) {
        personalStatus.textContent = error.message;
      } finally {
        controls.forEach(control => { control.disabled = false; });
      }
    });

    function showTeachingClasses() {
      classesInput.value = classesForSchool(classesSchool.value).join(', ');
      const school = schoolManagement.list.find(item => item.id === classesSchool.value);
      const grades = GRADES.filter(grade => schoolSupportsGrade(school, grade));
      classesInput.placeholder = `Ví dụ ${grades[0]}A1, ${grades[0]}A2`;
      classesStatus.textContent = '';
    }

    function openTeachingClasses() {
      if (classesDialog.hidden) {
        const schools = schoolManagement.list.filter(school => teacherIdentity.publicationSchoolIds.includes(school.id));
        classesSchool.replaceChildren(...schools.map(school => new Option(schoolManagement.label(school.id), school.id)));
        const preferredSchool = schoolManagement.isAll ? teacherIdentity.schoolId : schoolManagement.id;
        if (schools.some(school => school.id === preferredSchool)) classesSchool.value = preferredSchool;
        showTeachingClasses();
        classesDialog.hidden = false;
        if (supportsClassesModal) classesDialog.showModal();
        else classesDialog.classList.add('is-inline');
      }
      classesSchool.focus();
    }

    classesEdit.addEventListener('click', openTeachingClasses);
    classesAccountEdit.addEventListener('click', () => {
      accountMenu.open = false;
      openTeachingClasses();
    });
    classesSchool.addEventListener('change', showTeachingClasses);
    function resetTeachingClassesDialog() {
      classesDialog.hidden = true;
      classesStatus.textContent = '';
      classesEdit.focus();
    }
    classesDialog.addEventListener('close', resetTeachingClassesDialog);
    classesDialog.addEventListener('cancel', event => {
      if (classesSchool.disabled) event.preventDefault();
    });
    classesCancel.addEventListener('click', () => {
      if (supportsClassesModal) classesDialog.close();
      else resetTeachingClassesDialog();
    });

    classesForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (classesSchool.disabled) return;
      const schoolId = classesSchool.value;
      const classes = classesInput.value.split(',').map(value => value.trim()).filter(Boolean);
      const controls = Array.from(classesForm.elements);
      controls.forEach(control => { control.disabled = true; });
      classesStatus.textContent = 'Đang lưu…';
      try {
        const updated = await api('/api/teacher', {
          method: 'POST', body: JSON.stringify({ action: 'update-teaching-classes', schoolId, classes })
        });
        if (schoolId === teacherIdentity.schoolId) teacherIdentity.classes = updated.classes;
        if (schoolId === teacherIdentity.schoolId || updated.classes.length) {
          teacherIdentity.classesBySchool[schoolId] = updated.classes;
        } else {
          delete teacherIdentity.classesBySchool[schoolId];
        }
        showTeachingClasses();
        classesStatus.textContent = 'Đã lưu lớp tại ' + schoolManagement.label(schoolId) + '.';
        schoolManagement.refreshResultSchools(teacherIdentity);
        await refreshSchoolResults();
      } catch (error) {
        classesStatus.textContent = error.message;
      } finally {
        controls.forEach(control => { control.disabled = false; });
        if (!classesDialog.hidden && !classesDialog.contains(document.activeElement)) classesSave.focus();
      }
    });

    logoutBtn.addEventListener('click', async () => {
      logoutBtn.disabled = true;
      try {
        await api('/api/teacher', { method: 'POST', body: JSON.stringify({ action: 'logout' }) });
      } catch (error) {
        console.error('Logout error:', error);
      }
      location.reload();
    });

    document.addEventListener('click', event => {
      if (accountMenu.open && !accountMenu.contains(event.target)) accountMenu.open = false;
    });

    accountMenu.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !accountMenu.open) return;
      event.preventDefault();
      accountMenu.open = false;
      avatar.focus();
    });

    function showLogin() {
      loginSection.hidden = false;
      dashboardSection.hidden = true;
      loadedResultFilters = null;
      scheduleResultsCheck();
      accountMenu.open = false;
      accountMenu.hidden = true;
    }

    let loginReady = false;
    const loginBtn = document.getElementById('login-btn');
    loginBtn.disabled = true;
    loginBtn.textContent = 'Đang chuẩn bị...';

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!loginReady) return;
      loginReady = false;
      loginError.textContent = '';
      const password = document.getElementById('password').value;
      const username = document.getElementById('teacher-username').value;
      loginBtn.disabled = true;
      loginBtn.textContent = 'Đang kiểm tra...';
      try {
        const result = await api('/api/teacher', {
          method: 'POST',
          body: JSON.stringify({ action: 'login', username, password })
        });
        document.getElementById('password').value = '';
        await showDashboard(result.teacher);
        await loadLessonList();
        await fetchResults(true);
      } catch (err) {
        loginError.textContent = err.message;
      } finally {
        loginReady = true;
        loginBtn.disabled = false;
        loginBtn.textContent = 'Đăng nhập';
      }
    });

    lessonGrade.addEventListener('change', () => {
      lessonSearch.value = '';
      renderLessonOptions();
      fetchResults(true);
    });
    lessonSearch.addEventListener('input', () => {
      clearTimeout(lessonSearchTimer);
      lessonSearchTimer = setTimeout(() => {
        renderLessonOptions();
        fetchResults(true);
      }, 250);
    });
    lessonSelect.addEventListener('change', () => {
      updateSelectedLessonName();
      fetchResults(true);
    });
    refreshBtn.addEventListener('click', () => fetchResults(true));
    classFilter.addEventListener('change', () => fetchResults(true, false));
    searchInput.addEventListener('input', () => {
      ++resultsRequestId;
      ++statsRequestId;
      loadMoreBtn.disabled = true;
      rowsEl.replaceChildren();
      tableStatus.textContent = 'Đang lọc kết quả…';
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => fetchResults(true, false), 250);
    });
    loadMoreBtn.addEventListener('click', () => fetchResults(false));

    function allClassesLabel() {
      return teacherIdentity?.role === 'admin' ? 'Tất cả các lớp' : 'Tất cả lớp được giao';
    }

    function formatScore(value) {
      return Number(value).toFixed(2).replace(/0$/, '');
    }

    function exportScore(value, format) {
      return format === 'xlsx' ? Number(value) : formatScore(value);
    }

    exportBtn.addEventListener('click', async () => {
      try {
        const id = lessonSelect.value;
        if (!id) return;
        const format = document.getElementById('export-format').value;
        const lesson = lessonCatalog.find(item => item.id === id);
        const parsedClass = parseScopedClass(classFilter.value);
        const selectedClass = parsedClass.className;
        const keyword = searchInput.value.trim();
        const showSchool = schoolManagement.isAll;
        exportBtn.disabled = true;
        exportBtn.textContent = 'Đang xuất…';

        const all = [];
        for (let page = 0; ; page += 100) {
          const params = new URLSearchParams({ lessonId: id, offset: String(page) });
          if (selectedClass !== 'ALL') params.set('className', selectedClass);
          if (parsedClass.classSchoolId) params.set('classSchoolId', parsedClass.classSchoolId);
          if (keyword) params.set('search', keyword);
          const rows = (await api(`/api/teacher?${params}`)).rows;
          all.push(...rows);
          if (rows.length < 100) break;
        }

        const ordered = resultTableSort.order(all.map((row, position) => {
          const schoolName = showSchool ? schoolManagement.label(row.school_id) : '';
          return { row, position, schoolName, values: resultSortValues(row, schoolName) };
        }), entry => entry);
        const header = ['STT', 'Họ và tên', 'Lớp', ...(showSchool ? ['Trường học'] : []), 'Số câu đúng', 'Tổng câu hỏi', 'Điểm', 'Thời gian làm bài', 'Thời điểm nộp'];
        const lines = [
          header,
          ...ordered.map((entry, index) => {
            const r = entry.row;
            return [
              index + 1,
              r.student_name,
              r.class_name,
              ...(showSchool ? [entry.schoolName] : []),
              r.correct_count,
              r.total_questions,
              exportScore(r.score, format),
              formatDuration(r.time_taken_seconds),
              new Date(r.submitted_at).toLocaleString('vi-VN')
            ];
          })
        ];

        const classScopeLabel = selectedClass !== 'ALL'
          ? `Lớp ${selectedClass}${parsedClass.classSchoolId ? ` (${schoolManagement.label(parsedClass.classSchoolId)})` : ''}`
          : allClassesLabel();
        const scopeParts = [lesson ? lesson.title : id, classScopeLabel];
        if (keyword) scopeParts.push(`Tìm kiếm “${keyword}”`);
        const fileSuffix = selectedClass !== 'ALL' ? `_Lop_${selectedClass}` : '';
        await downloadReport(format, `Ket_Qua_${id}${fileSuffix}`, 'Kết quả luyện tập', scopeParts.join(' · '), lines, showSchool);
      } catch (e) {
        alert('Lỗi xuất file: ' + e.message);
      } finally {
        exportBtn.disabled = false;
        exportBtn.textContent = '📥 Xuất file';
      }
    });

    function shortLessonHeader(lesson) {
      const text = lesson.lessonTitle || lessonDisplayTitle(lesson);
      return text.length > 34 ? text.slice(0, 33).trimEnd() + '…' : text;
    }

    function updateGradebookLessonCount() {
      const checked = gradebookLessonList.querySelectorAll('input[type="checkbox"]:checked').length;
      const total = gradebookLessonList.querySelectorAll('input[type="checkbox"]').length;
      gradebookLessonCount.textContent = `Chọn bài học đưa vào sổ điểm (${checked}/${total} bài):`;
      gradebookSubmit.disabled = checked === 0;
    }

    function renderGradebookClasses() {
      const selectedGrade = gradebookGrade.value;
      const previous = gradebookClass.value;
      const showSchool = schoolManagement.isAll;
      const seen = new Set();
      const entries = [];
      function addClassEntry(schoolId, className) {
        if (getGrade(className) !== selectedGrade) return;
        const value = showSchool ? encodeScopedClass(schoolId, className) : className;
        if (seen.has(value)) return;
        seen.add(value);
        const label = showSchool && schoolId ? `Lớp ${className} · ${schoolManagement.label(schoolId)}` : `Lớp ${className}`;
        entries.push({ value, label, className });
      }
      for (const item of rawClassRankings) {
        addClassEntry(item.school_id || (showSchool ? '' : schoolManagement.id), item.class_name);
      }
      if (teacherIdentity?.classes) {
        const targetSchools = showSchool ? schoolManagement.allowedIds : [schoolManagement.id];
        for (const sid of targetSchools) {
          for (const cls of classesForSchool(sid)) addClassEntry(sid, cls);
        }
      }
      entries.sort((a, b) => tableSortCollator.compare(a.className, b.className) || tableSortCollator.compare(a.label, b.label));
      gradebookClass.replaceChildren(new Option(allClassesLabel(), 'ALL'));
      for (const entry of entries) gradebookClass.add(new Option(entry.label, entry.value));
      if (entries.some(entry => entry.value === previous)) gradebookClass.value = previous;
    }

    function renderGradebookLessons() {
      const selectedGrade = gradebookGrade.value;
      const lessons = lessonCatalog.filter(lesson => lesson.grade === selectedGrade && !lesson.previous);
      gradebookLessonList.replaceChildren();
      for (const lesson of lessons) {
        const label = document.createElement('label');
        label.className = 'gradebook-lesson-item';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.value = lesson.id;
        box.checked = true;
        box.addEventListener('change', updateGradebookLessonCount);
        const span = document.createElement('span');
        span.textContent = lesson.title;
        label.append(box, span);
        gradebookLessonList.append(label);
      }
      updateGradebookLessonCount();
      renderGradebookClasses();
    }

    async function openGradebookDialog(preferredGrade) {
      gradebookStatus.textContent = '';
      if (gradeFilterValid(String(preferredGrade)) && Array.from(gradebookGrade.options).some(option => option.value === String(preferredGrade))) {
        gradebookGrade.value = String(preferredGrade);
      }
      if (!isRankingLoaded) {
        gradebookStatus.textContent = 'Đang tải danh sách lớp…';
        try {
          const data = await api('/api/teacher?type=ranking');
          rawClassRankings = data.classes || [];
          rankingGradeTotals = data.gradeTotals || {};
          rankingGlobalGradeTotals = data.globalGradeTotals || null;
          rankingGradeTotalsBySchool = data.gradeTotalsBySchool || null;
          isRankingLoaded = true;
          gradebookStatus.textContent = '';
        } catch (error) {
          gradebookStatus.textContent = 'Không tải được danh sách lớp: ' + error.message;
        }
      }
      renderGradebookLessons();
      if (currentTab === 'lessons' && classFilter.value !== 'ALL' &&
          [...gradebookClass.options].some(opt => opt.value === classFilter.value)) {
        gradebookClass.value = classFilter.value;
      } else if (currentTab === 'ranking' && rankingMode === 'students' && rankingClassSelect.value !== 'ALL' &&
          [...gradebookClass.options].some(opt => opt.value === rankingClassSelect.value)) {
        gradebookClass.value = rankingClassSelect.value;
      }
      gradebookDialog.showModal();
    }

    openGradebookBtn.addEventListener('click', () => openGradebookDialog(lessonGrade.value));
    rankingGradebookBtn.addEventListener('click', () => {
      openGradebookDialog(rankingGradeFilter.value !== 'ALL' ? rankingGradeFilter.value : lessonGrade.value);
    });
    gradebookGrade.addEventListener('change', renderGradebookLessons);
    gradebookCancel.addEventListener('click', () => gradebookDialog.close());
    gradebookSelectAll.addEventListener('click', () => {
      for (const box of gradebookLessonList.querySelectorAll('input[type="checkbox"]')) box.checked = true;
      updateGradebookLessonCount();
    });
    gradebookClearAll.addEventListener('click', () => {
      for (const box of gradebookLessonList.querySelectorAll('input[type="checkbox"]')) box.checked = false;
      updateGradebookLessonCount();
    });

    gradebookForm.addEventListener('submit', async event => {
      event.preventDefault();
      const selectedIds = [...gradebookLessonList.querySelectorAll('input[type="checkbox"]:checked')].map(box => box.value);
      if (!selectedIds.length) {
        gradebookStatus.textContent = 'Hãy chọn ít nhất 1 bài học.';
        return;
      }
      const grade = gradebookGrade.value;
      const parsedClass = parseScopedClass(gradebookClass.value);
      const selectedClass = parsedClass.className;
      const scoring = gradebookScoring.value;
      const format = gradebookFormat.value;
      const showSchool = schoolManagement.isAll;
      gradebookSubmit.disabled = true;
      gradebookStatus.textContent = 'Đang tổng hợp sổ điểm…';
      try {
        const params = new URLSearchParams({
          type: 'gradebook',
          grade,
          scoring,
          className: selectedClass,
          lessonIds: selectedIds.join(',')
        });
        if (parsedClass.classSchoolId) params.set('classSchoolId', parsedClass.classSchoolId);
        const data = await api(`/api/teacher?${params}`);
        const lessons = data.lessons || [];
        const students = data.students || [];
        const headers = ['STT', 'Họ và tên', 'Lớp', ...(showSchool ? ['Trường học'] : []), 'Số bài đã làm', 'Điểm TB', ...lessons.map(shortLessonHeader)];
        const lines = [
          headers,
          ...students.map((student, index) => [
            index + 1,
            student.studentName,
            student.className,
            ...(showSchool ? [schoolManagement.label(student.schoolId)] : []),
            student.completedCount,
            student.averageScore == null ? '' : exportScore(student.averageScore, format),
            ...lessons.map(lesson => {
              const score = student.scores[lesson.id];
              return score === undefined ? '' : exportScore(score, format);
            })
          ])
        ];
        const classScopeLabel = selectedClass !== 'ALL'
          ? `Lớp ${selectedClass}${parsedClass.classSchoolId ? ` (${schoolManagement.label(parsedClass.classSchoolId)})` : ''}`
          : allClassesLabel();
        const scope = [
          `Khối ${grade}`,
          classScopeLabel,
          scoring === 'latest' ? 'Lần nộp gần nhất' : 'Điểm cao nhất',
          `${lessons.length} bài`
        ].join(' · ');
        const suffix = selectedClass !== 'ALL' ? `_Lop_${selectedClass}` : `_Khoi_${grade}`;
        await downloadReport(format, `So_Diem_Tong_Hop${suffix}`, 'Sổ điểm tổng hợp nhiều bài', scope, lines, showSchool);
        gradebookStatus.textContent = `Đã xuất sổ điểm ${students.length} học sinh (${lessons.length} bài).`;
      } catch (error) {
        gradebookStatus.textContent = 'Lỗi xuất sổ điểm: ' + error.message;
      } finally {
        updateGradebookLessonCount();
      }
    });

    function escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    }

    function formatDuration(sec) {
      if (sec === null || sec === undefined || isNaN(sec)) return '--';
      const s = Math.max(0, Math.floor(sec));
      const mins = Math.floor(s / 60);
      const remainingSecs = s % 60;
      return `${mins}:${String(remainingSecs).padStart(2, '0')}`;
    }

    // Mỗi lần mở trang giáo viên đều yêu cầu nhập lại mật khẩu.
    // Xóa cookie phiên cũ trước khi cho phép gửi biểu mẫu đăng nhập.
    (async function clearExistingSession() {
      try {
        await api('/api/teacher', { method: 'POST', body: JSON.stringify({ action: 'logout' }) });
        loginReady = true;
        loginBtn.disabled = false;
        loginBtn.textContent = 'Đăng nhập';
      } catch (e) {
        loginError.textContent = 'Không thể chuẩn bị đăng nhập. Vui lòng tải lại trang.';
      }
    })();
