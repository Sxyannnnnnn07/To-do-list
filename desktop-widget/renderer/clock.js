const clockShell = document.getElementById('clockShell');
const clockHours = document.getElementById('clockHours');
const clockMinutes = document.getElementById('clockMinutes');
const clockSeconds = document.getElementById('clockSeconds');
const clockDate = document.getElementById('clockDate');
const clockGreeting = document.getElementById('clockGreeting');
const clockPinBtn = document.getElementById('clockPinBtn');
const clockThemeBtn = document.getElementById('clockThemeBtn');
const clockHideBtn = document.getElementById('clockHideBtn');
const clockResizeGrip = document.getElementById('clockResizeGrip');

const SUN_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
const MOON_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

const THAI_DAYS = ['วันอาทิตย์', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์'];
const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

let state = { theme: 'dark', alwaysOnTop: false };

function updateClock() {
  const now = new Date();
  const h = now.getHours();
  clockHours.textContent = String(h).padStart(2, '0');
  clockMinutes.textContent = String(now.getMinutes()).padStart(2, '0');
  clockSeconds.textContent = String(now.getSeconds()).padStart(2, '0');

  const dayName = THAI_DAYS[now.getDay()];
  const monthName = THAI_MONTHS[now.getMonth()];
  const buddhistYear = now.getFullYear() + 543;
  clockDate.textContent = `${dayName}ที่ ${now.getDate()} ${monthName} ${buddhistYear}`;

  if (h >= 5 && h < 12) clockGreeting.textContent = 'สวัสดีตอนเช้า';
  else if (h >= 12 && h < 17) clockGreeting.textContent = 'สวัสดีตอนบ่าย';
  else if (h >= 17 && h < 21) clockGreeting.textContent = 'สวัสดีตอนเย็น';
  else clockGreeting.textContent = 'สวัสดีตอนดึก';
}

function applyState(s) {
  if (!s) return;
  state.theme = s.theme === 'dark' ? 'dark' : 'light';
  state.alwaysOnTop = Boolean(s.alwaysOnTop);
  document.documentElement.setAttribute('data-theme', state.theme);
  clockThemeBtn.innerHTML = state.theme === 'dark' ? SUN_SVG : MOON_SVG;
  clockPinBtn.classList.toggle('active', state.alwaysOnTop);
}

clockPinBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  const next = await window.widgetAPI.setAlwaysOnTop(!state.alwaysOnTop);
  applyState(next);
});

clockThemeBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  const next = await window.widgetAPI.setTheme(state.theme === 'dark' ? 'light' : 'dark');
  applyState(next);
});

clockHideBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  window.widgetAPI.hideWidget('clock');
});

// Custom Smooth Drag & Resize (works cleanly on transparent focusable:false window — zero Windows titlebar artifacts!)
(function initClockDragAndResize() {
  let mode = null; // 'drag' | 'resize'
  let startScreenX = 0;
  let startScreenY = 0;
  let startBounds = null;
  let rafPending = false;
  let latestBounds = null;

  clockResizeGrip.addEventListener('mousedown', async (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const b = await window.widgetAPI.getBounds();
    if (!b) return;
    mode = 'resize';
    startScreenX = e.screenX;
    startScreenY = e.screenY;
    startBounds = { ...b };
  });

  clockShell.addEventListener('mousedown', async (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('.clock-hover-actions') || e.target.closest('.clock-resize-grip')) return;
    e.preventDefault();
    const b = await window.widgetAPI.getBounds();
    if (!b) return;
    mode = 'drag';
    startScreenX = e.screenX;
    startScreenY = e.screenY;
    startBounds = { ...b };
  });

  window.addEventListener('mousemove', (e) => {
    if (!mode || !startBounds) return;
    const dx = e.screenX - startScreenX;
    const dy = e.screenY - startScreenY;

    if (mode === 'drag') {
      latestBounds = {
        x: startBounds.x + dx,
        y: startBounds.y + dy,
        width: startBounds.width,
        height: startBounds.height
      };
    } else if (mode === 'resize') {
      latestBounds = {
        x: startBounds.x,
        y: startBounds.y,
        width: Math.max(210, Math.min(640, startBounds.width + dx)),
        height: Math.max(98, Math.min(320, startBounds.height + dy))
      };
    }

    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        if (latestBounds) window.widgetAPI.setBounds(latestBounds);
      });
    }
  });

  window.addEventListener('mouseup', () => {
    if (!mode) return;
    mode = null;
    startBounds = null;
    latestBounds = null;
    window.widgetAPI.saveBounds();
  });
})();

window.widgetAPI.onStateUpdated((next) => applyState(next));

updateClock();
setInterval(updateClock, 1000);

window.widgetAPI.getState().then(applyState);
