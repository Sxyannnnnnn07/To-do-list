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
  
  // Theme State
  let currentTheme = localStorage.getItem('todo_theme') || 'light';
  document.documentElement.setAttribute('data-theme', currentTheme);

  // Instantiations
  const confetti = new ConfettiEngine('confettiCanvas');
  const authManager = new AuthManager((newUser) => {
    currentUser = newUser;
    refreshClassroomAccess();
    renderTasks();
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

  // Sound Toggle
  if (toggleSoundBtnEl) {
    toggleSoundBtnEl.addEventListener('click', () => {
      const isEnabled = window.soundEngine.toggleSound();
      toggleSoundBtnEl.innerHTML = isEnabled
        ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>'
        : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="1" x2="17" y2="7"/></svg>';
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
  const taskTitleInput = document.getElementById('taskTitle');
  const taskDetailInput = document.getElementById('taskDetail');
  const taskDueDateInput = document.getElementById('taskDueDate');
  const taskDueTimeInput = document.getElementById('taskDueTime');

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
      li.innerHTML = `<span class="suggestion-icon">🕐</span>${name}`;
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

  // Initial Setup
  authManager.checkAuthState();
  setTodayDefaultDate();
  
  if (currentUser && ApiClient.isLoggedIn()) {
    refreshClassroomAccess();
    renderTasks();
  }

  // --------------------------------------------------------------------------
  // Owner-Only Google Classroom Read-Only Sync
  // --------------------------------------------------------------------------
  async function refreshClassroomAccess() {
    const wrappers = document.querySelectorAll('.classroom-sync-wrapper');
    if (!currentUser || !ApiClient.isLoggedIn()) {
      wrappers.forEach(el => el.classList.add('hidden'));
      return;
    }
    const status = await ApiClient.getClassroomStatus();
    wrappers.forEach(el => {
      el.classList.toggle('hidden', !status.allowed);
    });
  }

  function setClassroomSyncLoading(isLoading) {
    document.querySelectorAll('.js-sync-classroom').forEach(btn => {
      btn.disabled = isLoading;
      btn.classList.toggle('is-loading', isLoading);
      const textEl = btn.querySelector('.sync-btn-text');
      if (textEl) {
        if (isLoading) {
          btn.dataset.originalLabel = textEl.textContent;
          textEl.textContent = 'กำลังซิงค์...';
        } else if (btn.dataset.originalLabel) {
          textEl.textContent = btn.dataset.originalLabel;
        }
      }
    });
  }

  function handleClassroomSync() {
    if (!currentUser || !ApiClient.isLoggedIn()) return;

    const clientId = authManager.googleClientId || window.GOOGLE_CLIENT_ID || '';
    if (!clientId) {
      alert('ยังไม่ได้ตั้งค่า GOOGLE_CLIENT_ID');
      return;
    }

    if (!(window.google && window.google.accounts && window.google.accounts.oauth2)) {
      alert('ระบบ Google SDK ยังโหลดไม่เสร็จ กรุณาลองใหม่อีกครั้ง');
      return;
    }

    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: 'https://www.googleapis.com/auth/classroom.courses.readonly https://www.googleapis.com/auth/classroom.student-submissions.me.readonly',
      hint: currentUser.email || '',
      callback: async (tokenResponse) => {
        if (tokenResponse && tokenResponse.error) {
          alert('ไม่สามารถเชื่อมต่อ Google Classroom ได้: ' + tokenResponse.error);
          return;
        }
        if (!tokenResponse || !tokenResponse.access_token) return;

        setClassroomSyncLoading(true);
        try {
          const result = await ApiClient.syncClassroom(tokenResponse.access_token);
          await renderTasks();
          alert(
            `ซิงค์จาก Google Classroom สำเร็จ!\n` +
            `ตรวจสอบ ${result.coursesCount} วิชา • เพิ่มใหม่ ${result.added} งาน • อัปเดต ${result.updated} งาน`
          );
        } catch (err) {
          alert('ซิงค์ไม่สำเร็จ: ' + (err.message || 'กรุณาตรวจสอบสิทธิ์บัญชีมหาวิทยาลัย'));
        } finally {
          setClassroomSyncLoading(false);
        }
      }
    });

    tokenClient.requestAccessToken({ prompt: '' });
  }

  document.querySelectorAll('.js-sync-classroom').forEach(btn => {
    btn.addEventListener('click', handleClassroomSync);
  });

  // --------------------------------------------------------------------------
  // Event Bindings
  // --------------------------------------------------------------------------

  // Theme Toggle
  toggleThemeBtnEl.addEventListener('click', () => {
    currentTheme = currentTheme === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', currentTheme);
    localStorage.setItem('todo_theme', currentTheme);
    toggleThemeBtnEl.innerHTML = currentTheme === 'dark'
      ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>'
      : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  });

  // Search Bar
  searchInputEl.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    clearSearchBtnEl.hidden = searchQuery === '';
    renderTasks();
  });

  clearSearchBtnEl.addEventListener('click', () => {
    searchInputEl.value = '';
    searchQuery = '';
    clearSearchBtnEl.hidden = true;
    renderTasks();
  });

  // Filter Pills
  filterPillsEl.addEventListener('click', (e) => {
    const pill = e.target.closest('.pill');
    if (!pill) return;

    filterPillsEl.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    currentFilter = pill.dataset.filter || 'all';
    renderTasks();
  });

  // Sort Select
  sortSelectEl.addEventListener('change', (e) => {
    currentSort = e.target.value;
    renderTasks();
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
        await renderTasks();
      } catch (err) {
        alert('เกิดข้อผิดพลาดในการล้างข้อมูล: ' + err.message);
      } finally {
        confirmResetBtnEl.disabled = false;
        confirmResetBtnEl.textContent = originalText;
      }
    });
  }

  closeTaskModalBtnEl.addEventListener('click', closeModal);
  cancelTaskBtnEl.addEventListener('click', closeModal);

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
        await ApiClient.updateTask(editingId, taskData);
      } else {
        await ApiClient.addTask(taskData);
      }
      closeModal();
      await renderTasks();
    } catch (err) {
      alert('Error saving task: ' + err.message);
    }
  });

  // --------------------------------------------------------------------------
  // Core Functions
  // --------------------------------------------------------------------------

  function setTodayDefaultDate() {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    taskDueDateInput.value = `${yyyy}-${mm}-${dd}`;
  }

  function openModalForAdd() {
    modalTitleEl.textContent = 'เพิ่มงานการบ้านใหม่';
    taskIdInput.value = '';
    taskFormEl.reset();
    setTodayDefaultDate();
    // Reset custom subject
    if (customSubjectInputEl) customSubjectInputEl.value = '';
    if (customSubjectSuggestEl) customSubjectSuggestEl.innerHTML = '';
    if (customSubjectWrapperEl) customSubjectWrapperEl.style.display = 'none';
    taskModalEl.classList.add('active');
  }

  function openModalForEdit(task) {
    modalTitleEl.textContent = 'แก้ไขงานการบ้าน';
    taskIdInput.value = task._id || task.id;

    // Determine if task.subject is a preset or a custom entry
    const presetValues = ['คณิตศาสตร์','วิทยาศาสตร์','ภาษาอังกฤษ','ภาษาไทย','สังคมศึกษา','คอมพิวเตอร์','ศิลปะ/ดนตรี','ทั่วไป/อื่นๆ',''];
    const isCustom = task.subject && !presetValues.includes(task.subject);

    if (isCustom) {
      if (taskSubjectSelect) taskSubjectSelect.value = 'ทั่วไป/อื่นๆ';
      if (customSubjectInputEl) customSubjectInputEl.value = task.subject;
      if (customSubjectWrapperEl) customSubjectWrapperEl.style.display = 'block';
    } else {
      if (taskSubjectSelect) taskSubjectSelect.value = task.subject || 'ทั่วไป/อื่นๆ';
      if (customSubjectInputEl) customSubjectInputEl.value = '';
      if (customSubjectWrapperEl) customSubjectWrapperEl.style.display = 'none';
    }
    if (customSubjectSuggestEl) customSubjectSuggestEl.innerHTML = '';

    taskTitleInput.value = task.title;
    taskDetailInput.value = task.detail || '';
    taskDueDateInput.value = task.dueDate;
    taskDueTimeInput.value = task.dueTime || '23:59';

    const radio = document.querySelector(`input[name="taskPriority"][value="${task.priority}"]`);
    if (radio) radio.checked = true;

    taskModalEl.classList.add('active');
  }

  function closeModal() {
    taskModalEl.classList.remove('active');
    if (customSubjectSuggestEl) customSubjectSuggestEl.innerHTML = '';
  }

  // --------------------------------------------------------------------------
  // Tasks Renderer & Calculations
  // --------------------------------------------------------------------------

  async function renderTasks() {
    if (!currentUser) {
      authManager.openModal();
      return;
    }

    let allTasks = [];
    try {
      allTasks = await ApiClient.getTasks();
    } catch (err) {
      console.error('Failed to load tasks', err);
    }
    
    // Calculate Summary Stats
    updateSummaryStats(allTasks);

    // Apply Filter & Search
    let filtered = allTasks.filter(task => {
      // Search
      if (searchQuery) {
        const matchesTitle = task.title.toLowerCase().includes(searchQuery);
        const matchesSubject = task.subject.toLowerCase().includes(searchQuery);
        const matchesDetail = (task.detail || '').toLowerCase().includes(searchQuery);
        if (!matchesTitle && !matchesSubject && !matchesDetail) return false;
      }

      // Filter Pill
      if (currentFilter === 'pending') return task.status === 'pending';
      if (currentFilter === 'completed') return task.status === 'completed';
      if (currentFilter === 'urgent') return task.status === 'pending' && (task.priority === 'high' || isOverdueOrToday(task.dueDate));
      
      return true;
    });

    // Sort Tasks
    filtered = sortTasks(filtered, currentSort);

    // Render Cards
    if (filtered.length === 0) {
      taskListEl.innerHTML = '';
      emptyStateEl.classList.remove('hidden');
    } else {
      emptyStateEl.classList.add('hidden');
      taskListEl.innerHTML = filtered.map(task => createTaskCardHTML(task)).join('');

      // Attach Event Listeners to Cards
      taskListEl.querySelectorAll('.task-card').forEach(card => {
        const taskId = card.dataset.id;
        const checkbox = card.querySelector('.task-checkbox');
        const editBtn = card.querySelector('.edit-btn');
        const deleteBtn = card.querySelector('.delete-btn');

        checkbox.addEventListener('click', async (e) => {
          e.stopPropagation();
          try {
            const updated = await ApiClient.toggleTaskStatus(taskId);
            if (updated) {
              if (updated.status === 'completed') {
                window.soundEngine.playTaskComplete();
                confetti.fire();
              } else {
                window.soundEngine.playTaskUncomplete();
              }
            }
            await renderTasks();
          } catch (err) {
            console.error(err);
          }
        });

        editBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const targetTask = allTasks.find(t => (t._id || t.id) === taskId);
          if (targetTask) openModalForEdit(targetTask);
        });

        deleteBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (confirm('คุณต้องการลบการบ้านชิ้นนี้ใช่หรือไม่?')) {
            try {
              await ApiClient.deleteTask(taskId);
              await renderTasks();
            } catch (err) {
              console.error(err);
            }
          }
        });
      });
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
    const total = tasks.length;
    const completed = tasks.filter(t => t.status === 'completed').length;
    const pending = total - completed;
    const urgent = tasks.filter(t => t.status === 'pending' && (t.priority === 'high' || isOverdueOrToday(t.dueDate))).length;

    countAllEl.textContent = total;
    countPendingEl.textContent = pending;
    countUrgentEl.textContent = urgent;
    countCompletedEl.textContent = completed;

    document.querySelectorAll('.js-open-reset-modal').forEach(btn => {
      btn.disabled = total === 0;
    });

    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
    progressStatusTextEl.textContent = `เสร็จแล้ว ${completed} จาก ${total} งาน`;
    progressPercentEl.textContent = `${percent}%`;
    progressBarFillEl.style.width = `${percent}%`;

    // Play Victory Fanfare if 100% completed!
    if (total > 0 && completed === total && !window.hasPlayedVictoryToday) {
      window.hasPlayedVictoryToday = true;
      setTimeout(() => {
        window.soundEngine.playAllCompletedFanfare();
      }, 200);
    } else if (completed < total) {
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
        ? `<span class="due-badge done">✓ เสร็จแล้ว (${formatThaiDate(task.dueDate)})</span>`
        : `<span class="due-badge done">✓ เสร็จแล้ว</span>`;
    } else if (!hasDue) {
      footerStatusHTML = `<span class="due-badge none">ไม่มีวันกำหนดส่ง</span>`;
    } else {
      footerStatusHTML = `<span class="due-badge ${dueInfo.className}">${dueInfo.text} • ${dateLabel}</span>`;
    }

    const safeClassroomUrl =
      task.classroomUrl && /^https:\/\/classroom\.google\.com\//i.test(task.classroomUrl)
        ? task.classroomUrl
        : null;

    const classroomLinkHTML = safeClassroomUrl
      ? `<a class="action-btn classroom-link-btn" href="${escapeHtml(safeClassroomUrl)}" target="_blank" rel="noopener noreferrer" title="เปิดไปส่งงานใน Google Classroom">
           <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
         </a>`
      : '';

    return `
      <div class="task-card priority-${task.priority} ${isDone ? 'completed' : ''}" data-id="${task._id || task.id}">
        <div class="task-header">
          <button type="button" class="task-checkbox" aria-label="${isDone ? 'ยกเลิกทำเสร็จ' : 'ทำเครื่องหมายว่าเสร็จ'}" title="${isDone ? 'คลิกเพื่อเปลี่ยนเป็นยังไม่เสร็จ' : 'คลิกเมื่อทำเสร็จแล้ว'}">
            ${isDone ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
          </button>
          <div class="task-content">
            <div class="task-meta-top">
              <span class="subject-badge">${escapeHtml(task.subject)}</span>
              <span class="priority-badge ${task.priority}">ความสำคัญ${priorityLabel}</span>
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
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
});

// Register PWA Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(err => console.log('SW reg failed: ', err));
  });
}

