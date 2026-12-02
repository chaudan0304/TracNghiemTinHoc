import { createTableSorter } from './table-sort.js';

const byId = id => document.getElementById(id);

export function initializeTeacherAccounts(api, collator) {
  const form = byId('account-form');
  const fields = byId('account-fields');
  const list = byId('account-list');
  const sorter = createTableSorter(list, collator, 'name', 1, ['name', 'subject', 'classes', 'school']);
  const status = byId('account-status');
  const password = form.elements.namedItem('password');
  const username = form.elements.namedItem('username');
  const displayName = form.elements.namedItem('displayName');
  const subject = form.elements.namedItem('subject');
  const classes = form.elements.namedItem('classes');
  const school = form.elements.namedItem('schoolId');
  const publicationSchools = byId('account-publication-schools');
  const publicationSummary = byId('account-publication-summary');
  const publicationSelectAll = byId('account-publication-select-all');
  const publicationClear = byId('account-publication-clear');
  let schools = [];
  let selectedSchools = new Set();
  let classesBySchool = new Map();

  const parseClasses = value => value.split(',').map(item => item.trim()).filter(Boolean);
  const studentPermission = form.elements.namedItem('studentPermission');
  const active = form.elements.namedItem('active');
  const cancel = byId('account-cancel');
  let editing = false;

  function updatePublicationSummary() {
    const extraCount = [...selectedSchools].filter(id => id !== school.value && schools.some(item => item.id === id)).length;
    const totalSchools = 1 + extraCount;
    const totalAvailableExtra = schools.filter(item => item.id !== school.value).length;
    if (publicationSummary) {
      publicationSummary.textContent = extraCount > 0
        ? `Đang quản lý ${totalSchools} trường (1 trường chính + ${extraCount} trường bổ sung)`
        : 'Đang chọn 1 trường chính';
    }
    if (publicationSelectAll) publicationSelectAll.disabled = totalAvailableExtra === 0 || extraCount >= totalAvailableExtra;
    if (publicationClear) publicationClear.disabled = extraCount === 0;
  }

  function renderPublicationSchools() {
    publicationSchools.replaceChildren();
    for (const item of schools) {
      if (item.id === school.value) continue;
      const row = document.createElement('div');
      row.className = 'school-assignment';
      const label = document.createElement('label');
      const choice = document.createElement('input');
      choice.type = 'checkbox';
      choice.value = item.id;
      choice.checked = selectedSchools.has(item.id);
      const assignedClasses = document.createElement('input');
      assignedClasses.type = 'text';
      assignedClasses.maxLength = 2500;
      assignedClasses.placeholder = 'Lớp, vd 3A1, 4A2 (trống = chỉ đăng bài)';
      assignedClasses.setAttribute('aria-label', 'Lớp phụ trách tại ' + item.name);
      assignedClasses.value = classesBySchool.get(item.id) || '';
      assignedClasses.hidden = !choice.checked;
      assignedClasses.addEventListener('input', () => classesBySchool.set(item.id, assignedClasses.value));
      choice.addEventListener('change', () => {
        if (choice.checked) selectedSchools.add(item.id);
        else selectedSchools.delete(item.id);
        assignedClasses.hidden = !choice.checked;
        updatePublicationSummary();
      });
      const text = document.createElement('span');
      text.textContent = item.name + (item.active ? '' : ' (đã ẩn)');
      label.append(choice, text);
      row.append(label, assignedClasses);
      publicationSchools.append(row);
    }
    updatePublicationSummary();
  }

  publicationSelectAll?.addEventListener('click', () => {
    for (const item of schools) {
      if (item.id !== school.value) selectedSchools.add(item.id);
    }
    renderPublicationSchools();
  });

  publicationClear?.addEventListener('click', () => {
    selectedSchools.clear();
    renderPublicationSchools();
  });

  function populate(account) {
    editing = Boolean(account);
    form.reset();
    username.value = account?.username || '';
    displayName.value = account?.displayName || '';
    username.readOnly = editing;
    subject.value = account?.subject || '';
    school.value = account?.schoolId || 'quynh-loc';
    selectedSchools = new Set(account?.additionalSchoolIds || []);
    classes.value = account ? account.classes.join(', ') : '';
    classesBySchool = new Map();
    const additionalClasses = account?.additionalSchoolClasses || {};
    for (const id of Object.keys(additionalClasses)) classesBySchool.set(id, additionalClasses[id].join(', '));
    classesBySchool.set(school.value, classes.value);
    renderPublicationSchools();
    studentPermission.value = account?.canEditStudents ? 'edit' : 'view';
    active.value = account?.active === false ? 'false' : 'true';
    password.required = !editing;
    byId('account-form-title').textContent = editing ? 'Sửa tài khoản' : 'Tạo tài khoản';
    byId('account-save').textContent = editing ? 'Lưu thay đổi' : 'Tạo tài khoản';
    byId('account-password-label').textContent = editing ? 'Mật khẩu mới (có thể để trống)' : 'Mật khẩu (ít nhất 12 ký tự)';
    byId('account-active-label').hidden = !editing;
    cancel.hidden = !editing;
  }

  async function load(message = '') {
    list.replaceChildren();
    status.textContent = 'Đang tải tài khoản...';
    try {
      const selectedSchool = school.value;
      schools = (await api('/api/teacher?type=schools')).schools;
      school.replaceChildren();
      for (const item of schools) school.add(new Option(item.name, item.id));
      school.value = selectedSchool || 'quynh-loc';
      if (!school.value && schools.length) school.value = schools[0].id;
      renderPublicationSchools();
      const data = await api('/api/teacher?type=accounts');
      for (const account of data.accounts) {
        const row = document.createElement('tr');
        const cell = (label, text) => {
          const element = document.createElement('td');
          if (label) element.dataset.label = label;
          if (text) element.textContent = text;
          row.append(element);
          return element;
        };
        cell('STT').setAttribute('data-row-number', '');
        const identity = cell('');
        const name = document.createElement('strong');
        name.className = 'account-name';
        name.textContent = account.displayName || account.username;
        identity.append(name);
        if (account.displayName) {
          const login = document.createElement('span');
          login.className = 'account-username';
          login.textContent = account.username;
          identity.append(login);
        }
        cell('Môn dạy', account.subject);

        const schoolName = id => schools.find(item => item.id === id)?.name || id;
        const schoolEntries = [{ id: account.schoolId, name: schoolName(account.schoolId), classes: account.classes || [], primary: true }];
        for (const id of account.additionalSchoolIds || []) {
          if (id === account.schoolId) continue;
          schoolEntries.push({ id, name: schoolName(id), classes: account.additionalSchoolClasses?.[id] || [], primary: false });
        }

        const assignedClasses = cell('Lớp phụ trách');
        const entriesWithClasses = schoolEntries.filter(entry => entry.classes.length > 0);
        if (!entriesWithClasses.length) {
          assignedClasses.textContent = 'Chưa giao lớp';
        } else if (schoolEntries.length === 1) {
          const tags = document.createElement('div');
          tags.className = 'account-class-tags';
          for (const className of entriesWithClasses[0].classes) {
            const tag = document.createElement('span');
            tag.className = 'account-class-tag';
            tag.textContent = className;
            tags.append(tag);
          }
          assignedClasses.append(tags);
        } else {
          for (const entry of entriesWithClasses) {
            const group = document.createElement('div');
            group.className = 'account-class-group';
            const heading = document.createElement('div');
            heading.className = 'account-class-school';
            heading.textContent = entry.name;
            const tags = document.createElement('div');
            tags.className = 'account-class-tags';
            for (const className of entry.classes) {
              const tag = document.createElement('span');
              tag.className = 'account-class-tag';
              tag.textContent = className;
              tags.append(tag);
            }
            group.append(heading, tags);
            assignedClasses.append(group);
          }
        }

        const schoolCell = cell('Trường học');
        if (schoolEntries.length > 1) {
          const countBadge = document.createElement('span');
          countBadge.className = 'account-school-count';
          countBadge.textContent = `Quản lý ${schoolEntries.length} trường`;
          schoolCell.append(countBadge);
        }
        for (const entry of schoolEntries) {
          const item = document.createElement('div');
          item.className = 'account-school-item';
          if (entry.primary) {
            item.textContent = schoolEntries.length > 1 ? `${entry.name} (Chính)` : entry.name;
          } else {
            item.textContent = entry.classes.length ? `${entry.name} (${entry.classes.length} lớp)` : `${entry.name} · Chỉ đăng bài`;
          }
          schoolCell.append(item);
        }
        cell('Quyền', account.canEditStudents ? 'Chỉnh sửa' : 'Chỉ xem');
        const state = document.createElement('span');
        state.className = `account-state${account.active ? '' : ' is-inactive'}`;
        state.textContent = account.active ? 'Đang hoạt động' : 'Đã khóa';
        cell('Trạng thái').append(state);
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'btn btn-secondary';
        edit.textContent = 'Sửa';
        edit.setAttribute('aria-label', `Sửa tài khoản ${account.username}`);
        edit.addEventListener('click', () => {
          if (fields.disabled) return;
          populate(account);
          subject.focus();
        });
        cell('').append(edit);
        sorter.add(row, {
          name: name.textContent,
          subject: account.subject || null,
          classes: entriesWithClasses.map(entry => entry.classes.join(', ')).join(', ') || null,
          school: schoolEntries[0].name,
          permission: Number(Boolean(account.canEditStudents)),
          status: Number(Boolean(account.active))
        }, list.rows.length);
        list.append(row);
      }
      sorter.apply();
      status.textContent = message || (data.accounts.length ? '' : 'Chưa có tài khoản giáo viên.');
    } catch (error) {
      status.textContent = message ? `${message} Chưa tải được danh sách.` : error.message;
    }
  }

  classes.addEventListener('input', () => classesBySchool.set(school.value, classes.value));
  school.addEventListener('change', () => {
    classes.value = classesBySchool.get(school.value) || '';
    renderPublicationSchools();
  });
  cancel.addEventListener('click', () => populate());
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (fields.disabled) return;
    const additionalSchoolIds = [...selectedSchools].filter(id => id !== school.value);
    const additionalSchoolClasses = {};
    for (const id of additionalSchoolIds) additionalSchoolClasses[id] = parseClasses(classesBySchool.get(id) || '');
    const input = {
      action: editing ? 'update-account' : 'create-account', username: username.value, displayName: displayName.value,
      subject: subject.value, schoolId: school.value, additionalSchoolIds, additionalSchoolClasses,
      classes: parseClasses(classes.value),
      active: active.value === 'true', canEditStudents: studentPermission.value === 'edit'
    };
    if (password.value || !editing) input.password = password.value;
    fields.disabled = true;
    status.textContent = 'Đang lưu tài khoản...';
    try {
      await api('/api/teacher', { method: 'POST', body: JSON.stringify(input) });
      populate();
      await load('Đã lưu tài khoản giáo viên.');
    } catch (error) {
      status.textContent = error.message;
    } finally {
      fields.disabled = false;
    }
  });
  document.addEventListener('schools-updated', () => load());
  return load;
}

