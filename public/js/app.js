/**
 * Main Application Logic & Event Controllers
 * To Do List by Sxynn - Mobile Homework Manager
 */

document.addEventListener('DOMContentLoaded', async () => {
  // App State
  let currentUser = ApiClient.getCurrentUser();
  let currentFilter = 'all';
  let currentSort = 'smart';
  let searchQuery = '';
  let selectedSubjects = new Set();
  let lastLoadedTasks = [];
  let isCompletedSectionExpanded = false;
  const pendingDeletes = new Map(); // taskId -> { task, timerId }

  // Local Task Cache (Stale-While-Revalidate for instant 0ms first render)
  function getTasksCacheKey(user) {
    if (!user) return null;
    const uid = user.id || user._id || user.username;
    return uid ? `todo_tasks_cache_${uid}` : null;
  }

  function readTasksCache(user) {
    const key = getTasksCacheKey(user);
    if (!key) return null;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  function writeTasksCache(user, tasks) {
    const key = getTasksCacheKey(user);
    if (!key || !Array.isArray(tasks)) return;
    try {
      localStorage.setItem(key, JSON.stringify(tasks));
    } catch {
      // Ignore storage quota errors
    }
  }

  // Expose in-memory tasks to auth.js (e.g., Profile Modal opens instantly with 0 API calls)
  window.getCachedTasks = () => lastLoadedTasks;

  // Crisp Reusable SVG Icons (Zero Emojis)
  const SVG_ICONS = {
    check: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    history: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    starFilled: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    starOutline: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    starInline: '<svg class="inline-star-svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    book: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    flame: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#EF4444" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>',
    calendar: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--color-brand)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
    bookmark: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>'
  };

  const SUBJECT_SELECT_ICONS = {
    'คณิตศาสตร์': '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="8.01" y2="10"/><line x1="12" y1="10" x2="12.01" y2="10"/><line x1="16" y1="10" x2="16.01" y2="10"/><line x1="8" y1="14" x2="8.01" y2="14"/><line x1="12" y1="14" x2="12.01" y2="14"/><line x1="16" y1="14" x2="16.01" y2="14"/><line x1="8" y1="18" x2="8.01" y2="18"/><line x1="12" y1="18" x2="16" y2="18"/></svg>',
    'วิทยาศาสตร์': '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2v7.31"/><path d="M14 9.3V1.99"/><path d="M8.5 2h7"/><path d="M14 9.3a6.5 6.5 0 1 1-4 0"/><path d="M5.52 16h12.96"/></svg>',
    'ภาษาอังกฤษ': '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></svg>',
    'ภาษาไทย': '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
    'สังคมศึกษา': '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    'คอมพิวเตอร์': '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
    'ศิลปะ/ดนตรี': '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    'ทั่วไป/อื่นๆ': '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',
    default: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>'
  };

  // --------------------------------------------------------------------------
  // Strict Background Scroll Lock when ANY Floating Modal is Active
  // (Blocks mouse wheel on PC & touch drag on Mobile outside inner scroll lists)
  // --------------------------------------------------------------------------
  let isModalScrollLocked = false;
  let lockedScrollY = 0;
  let modalTouchStartY = 0;

  const MODAL_INNER_SCROLL_SELECTOR = '.course-picker-list, .detail-desc-box, .user-cards-grid, .custom-subject-suggestions, .modal-form-compact, .profile-modal-body, textarea';

  function getActiveModalScrollable(target) {
    if (!target || typeof target.closest !== 'function') return null;
    const activeOverlay = target.closest('.modal-overlay.active');
    if (!activeOverlay) return null;
    const scrollable = target.closest(MODAL_INNER_SCROLL_SELECTOR);
    if (scrollable && activeOverlay.contains(scrollable) && scrollable.scrollHeight > scrollable.clientHeight) {
      return scrollable;
    }
    return null;
  }

  function handleModalWheel(e) {
    const scrollable = getActiveModalScrollable(e.target);
    if (!scrollable) {
      e.preventDefault();
      return;
    }
    const atTop = scrollable.scrollTop <= 0 && e.deltaY < 0;
    const atBottom = scrollable.scrollTop + scrollable.clientHeight >= scrollable.scrollHeight - 1 && e.deltaY > 0;
    if (atTop || atBottom) {
      e.preventDefault();
    }
  }

  function handleModalTouchStart(e) {
    if (!e.touches || e.touches.length === 0) return;
    modalTouchStartY = e.touches[0].clientY;
  }

  function handleModalTouchMove(e) {
    if (!e.touches || e.touches.length === 0) return;
    const scrollable = getActiveModalScrollable(e.target);
    if (!scrollable) {
      e.preventDefault();
      return;
    }
    const dy = modalTouchStartY - e.touches[0].clientY; // dy > 0 = scrolling down
    const atTop = scrollable.scrollTop <= 0 && dy < 0;
    const atBottom = scrollable.scrollTop + scrollable.clientHeight >= scrollable.scrollHeight - 1 && dy > 0;
    if (atTop || atBottom) {
      e.preventDefault();
    }
  }

  function handleModalKeydown(e) {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    const isEditable = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable;
    if (!isEditable && [' ', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
    }
    if (e.key === 'Escape') {
      const activeModals = Array.from(document.querySelectorAll('.modal-overlay.active'));
      if (activeModals.length > 0) {
        activeModals[activeModals.length - 1].classList.remove('active');
      }
    }
  }

  // Attach non-passive scroll blockers ONLY while a modal is active to avoid scroll jank on mobile/desktop
  function syncModalScrollLock() {
    const anyActive = Boolean(document.querySelector('.modal-overlay.active'));
    if (anyActive && !isModalScrollLocked) {
      lockedScrollY = window.scrollY || window.pageYOffset || 0;
      isModalScrollLocked = true;
      document.documentElement.classList.add('modal-open');
      document.body.classList.add('modal-open');
      document.body.style.top = `-${lockedScrollY}px`;
      document.addEventListener('wheel', handleModalWheel, { passive: false });
      document.addEventListener('touchstart', handleModalTouchStart, { passive: true });
      document.addEventListener('touchmove', handleModalTouchMove, { passive: false });
      document.addEventListener('keydown', handleModalKeydown);
    } else if (!anyActive && isModalScrollLocked) {
      isModalScrollLocked = false;
      document.documentElement.classList.remove('modal-open');
      document.body.classList.remove('modal-open');
      document.body.style.top = '';
      document.removeEventListener('wheel', handleModalWheel);
      document.removeEventListener('touchstart', handleModalTouchStart);
      document.removeEventListener('touchmove', handleModalTouchMove);
      document.removeEventListener('keydown', handleModalKeydown);
      window.scrollTo(0, lockedScrollY);
    }
  }

  const modalObserver = new MutationObserver(syncModalScrollLock);
  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    modalObserver.observe(overlay, { attributes: true, attributeFilter: ['class'] });
  });
  syncModalScrollLock();

  // Deterministic Pastel Subject Color Index (0..7)
  function getSubjectColorIndex(subjectName) {
    const str = (subjectName || 'ทั่วไป').trim().toLowerCase();
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
    }
    return Math.abs(hash) % 8;
  }

  // Minimalist Action Toast + 5-Second Undo Controller (Exposed globally for auth.js too)
  const actionToastEl = document.getElementById('actionToast');
  const actionToastMsgEl = document.getElementById('actionToastMsg');
  const actionToastUndoBtnEl = document.getElementById('actionToastUndoBtn');
  const actionToastCloseBtnEl = document.getElementById('actionToastCloseBtn');
  const actionToastTimerWrapEl = document.getElementById('actionToastTimerWrap');
  const actionToastTimerBarEl = document.getElementById('actionToastTimerBar');
  let actionToastTimer = null;
  let currentUndoCallback = null;

  function hideActionToast() {
    if (actionToastTimer) {
      clearTimeout(actionToastTimer);
      actionToastTimer = null;
    }
    currentUndoCallback = null;
    if (actionToastEl) actionToastEl.classList.add('hidden');
  }

  function showActionToast({ message, undoLabel = 'เลิกทำ', onUndo = null, duration = 4500 }) {
    if (!actionToastEl || !actionToastMsgEl) return;
    if (actionToastTimer) {
      clearTimeout(actionToastTimer);
      actionToastTimer = null;
    }

    actionToastMsgEl.textContent = message || '';
    currentUndoCallback = typeof onUndo === 'function' ? onUndo : null;

    if (actionToastUndoBtnEl) {
      actionToastUndoBtnEl.textContent = undoLabel;
      actionToastUndoBtnEl.classList.toggle('hidden', !currentUndoCallback);
    }

    if (actionToastTimerWrapEl && actionToastTimerBarEl) {
      if (currentUndoCallback) {
        actionToastTimerWrapEl.classList.remove('hidden');
        actionToastTimerBarEl.style.transition = 'none';
        actionToastTimerBarEl.style.transform = 'scaleX(1)';
        void actionToastTimerBarEl.offsetWidth;
        actionToastTimerBarEl.style.transition = `transform ${duration}ms linear`;
        actionToastTimerBarEl.style.transform = 'scaleX(0)';
      } else {
        actionToastTimerWrapEl.classList.add('hidden');
      }
    }

    actionToastEl.classList.remove('hidden');
    actionToastTimer = setTimeout(() => {
      hideActionToast();
    }, duration);
  }

  window.showActionToast = showActionToast;

  if (actionToastUndoBtnEl) {
    actionToastUndoBtnEl.addEventListener('click', async () => {
      const fn = currentUndoCallback;
      hideActionToast();
      if (fn) await fn();
    });
  }

  if (actionToastCloseBtnEl) {
    actionToastCloseBtnEl.addEventListener('click', hideActionToast);
  }

  // Commit any pending soft-deletes if user closes or refreshes tab
  window.addEventListener('pagehide', () => {
    for (const [taskId, entry] of pendingDeletes.entries()) {
      clearTimeout(entry.timerId);
      pendingDeletes.delete(taskId);
      if (ApiClient.token) {
        fetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
          method: 'DELETE',
          keepalive: true,
          headers: { Authorization: `Bearer ${ApiClient.token}` }
        }).catch(() => {});
      }
    }
  });
  
  // Theme State
  let currentTheme = localStorage.getItem('todo_theme') || 'light';
  document.documentElement.setAttribute('data-theme', currentTheme);

  // Instantiations
  const confetti = new ConfettiEngine('confettiCanvas');
  const authManager = new AuthManager((newUser) => {
    currentUser = newUser;
    lastLoadedTasks = [];
    selectedSubjects.clear();
    refreshClassroomAccess();
    if (newUser) {
      renderTasks({ useCacheFirst: true });
    }
  });

  // DOM Elements
  const taskListEl = document.getElementById('taskList');
  const emptyStateEl = document.getElementById('emptyState');
  const searchInputEl = document.getElementById('searchInput');
  const clearSearchBtnEl = document.getElementById('clearSearchBtn');
  const filterPillsEl = document.getElementById('filterPills');
  const sortSelectEl = document.getElementById('sortSelect');
  const toggleThemeBtnEl = document.getElementById('toggleThemeBtn');
  const toggleSoundBtnEl = document.getElementById('toggleSoundBtn');

  // Sound & Theme Icon Sync (fixes stale icon state after page refresh)
  const SOUND_ON_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';
  const SOUND_OFF_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
  const THEME_SUN_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
  const THEME_MOON_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

  function syncSoundIcon() {
    if (!toggleSoundBtnEl || !window.soundEngine) return;
    toggleSoundBtnEl.innerHTML = window.soundEngine.enabled ? SOUND_ON_SVG : SOUND_OFF_SVG;
  }

  function syncThemeIcon() {
    if (!toggleThemeBtnEl) return;
    toggleThemeBtnEl.innerHTML = currentTheme === 'dark' ? THEME_SUN_SVG : THEME_MOON_SVG;
  }

  syncSoundIcon();
  syncThemeIcon();

  if (toggleSoundBtnEl) {
    toggleSoundBtnEl.addEventListener('click', () => {
      window.soundEngine.toggleSound();
      syncSoundIcon();
    });
  }

  // Task Modal Elements
  const taskModalEl = document.getElementById('taskModal');
  const openAddModalBtnEl = document.getElementById('openAddModalBtn');
  const desktopAddTaskBtnEl = document.getElementById('desktopAddTaskBtn');
  const closeTaskModalBtnEl = document.getElementById('closeTaskModalBtn');
  const cancelTaskBtnEl = document.getElementById('cancelTaskBtn');
  const taskFormEl = document.getElementById('taskForm');
  const modalTitleEl = document.getElementById('modalTitle');

  // Reset Data Modal Elements
  const resetConfirmModalEl = document.getElementById('resetConfirmModal');
  const openResetModalBtnEl = document.getElementById('openResetModalBtn');
  const profileResetTasksBtnEl = document.getElementById('profileResetTasksBtn');
  const closeResetModalBtnEl = document.getElementById('closeResetModalBtn');
  const cancelResetBtnEl = document.getElementById('cancelResetBtn');
  const confirmResetBtnEl = document.getElementById('confirmResetBtn');

  const taskIdInput = document.getElementById('taskId');
  const taskSubjectSelect = document.getElementById('taskSubject');
  const taskSubjectIconEl = document.getElementById('taskSubjectIcon');
  const taskTitleInput = document.getElementById('taskTitle');
  const taskDetailInput = document.getElementById('taskDetail');
  const taskDueDateInput = document.getElementById('taskDueDate');
  const taskDueTimeInput = document.getElementById('taskDueTime');

  function updateTaskSubjectLeadingIcon(val) {
    if (!taskSubjectIconEl) return;
    taskSubjectIconEl.innerHTML = SUBJECT_SELECT_ICONS[val] || SUBJECT_SELECT_ICONS.default;
  }

  // Custom Subject (อื่นๆ) Elements
  const customSubjectWrapperEl = document.getElementById('customSubjectWrapper');
  const customSubjectInputEl  = document.getElementById('customSubjectInput');
  const customSubjectSuggestEl = document.getElementById('customSubjectSuggestions');
  const CUSTOM_SUBJECT_KEY = 'todo_custom_subjects';

  /** Load saved custom subject history from localStorage */
  function loadCustomSubjectHistory() {
    try { return JSON.parse(localStorage.getItem(CUSTOM_SUBJECT_KEY) || '[]'); } catch { return []; }
  }

  /** Save a new custom subject into history (deduplicated, max 30 entries) */
  function saveCustomSubject(name) {
    name = name.trim();
    if (!name) return;
    let list = loadCustomSubjectHistory();
    list = list.filter(s => s.toLowerCase() !== name.toLowerCase()); // remove duplicate
    list.unshift(name); // add at front
    if (list.length > 30) list.length = 30;
    localStorage.setItem(CUSTOM_SUBJECT_KEY, JSON.stringify(list));
  }

  /** Render autocomplete suggestions filtered by current input */
  function renderCustomSuggestions(query) {
    if (!customSubjectSuggestEl) return;
    const history = loadCustomSubjectHistory();
    const q = query.trim().toLowerCase();
    const matches = q === ''
      ? history                                          // show all history when empty
      : history.filter(s => s.toLowerCase().includes(q) && s.toLowerCase() !== q);

    customSubjectSuggestEl.innerHTML = '';
    matches.forEach(name => {
      const li = document.createElement('li');
      li.innerHTML = `<span class="suggestion-icon">${SVG_ICONS.history}</span><span>${escapeHtml(name)}</span>`;
      li.addEventListener('mousedown', (e) => {
        e.preventDefault(); // prevent blur from firing first
        if (customSubjectInputEl) customSubjectInputEl.value = name;
        customSubjectSuggestEl.innerHTML = '';
      });
      customSubjectSuggestEl.appendChild(li);
    });
  }

  /** Show or hide the custom subject input based on dropdown value */
  function toggleCustomSubjectInput(value) {
    updateTaskSubjectLeadingIcon(value);
    const isOther = (value === 'ทั่วไป/อื่นๆ');
    if (customSubjectWrapperEl) {
      customSubjectWrapperEl.style.display = isOther ? 'block' : 'none';
    }
    if (isOther && customSubjectInputEl) {
      // Small delay so animation triggers each time
      setTimeout(() => customSubjectInputEl.focus(), 50);
      renderCustomSuggestions(customSubjectInputEl.value);
    } else {
      if (customSubjectSuggestEl) customSubjectSuggestEl.innerHTML = '';
    }
  }

  // Wire subject dropdown change
  if (taskSubjectSelect) {
    taskSubjectSelect.addEventListener('change', () => {
      toggleCustomSubjectInput(taskSubjectSelect.value);
    });
  }

  // Wire custom input: show suggestions as user types
  if (customSubjectInputEl) {
    customSubjectInputEl.addEventListener('input', () => {
      renderCustomSuggestions(customSubjectInputEl.value);
    });

    // Wire custom input: show suggestions on focus
    customSubjectInputEl.addEventListener('focus', () => {
      renderCustomSuggestions(customSubjectInputEl.value);
    });

    // Hide suggestions on blur (after mousedown suggestion is handled first)
    customSubjectInputEl.addEventListener('blur', () => {
      setTimeout(() => { 
        if (customSubjectSuggestEl) customSubjectSuggestEl.innerHTML = ''; 
      }, 150);
    });
  }

  // Counter Elements
  const countAllEl = document.getElementById('countAll');
  const countPendingEl = document.getElementById('countPending');
  const countUrgentEl = document.getElementById('countUrgent');
  const countCompletedEl = document.getElementById('countCompleted');

  // Progress Bar Elements
  const progressStatusTextEl = document.getElementById('progressStatusText');
  const progressPercentEl = document.getElementById('progressPercent');
  const progressBarFillEl = document.getElementById('progressBarFill');

  // --------------------------------------------------------------------------
  // Owner-Only Google Classroom True Auto-Sync (Refresh Token) + Course Picker
  // --------------------------------------------------------------------------
  const STARRED_COURSES_KEY = 'todo_classroom_starred_courses';
  const CLASSROOM_AUTO_SYNC_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
  let classroomAccessToken = null;
  let classroomCourses = [];
  let selectedCourseIds = new Set();
  let syncToastHideTimer = null;
  let isClassroomSyncRunning = false;
  let classroomAutoSyncTimer = null;
  let classroomState = {
    allowed: false,
    autoSyncSupported: false,
    connected: false,
    autoSync: false,
    starredCourses: [],
    lastSyncedAt: null
  };

  const classroomStatusDotEl = document.getElementById('classroomStatusDot');
  const classroomAutoSyncWrapEl = document.getElementById('classroomAutoSyncWrap');
  const classroomAutoSyncToggleEl = document.getElementById('classroomAutoSyncToggle');
  const classroomSyncMetaTextEl = document.getElementById('classroomSyncMetaText');

  const courseModalEl = document.getElementById('classroomCourseModal');
  const closeCourseModalBtnEl = document.getElementById('closeCourseModalBtn');
  const cancelCourseSyncBtnEl = document.getElementById('cancelCourseSyncBtn');
  const courseSearchInputEl = document.getElementById('courseSearchInput');
  const coursePickerListEl = document.getElementById('coursePickerList');
  const courseSelectedCountEl = document.getElementById('courseSelectedCount');
  const startClassroomSyncBtnEl = document.getElementById('startClassroomSyncBtn');
  const selectStarredCoursesBtnEl = document.getElementById('selectStarredCoursesBtn');
  const selectAllCoursesBtnEl = document.getElementById('selectAllCoursesBtn');
  const clearAllCoursesBtnEl = document.getElementById('clearAllCoursesBtn');

  const syncToastEl = document.getElementById('syncProgressToast');
  const syncToastIconEl = document.getElementById('syncToastIcon');
  const syncToastTitleEl = document.getElementById('syncToastTitle');
  const syncToastSubEl = document.getElementById('syncToastSub');
  const syncToastPercentEl = document.getElementById('syncToastPercent');
  const syncToastBarFillEl = document.getElementById('syncToastBarFill');
  const closeSyncToastBtnEl = document.getElementById('closeSyncToastBtn');

  const SYNC_ICON_SPIN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>';
  const SYNC_ICON_DONE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  const SYNC_ICON_ERR = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';

  function showSyncToast({ title, sub, percent, state = 'syncing' }) {
    if (!syncToastEl) return;
    if (syncToastHideTimer) {
      clearTimeout(syncToastHideTimer);
      syncToastHideTimer = null;
    }
    syncToastEl.classList.remove('hidden', 'is-syncing', 'is-done', 'is-error');
    syncToastEl.classList.add(state === 'done' ? 'is-done' : state === 'error' ? 'is-error' : 'is-syncing');
    if (syncToastIconEl) {
      syncToastIconEl.innerHTML = state === 'done' ? SYNC_ICON_DONE : state === 'error' ? SYNC_ICON_ERR : SYNC_ICON_SPIN;
    }
    if (syncToastTitleEl) syncToastTitleEl.textContent = title || '';
    if (syncToastSubEl) syncToastSubEl.textContent = sub || '';
    const clamped = Math.max(0, Math.min(100, Math.round(percent || 0)));
    if (syncToastPercentEl) syncToastPercentEl.textContent = `${clamped}%`;
    if (syncToastBarFillEl) syncToastBarFillEl.style.width = `${clamped}%`;
    if (closeSyncToastBtnEl) closeSyncToastBtnEl.classList.toggle('hidden', state === 'syncing');

    if (state === 'done') {
      syncToastHideTimer = setTimeout(() => {
        hideSyncToast();
      }, 4500);
    }
  }

  function hideSyncToast() {
    if (syncToastHideTimer) {
      clearTimeout(syncToastHideTimer);
      syncToastHideTimer = null;
    }
    if (syncToastEl) syncToastEl.classList.add('hidden');
  }

  if (closeSyncToastBtnEl) {
    closeSyncToastBtnEl.addEventListener('click', hideSyncToast);
  }

  function getStarredCourseIds() {
    if (Array.isArray(classroomState.starredCourses) && classroomState.starredCourses.length > 0) {
      return new Set(classroomState.starredCourses.map(c => c.id));
    }
    try {
      const arr = JSON.parse(localStorage.getItem(STARRED_COURSES_KEY) || '[]');
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  }

  function saveStarredCourseIds(idSet) {
    localStorage.setItem(STARRED_COURSES_KEY, JSON.stringify(Array.from(idSet)));
    if (classroomCourses.length > 0) {
      const starredObjs = classroomCourses
        .filter(c => idSet.has(c.id))
        .map(c => ({ id: c.id, name: c.name, section: c.section || '' }));
      classroomState.starredCourses = starredObjs;
      updateClassroomCardUI();
      if (classroomState.connected) {
        ApiClient.updateClassroomSettings({ starredCourses: starredObjs }).catch((err) => {
          console.error('Failed to persist starred courses:', err);
        });
      }
    }
  }

  function formatRelativeSyncTime(dateInput) {
    if (!dateInput) return 'ยังไม่เคยซิงค์';
    const ts = new Date(dateInput).getTime();
    if (!Number.isFinite(ts)) return 'ยังไม่เคยซิงค์';
    const diffMin = Math.floor((Date.now() - ts) / 60000);
    if (diffMin < 1) return 'เมื่อสักครู่';
    if (diffMin < 60) return `${diffMin} นาทีที่แล้ว`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} ชม. ที่แล้ว`;
    return `${Math.floor(diffHr / 24)} วันที่แล้ว`;
  }

  function updateClassroomCardUI() {
    const { autoSyncSupported, connected, autoSync, starredCourses, lastSyncedAt } = classroomState;

    if (classroomStatusDotEl) {
      classroomStatusDotEl.classList.toggle('connected', connected && !isClassroomSyncRunning);
      classroomStatusDotEl.classList.toggle('syncing', isClassroomSyncRunning);
    }

    if (classroomAutoSyncWrapEl) {
      classroomAutoSyncWrapEl.classList.toggle('hidden', !(connected && autoSyncSupported));
    }
    if (classroomAutoSyncToggleEl) {
      classroomAutoSyncToggleEl.checked = Boolean(autoSync);
    }

    document.querySelectorAll('.js-manage-classroom-courses').forEach(btn => {
      btn.classList.toggle('hidden', !(connected && autoSyncSupported));
    });

    if (classroomSyncMetaTextEl) {
      if (isClassroomSyncRunning) {
        classroomSyncMetaTextEl.textContent = 'กำลังซิงค์วิชาติดดาว...';
      } else if (connected && autoSyncSupported) {
        const count = Array.isArray(starredCourses) ? starredCourses.length : 0;
        if (count === 0) {
          classroomSyncMetaTextEl.textContent = 'เชื่อมต่อแล้ว • กดตั้งค่าเพื่อเลือกวิชาติดดาว';
        } else {
          const modeLabel = autoSync ? 'อัตโนมัติเปิดอยู่' : 'อัตโนมัติปิดอยู่';
          classroomSyncMetaTextEl.textContent = `${modeLabel} • ${count} วิชา • ${formatRelativeSyncTime(lastSyncedAt)}`;
        }
      } else if (autoSyncSupported) {
        classroomSyncMetaTextEl.textContent = 'เชื่อมต่อครั้งเดียวเพื่อซิงค์อัตโนมัติทุก 15 นาที';
      } else {
        classroomSyncMetaTextEl.textContent = 'ดึงรายการการบ้านจาก Google Classroom';
      }
    }

    if (!isClassroomSyncRunning) {
      document.querySelectorAll('.js-sync-classroom').forEach(btn => {
        const textEl = btn.querySelector('.sync-btn-text');
        if (!textEl) return;
        const isInline = btn.classList.contains('btn-classroom-inline');
        if (connected && autoSyncSupported) {
          textEl.textContent = isInline ? 'ซิงค์ทันที' : 'ซิงค์ตอนนี้';
        } else if (autoSyncSupported) {
          textEl.textContent = isInline ? 'เชื่อม Classroom' : 'เชื่อมต่อซิงค์อัตโนมัติ';
        } else {
          textEl.textContent = isInline ? 'ซิงค์ Classroom' : 'ซิงค์ Google Classroom';
        }
        btn.dataset.originalLabel = textEl.textContent;
      });
    }
  }

  function updateCourseSelectionUI() {
    const count = selectedCourseIds.size;
    if (courseSelectedCountEl) {
      courseSelectedCountEl.textContent = `เลือกแล้ว ${count} จาก ${classroomCourses.length} วิชา`;
    }
    if (startClassroomSyncBtnEl) {
      startClassroomSyncBtnEl.disabled = count === 0;
      startClassroomSyncBtnEl.textContent = `เริ่มซิงค์ (${count} วิชา)`;
    }
  }

  function renderCoursePickerList() {
    if (!coursePickerListEl) return;
    const query = (courseSearchInputEl?.value || '').trim().toLowerCase();
    const starredSet = getStarredCourseIds();

    const filtered = classroomCourses.filter(c => {
      if (!query) return true;
      return c.name.toLowerCase().includes(query) || (c.section || '').toLowerCase().includes(query);
    });

    const starredCourses = filtered.filter(c => starredSet.has(c.id));
    const otherCourses = filtered.filter(c => !starredSet.has(c.id));

    const buildRow = (course, isStarred) => {
      const isChecked = selectedCourseIds.has(course.id);
      const cIdx = getSubjectColorIndex(course.name);
      return `
        <div class="course-item-row ${isChecked ? 'selected' : ''}" data-course-id="${escapeHtml(course.id)}">
          <label class="course-item-label">
            <input type="checkbox" class="course-checkbox" value="${escapeHtml(course.id)}" ${isChecked ? 'checked' : ''}>
            <span class="subj-dot subj-dot-${cIdx}" aria-hidden="true"></span>
            <div class="course-item-info">
              <span class="course-item-name" title="${escapeHtml(course.name)}">${escapeHtml(course.name)}</span>
              ${course.section ? `<span class="course-item-section">${escapeHtml(course.section)}</span>` : ''}
            </div>
          </label>
          <button type="button" class="course-star-btn ${isStarred ? 'starred' : ''}" data-star-id="${escapeHtml(course.id)}" title="${isStarred ? 'เอาออกจากวิชาติดดาว' : 'เพิ่มเป็นวิชาติดดาว (รายการโปรด)'}">
            ${isStarred ? SVG_ICONS.starFilled : SVG_ICONS.starOutline}
          </button>
        </div>
      `;
    };

    const starredSectionHTML = `
      <div class="course-section">
        <div class="course-section-header">
          <span class="course-section-label"><span style="color:#F59E0B;display:inline-flex;">${SVG_ICONS.starFilled}</span> วิชาติดดาว (รายการโปรด)</span>
          <span class="course-section-pill">${starredCourses.length} วิชา</span>
        </div>
        ${starredCourses.length > 0
          ? `<div class="course-section-grid">${starredCourses.map(c => buildRow(c, true)).join('')}</div>`
          : `<div class="course-section-empty">ยังไม่มีวิชาติดดาว — กดไอคอนดาว ${SVG_ICONS.starInline} ด้านขวาของวิชาที่เรียนเทอมนี้เพื่อปักหมุดไว้ด้านบน</div>`}
      </div>
    `;

    const allSectionHTML = `
      <div class="course-section">
        <div class="course-section-header">
          <span class="course-section-label">${SVG_ICONS.book} วิชาทั้งหมด</span>
          <span class="course-section-pill">${otherCourses.length} วิชา</span>
        </div>
        ${otherCourses.length > 0
          ? `<div class="course-section-grid">${otherCourses.map(c => buildRow(c, false)).join('')}</div>`
          : '<div class="course-section-empty">ไม่พบรายวิชาเพิ่มเติม</div>'}
      </div>
    `;

    coursePickerListEl.innerHTML = starredSectionHTML + allSectionHTML;

    // Bind checkbox & star buttons
    coursePickerListEl.querySelectorAll('.course-checkbox').forEach(cb => {
      cb.addEventListener('change', (e) => {
        const id = e.target.value;
        const row = e.target.closest('.course-item-row');
        if (e.target.checked) {
          selectedCourseIds.add(id);
          if (row) row.classList.add('selected');
        } else {
          selectedCourseIds.delete(id);
          if (row) row.classList.remove('selected');
        }
        updateCourseSelectionUI();
      });
    });

    coursePickerListEl.querySelectorAll('.course-star-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.starId;
        const currentStarred = getStarredCourseIds();
        if (currentStarred.has(id)) {
          currentStarred.delete(id);
        } else {
          currentStarred.add(id);
          selectedCourseIds.add(id);
        }
        saveStarredCourseIds(currentStarred);
        renderCoursePickerList();
        updateCourseSelectionUI();
      });
    });

    updateCourseSelectionUI();
  }

  function openCoursePickerModal(courses) {
    classroomCourses = courses || [];
    const starredSet = getStarredCourseIds();
    // Auto-migrate existing localStorage starred courses to MongoDB if DB list is still empty
    if (classroomState.connected && (!classroomState.starredCourses || classroomState.starredCourses.length === 0) && starredSet.size > 0) {
      saveStarredCourseIds(starredSet);
    }
    // Pre-select starred courses if any exist (user can freely adjust every time)
    selectedCourseIds = new Set(
      classroomCourses.filter(c => starredSet.has(c.id)).map(c => c.id)
    );
    if (courseSearchInputEl) courseSearchInputEl.value = '';
    renderCoursePickerList();
    if (courseModalEl) courseModalEl.classList.add('active');
  }

  function closeCoursePickerModal() {
    if (courseModalEl) courseModalEl.classList.remove('active');
  }

  if (closeCourseModalBtnEl) closeCourseModalBtnEl.addEventListener('click', closeCoursePickerModal);
  if (cancelCourseSyncBtnEl) cancelCourseSyncBtnEl.addEventListener('click', closeCoursePickerModal);
  if (courseModalEl) {
    courseModalEl.addEventListener('click', (e) => {
      if (e.target === courseModalEl) closeCoursePickerModal();
    });
  }
  if (courseSearchInputEl) {
    courseSearchInputEl.addEventListener('input', renderCoursePickerList);
  }
  if (selectStarredCoursesBtnEl) {
    selectStarredCoursesBtnEl.addEventListener('click', () => {
      const starredSet = getStarredCourseIds();
      selectedCourseIds = new Set(
        classroomCourses.filter(c => starredSet.has(c.id)).map(c => c.id)
      );
      renderCoursePickerList();
    });
  }
  if (selectAllCoursesBtnEl) {
    selectAllCoursesBtnEl.addEventListener('click', () => {
      const query = (courseSearchInputEl?.value || '').trim().toLowerCase();
      classroomCourses.forEach(c => {
        if (!query || c.name.toLowerCase().includes(query) || (c.section || '').toLowerCase().includes(query)) {
          selectedCourseIds.add(c.id);
        }
      });
      renderCoursePickerList();
    });
  }
  if (clearAllCoursesBtnEl) {
    clearAllCoursesBtnEl.addEventListener('click', () => {
      selectedCourseIds.clear();
      renderCoursePickerList();
    });
  }

  if (startClassroomSyncBtnEl) {
    startClassroomSyncBtnEl.addEventListener('click', async () => {
      const chosenCourses = classroomCourses.filter(c => selectedCourseIds.has(c.id));
      const canUseStoredToken = classroomState.connected && classroomState.autoSyncSupported;
      if (chosenCourses.length === 0 || (!classroomAccessToken && !canUseStoredToken)) return;

      // Always ensure Auto-Sync has saved courses in MongoDB when starting sync
      if (canUseStoredToken) {
        const currentStarredSet = getStarredCourseIds();
        const coursesToPersist = currentStarredSet.size > 0
          ? classroomCourses.filter(c => currentStarredSet.has(c.id))
          : chosenCourses;
        const persistIds = new Set(coursesToPersist.map(c => c.id));
        saveStarredCourseIds(persistIds);
      }

      const token = classroomAccessToken || null;
      closeCoursePickerModal();
      setClassroomSyncLoading(true);

      let totalAdded = 0;
      let totalUpdated = 0;
      let failedCount = 0;
      const total = chosenCourses.length;

      showSyncToast({
        title: 'กำลังซิงค์ข้อมูลจาก Google Classroom',
        sub: `กำลังเตรียมซิงค์ ${total} วิชา...`,
        percent: 5,
        state: 'syncing'
      });

      try {
        const CONCURRENCY = 3;
        let completedCourses = 0;
        let nextIndex = 0;

        async function worker() {
          while (nextIndex < total) {
            const idx = nextIndex++;
            const course = chosenCourses[idx];
            showSyncToast({
              title: `กำลังซิงค์ข้อมูล (${completedCourses + 1}/${total} วิชา)`,
              sub: course.name,
              percent: Math.round(5 + (completedCourses / total) * 88),
              state: 'syncing'
            });

            try {
              const res = await ApiClient.syncClassroom(token, { id: course.id, name: course.name });
              totalAdded += res.added || 0;
              totalUpdated += res.updated || 0;
              if (res.lastSyncedAt) classroomState.lastSyncedAt = res.lastSyncedAt;
            } catch (courseErr) {
              console.error(`Failed syncing course ${course.name}:`, courseErr);
              failedCount++;
            }

            completedCourses++;
            showSyncToast({
              title: `กำลังซิงค์ข้อมูล (${completedCourses}/${total} วิชา)`,
              sub: course.name,
              percent: Math.round(5 + (completedCourses / total) * 88),
              state: 'syncing'
            });
          }
        }

        const workers = [];
        for (let w = 0; w < Math.min(CONCURRENCY, total); w++) {
          workers.push(worker());
        }
        await Promise.all(workers);

        showSyncToast({
          title: 'กำลังอัปเดตหน้าจอ...',
          sub: 'จัดเรียงรายการงานล่าสุด',
          percent: 96,
          state: 'syncing'
        });

        classroomState.lastSyncedAt = classroomState.lastSyncedAt || new Date().toISOString();
        await renderTasks({ useCacheFirst: false });

        showSyncToast({
          title: 'ซิงค์ Google Classroom เสร็จสมบูรณ์!',
          sub: `ซิงค์ ${total - failedCount}/${total} วิชา • เพิ่มใหม่ ${totalAdded} งาน • อัปเดต ${totalUpdated} งาน`,
          percent: 100,
          state: 'done'
        });
      } catch (err) {
        showSyncToast({
          title: 'เกิดข้อผิดพลาดในการซิงค์',
          sub: err.message || 'กรุณาลองใหม่อีกครั้ง',
          percent: 100,
          state: 'error'
        });
      } finally {
        classroomAccessToken = null;
        setClassroomSyncLoading(false);
        updateClassroomCardUI();
      }
    });
  }

  function scheduleClassroomAutoSyncTimer() {
    if (classroomAutoSyncTimer) {
      clearInterval(classroomAutoSyncTimer);
      classroomAutoSyncTimer = null;
    }
    if (classroomState.allowed && classroomState.connected && classroomState.autoSync) {
      classroomAutoSyncTimer = setInterval(() => {
        if (!document.hidden) {
          maybeRunSilentAutoSync();
        }
      }, CLASSROOM_AUTO_SYNC_INTERVAL_MS);
    }
  }

  async function runAutoSyncNow({ silent = false } = {}) {
    if (isClassroomSyncRunning || !currentUser || !ApiClient.isLoggedIn()) return;
    if (!classroomState.connected || !classroomState.autoSyncSupported) return;

    const coursesToSync = classroomState.starredCourses || [];
    if (coursesToSync.length === 0) {
      if (!silent) {
        openManagedCoursePicker();
      }
      return;
    }

    setClassroomSyncLoading(true);
    if (!silent) {
      showSyncToast({
        title: `กำลังซิงค์ ${coursesToSync.length} วิชาติดดาว...`,
        sub: 'ดึงงานล่าสุดจาก Google Classroom',
        percent: 35,
        state: 'syncing'
      });
    }

    try {
      const res = await ApiClient.autoSyncClassroom();
      if (res.needsCourseSelection) {
        if (!silent) {
          hideSyncToast();
          openManagedCoursePicker();
        }
        return;
      }

      classroomState.lastSyncedAt = res.lastSyncedAt || new Date().toISOString();
      const added = res.added || 0;
      const updated = res.updated || 0;

      if (added > 0 || updated > 0 || !silent) {
        await renderTasks({ useCacheFirst: false });
      }

      if (!silent) {
        showSyncToast({
          title: 'ซิงค์ Google Classroom เสร็จสมบูรณ์!',
          sub: `ซิงค์ ${res.coursesCount || coursesToSync.length} วิชา • เพิ่มใหม่ ${added} งาน • อัปเดต ${updated} งาน`,
          percent: 100,
          state: 'done'
        });
      } else if (added > 0 || updated > 0) {
        showActionToast({
          message: `ซิงค์ Classroom อัตโนมัติ: เพิ่มใหม่ ${added} • อัปเดต ${updated} งาน`,
          duration: 4000
        });
      }
    } catch (err) {
      console.error('Auto-sync failed:', err);
      if (err && err.needsReconnect) {
        classroomState.connected = false;
        if (classroomAutoSyncTimer) {
          clearInterval(classroomAutoSyncTimer);
          classroomAutoSyncTimer = null;
        }
        if (!silent) {
          showSyncToast({
            title: 'สิทธิ์ Google Classroom หมดอายุ',
            sub: 'กรุณากด "เชื่อมต่อซิงค์อัตโนมัติ" อีกครั้ง',
            percent: 100,
            state: 'error'
          });
        } else {
          showActionToast({
            message: 'สิทธิ์ Google Classroom หมดอายุ กรุณากดเชื่อมต่อใหม่',
            duration: 4500
          });
        }
      } else if (!silent) {
        showSyncToast({
          title: 'ซิงค์ข้อมูลไม่สำเร็จ',
          sub: err.message || 'กรุณาลองใหม่อีกครั้ง',
          percent: 100,
          state: 'error'
        });
      }
    } finally {
      setClassroomSyncLoading(false);
      updateClassroomCardUI();
    }
  }

  function maybeRunSilentAutoSync() {
    if (!currentUser || !ApiClient.isLoggedIn()) return;
    if (!classroomState.allowed || !classroomState.connected || !classroomState.autoSync) return;
    if (!Array.isArray(classroomState.starredCourses) || classroomState.starredCourses.length === 0) return;
    if (isClassroomSyncRunning) return;

    const lastTs = classroomState.lastSyncedAt ? new Date(classroomState.lastSyncedAt).getTime() : 0;
    if (lastTs && Date.now() - lastTs < CLASSROOM_AUTO_SYNC_INTERVAL_MS) {
      updateClassroomCardUI();
      return;
    }

    runAutoSyncNow({ silent: true });
  }

  async function refreshClassroomAccess() {
    const wrappers = document.querySelectorAll('.classroom-sync-wrapper');
    if (!currentUser || !ApiClient.isLoggedIn()) {
      classroomState.allowed = false;
      classroomState.connected = false;
      if (classroomAutoSyncTimer) {
        clearInterval(classroomAutoSyncTimer);
        classroomAutoSyncTimer = null;
      }
      wrappers.forEach(el => el.classList.add('hidden'));
      return;
    }

    const status = await ApiClient.getClassroomStatus();
    classroomState = {
      allowed: Boolean(status && status.allowed),
      autoSyncSupported: Boolean(status && status.autoSyncSupported),
      connected: Boolean(status && status.connected),
      autoSync: Boolean(status && status.autoSync),
      starredCourses: Array.isArray(status?.starredCourses) ? status.starredCourses : [],
      lastSyncedAt: status?.lastSyncedAt || null
    };

    wrappers.forEach(el => {
      el.classList.toggle('hidden', !classroomState.allowed);
    });

    updateClassroomCardUI();
    scheduleClassroomAutoSyncTimer();

    if (classroomState.allowed && classroomState.connected && classroomState.autoSync) {
      maybeRunSilentAutoSync();
    }
  }

  function setClassroomSyncLoading(isLoading) {
    isClassroomSyncRunning = isLoading;
    document.querySelectorAll('.js-sync-classroom').forEach(btn => {
      btn.disabled = isLoading;
      btn.classList.toggle('is-loading', isLoading);
      const textEl = btn.querySelector('.sync-btn-text');
      if (textEl) {
        if (isLoading) {
          if (!btn.dataset.originalLabel) btn.dataset.originalLabel = textEl.textContent;
          textEl.textContent = 'กำลังซิงค์...';
        } else if (btn.dataset.originalLabel) {
          textEl.textContent = btn.dataset.originalLabel;
        }
      }
    });
    updateClassroomCardUI();
  }

  async function openManagedCoursePicker() {
    if (!currentUser || !ApiClient.isLoggedIn()) return;
    setClassroomSyncLoading(true);
    showSyncToast({
      title: 'กำลังโหลดรายชื่อวิชา...',
      sub: 'ดึงรายชื่อชั้นเรียนจาก Google Classroom',
      percent: 25,
      state: 'syncing'
    });

    try {
      const data = await ApiClient.getClassroomCourses();
      hideSyncToast();
      if (!data.courses || data.courses.length === 0) {
        showSyncToast({
          title: 'ไม่พบรายวิชาที่เปิดอยู่',
          sub: 'ไม่มีชั้นเรียนสถานะ Active ในบัญชีนี้',
          percent: 100,
          state: 'done'
        });
        return;
      }
      openCoursePickerModal(data.courses);
    } catch (err) {
      if (err && err.needsReconnect) {
        classroomState.connected = false;
        hideSyncToast();
        connectClassroomAutoSync();
      } else {
        showSyncToast({
          title: 'ดึงรายชื่อวิชาไม่สำเร็จ',
          sub: err.message || 'กรุณาลองใหม่อีกครั้ง',
          percent: 100,
          state: 'error'
        });
      }
    } finally {
      setClassroomSyncLoading(false);
    }
  }

  function connectClassroomAutoSync() {
    const clientId = authManager.googleClientId || window.GOOGLE_CLIENT_ID || '';
    if (!clientId) {
      showActionToast({ message: 'ยังไม่ได้ตั้งค่า GOOGLE_CLIENT_ID', duration: 3500 });
      return;
    }
    if (!(window.google && window.google.accounts && window.google.accounts.oauth2 && window.google.accounts.oauth2.initCodeClient)) {
      showActionToast({ message: 'ระบบ Google SDK ยังโหลดไม่เสร็จ กรุณาลองใหม่อีกครั้ง', duration: 3500 });
      return;
    }

    const codeClient = window.google.accounts.oauth2.initCodeClient({
      client_id: clientId,
      scope: 'https://www.googleapis.com/auth/classroom.courses.readonly https://www.googleapis.com/auth/classroom.student-submissions.me.readonly',
      ux_mode: 'popup',
      hint: currentUser.email || '',
      callback: async (response) => {
        if (response && response.error) {
          showSyncToast({
            title: 'ไม่สามารถเชื่อมต่อ Google Classroom ได้',
            sub: response.error,
            percent: 100,
            state: 'error'
          });
          return;
        }
        if (!response || !response.code) return;

        setClassroomSyncLoading(true);
        showSyncToast({
          title: 'กำลังเชื่อมต่อซิงค์อัตโนมัติ...',
          sub: 'บันทึกสิทธิ์และโหลดรายชื่อวิชา',
          percent: 30,
          state: 'syncing'
        });

        try {
          const data = await ApiClient.connectClassroom(response.code);
          classroomState.connected = true;
          classroomState.autoSync = Boolean(data.autoSync);
          classroomState.starredCourses = Array.isArray(data.starredCourses) ? data.starredCourses : [];
          classroomState.lastSyncedAt = data.lastSyncedAt || null;

          const activeCourses = Array.isArray(data.courses) ? data.courses : [];
          classroomCourses = activeCourses;

          // Migrate existing localStorage starred IDs into MongoDB automatically on first connect
          if (classroomState.starredCourses.length === 0 && activeCourses.length > 0) {
            let localStarred = [];
            try {
              localStarred = JSON.parse(localStorage.getItem(STARRED_COURSES_KEY) || '[]');
            } catch {
              localStarred = [];
            }
            if (Array.isArray(localStarred) && localStarred.length > 0) {
              const localSet = new Set(localStarred);
              const migrated = activeCourses
                .filter(c => localSet.has(c.id))
                .map(c => ({ id: c.id, name: c.name, section: c.section || '' }));
              if (migrated.length > 0) {
                classroomState.starredCourses = migrated;
                await ApiClient.updateClassroomSettings({ starredCourses: migrated, autoSync: true });
              }
            }
          }

          hideSyncToast();
          setClassroomSyncLoading(false);
          updateClassroomCardUI();
          scheduleClassroomAutoSyncTimer();

          if (classroomState.starredCourses.length > 0) {
            showActionToast({
              message: `เชื่อมต่อซิงค์อัตโนมัติสำเร็จ (${classroomState.starredCourses.length} วิชาติดดาว)`,
              duration: 3500
            });
            runAutoSyncNow({ silent: false });
          } else if (activeCourses.length > 0) {
            showActionToast({
              message: 'เชื่อมต่อสำเร็จ! กดดาวเลือกวิชาที่ต้องการให้ซิงค์อัตโนมัติได้เลย',
              duration: 4500
            });
            openCoursePickerModal(activeCourses);
          }
        } catch (err) {
          setClassroomSyncLoading(false);
          showSyncToast({
            title: 'เชื่อมต่อซิงค์อัตโนมัติไม่สำเร็จ',
            sub: err.message || 'กรุณาตรวจสอบการตั้งค่า GOOGLE_CLIENT_SECRET',
            percent: 100,
            state: 'error'
          });
        }
      }
    });

    codeClient.requestCode();
  }

  function handleClassroomSync() {
    if (!currentUser || !ApiClient.isLoggedIn()) return;

    // Mode 1: True Auto-Sync already connected -> sync starred courses immediately in 1 click!
    if (classroomState.autoSyncSupported && classroomState.connected) {
      runAutoSyncNow({ silent: false });
      return;
    }

    // Mode 2: Server supports True Auto-Sync -> connect once with Authorization Code flow
    if (classroomState.autoSyncSupported) {
      connectClassroomAutoSync();
      return;
    }

    // Mode 3: Fallback to manual token flow when GOOGLE_CLIENT_SECRET is not configured yet
    const clientId = authManager.googleClientId || window.GOOGLE_CLIENT_ID || '';
    if (!clientId) {
      showActionToast({ message: 'ยังไม่ได้ตั้งค่า GOOGLE_CLIENT_ID', duration: 3500 });
      return;
    }

    if (!(window.google && window.google.accounts && window.google.accounts.oauth2)) {
      showActionToast({ message: 'ระบบ Google SDK ยังโหลดไม่เสร็จ กรุณาลองใหม่อีกครั้ง', duration: 3500 });
      return;
    }

    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: 'https://www.googleapis.com/auth/classroom.courses.readonly https://www.googleapis.com/auth/classroom.student-submissions.me.readonly',
      hint: currentUser.email || '',
      callback: async (tokenResponse) => {
        if (tokenResponse && tokenResponse.error) {
          showSyncToast({
            title: 'ไม่สามารถเชื่อมต่อ Google Classroom ได้',
            sub: tokenResponse.error,
            percent: 100,
            state: 'error'
          });
          return;
        }
        if (!tokenResponse || !tokenResponse.access_token) return;

        classroomAccessToken = tokenResponse.access_token;
        setClassroomSyncLoading(true);
        showSyncToast({
          title: 'กำลังโหลดรายชื่อวิชา...',
          sub: 'ดึงรายชื่อชั้นเรียนจาก Google Classroom',
          percent: 15,
          state: 'syncing'
        });

        try {
          const data = await ApiClient.getClassroomCourses(classroomAccessToken);
          hideSyncToast();
          if (!data.courses || data.courses.length === 0) {
            showSyncToast({
              title: 'ไม่พบรายวิชาที่เปิดอยู่',
              sub: 'ไม่มีชั้นเรียนสถานะ Active ในบัญชีนี้',
              percent: 100,
              state: 'done'
            });
            return;
          }
          openCoursePickerModal(data.courses);
        } catch (err) {
          showSyncToast({
            title: 'ดึงรายชื่อวิชาไม่สำเร็จ',
            sub: err.message || 'กรุณาตรวจสอบสิทธิ์บัญชีมหาวิทยาลัย',
            percent: 100,
            state: 'error'
          });
        } finally {
          setClassroomSyncLoading(false);
        }
      }
    });

    tokenClient.requestAccessToken({ prompt: '' });
  }

  document.querySelectorAll('.js-manage-classroom-courses').forEach(btn => {
    btn.addEventListener('click', openManagedCoursePicker);
  });

  if (classroomAutoSyncToggleEl) {
    classroomAutoSyncToggleEl.addEventListener('change', async (e) => {
      const enabled = e.target.checked;
      classroomState.autoSync = enabled;
      updateClassroomCardUI();
      scheduleClassroomAutoSyncTimer();
      try {
        await ApiClient.updateClassroomSettings({ autoSync: enabled });
        showActionToast({
          message: enabled ? 'เปิดการซิงค์ Google Classroom อัตโนมัติแล้ว' : 'ปิดการซิงค์อัตโนมัติชั่วคราว',
          duration: 2800
        });
        if (enabled) maybeRunSilentAutoSync();
      } catch (err) {
        classroomState.autoSync = !enabled;
        updateClassroomCardUI();
        showActionToast({ message: 'ไม่สามารถบันทึกการตั้งค่าได้', duration: 3200 });
      }
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      maybeRunSilentAutoSync();
    }
  });

  document.querySelectorAll('.js-sync-classroom').forEach(btn => {
    btn.addEventListener('click', handleClassroomSync);
  });

  // --------------------------------------------------------------------------
  // Subject Picker & Active Pinned Subject Tabs (Directly below Search Bar)
  // --------------------------------------------------------------------------
  const subjectFilterSectionEl = document.getElementById('subjectFilterSection');
  const selectedSubjectTabsEl = document.getElementById('selectedSubjectTabs');
  const subjectTagTriggerBtnEl = document.getElementById('subjectTagTriggerBtn');
  const subjectTagTriggerTextEl = document.getElementById('subjectTagTriggerText');
  const subjectTagPopoverEl = document.getElementById('subjectTagPopover');
  const subjectPopoverSearchEl = document.getElementById('subjectPopoverSearch');
  const popoverSubjectListEl = document.getElementById('popoverSubjectList');

  // Remove Subject Confirmation Modal Elements
  const removeSubjectModalEl = document.getElementById('removeSubjectModal');
  const removeSubjectPreviewNameEl = document.getElementById('removeSubjectPreviewName');
  const closeRemoveSubjectModalBtnEl = document.getElementById('closeRemoveSubjectModalBtn');
  const cancelRemoveSubjectBtnEl = document.getElementById('cancelRemoveSubjectBtn');
  const confirmRemoveSubjectBtnEl = document.getElementById('confirmRemoveSubjectBtn');
  let pendingRemoveSubject = null;

  function closeSubjectPopover() {
    if (subjectTagPopoverEl) subjectTagPopoverEl.classList.add('hidden');
    if (subjectTagTriggerBtnEl) subjectTagTriggerBtnEl.setAttribute('aria-expanded', 'false');
  }

  function openRemoveSubjectModal(subjectName) {
    if (!removeSubjectModalEl || !subjectName) return;
    pendingRemoveSubject = subjectName;
    if (removeSubjectPreviewNameEl) {
      const cIdx = getSubjectColorIndex(subjectName);
      removeSubjectPreviewNameEl.innerHTML = `<span class="subj-dot subj-dot-${cIdx}"></span><span>${escapeHtml(subjectName)}</span>`;
    }
    removeSubjectModalEl.classList.add('active');
  }

  function closeRemoveSubjectModal() {
    pendingRemoveSubject = null;
    if (removeSubjectModalEl) removeSubjectModalEl.classList.remove('active');
  }

  if (closeRemoveSubjectModalBtnEl) closeRemoveSubjectModalBtnEl.addEventListener('click', closeRemoveSubjectModal);
  if (cancelRemoveSubjectBtnEl) cancelRemoveSubjectBtnEl.addEventListener('click', closeRemoveSubjectModal);
  if (removeSubjectModalEl) {
    removeSubjectModalEl.addEventListener('click', (e) => {
      if (e.target === removeSubjectModalEl) closeRemoveSubjectModal();
    });
  }
  if (confirmRemoveSubjectBtnEl) {
    confirmRemoveSubjectBtnEl.addEventListener('click', () => {
      if (pendingRemoveSubject) {
        selectedSubjects.delete(pendingRemoveSubject);
      }
      closeRemoveSubjectModal();
      renderTasksFromCache();
    });
  }

  function getStatusFilteredTasks(tasks) {
    return tasks.filter(task => {
      if (currentFilter === 'pending') return task.status === 'pending';
      if (currentFilter === 'completed') return task.status === 'completed';
      if (currentFilter === 'urgent') return task.status === 'pending' && (task.priority === 'high' || isOverdueOrToday(task.dueDate));
      return true;
    });
  }

  function getSubjectCounts(tasks) {
    const statusFiltered = getStatusFilteredTasks(tasks);
    const map = new Map();
    for (const t of statusFiltered) {
      const subj = (t.subject || 'ทั่วไป/อื่นๆ').trim();
      map.set(subj, (map.get(subj) || 0) + 1);
    }
    // Ensure subjects that exist in other status tabs also appear in the picker
    for (const t of tasks) {
      const subj = (t.subject || 'ทั่วไป/อื่นๆ').trim();
      if (!map.has(subj)) map.set(subj, 0);
    }
    for (const s of selectedSubjects) {
      if (!map.has(s)) map.set(s, 0);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'th'));
  }

  function renderSubjectPopoverList() {
    if (!popoverSubjectListEl) return;
    const entries = getSubjectCounts(lastLoadedTasks);
    const q = (subjectPopoverSearchEl?.value || '').trim().toLowerCase();
    const filteredEntries = entries.filter(([name]) => !q || name.toLowerCase().includes(q));

    if (filteredEntries.length === 0) {
      popoverSubjectListEl.innerHTML = '<div class="course-section-empty">ไม่พบรายวิชา</div>';
      return;
    }

    popoverSubjectListEl.innerHTML = filteredEntries.map(([name, count]) => {
      const isSelected = selectedSubjects.has(name);
      const cIdx = getSubjectColorIndex(name);
      return `
        <button type="button" class="popover-subject-option ${isSelected ? 'is-selected' : ''}" data-subject="${escapeHtml(name)}">
          <span class="popover-subject-left">
            <span class="subj-dot subj-dot-${cIdx}"></span>
            <span class="popover-subject-name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>
          </span>
          <span class="popover-subject-right">
            ${isSelected ? `<span class="popover-selected-badge">${SVG_ICONS.check} เลือกอยู่</span>` : ''}
            <span class="subject-pill-count">${count}</span>
          </span>
        </button>
      `;
    }).join('');

    popoverSubjectListEl.querySelectorAll('.popover-subject-option').forEach(btn => {
      btn.addEventListener('click', () => {
        const subj = btn.dataset.subject;
        if (!subj) return;
        // Immediately pin subject next to "เลือกวิชา" and pop out of the picker
        selectedSubjects.add(subj);
        closeSubjectPopover();
        renderTasksFromCache();
      });
    });
  }

  function renderSubjectFilterBar(tasks) {
    if (!subjectFilterSectionEl) return;
    if (!tasks || tasks.length === 0) {
      subjectFilterSectionEl.classList.add('hidden');
      return;
    }
    subjectFilterSectionEl.classList.remove('hidden');

    // Prune subjects that no longer exist in all tasks
    const existingSet = new Set(tasks.map(t => (t.subject || 'ทั่วไป/อื่นๆ').trim()));
    for (const s of Array.from(selectedSubjects)) {
      if (!existingSet.has(s)) selectedSubjects.delete(s);
    }

    const entries = getSubjectCounts(tasks);
    const countMap = new Map(entries);

    if (subjectTagTriggerBtnEl && subjectTagTriggerTextEl) {
      const hasSel = selectedSubjects.size > 0;
      subjectTagTriggerBtnEl.classList.toggle('has-selection', hasSel);
      subjectTagTriggerTextEl.textContent = 'เลือกวิชา';
    }

    if (selectedSubjectTabsEl) {
      if (selectedSubjects.size === 0) {
        selectedSubjectTabsEl.innerHTML = '';
      } else {
        selectedSubjectTabsEl.innerHTML = Array.from(selectedSubjects).map(name => {
          const count = countMap.get(name) ?? 0;
          return `
            <button type="button" class="selected-subject-chip" data-subject="${escapeHtml(name)}" title="คลิกเพื่อเอาวิชา ${escapeHtml(name)} ออกจากแท็บ">
              <span class="subj-dot"></span>
              <span class="selected-subject-name">${escapeHtml(name)}</span>
              <span class="selected-subject-count">${count}</span>
              <span class="selected-subject-remove-hint" aria-hidden="true">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </span>
            </button>
          `;
        }).join('');

        selectedSubjectTabsEl.querySelectorAll('.selected-subject-chip').forEach(chip => {
          chip.addEventListener('click', () => {
            const subj = chip.dataset.subject;
            if (subj) openRemoveSubjectModal(subj);
          });
        });
      }
    }

    if (subjectTagPopoverEl && !subjectTagPopoverEl.classList.contains('hidden')) {
      renderSubjectPopoverList();
    }
  }

  if (subjectTagTriggerBtnEl && subjectTagPopoverEl) {
    subjectTagTriggerBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = subjectTagPopoverEl.classList.contains('hidden');
      subjectTagPopoverEl.classList.toggle('hidden', !willOpen);
      subjectTagTriggerBtnEl.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) {
        if (subjectPopoverSearchEl) subjectPopoverSearchEl.value = '';
        renderSubjectPopoverList();
        if (subjectPopoverSearchEl) subjectPopoverSearchEl.focus();
      }
    });

    document.addEventListener('click', (e) => {
      if (!subjectTagPopoverEl.classList.contains('hidden') && !e.target.closest('.subject-tag-picker-wrap')) {
        closeSubjectPopover();
      }
    });
  }

  if (subjectPopoverSearchEl) {
    subjectPopoverSearchEl.addEventListener('input', renderSubjectPopoverList);
  }

  // --------------------------------------------------------------------------
  // Event Bindings
  // --------------------------------------------------------------------------

  // Theme Toggle
  toggleThemeBtnEl.addEventListener('click', () => {
    currentTheme = currentTheme === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', currentTheme);
    localStorage.setItem('todo_theme', currentTheme);
    syncThemeIcon();
  });

  // Search Bar (debounced in-memory filter — zero API calls)
  const searchKbdHintEl = document.getElementById('searchKbdHint');
  function syncSearchHintVisibility() {
    if (searchKbdHintEl) {
      searchKbdHintEl.classList.toggle('hidden', Boolean(searchQuery));
    }
  }

  let searchDebounceTimer = null;
  searchInputEl.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    clearSearchBtnEl.hidden = searchQuery === '';
    syncSearchHintVisibility();
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      renderTasksFromCache();
    }, 100);
  });

  clearSearchBtnEl.addEventListener('click', () => {
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchInputEl.value = '';
    searchQuery = '';
    clearSearchBtnEl.hidden = true;
    syncSearchHintVisibility();
    renderTasksFromCache();
  });

  function setActiveCategoryFilter(filterKey) {
    currentFilter = filterKey || 'all';
    if (filterPillsEl) {
      filterPillsEl.querySelectorAll('.pill').forEach(p => {
        p.classList.toggle('active', p.dataset.filter === currentFilter);
      });
    }
    renderTasksFromCache();
  }

  // Filter Pills (in-memory filter — zero API calls)
  filterPillsEl.addEventListener('click', (e) => {
    const pill = e.target.closest('.pill');
    if (!pill) return;
    setActiveCategoryFilter(pill.dataset.filter || 'all');
  });

  // Clickable Progress Mini-Stat Shortcuts
  const miniStatOverdueBtnEl = document.getElementById('miniStatOverdueChip');
  const miniStatDoneBtnEl = document.getElementById('miniStatDoneChip');
  if (miniStatOverdueBtnEl) {
    miniStatOverdueBtnEl.addEventListener('click', () => setActiveCategoryFilter('urgent'));
  }
  if (miniStatDoneBtnEl) {
    miniStatDoneBtnEl.addEventListener('click', () => setActiveCategoryFilter('completed'));
  }

  // Desktop Keyboard Shortcuts: '/' to search, 'n' to add new task
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!currentUser || !ApiClient.isLoggedIn()) return;
    if (document.querySelector('.modal-overlay.active')) return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;

    if (e.key === '/') {
      e.preventDefault();
      if (searchInputEl) {
        searchInputEl.focus();
        searchInputEl.select();
      }
    } else if (e.key === 'n' || e.key === 'N') {
      e.preventDefault();
      openModalForAdd();
    }
  });

  // Sort Select (in-memory sort — zero API calls)
  sortSelectEl.addEventListener('change', (e) => {
    currentSort = e.target.value;
    renderTasksFromCache();
  });



  // Open Modal - Add Mode
  openAddModalBtnEl.addEventListener('click', () => {
    openModalForAdd();
  });

  if (desktopAddTaskBtnEl) {
    desktopAddTaskBtnEl.addEventListener('click', () => {
      openModalForAdd();
    });
  }

  // Reset All Tasks Modal Flow
  function openResetModal() {
    if (resetConfirmModalEl) resetConfirmModalEl.classList.add('active');
  }

  function closeResetModal() {
    if (resetConfirmModalEl) resetConfirmModalEl.classList.remove('active');
  }

  document.querySelectorAll('.js-open-reset-modal').forEach(btn => {
    btn.addEventListener('click', openResetModal);
  });
  if (profileResetTasksBtnEl) {
    profileResetTasksBtnEl.addEventListener('click', () => {
      const profileModal = document.getElementById('profileModal');
      if (profileModal) profileModal.classList.remove('active');
      openResetModal();
    });
  }
  if (closeResetModalBtnEl) closeResetModalBtnEl.addEventListener('click', closeResetModal);
  if (cancelResetBtnEl) cancelResetBtnEl.addEventListener('click', closeResetModal);
  if (resetConfirmModalEl) {
    resetConfirmModalEl.addEventListener('click', (e) => {
      if (e.target === resetConfirmModalEl) closeResetModal();
    });
  }

  if (confirmResetBtnEl) {
    confirmResetBtnEl.addEventListener('click', async () => {
      const originalText = confirmResetBtnEl.textContent;
      confirmResetBtnEl.disabled = true;
      confirmResetBtnEl.textContent = 'กำลังล้างข้อมูล...';
      try {
        await ApiClient.clearAllTasks();
        searchQuery = '';
        selectedSubjects.clear();
        if (searchInputEl) searchInputEl.value = '';
        if (clearSearchBtnEl) clearSearchBtnEl.hidden = true;
        currentFilter = 'all';
        if (filterPillsEl) {
          filterPillsEl.querySelectorAll('.pill').forEach(p => {
            p.classList.toggle('active', p.dataset.filter === 'all');
          });
        }
        window.hasPlayedVictoryToday = false;
        closeResetModal();
        lastLoadedTasks = [];
        writeTasksCache(currentUser, lastLoadedTasks);
        renderTasksFromCache();
        showActionToast({ message: 'ล้างข้อมูลการบ้านทั้งหมดเรียบร้อยแล้ว', duration: 3200 });
      } catch (err) {
        showActionToast({ message: 'เกิดข้อผิดพลาดในการล้างข้อมูล: ' + err.message, duration: 4000 });
      } finally {
        confirmResetBtnEl.disabled = false;
        confirmResetBtnEl.textContent = originalText;
      }
    });
  }

  closeTaskModalBtnEl.addEventListener('click', closeModal);
  cancelTaskBtnEl.addEventListener('click', closeModal);
  if (taskModalEl) {
    taskModalEl.addEventListener('click', (e) => {
      if (e.target === taskModalEl) closeModal();
    });
  }

  // Submit Add / Edit Task Form
  taskFormEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentUser) return;

    let selectedSubject = taskSubjectSelect.value || 'ทั่วไป/อื่นๆ';

    // If "อื่นๆ" selected, use the custom text
    if (selectedSubject === 'ทั่วไป/อื่นๆ') {
      const customVal = customSubjectInputEl.value.trim();
      if (customVal) {
        selectedSubject = customVal;
        saveCustomSubject(customVal); // persist to history
      }
    }

    const priorityInput = document.querySelector('input[name="taskPriority"]:checked');

    const taskData = {
      subject: selectedSubject,
      title: taskTitleInput.value.trim(),
      detail: taskDetailInput.value.trim(),
      dueDate: taskDueDateInput.value,
      dueTime: taskDueTimeInput.value || '23:59',
      priority: priorityInput ? priorityInput.value : 'medium'
    };

    const editingId = taskIdInput.value;
    try {
      if (editingId) {
        const updatedTask = await ApiClient.updateTask(editingId, taskData);
        const idx = lastLoadedTasks.findIndex(t => (t._id || t.id) === editingId);
        if (idx !== -1 && updatedTask) {
          lastLoadedTasks[idx] = updatedTask;
        } else if (updatedTask) {
          lastLoadedTasks.unshift(updatedTask);
        }
        writeTasksCache(currentUser, lastLoadedTasks);
        closeModal();
        renderTasksFromCache();
        showActionToast({ message: 'บันทึกการแก้ไขงานเรียบร้อยแล้ว', duration: 3000 });
      } else {
        const createdTask = await ApiClient.addTask(taskData);
        if (createdTask) {
          lastLoadedTasks.unshift(createdTask);
        }
        writeTasksCache(currentUser, lastLoadedTasks);
        closeModal();
        renderTasksFromCache();
        showActionToast({ message: 'เพิ่มงานใหม่เรียบร้อยแล้ว', duration: 3000 });
      }
    } catch (err) {
      showActionToast({ message: 'บันทึกงานไม่สำเร็จ: ' + err.message, duration: 4000 });
    }
  });

  // --------------------------------------------------------------------------
  // Core Functions
  // --------------------------------------------------------------------------

  // Quick Date Shortcut Chips inside Add / Edit Task Modal
  const quickDateRowEl = document.getElementById('quickDateRow');

  function formatDateOffsetISO(daysOffset) {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function syncQuickDateChips() {
    if (!quickDateRowEl || !taskDueDateInput) return;
    const val = taskDueDateInput.value || '';
    quickDateRowEl.querySelectorAll('.quick-date-chip').forEach(chip => {
      const offset = chip.dataset.dateOffset;
      const expected = offset === 'none' ? '' : formatDateOffsetISO(Number(offset));
      chip.classList.toggle('active', val === expected);
    });
  }

  if (quickDateRowEl) {
    quickDateRowEl.addEventListener('click', (e) => {
      const chip = e.target.closest('.quick-date-chip');
      if (!chip || !taskDueDateInput) return;
      const offset = chip.dataset.dateOffset;
      taskDueDateInput.value = offset === 'none' ? '' : formatDateOffsetISO(Number(offset));
      syncQuickDateChips();
    });
  }

  if (taskDueDateInput) {
    taskDueDateInput.addEventListener('change', syncQuickDateChips);
  }

  function setTodayDefaultDate() {
    taskDueDateInput.value = formatDateOffsetISO(0);
    syncQuickDateChips();
  }

  function openModalForAdd() {
    modalTitleEl.textContent = 'เพิ่มงานการบ้านใหม่';
    taskIdInput.value = '';
    taskFormEl.reset();
    setTodayDefaultDate();
    updateTaskSubjectLeadingIcon('');
    // Reset custom subject
    if (customSubjectInputEl) customSubjectInputEl.value = '';
    if (customSubjectSuggestEl) customSubjectSuggestEl.innerHTML = '';
    if (customSubjectWrapperEl) customSubjectWrapperEl.style.display = 'none';
    taskModalEl.classList.add('active');
    setTimeout(() => {
      if (taskTitleInput) taskTitleInput.focus();
    }, 60);
  }

  function openModalForEdit(task) {
    modalTitleEl.textContent = 'แก้ไขงานการบ้าน';
    taskIdInput.value = task._id || task.id;

    // Determine if task.subject is a preset or a custom entry
    const presetValues = ['คณิตศาสตร์','วิทยาศาสตร์','ภาษาอังกฤษ','ภาษาไทย','สังคมศึกษา','คอมพิวเตอร์','ศิลปะ/ดนตรี','ทั่วไป/อื่นๆ',''];
    const isCustom = task.subject && !presetValues.includes(task.subject);

    if (isCustom) {
      if (taskSubjectSelect) taskSubjectSelect.value = 'ทั่วไป/อื่นๆ';
      updateTaskSubjectLeadingIcon('ทั่วไป/อื่นๆ');
      if (customSubjectInputEl) customSubjectInputEl.value = task.subject;
      if (customSubjectWrapperEl) customSubjectWrapperEl.style.display = 'block';
    } else {
      const val = task.subject || 'ทั่วไป/อื่นๆ';
      if (taskSubjectSelect) taskSubjectSelect.value = val;
      updateTaskSubjectLeadingIcon(val);
      if (customSubjectInputEl) customSubjectInputEl.value = '';
      if (customSubjectWrapperEl) customSubjectWrapperEl.style.display = 'none';
    }
    if (customSubjectSuggestEl) customSubjectSuggestEl.innerHTML = '';

    taskTitleInput.value = task.title;
    taskDetailInput.value = task.detail || '';
    taskDueDateInput.value = task.dueDate;
    taskDueTimeInput.value = task.dueTime || '23:59';
    syncQuickDateChips();

    const radio = document.querySelector(`input[name="taskPriority"][value="${task.priority}"]`);
    if (radio) radio.checked = true;

    taskModalEl.classList.add('active');
  }

  function closeModal() {
    taskModalEl.classList.remove('active');
    if (customSubjectSuggestEl) customSubjectSuggestEl.innerHTML = '';
  }

  // --------------------------------------------------------------------------
  // Task Quick-View Detail Modal + Soft Delete / Toggle Undo Helpers
  // --------------------------------------------------------------------------
  const taskDetailModalEl = document.getElementById('taskDetailModal');
  const closeDetailModalBtnEl = document.getElementById('closeDetailModalBtn');
  const detailBadgesRowEl = document.getElementById('detailBadgesRow');
  const detailModalTitleEl = document.getElementById('detailModalTitle');
  const detailDueBannerEl = document.getElementById('detailDueBanner');
  const detailModalDescEl = document.getElementById('detailModalDesc');
  const detailClassroomLinkEl = document.getElementById('detailClassroomLink');
  const detailToggleCompleteBtnEl = document.getElementById('detailToggleCompleteBtn');
  const detailEditTaskBtnEl = document.getElementById('detailEditTaskBtn');
  const detailDeleteTaskBtnEl = document.getElementById('detailDeleteTaskBtn');
  let activeDetailTaskId = null;

  function linkifySafeHtml(rawText) {
    if (!rawText) return '';
    const urlRegex = /(https?:\/\/[^\s<>"']+)/g;
    const parts = rawText.split(urlRegex);
    return parts.map((part, idx) => {
      if (idx % 2 === 1) {
        const match = part.match(/^(.*?)([.,);!?]*)$/);
        const cleanUrl = match ? match[1] : part;
        const trailing = match ? match[2] : '';
        return `<a href="${escapeHtml(cleanUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(cleanUrl)}</a>${escapeHtml(trailing)}`;
      }
      return escapeHtml(part);
    }).join('');
  }

  function closeTaskDetailModal() {
    activeDetailTaskId = null;
    if (taskDetailModalEl) taskDetailModalEl.classList.remove('active');
  }

  if (closeDetailModalBtnEl) closeDetailModalBtnEl.addEventListener('click', closeTaskDetailModal);
  if (taskDetailModalEl) {
    taskDetailModalEl.addEventListener('click', (e) => {
      if (e.target === taskDetailModalEl) closeTaskDetailModal();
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

  function openTaskDetailModal(task) {
    if (!task || !taskDetailModalEl) return;
    activeDetailTaskId = task._id || task.id;
    const isDone = task.status === 'completed';
    const hasDue = Boolean(task.dueDate);
    const dueInfo = getDueDateBadgeInfo(task.dueDate, task.dueTime);
    const priorityLabel = task.priority === 'high' ? 'สูง' : task.priority === 'medium' ? 'ปานกลาง' : 'ต่ำ';
    const cIdx = getSubjectColorIndex(task.subject);

    if (detailBadgesRowEl) {
      detailBadgesRowEl.innerHTML = `
        <span class="subject-badge full-subject subj-color-${cIdx}">${escapeHtml(task.subject)}</span>
        <span class="priority-badge ${task.priority}">ความสำคัญ${priorityLabel}</span>
        ${task.source === 'classroom' ? '<span class="classroom-badge">Classroom</span>' : ''}
      `;
    }

    if (detailModalTitleEl) {
      detailModalTitleEl.textContent = task.title || '';
    }

    if (detailDueBannerEl) {
      if (isDone) {
        detailDueBannerEl.innerHTML = hasDue
          ? `<span class="due-badge done">${SVG_ICONS.check} <span>เสร็จแล้ว (กำหนดส่งเดิม ${formatThaiDate(task.dueDate)}${task.dueTime ? ' • ' + task.dueTime + ' น.' : ''})</span></span>`
          : `<span class="due-badge done">${SVG_ICONS.check} <span>เสร็จแล้ว</span></span>`;
      } else if (!hasDue) {
        detailDueBannerEl.innerHTML = `<span class="due-badge none">ไม่มีวันกำหนดส่ง</span>`;
      } else {
        detailDueBannerEl.innerHTML = `<span class="due-badge ${dueInfo.className}">${dueInfo.text} • ${formatThaiDate(task.dueDate)}${task.dueTime ? ' • ' + task.dueTime + ' น.' : ''}</span>`;
      }
    }

    if (detailModalDescEl) {
      const desc = (task.detail || '').trim();
      if (desc) {
        detailModalDescEl.classList.remove('detail-desc-empty');
        detailModalDescEl.innerHTML = linkifySafeHtml(desc);
      } else {
        detailModalDescEl.classList.add('detail-desc-empty');
        detailModalDescEl.textContent = 'ไม่มีรายละเอียดเพิ่มเติม';
      }
    }

    const safeClassroomUrl = buildClassroomLink(task.classroomUrl);

    if (detailClassroomLinkEl) {
      if (safeClassroomUrl) {
        detailClassroomLinkEl.href = safeClassroomUrl;
        detailClassroomLinkEl.classList.remove('hidden');
      } else {
        detailClassroomLinkEl.classList.add('hidden');
      }
    }

    if (detailToggleCompleteBtnEl) {
      detailToggleCompleteBtnEl.innerHTML = isDone
        ? '<span>ย้ายกลับเป็นยังไม่เสร็จ</span>'
        : `${SVG_ICONS.check} <span>ทำเครื่องหมายว่าเสร็จ</span>`;
    }

    taskDetailModalEl.classList.add('active');
  }

  async function applyOptimisticToggle(taskId, { showUndo = true } = {}) {
    const task = lastLoadedTasks.find(t => (t._id || t.id) === taskId);
    if (!task) return;

    const prevStatus = task.status;
    const prevCompletedAt = task.completedAt;
    const markedDone = prevStatus !== 'completed';

    // 1. Update UI immediately (0ms optimistic update)
    task.status = markedDone ? 'completed' : 'pending';
    task.completedAt = markedDone ? Date.now() : null;
    writeTasksCache(currentUser, lastLoadedTasks);

    if (markedDone) {
      window.soundEngine.playTaskComplete();
      confetti.fire();
    } else {
      window.soundEngine.playTaskUncomplete();
    }

    renderTasksFromCache();
    if (activeDetailTaskId === taskId) {
      openTaskDetailModal(task);
    }

    if (showUndo) {
      showActionToast({
        message: markedDone ? 'ทำเครื่องหมายว่าเสร็จแล้ว' : 'ย้ายกลับเป็นงานค้างแล้ว',
        undoLabel: 'เลิกทำ',
        duration: 5000,
        onUndo: () => applyOptimisticToggle(taskId, { showUndo: false })
      });
    }

    // 2. Persist to server in background; revert only if request fails
    try {
      const updated = await ApiClient.toggleTaskStatus(taskId);
      if (updated) {
        task.status = updated.status;
        task.completedAt = updated.completedAt;
        writeTasksCache(currentUser, lastLoadedTasks);
      }
    } catch (err) {
      task.status = prevStatus;
      task.completedAt = prevCompletedAt;
      writeTasksCache(currentUser, lastLoadedTasks);
      renderTasksFromCache();
      if (activeDetailTaskId === taskId) {
        openTaskDetailModal(task);
      }
      showActionToast({ message: 'ไม่สามารถเปลี่ยนสถานะงานได้ กรุณาลองใหม่', duration: 3500 });
    }
  }

  function handleToggleTaskWithUndo(taskId) {
    applyOptimisticToggle(taskId, { showUndo: true });
  }

  function handleDeleteTaskWithUndo(taskId) {
    const idx = lastLoadedTasks.findIndex(t => (t._id || t.id) === taskId);
    if (idx === -1) return;
    const removedTask = lastLoadedTasks[idx];

    if (activeDetailTaskId === taskId) {
      closeTaskDetailModal();
    }

    // Optimistically remove from UI immediately
    lastLoadedTasks.splice(idx, 1);
    writeTasksCache(currentUser, lastLoadedTasks);
    renderTasksFromCache();

    const timerId = setTimeout(async () => {
      pendingDeletes.delete(taskId);
      try {
        await ApiClient.deleteTask(taskId);
      } catch (err) {
        console.error('Delete failed:', err);
        lastLoadedTasks.push(removedTask);
        writeTasksCache(currentUser, lastLoadedTasks);
        renderTasksFromCache();
        showActionToast({ message: 'ลบงานไม่สำเร็จ กรุณาลองใหม่', duration: 3500 });
      }
    }, 5000);

    pendingDeletes.set(taskId, { task: removedTask, timerId });

    const shortTitle = (removedTask.title || 'งาน').slice(0, 28);
    showActionToast({
      message: `ลบ "${shortTitle}" แล้ว`,
      undoLabel: 'เลิกทำ',
      duration: 5000,
      onUndo: async () => {
        const pending = pendingDeletes.get(taskId);
        if (pending) {
          clearTimeout(pending.timerId);
          pendingDeletes.delete(taskId);
          lastLoadedTasks.push(pending.task);
          writeTasksCache(currentUser, lastLoadedTasks);
          renderTasksFromCache();
          showActionToast({ message: 'กู้คืนงานเรียบร้อยแล้ว', duration: 2500 });
        }
      }
    });
  }

  if (detailToggleCompleteBtnEl) {
    detailToggleCompleteBtnEl.addEventListener('click', () => {
      if (activeDetailTaskId) handleToggleTaskWithUndo(activeDetailTaskId);
    });
  }
  if (detailEditTaskBtnEl) {
    detailEditTaskBtnEl.addEventListener('click', () => {
      const target = lastLoadedTasks.find(t => (t._id || t.id) === activeDetailTaskId);
      closeTaskDetailModal();
      if (target) openModalForEdit(target);
    });
  }
  if (detailDeleteTaskBtnEl) {
    detailDeleteTaskBtnEl.addEventListener('click', () => {
      if (activeDetailTaskId) handleDeleteTaskWithUndo(activeDetailTaskId);
    });
  }

  // --------------------------------------------------------------------------
  // Tasks Renderer & Time-Horizon Grouping
  // --------------------------------------------------------------------------

  // Single delegated click listener on taskListEl (replaces 4*N per-card listeners on every render)
  if (taskListEl) {
    taskListEl.addEventListener('click', (e) => {
      const collapseBtn = e.target.closest('#toggleCompletedSectionBtn');
      if (collapseBtn) {
        const completedGrid = document.getElementById('completedTasksGrid');
        if (completedGrid) {
          isCompletedSectionExpanded = !isCompletedSectionExpanded;
          collapseBtn.setAttribute('aria-expanded', String(isCompletedSectionExpanded));
          completedGrid.classList.toggle('hidden', !isCompletedSectionExpanded);
          const labelSpan = collapseBtn.querySelector('.completed-collapse-chevron span');
          if (labelSpan) labelSpan.textContent = isCompletedSectionExpanded ? 'ซ่อนรายการ' : 'คลิกเพื่อดู';
        }
        return;
      }

      if (e.target.closest('.classroom-link-btn')) {
        return;
      }

      const card = e.target.closest('.task-card');
      if (!card) return;
      const taskId = card.dataset.id;
      if (!taskId) return;

      if (e.target.closest('.task-checkbox')) {
        handleToggleTaskWithUndo(taskId);
        return;
      }

      if (e.target.closest('.edit-btn')) {
        const targetTask = lastLoadedTasks.find(t => (t._id || t.id) === taskId);
        if (targetTask) openModalForEdit(targetTask);
        return;
      }

      if (e.target.closest('.delete-btn')) {
        handleDeleteTaskWithUndo(taskId);
        return;
      }

      const targetTask = lastLoadedTasks.find(t => (t._id || t.id) === taskId);
      if (targetTask) openTaskDetailModal(targetTask);
    });
  }

  function renderSkeletonCards(count = 4) {
    if (!taskListEl) return;
    if (emptyStateEl) emptyStateEl.classList.add('hidden');
    let html = '<div class="skeleton-grid">';
    for (let i = 0; i < count; i++) {
      html += `
        <div class="skeleton-card" aria-hidden="true">
          <div class="skeleton-row">
            <div class="skeleton-circle skeleton-shimmer"></div>
            <div style="flex:1;display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;gap:6px;">
                <div class="skeleton-line skeleton-shimmer" style="width:76px;height:14px;"></div>
                <div class="skeleton-line skeleton-shimmer" style="width:52px;height:14px;"></div>
              </div>
              <div class="skeleton-line skeleton-shimmer" style="width:88%;height:14px;"></div>
              <div class="skeleton-line skeleton-shimmer" style="width:62%;"></div>
            </div>
          </div>
          <div class="skeleton-row" style="justify-content:space-between;padding-top:8px;border-top:1px solid var(--border-subtle);">
            <div class="skeleton-line skeleton-shimmer" style="width:110px;height:16px;"></div>
            <div class="skeleton-line skeleton-shimmer" style="width:56px;height:16px;"></div>
          </div>
        </div>
      `;
    }
    html += '</div>';
    taskListEl.innerHTML = html;
  }

  async function renderTasks({ useCacheFirst = true } = {}) {
    if (!currentUser) {
      authManager.openModal();
      return;
    }

    // Stale-While-Revalidate: paint cached tasks immediately on first load, or show skeleton shimmer
    let cachedSignature = null;
    if (useCacheFirst && lastLoadedTasks.length === 0) {
      const cached = readTasksCache(currentUser);
      if (cached) {
        lastLoadedTasks = cached.filter(t => !pendingDeletes.has(t._id || t.id));
        cachedSignature = JSON.stringify(lastLoadedTasks);
        renderTasksFromCache();
      } else {
        renderSkeletonCards(4);
      }
    }

    let allTasks = [];
    try {
      allTasks = await ApiClient.getTasks();
    } catch (err) {
      console.error('Failed to load tasks', err);
      if (lastLoadedTasks.length === 0) {
        renderTasksFromCache();
      }
      return;
    }

    // Exclude any tasks currently in the 5-second Undo soft-delete grace window
    const freshTasks = allTasks.filter(t => !pendingDeletes.has(t._id || t.id));
    writeTasksCache(currentUser, freshTasks);

    // Skip redundant DOM re-render if fresh data matches what was already painted from cache
    if (cachedSignature !== null && JSON.stringify(freshTasks) === cachedSignature) {
      lastLoadedTasks = freshTasks;
      return;
    }

    lastLoadedTasks = freshTasks;
    renderTasksFromCache();
  }

  function getDaysUntilDue(dateStr, timeStr = '23:59') {
    if (!dateStr) return null;
    const target = new Date(`${dateStr}T${timeStr || '23:59'}`);
    const now = new Date();
    const targetMidnight = new Date(target.getFullYear(), target.getMonth(), target.getDate());
    const nowMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.ceil((targetMidnight - nowMidnight) / (1000 * 60 * 60 * 24));
    if (diffDays === 0 && target < now) return -1;
    return diffDays;
  }

  function renderTasksFromCache() {
    const allTasks = lastLoadedTasks || [];

    // Calculate Summary Stats (dynamically scoped when subject filter is active!)
    updateSummaryStats(allTasks);

    // Render Subject Filter Bar (below Search Bar)
    renderSubjectFilterBar(allTasks);

    // Apply Filter, Subject Tags & Search
    let filtered = allTasks.filter(task => {
      if (selectedSubjects.size > 0) {
        const subj = (task.subject || 'ทั่วไป/อื่นๆ').trim();
        if (!selectedSubjects.has(subj)) return false;
      }

      if (searchQuery) {
        const matchesTitle = task.title.toLowerCase().includes(searchQuery);
        const matchesSubject = task.subject.toLowerCase().includes(searchQuery);
        const matchesDetail = (task.detail || '').toLowerCase().includes(searchQuery);
        if (!matchesTitle && !matchesSubject && !matchesDetail) return false;
      }

      if (currentFilter === 'pending') return task.status === 'pending';
      if (currentFilter === 'completed') return task.status === 'completed';
      if (currentFilter === 'urgent') return task.status === 'pending' && (task.priority === 'high' || isOverdueOrToday(task.dueDate));
      
      return true;
    });

    filtered = sortTasks(filtered, currentSort);

    if (filtered.length === 0) {
      taskListEl.innerHTML = '';
      renderContextAwareEmptyState(allTasks);
      emptyStateEl.classList.remove('hidden');
      return;
    }

    emptyStateEl.classList.add('hidden');

    // Group tasks cleanly by Time Horizon + Collapsible Completed section
    const pendingTasks = filtered.filter(t => t.status !== 'completed');
    const completedTasks = filtered.filter(t => t.status === 'completed');

    let groupsHTML = '';

    if (currentFilter === 'completed') {
      // User explicitly clicked "เสร็จแล้ว" tab -> show expanded directly
      groupsHTML = `
        <div class="task-group">
          <div class="task-group-header">
            <span class="task-group-title">${SVG_ICONS.check} <span>งานที่ทำเสร็จแล้ว</span></span>
            <span class="task-group-count">${completedTasks.length} งาน</span>
          </div>
          <div class="task-group-grid">
            ${completedTasks.map(t => createTaskCardHTML(t)).join('')}
          </div>
        </div>
      `;
    } else {
      const urgentBucket = [];
      const weekBucket = [];
      const laterBucket = [];

      for (const t of pendingTasks) {
        const days = getDaysUntilDue(t.dueDate, t.dueTime);
        if (days !== null && days <= 0) {
          urgentBucket.push(t);
        } else if (days !== null && days <= 7) {
          weekBucket.push(t);
        } else {
          laterBucket.push(t);
        }
      }

      const buildGroupSection = (iconHTML, title, items) => {
        if (items.length === 0) return '';
        return `
          <div class="task-group">
            <div class="task-group-header">
              <span class="task-group-title">${iconHTML} <span>${title}</span></span>
              <span class="task-group-count">${items.length} งาน</span>
            </div>
            <div class="task-group-grid">
              ${items.map(t => createTaskCardHTML(t)).join('')}
            </div>
          </div>
        `;
      };

      groupsHTML += buildGroupSection(SVG_ICONS.flame, 'ด่วน • เลยกำหนดและส่งวันนี้', urgentBucket);
      groupsHTML += buildGroupSection(SVG_ICONS.calendar, 'กำหนดส่งภายใน 7 วันนี้', weekBucket);
      groupsHTML += buildGroupSection(SVG_ICONS.bookmark, 'งานถัดไป & ไม่มีกำหนดส่ง', laterBucket);

      if (pendingTasks.length === 0 && completedTasks.length > 0) {
        groupsHTML += `
          <div class="all-clear-banner">
            <div class="all-clear-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
            </div>
            <div class="all-clear-text">
              <h4>ไม่มีงานค้างอยู่เลย!</h4>
              <p>คุณเคลียร์งานครบหมดแล้ว สามารถกดดูประวัติงานที่เสร็จแล้วด้านล่างได้</p>
            </div>
          </div>
        `;
      }

      if (completedTasks.length > 0) {
        const expanded = isCompletedSectionExpanded;
        groupsHTML += `
          <div class="task-group task-group-completed">
            <button type="button" class="completed-collapse-btn" id="toggleCompletedSectionBtn" aria-expanded="${expanded}">
              <span class="completed-collapse-left">
                ${SVG_ICONS.check}
                <span>งานที่ทำเสร็จแล้ว</span>
                <span class="task-group-count">${completedTasks.length} งาน</span>
              </span>
              <span class="completed-collapse-chevron">
                <span>${expanded ? 'ซ่อนรายการ' : 'คลิกเพื่อดู'}</span>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
              </span>
            </button>
            <div class="task-group-grid ${expanded ? '' : 'hidden'}" id="completedTasksGrid">
              ${completedTasks.map(t => createTaskCardHTML(t)).join('')}
            </div>
          </div>
        `;
      }
    }

    taskListEl.innerHTML = groupsHTML;
  }

  function renderContextAwareEmptyState(allTasks) {
    const titleEl = document.getElementById('emptyStateTitle');
    const descEl = document.getElementById('emptyStateDesc');
    const actionBtnEl = document.getElementById('emptyStateActionBtn');
    if (!titleEl || !descEl || !actionBtnEl) return;

    const hasSearchOrSubject = Boolean(searchQuery) || selectedSubjects.size > 0;
    const totalTasks = (allTasks || []).length;

    if (totalTasks === 0) {
      titleEl.textContent = 'ยังไม่มีรายการการบ้าน';
      descEl.textContent = 'เริ่มต้นวางแผนการบ้านของคุณด้วยการเพิ่มงานแรก หรือซิงค์จาก Google Classroom';
      actionBtnEl.textContent = 'เพิ่มงานแรกของคุณ';
      actionBtnEl.classList.remove('hidden');
      actionBtnEl.onclick = () => openModalForAdd();
    } else if (hasSearchOrSubject) {
      titleEl.textContent = 'ไม่พบงานที่ตรงกับตัวกรอง';
      descEl.textContent = 'ลองปรับคำค้นหาหรือล้างตัวกรองรายวิชาเพื่อดูรายการงานทั้งหมด';
      actionBtnEl.textContent = 'ล้างตัวกรองทั้งหมด';
      actionBtnEl.classList.remove('hidden');
      actionBtnEl.onclick = () => {
        searchQuery = '';
        if (searchInputEl) searchInputEl.value = '';
        if (clearSearchBtnEl) clearSearchBtnEl.hidden = true;
        syncSearchHintVisibility();
        selectedSubjects.clear();
        setActiveCategoryFilter('all');
      };
    } else if (currentFilter === 'completed') {
      titleEl.textContent = 'ยังไม่มีงานที่ทำเสร็จแล้ว';
      descEl.textContent = 'เมื่อคุณติ๊กถูกงานที่ทำเสร็จ รายการจะมาเก็บไว้ในหมวดนี้โดยอัตโนมัติ';
      actionBtnEl.textContent = 'ดูงานทั้งหมด';
      actionBtnEl.classList.remove('hidden');
      actionBtnEl.onclick = () => setActiveCategoryFilter('all');
    } else {
      titleEl.textContent = 'ไม่มีงานค้างในหมวดนี้!';
      descEl.textContent = 'ยอดเยี่ยมมาก คุณเคลียร์งานสำคัญครบหมดแล้ว';
      actionBtnEl.textContent = 'ดูงานทั้งหมด';
      actionBtnEl.classList.remove('hidden');
      actionBtnEl.onclick = () => setActiveCategoryFilter('all');
    }
  }

  function sortTasks(tasks, mode) {
    return tasks.sort((a, b) => {
      // Completed items go to bottom automatically
      if (a.status !== b.status) {
        return a.status === 'completed' ? 1 : -1;
      }

      if (mode === 'dueDate') {
        if (!a.dueDate && !b.dueDate) return (b.createdAt || 0) - (a.createdAt || 0);
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        const dateA = new Date(`${a.dueDate}T${a.dueTime || '23:59'}`);
        const dateB = new Date(`${b.dueDate}T${b.dueTime || '23:59'}`);
        return dateA - dateB;
      }

      if (mode === 'priority') {
        const pMap = { high: 3, medium: 2, low: 1 };
        return pMap[b.priority] - pMap[a.priority];
      }

      if (mode === 'createdAt') {
        return (b.createdAt || 0) - (a.createdAt || 0);
      }

      // Default 'smart' mode: Combined Priority Weight + Due Date Urgency
      const pWeightA = (a.priority === 'high' ? 30 : a.priority === 'medium' ? 20 : 10);
      const pWeightB = (b.priority === 'high' ? 30 : b.priority === 'medium' ? 20 : 10);

      const now = Date.now();
      let urgencyA = 0;
      let urgencyB = 0;

      if (a.dueDate) {
        const dateA = new Date(`${a.dueDate}T${a.dueTime || '23:59'}`).getTime();
        const diffDaysA = Math.max(0.1, (dateA - now) / (1000 * 60 * 60 * 24));
        urgencyA = 100 / diffDaysA;
      }
      if (b.dueDate) {
        const dateB = new Date(`${b.dueDate}T${b.dueTime || '23:59'}`).getTime();
        const diffDaysB = Math.max(0.1, (dateB - now) / (1000 * 60 * 60 * 24));
        urgencyB = 100 / diffDaysB;
      }

      return (pWeightB + urgencyB) - (pWeightA + urgencyA);
    });
  }

  function updateSummaryStats(tasks) {
    // Sidebar category pill counts always reflect the subject scope
    const scopedTasks = selectedSubjects.size > 0
      ? tasks.filter(t => selectedSubjects.has((t.subject || 'ทั่วไป/อื่นๆ').trim()))
      : tasks;

    const total = scopedTasks.length;
    const completed = scopedTasks.filter(t => t.status === 'completed').length;
    const pendingTasks = scopedTasks.filter(t => t.status !== 'completed');
    const pending = pendingTasks.length;
    const urgent = pendingTasks.filter(t => t.priority === 'high' || isOverdueOrToday(t.dueDate)).length;

    let overdueOrTodayCount = 0;
    let weekCount = 0;
    for (const t of pendingTasks) {
      const d = getDaysUntilDue(t.dueDate, t.dueTime);
      if (d !== null && d <= 0) overdueOrTodayCount++;
      else if (d !== null && d <= 7) weekCount++;
    }

    countAllEl.textContent = total;
    countPendingEl.textContent = pending;
    countUrgentEl.textContent = urgent;
    countCompletedEl.textContent = completed;

    document.querySelectorAll('.js-open-reset-modal').forEach(btn => {
      btn.disabled = tasks.length === 0;
    });

    const scopeLabelEl = document.getElementById('progressScopeLabel');
    if (scopeLabelEl) {
      if (selectedSubjects.size === 1) {
        const onlySubj = Array.from(selectedSubjects)[0];
        scopeLabelEl.textContent = `วิชา: ${onlySubj}`;
        scopeLabelEl.title = onlySubj;
      } else if (selectedSubjects.size > 1) {
        scopeLabelEl.textContent = `กำลังกรอง ${selectedSubjects.size} วิชา`;
        scopeLabelEl.title = '';
      } else {
        scopeLabelEl.textContent = 'สรุปงานทั้งหมด';
        scopeLabelEl.title = '';
      }
    }

    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
    if (total === 0) {
      progressStatusTextEl.textContent = 'ยังไม่มีรายการงาน';
    } else if (pending === 0) {
      progressStatusTextEl.textContent = 'เคลียร์งานครบหมดแล้ว!';
    } else {
      progressStatusTextEl.textContent = `เหลืองานค้าง ${pending} งาน`;
    }
    progressPercentEl.textContent = `${percent}%`;
    progressBarFillEl.style.width = `${percent}%`;

    const statOverdueEl = document.getElementById('statOverdueCount');
    const statWeekEl = document.getElementById('statWeekCount');
    const statDoneEl = document.getElementById('statDoneCount');
    const overdueChipEl = document.getElementById('miniStatOverdueChip');

    if (statOverdueEl) statOverdueEl.textContent = overdueOrTodayCount;
    if (statWeekEl) statWeekEl.textContent = weekCount;
    if (statDoneEl) statDoneEl.textContent = completed;
    if (overdueChipEl) overdueChipEl.classList.toggle('has-overdue', overdueOrTodayCount > 0);

    // Play Victory Fanfare if 100% completed!
    if (tasks.length > 0 && tasks.every(t => t.status === 'completed') && !window.hasPlayedVictoryToday) {
      window.hasPlayedVictoryToday = true;
      setTimeout(() => {
        window.soundEngine.playAllCompletedFanfare();
      }, 200);
    } else if (tasks.some(t => t.status !== 'completed')) {
      window.hasPlayedVictoryToday = false;
    }
  }

  function createTaskCardHTML(task) {
    const isDone = task.status === 'completed';
    const hasDue = Boolean(task.dueDate);
    const dueInfo = getDueDateBadgeInfo(task.dueDate, task.dueTime);
    const priorityLabel = task.priority === 'high' ? 'สูง' : task.priority === 'medium' ? 'ปานกลาง' : 'ต่ำ';
    const dateLabel = hasDue
      ? `${formatThaiDate(task.dueDate)}${task.dueTime ? ' • ' + task.dueTime + ' น.' : ''}`
      : '';

    let footerStatusHTML;
    if (isDone) {
      footerStatusHTML = hasDue
        ? `<span class="due-badge done">${SVG_ICONS.check} <span>เสร็จแล้ว (${formatThaiDate(task.dueDate)})</span></span>`
        : `<span class="due-badge done">${SVG_ICONS.check} <span>เสร็จแล้ว</span></span>`;
    } else if (!hasDue) {
      footerStatusHTML = `<span class="due-badge none">ไม่มีวันกำหนดส่ง</span>`;
    } else {
      footerStatusHTML = `<span class="due-badge ${dueInfo.className}">${dueInfo.text} • ${dateLabel}</span>`;
    }

    const safeClassroomUrl = buildClassroomLink(task.classroomUrl);

    const classroomLinkHTML = safeClassroomUrl
      ? `<a class="action-btn classroom-link-btn" href="${escapeHtml(safeClassroomUrl)}" target="_blank" rel="noopener noreferrer" title="เปิดไปส่งงานใน Google Classroom">
           <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
         </a>`
      : '';

    const cIdx = getSubjectColorIndex(task.subject);
    const isOverdue = !isDone && hasDue && dueInfo.className === 'overdue';

    return `
      <div class="task-card priority-${task.priority} ${isDone ? 'completed' : ''} ${isOverdue ? 'is-overdue' : ''}" data-id="${task._id || task.id}">
        <div class="task-header">
          <button type="button" class="task-checkbox" aria-label="${isDone ? 'ยกเลิกทำเสร็จ' : 'ทำเครื่องหมายว่าเสร็จ'}" title="${isDone ? 'คลิกเพื่อเปลี่ยนเป็นยังไม่เสร็จ' : 'คลิกเมื่อทำเสร็จแล้ว'}">
            ${isDone ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
          </button>
          <div class="task-content">
            <div class="task-meta-top">
              <span class="subject-badge subj-color-${cIdx}" title="${escapeHtml(task.subject)}">${escapeHtml(task.subject)}</span>
              <span class="priority-badge ${task.priority}"><span class="priority-dot"></span>${priorityLabel}</span>
              ${task.source === 'classroom' ? '<span class="classroom-badge">Classroom</span>' : ''}
            </div>
            <div class="task-title">${escapeHtml(task.title)}</div>
            ${task.detail ? `<div class="task-detail">${escapeHtml(task.detail)}</div>` : ''}
          </div>
        </div>
        <div class="task-footer">
          ${footerStatusHTML}
          <div class="task-actions">
            ${classroomLinkHTML}
            <button type="button" class="action-btn edit-btn" title="แก้ไขงาน">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button type="button" class="action-btn delete-btn" title="ลบงาน">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  // --------------------------------------------------------------------------
  // Date Helpers & Countdown
  // --------------------------------------------------------------------------

  function getDueDateBadgeInfo(dateStr, timeStr = '23:59') {
    if (!dateStr) {
      return { text: 'ไม่มีวันกำหนดส่ง', className: 'none' };
    }
    const target = new Date(`${dateStr}T${timeStr || '23:59'}`);
    const now = new Date();
    
    // Normalize to midnight for day comparison
    const targetMidnight = new Date(target.getFullYear(), target.getMonth(), target.getDate());
    const nowMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    
    const diffTime = targetMidnight - nowMidnight;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays < 0 || (diffDays === 0 && target < now)) {
      return { text: 'เลยกำหนดส่ง!', className: 'overdue' };
    } else if (diffDays === 0) {
      return { text: 'ส่งวันนี้!', className: 'today' };
    } else if (diffDays === 1) {
      return { text: 'ส่งพรุ่งนี้!', className: 'today' };
    } else if (diffDays <= 3) {
      return { text: `เหลืออีก ${diffDays} วัน`, className: 'soon' };
    } else {
      return { text: `เหลืออีก ${diffDays} วัน`, className: 'soon' };
    }
  }

  function isOverdueOrToday(dateStr) {
    if (!dateStr) return false;
    const target = new Date(dateStr);
    const now = new Date();
    target.setHours(23, 59, 59, 999);
    return target <= now || target.toDateString() === now.toDateString();
  }

  function formatThaiDate(dateStr) {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const day = parseInt(parts[2], 10);
    const monthIndex = parseInt(parts[1], 10) - 1;
    const monthsThai = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    return `${day} ${monthsThai[monthIndex]}`;
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Initial Setup (runs after all DOM elements & state declarations are initialized)
  authManager.checkAuthState();
  setTodayDefaultDate();
  if (currentUser && ApiClient.isLoggedIn()) {
    refreshClassroomAccess();
    renderTasks();
  }
});

// Register PWA Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(err => console.log('SW reg failed: ', err));
  });
}

