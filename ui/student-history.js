import { createTableSorter } from './table-sort.js';

export function initializeStudentHistory(api, schoolContext, collator) {
  const byId = id => document.getElementById(id);
  const container = byId('student-history-table-container');
  const rows = byId('student-history-rows');
  const schoolHeading = byId('student-history-school-heading');
  const labels = Array.from(container.querySelectorAll('th'), heading =>
    (heading.querySelector('button')?.firstChild || heading).textContent.trim());
  const sorter = createTableSorter(rows, collator, 'time', -1, ['actor', 'action', 'school', 'before', 'after']);
  const refresh = byId('student-history-refresh');
  const more = byId('student-history-more');
  const status = byId('student-history-status');
  const dateFormat = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });
  let nextBefore = null;
  let loadId = 0;

  function appendStudent(row, name, className) {
    const cell = row.insertCell();
    cell.textContent = name;
    const line = document.createElement('span');
    line.className = 'student-history-class';
    line.textContent = `Lớp ${className}`;
    cell.append(line);
  }

  async function load(reset) {
    if (!reset && !nextBefore) return;
    const request = ++loadId;
    const showSchool = Boolean(schoolContext?.isAll);
    if (reset) {
      nextBefore = null;
      rows.replaceChildren();
      container.hidden = more.hidden = true;
    }
    refresh.disabled = more.disabled = true;
    status.textContent = 'Đang tải lịch sử…';
    try {
      const suffix = reset ? '' : `&before=${encodeURIComponent(nextBefore)}`;
      const data = await api('/api/teacher?type=student-history' + suffix);
      if (request !== loadId) return;
      if (schoolHeading) schoolHeading.hidden = !showSchool;
      for (const entry of data.entries) {
        const actor = entry.actor_username || 'Không xác định';
        const action = entry.action === 'merge-students' ? 'Gộp tên' : 'Sửa thông tin';
        const row = rows.insertRow();
        row.setAttribute('role', 'row');
        row.insertCell().setAttribute('data-row-number', '');
        row.insertCell().textContent = dateFormat.format(new Date(entry.changed_at));
        row.insertCell().textContent = actor;
        row.insertCell().textContent = action;
        const schoolCell = row.insertCell();
        schoolCell.hidden = !showSchool;
        schoolCell.textContent = showSchool ? (schoolContext?.label?.(entry.school_id) || entry.school_id || '') : '';
        appendStudent(row, entry.previous_name, entry.previous_class);
        appendStudent(row, entry.current_name, entry.current_class);
        row.insertCell().textContent = entry.attempt_count;
        sorter.add(row, {
          time: Date.parse(entry.changed_at), actor, action, school: schoolCell.textContent,
          before: `${entry.previous_name} ${entry.previous_class}`,
          after: `${entry.current_name} ${entry.current_class}`,
          attempts: Number(entry.attempt_count)
        }, row.sectionRowIndex);
        Array.from(row.cells).forEach((cell, col) => {
          cell.setAttribute('role', 'cell');
          if (col !== 1) cell.dataset.label = labels[col];
        });
      }
      sorter.apply();
      nextBefore = data.nextBefore;
      more.hidden = !nextBefore;
      container.hidden = rows.rows.length === 0;
      const emptyScope = !showSchool && schoolContext?.name ? ` tại ${schoolContext.name}` : '';
      status.textContent = rows.rows.length ? `Đang hiển thị ${rows.rows.length} thay đổi.` : `Chưa có thay đổi nào được ghi nhận${emptyScope}.`;
    } catch (error) {
      if (request === loadId) status.textContent = error.message;
    } finally {
      if (request === loadId) refresh.disabled = more.disabled = false;
    }
  }

  refresh.addEventListener('click', () => load(true));
  more.addEventListener('click', () => load(false));
  return () => load(true);
}
