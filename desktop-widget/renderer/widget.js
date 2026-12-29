const API_BASE = 'https://to-do-list-eta-rose.vercel.app/api';
const AUTO_REFRESH_MS = 5 * 60 * 1000; // Refresh tasks every 5 minutes
const CLASSROOM_SYNC_COOLDOWN_MS = 15 * 60 * 1000; // Classroom auto-sync every 15 minutes

let authToken = localStorage.getItem('widget_jwt_token') || null;
let currentUser = (() => {
  try { return JSON.parse(localStorage.getItem('widget_current_user') || 'null'); } catch { return null; }
})();

let tasks = (() => {
  try { return JSON.parse(localStorage.getItem('widget_tasks_cache') || '[]'); } catch { return []; }
})();

let currentFilter = 'pending';
let expandedTaskId = null;
let isSyncing = false;
let lastClassroomSyncTs = 0;
let toastTimer = null;
let toastUndoFn = null;
let widgetState = { alwaysOnTop: false, theme: 'light' };

// DOM refs
const widgetUserPill = document.getElementById('widgetUserPill');
const syncBtn = document.getElementById('syncBtn');
const pinBtn = document.getElementById('pinBtn');
const themeBtn = document.getElementById('themeBtn');
const openWebBtn = document.getElementById('openWebBtn');
const hideBtn = document.getElementById('hideBtn');

const authView = document.getElementById('authView');
const tasksView = document.getElementById('tasksView');
const browserAuthBtn = document.getElementById('browserAuthBtn');
const authWaitHint = document.getElementById('authWaitHint');
const widgetLoginForm = document.getElementById('widgetLoginForm');
const loginUsername = document.getElementById('loginUsername');
const loginPassword = document.getElementById('loginPassword');
const authErrorMsg = document.getElementById('authErrorMsg');

const summaryStatusText = document.getElementById('summaryStatusText');
const summaryPercent = document.getElementById('summaryPercent');
const summaryProgressFill = document.getElementById('summaryProgressFill');
const widgetFilterTabs = document.getElementById('widgetFilterTabs');
const cntPending = document.getElementById('cntPending');
const cntUrgent = document.getElementById('cntUrgent');
const cntCompleted = document.getElementById('cntCompleted');

const quickAddForm = document.getElementById('quickAddForm');
const quickTitleInput = document.getElementById('quickTitleInput');
const quickSubjectInput = document.getElementById('quickSubjectInput');
const quickDueSelect = document.getElementById('quickDueSelect');
const toggleQuickAddBtn = document.getElementById('toggleQuickAddBtn');
const widgetTaskList = document.getElementById('widgetTaskList');
const footerSyncStatus = document.getElementById('footerSyncStatus');
const logoutBtn = document.getElementById('logoutBtn');

const widgetToast = document.getElementById('widgetToast');
const widgetToastMsg = document.getElementById('widgetToastMsg');
const widgetToastUndo = document.getElementById('widgetToastUndo');

const SUN_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
const MOON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

function escapeHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function showToast(msg, undoCallback = null, duration = 3800) {
  if (toastTimer) clearTimeout(toastTimer);
  widgetToastMsg.textContent = msg;
  toastUndoFn = undoCallback;
  widgetToastUndo.classList.toggle('hidden', !undoCallback);
  widgetToast.classList.remove('hidden');
  toastTimer = setTimeout(() => {
    widgetToast.classList.add('hidden');
    toastUndoFn = null;
  }, duration);
}

widgetToastUndo.addEventListener('click', () => {
  const fn = toastUndoFn;
  widgetToast.classList.add('hidden');
  toastUndoFn = null;
  if (fn) fn();
});

async function apiFetch(endpoint, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  const res = await fetch(`${API_BASE}${endpoint}`, { ...options, headers });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const err = new Error(data.message || `API Error ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function applyTheme(theme) {
  widgetState.theme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', widgetState.theme);
  themeBtn.innerHTML = widgetState.theme === 'dark' ? SUN_SVG : MOON_SVG;
}

function applyPinState(pinned) {
  widgetState.alwaysOnTop = Boolean(pinned);
  pinBtn.classList.toggle('active', widgetState.alwaysOnTop);
}

function setSession(token, user) {
  authToken = token;
  currentUser = user;
  if (token && user) {
    localStorage.setItem('widget_jwt_token', token);
    localStorage.setItem('widget_current_user', JSON.stringify(user));
  } else {
    localStorage.removeItem('widget_jwt_token');
    localStorage.removeItem('widget_current_user');
    localStorage.removeItem('widget_tasks_cache');
    tasks = [];
  }
  renderAuthOrTasks();
}

function renderAuthOrTasks() {
  if (authToken && currentUser) {
    authView.classList.add('hidden');
    tasksView.classList.remove('hidden');
    widgetUserPill.textContent = currentUser.displayName || currentUser.username;
    renderTasks();
    syncFromServer({ triggerClassroom: true });
  } else {
    tasksView.classList.add('hidden');
    authView.classList.remove('hidden');
    widgetUserPill.textContent = 'ยังไม่ได้เข้าสู่ระบบ';
  }
}

function getDaysUntilDue(dateStr, timeStr = '23:59') {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T${timeStr || '23:59'}`);
  const now = new Date();
  const targetMid = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  const nowMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.ceil((targetMid - nowMid) / 86400000);
  if (diffDays === 0 && target < now) return -1;
  return diffDays;
}

function isUrgentTask(t) {
  if (t.status === 'completed') return false;
  const d = getDaysUntilDue(t.dueDate, t.dueTime);
  return t.priority === 'high' || (d !== null && d <= 0);
}

function formatThaiDate(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  return `${parseInt(parts[2], 10)} ${months[parseInt(parts[1], 10) - 1]}`;
}

function getDueBadge(task) {
  if (task.status === 'completed') {
    return { cls: 'done', text: task.dueDate ? `เสร็จแล้ว (${formatThaiDate(task.dueDate)})` : 'เสร็จแล้ว' };
  }
  if (!task.dueDate) return { cls: 'soon', text: 'ไม่กำหนดส่ง' };
  const d = getDaysUntilDue(task.dueDate, task.dueTime);
  const label = `${formatThaiDate(task.dueDate)}${task.dueTime ? ' ' + task.dueTime : ''}`;
  if (d < 0) return { cls: 'overdue', text: `เลยกำหนด • ${label}` };
  if (d === 0) return { cls: 'today', text: `ส่งวันนี้ • ${task.dueTime || '23:59'}` };
  if (d === 1) return { cls: 'today', text: `พรุ่งนี้ • ${task.dueTime || '23:59'}` };
  return { cls: 'soon', text: `อีก ${d} วัน • ${formatThaiDate(task.dueDate)}` };
}

function sortTasksSmart(list) {
  return [...list].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'completed' ? 1 : -1;
    const pA = a.priority === 'high' ? 30 : a.priority === 'medium' ? 20 : 10;
    const pB = b.priority === 'high' ? 30 : b.priority === 'medium' ? 20 : 10;
    const now = Date.now();
    const uA = a.dueDate ? 100 / Math.max(0.1, (new Date(`${a.dueDate}T${a.dueTime || '23:59'}`).getTime() - now) / 86400000) : 0;
    const uB = b.dueDate ? 100 / Math.max(0.1, (new Date(`${b.dueDate}T${b.dueTime || '23:59'}`).getTime() - now) / 86400000) : 0;
    return (pB + uB) - (pA + uA);
  });
}

function buildClassroomLink(rawUrl) {
  if (!rawUrl || !/^https:\/\/classroom\.google\.com\//i.test(rawUrl)) return null;
  const email = currentUser && currentUser.email ? currentUser.email.trim() : '';
  if (!email) return rawUrl;
  try {
    const u = new URL(rawUrl);
    if (!u.searchParams.has('authuser')) {
      u.searchParams.set('authuser', email);
    }
    return u.toString();
  } catch {
    return rawUrl;
  }
}

function renderTaskCard(task) {
  const id = task._id || task.id;
  const isDone = task.status === 'completed';
  const due = getDueBadge(task);
  const isOverdue = !isDone && due.cls === 'overdue';
  const isExpanded = expandedTaskId === id;
  const safeUrl = buildClassroomLink(task.classroomUrl);

  return `
    <div class="w-task-card priority-${task.priority} ${isDone ? 'completed' : ''} ${isOverdue ? 'is-overdue' : ''}" data-id="${escapeHtml(id)}">
      <button type="button" class="w-check" title="${isDone ? 'ย้ายกลับเป็นยังไม่เสร็จ' : 'ติ๊กทำเสร็จแล้ว'}">
        ${isDone ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
      </button>
      <div class="w-task-body">
        <div class="w-task-title">${escapeHtml(task.title)}</div>
        <div class="w-task-meta">
          <span class="w-subj" title="${escapeHtml(task.subject)}">${escapeHtml(task.subject)}</span>
          <span class="w-due ${due.cls}">${due.text}</span>
        </div>
        ${isExpanded && task.detail ? `<div class="w-task-detail">${escapeHtml(task.detail)}</div>` : ''}
      </div>
      ${safeUrl ? `<button type="button" class="w-classroom-link" data-url="${escapeHtml(safeUrl)}" title="เปิดใน Google Classroom"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></button>` : ''}
    </div>
  `;
}

function renderTasks() {
  const total = tasks.length;
  const completedList = tasks.filter(t => t.status === 'completed');
  const pendingList = tasks.filter(t => t.status !== 'completed');
  const urgentList = pendingList.filter(isUrgentTask);

  cntPending.textContent = pendingList.length;
  cntUrgent.textContent = urgentList.length;
  cntCompleted.textContent = completedList.length;

  const pct = total > 0 ? Math.round((completedList.length / total) * 100) : 0;
  summaryPercent.textContent = `${pct}%`;
  summaryProgressFill.style.width = `${pct}%`;
  if (total === 0) {
    summaryStatusText.textContent = 'ยังไม่มีรายการงาน';
  } else if (pendingList.length === 0) {
    summaryStatusText.textContent = 'เคลียร์งานครบหมดแล้ว!';
  } else {
    summaryStatusText.textContent = `เหลืองานค้าง ${pendingList.length} งาน`;
  }

  let visible = [];
  if (currentFilter === 'pending') visible = sortTasksSmart(pendingList);
  else if (currentFilter === 'urgent') visible = sortTasksSmart(urgentList);
  else visible = sortTasksSmart(completedList);

  if (visible.length === 0) {
    const emptyMsg =
      currentFilter === 'urgent'
        ? { t: 'ไม่มีงานด่วนค้างอยู่!', s: 'จัดการงานสำคัญครบเรียบร้อยแล้ว' }
        : currentFilter === 'completed'
        ? { t: 'ยังไม่มีงานที่ทำเสร็จ', s: 'ติ๊กวงกลมหน้างานเมื่อทำเสร็จแล้ว' }
        : { t: 'ไม่มีงานค้างอยู่เลย!', s: 'พักผ่อนได้ หรือกด + เพิ่มงานด้านล่าง' };
    widgetTaskList.innerHTML = `<div class="w-empty"><h4>${emptyMsg.t}</h4><p>${emptyMsg.s}</p></div>`;
    return;
  }

  if (currentFilter === 'completed') {
    widgetTaskList.innerHTML = `
      <div class="w-group">
        <div class="w-group-label"><span>ทำเสร็จแล้ว</span><span>${visible.length}</span></div>
        <div class="w-group-items">${visible.map(renderTaskCard).join('')}</div>
      </div>
    `;
    return;
  }

  const urgentBucket = [];
  const weekBucket = [];
  const laterBucket = [];
  for (const t of visible) {
    const d = getDaysUntilDue(t.dueDate, t.dueTime);
    if (d !== null && d <= 0) urgentBucket.push(t);
    else if (d !== null && d <= 7) weekBucket.push(t);
    else laterBucket.push(t);
  }

  const section = (label, items) => {
    if (!items.length) return '';
    return `
      <div class="w-group">
        <div class="w-group-label"><span>${label}</span><span>${items.length}</span></div>
        <div class="w-group-items">${items.map(renderTaskCard).join('')}</div>
      </div>
    `;
  };

  widgetTaskList.innerHTML =
    section('ด่วน • เลยกำหนดและวันนี้', urgentBucket) +
    section('ภายใน 7 วันนี้', weekBucket) +
    section('งานถัดไป & ไม่กำหนดส่ง', laterBucket);
}

async function syncFromServer({ triggerClassroom = false, manual = false } = {}) {
  if (!authToken || isSyncing) return;
  isSyncing = true;
  syncBtn.classList.add('is-spinning');
  footerSyncStatus.textContent = 'กำลังซิงค์ข้อมูล...';

  try {
    // Trigger silent Classroom Auto-Sync when manual or cooldown elapsed
    if (triggerClassroom && (manual || Date.now() - lastClassroomSyncTs > CLASSROOM_SYNC_COOLDOWN_MS)) {
      try {
        const status = await apiFetch('/classroom/status');
        if (status && status.allowed && status.connected && (manual || status.autoSync)) {
          await apiFetch('/classroom/auto-sync', { method: 'POST', body: '{}' });
          lastClassroomSyncTs = Date.now();
        }
      } catch {
        // Ignore classroom sync failure so tasks still refresh cleanly
      }
    }

    const fresh = await apiFetch('/tasks');
    if (Array.isArray(fresh)) {
      tasks = fresh;
      localStorage.setItem('widget_tasks_cache', JSON.stringify(tasks));
      renderTasks();
    }

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    footerSyncStatus.textContent = `ซิงค์ล่าสุด ${hh}:${mm} น.`;
    if (manual) showToast('อัปเดตงานล่าสุดแล้ว');
  } catch (err) {
    if (err.status === 401) {
      setSession(null, null);
      showToast('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    } else {
      footerSyncStatus.textContent = 'เชื่อมต่อไม่ได้ (ใช้ข้อมูลล่าสุด)';
    }
  } finally {
    isSyncing = false;
    syncBtn.classList.remove('is-spinning');
  }
}

async function toggleTaskOptimistic(taskId, allowUndo = true) {
  const target = tasks.find(t => (t._id || t.id) === taskId);
  if (!target) return;

  const prevStatus = target.status;
  const prevCompletedAt = target.completedAt;
  const nextDone = prevStatus !== 'completed';

  target.status = nextDone ? 'completed' : 'pending';
  target.completedAt = nextDone ? Date.now() : null;
  localStorage.setItem('widget_tasks_cache', JSON.stringify(tasks));
  renderTasks();

  if (allowUndo) {
    showToast(nextDone ? 'ทำเครื่องหมายเสร็จแล้ว' : 'ย้ายกลับเป็นงานค้างแล้ว', () => {
      toggleTaskOptimistic(taskId, false);
    });
  }

  try {
    const updated = await apiFetch(`/tasks/${encodeURIComponent(taskId)}/toggle`, { method: 'PATCH' });
    if (updated) {
      target.status = updated.status;
      target.completedAt = updated.completedAt;
      localStorage.setItem('widget_tasks_cache', JSON.stringify(tasks));
    }
  } catch {
    target.status = prevStatus;
    target.completedAt = prevCompletedAt;
    localStorage.setItem('widget_tasks_cache', JSON.stringify(tasks));
    renderTasks();
    showToast('บันทึกไม่สำเร็จ กรุณาลองใหม่');
  }
}

// Event Bindings
syncBtn.addEventListener('click', () => syncFromServer({ triggerClassroom: true, manual: true }));

pinBtn.addEventListener('click', async () => {
  const next = await window.widgetAPI.setAlwaysOnTop(!widgetState.alwaysOnTop);
  applyPinState(next.alwaysOnTop);
  showToast(next.alwaysOnTop ? 'ปักหมุดลอยบนสุดแล้ว' : 'ยกเลิกปักหมุดลอยบนสุด');
});

themeBtn.addEventListener('click', async () => {
  const nextTheme = widgetState.theme === 'dark' ? 'light' : 'dark';
  applyTheme(nextTheme);
  await window.widgetAPI.setTheme(nextTheme);
});

openWebBtn.addEventListener('click', () => window.widgetAPI.openWeb());
hideBtn.addEventListener('click', () => window.widgetAPI.hide());

logoutBtn.addEventListener('click', () => {
  setSession(null, null);
});

browserAuthBtn.addEventListener('click', async () => {
  authErrorMsg.classList.add('hidden');
  authWaitHint.textContent = 'กำลังเปิดเบราว์เซอร์... หากล็อกอินเว็บไว้อยู่แล้วจะเชื่อมต่ออัตโนมัติทันที';
  try {
    await window.widgetAPI.startBrowserAuth();
  } catch (err) {
    authErrorMsg.textContent = 'ไม่สามารถเปิดเบราว์เซอร์เชื่อมต่อได้: ' + err.message;
    authErrorMsg.classList.remove('hidden');
  }
});

widgetLoginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authErrorMsg.classList.add('hidden');
  const username = loginUsername.value.trim();
  const password = loginPassword.value;
  if (!username || !password) return;

  try {
    const res = await apiFetch('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });
    widgetLoginForm.reset();
    setSession(res.token, res.user);
  } catch (err) {
    authErrorMsg.textContent = err.message || 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง';
    authErrorMsg.classList.remove('hidden');
  }
});

widgetFilterTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('.ftab');
  if (!btn) return;
  widgetFilterTabs.querySelectorAll('.ftab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  currentFilter = btn.dataset.filter || 'pending';
  renderTasks();
});

widgetTaskList.addEventListener('click', (e) => {
  const linkBtn = e.target.closest('.w-classroom-link');
  if (linkBtn) {
    e.stopPropagation();
    window.widgetAPI.openExternal(linkBtn.dataset.url);
    return;
  }

  const card = e.target.closest('.w-task-card');
  if (!card) return;
  const taskId = card.dataset.id;

  if (e.target.closest('.w-check')) {
    toggleTaskOptimistic(taskId, true);
    return;
  }

  expandedTaskId = expandedTaskId === taskId ? null : taskId;
  renderTasks();
});

toggleQuickAddBtn.addEventListener('click', () => {
  quickAddForm.classList.toggle('hidden');
  if (!quickAddForm.classList.contains('hidden')) {
    quickTitleInput.focus();
  }
});

quickAddForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = quickTitleInput.value.trim();
  if (!title) return;
  const subject = quickSubjectInput.value.trim() || 'ทั่วไป/อื่นๆ';
  const offsetVal = quickDueSelect.value;

  let dueDate = '';
  if (offsetVal !== '') {
    const d = new Date();
    d.setDate(d.getDate() + Number(offsetVal));
    dueDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  try {
    const created = await apiFetch('/tasks', {
      method: 'POST',
      body: JSON.stringify({ subject, title, detail: '', dueDate, dueTime: '23:59', priority: 'medium' })
    });
    if (created) {
      tasks.unshift(created);
      localStorage.setItem('widget_tasks_cache', JSON.stringify(tasks));
      quickAddForm.reset();
      quickAddForm.classList.add('hidden');
      currentFilter = 'pending';
      widgetFilterTabs.querySelectorAll('.ftab').forEach(b => b.classList.toggle('active', b.dataset.filter === 'pending'));
      renderTasks();
      showToast('เพิ่มงานใหม่แล้ว');
    }
  } catch (err) {
    showToast('เพิ่มงานไม่สำเร็จ: ' + err.message);
  }
});

// IPC Listeners from Electron Main Process
window.widgetAPI.onTriggerSync(() => syncFromServer({ triggerClassroom: true, manual: true }));
window.widgetAPI.onStateUpdated((nextState) => {
  if (!nextState) return;
  applyPinState(nextState.alwaysOnTop);
  if (nextState.theme) applyTheme(nextState.theme);
});
window.widgetAPI.onAuthReceived(({ token, user }) => {
  setSession(token, user);
  showToast(`ยินดีต้อนรับ ${user.displayName || user.username}`);
});

// Periodic Auto-Refresh
setInterval(() => {
  if (authToken) syncFromServer({ triggerClassroom: true, manual: false });
}, AUTO_REFRESH_MS);

// Custom 8-Way Smooth Resize Controller (Zero Windows Caption Bar Artifacts)
(function initCustomResize() {
  const MIN_W = 260;
  const MIN_H = 280;
  const MAX_W = 1200;
  const MAX_H = 1000;

  let activeDir = null;
  let startScreenX = 0;
  let startScreenY = 0;
  let startBounds = null;
  let rafPending = false;
  let latestBounds = null;

  document.querySelectorAll('.resize-handle').forEach((handle) => {
    handle.addEventListener('mousedown', async (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const b = await window.widgetAPI.getBounds();
      if (!b) return;
      activeDir = handle.dataset.dir;
      startScreenX = e.screenX;
      startScreenY = e.screenY;
      startBounds = { ...b };
    });
  });

  window.addEventListener('mousemove', (e) => {
    if (!activeDir || !startBounds) return;
    const dx = e.screenX - startScreenX;
    const dy = e.screenY - startScreenY;

    let { x, y, width, height } = startBounds;

    if (activeDir.includes('e')) {
      width = Math.max(MIN_W, Math.min(MAX_W, startBounds.width + dx));
    }
    if (activeDir.includes('s')) {
      height = Math.max(MIN_H, Math.min(MAX_H, startBounds.height + dy));
    }
    if (activeDir.includes('w')) {
      const nextW = Math.max(MIN_W, Math.min(MAX_W, startBounds.width - dx));
      x = startBounds.x + (startBounds.width - nextW);
      width = nextW;
    }
    if (activeDir.includes('n')) {
      const nextH = Math.max(MIN_H, Math.min(MAX_H, startBounds.height - dy));
      y = startBounds.y + (startBounds.height - nextH);
      height = nextH;
    }

    latestBounds = { x, y, width, height };
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        if (latestBounds) window.widgetAPI.setBounds(latestBounds);
      });
    }
  });

  window.addEventListener('mouseup', () => {
    if (!activeDir) return;
    activeDir = null;
    startBounds = null;
    latestBounds = null;
    window.widgetAPI.saveBounds();
  });
})();

// Startup
(async function init() {
  try {
    const state = await window.widgetAPI.getState();
    applyTheme(state.theme || 'light');
    applyPinState(state.alwaysOnTop);
  } catch {
    applyTheme('light');
  }
  renderAuthOrTasks();
})();
