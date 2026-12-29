const { app, BrowserWindow, Tray, Menu, ipcMain, screen, shell, nativeImage, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const WEB_APP_URL = 'https://to-do-list-eta-rose.vercel.app';
const ICON_PATH = path.join(__dirname, '..', 'public', 'icons', 'logo_sm.jpg');
const MEDIA_BRIDGE_SCRIPT = path.join(__dirname, 'media-bridge.ps1');
const CLOCK_WPF_SCRIPT = path.join(__dirname, 'clock-widget.ps1');
const STATE_FILE = path.join(app.getPath('userData'), 'widget-state.json');

const STARTUP_SHORTCUT_PATH = path.join(
  app.getPath('appData'),
  'Microsoft',
  'Windows',
  'Start Menu',
  'Programs',
  'Startup',
  'To Do List Widget.lnk'
);

const windows = {
  todo: null,
  media: null
};

let clockProc = null;
let clockLineBuffer = '';
let tray = null;
let authServer = null;
let authServerTimer = null;

// Persistent Windows SMTC media worker
let mediaProc = null;
let mediaPollTimer = null;
let mediaLineBuffer = '';
let latestMediaState = {
  active: false,
  status: 'stopped',
  title: '',
  artist: '',
  album: '',
  source: 'Spotify',
  thumbnail: '',
  position: 0,
  duration: 0
};

// Single-instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function getThemeBgColor(theme) {
  return theme === 'dark' ? '#13161E' : '#F8F8F6';
}

function loadState() {
  const defaults = {
    // Legacy top-level keys kept for backward compatibility with todo window
    x: null,
    y: null,
    width: 356,
    height: 540,
    alwaysOnTop: false,
    autoStart: true,
    theme: 'dark',
    widgets: {
      todo: { visible: true, x: null, y: null, width: 356, height: 540 },
      clock: { visible: true, x: null, y: null, width: 310, height: 146 },
      media: { visible: true, x: null, y: null, width: 344, height: 148 }
    }
  };
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      const merged = {
        ...defaults,
        ...parsed,
        widgets: {
          todo: {
            ...defaults.widgets.todo,
            ...(typeof parsed.x === 'number' ? { x: parsed.x, y: parsed.y, width: parsed.width || 356, height: parsed.height || 540 } : {}),
            ...(parsed.widgets?.todo || {})
          },
          clock: { ...defaults.widgets.clock, ...(parsed.widgets?.clock || {}) },
          media: { ...defaults.widgets.media, ...(parsed.widgets?.media || {}) }
        }
      };
      return merged;
    }
  } catch (err) {
    console.error('Failed to load widget state:', err.message);
  }
  return defaults;
}

function saveState(updater) {
  try {
    const current = loadState();
    const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
    fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2), 'utf8');
    return next;
  } catch (err) {
    console.error('Failed to save widget state:', err.message);
    return loadState();
  }
}

function applyAutoStart(enabled) {
  try {
    app.setLoginItemSettings({ openAtLogin: false });
    if (enabled) {
      const vbsPath = path.resolve(__dirname, 'start-widget.vbs').replace(/'/g, "''");
      const icoPath = path.resolve(__dirname, 'widget.ico').replace(/'/g, "''");
      const lnkPath = STARTUP_SHORTCUT_PATH.replace(/'/g, "''");
      const workDir = path.resolve(__dirname).replace(/'/g, "''");
      const psScript = `$w=New-Object -ComObject WScript.Shell; $s=$w.CreateShortcut('${lnkPath}'); $s.TargetPath='wscript.exe'; $s.Arguments='"${vbsPath}"'; $s.WorkingDirectory='${workDir}'; if (Test-Path '${icoPath}') { $s.IconLocation='${icoPath},0' }; $s.Save()`;
      execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', psScript], () => {});
    } else if (fs.existsSync(STARTUP_SHORTCUT_PATH)) {
      fs.unlinkSync(STARTUP_SHORTCUT_PATH);
    }
  } catch (err) {
    console.error('Failed to update startup shortcut:', err.message);
  }
}

function getDefaultBoundsFor(id, state) {
  const workArea = screen.getPrimaryDisplay().workArea;
  const todoCfg = state.widgets.todo;
  const todoX = typeof todoCfg.x === 'number' ? todoCfg.x : workArea.x + 28;
  const todoY = typeof todoCfg.y === 'number' ? todoCfg.y : workArea.y + 28;
  const todoW = todoCfg.width || 356;

  if (id === 'todo') {
    return { x: todoX, y: todoY, width: 356, height: 540 };
  }

  // Place Clock & Spotify neatly next to To Do List (or right side if space is tight)
  const besideX = todoX + todoW + 18;
  const fitsRight = besideX + 344 < workArea.x + workArea.width - 20;
  const colX = fitsRight ? besideX : workArea.x + workArea.width - 364;

  if (id === 'clock') {
    return { x: colX, y: todoY, width: 310, height: 146 };
  }
  return { x: colX, y: todoY + 162, width: 344, height: 148 };
}

function getSafeBounds(id, state, limits) {
  const workArea = screen.getPrimaryDisplay().workArea;
  const cfg = state.widgets[id] || {};
  const fallback = getDefaultBoundsFor(id, state);

  const width = Math.max(limits.minW, Math.min(cfg.width || fallback.width, limits.maxW, workArea.width - 24));
  const height = Math.max(limits.minH, Math.min(cfg.height || fallback.height, limits.maxH, workArea.height - 24));

  let x = typeof cfg.x === 'number' ? cfg.x : fallback.x;
  let y = typeof cfg.y === 'number' ? cfg.y : fallback.y;

  const displays = screen.getAllDisplays();
  const isOnAnyDisplay = displays.some((d) => {
    const b = d.workArea;
    return x + 60 > b.x && x < b.x + b.width - 60 && y + 30 > b.y && y < b.y + b.height - 30;
  });

  if (!isOnAnyDisplay) {
    x = fallback.x;
    y = fallback.y;
  }

  return { x, y, width, height };
}

const WIDGET_SPECS = {
  todo: { file: 'index.html', title: 'To Do List', minW: 260, minH: 280, maxW: 1200, maxH: 1000 },
  media: { file: 'media.html', title: 'Spotify', minW: 260, minH: 112, maxW: 640, maxH: 320 }
};

// --------------------------------------------------------------------------
// Native Windows WPF Transparent Clock Process (100% True Transparency, Zero Titlebar Bug)
// --------------------------------------------------------------------------
function sendClockCommand(cmd) {
  try {
    if (clockProc && !clockProc.killed && clockProc.stdin && clockProc.stdin.writable) {
      clockProc.stdin.write(`${cmd}\n`);
    }
  } catch {}
}

function startNativeClockWidget() {
  if (clockProc && !clockProc.killed) {
    sendClockCommand('show');
    return;
  }
  if (!fs.existsSync(CLOCK_WPF_SCRIPT)) return;

  const state = loadState();
  const bounds = getSafeBounds('clock', state, { minW: 200, minH: 100, maxW: 640, maxH: 320 });
  clockLineBuffer = '';

  clockProc = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-STA',
      '-ExecutionPolicy', 'Bypass',
      '-WindowStyle', 'Hidden',
      '-File', CLOCK_WPF_SCRIPT,
      '-Theme', state.theme === 'light' ? 'light' : 'dark',
      '-Pinned', state.alwaysOnTop ? 'true' : 'false',
      '-InitX', String(bounds.x),
      '-InitY', String(bounds.y),
      '-InitW', String(bounds.width),
      '-InitH', String(bounds.height)
    ],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }
  );

  clockProc.stdout.on('data', (chunk) => {
    clockLineBuffer += chunk.toString('utf8');
    const lines = clockLineBuffer.split(/\r?\n/);
    clockLineBuffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) continue;
      try {
        const msg = JSON.parse(trimmed);
        if (msg.type === 'bounds') {
          saveState((curr) => ({
            ...curr,
            widgets: {
              ...curr.widgets,
              clock: { ...curr.widgets.clock, x: msg.x, y: msg.y, width: msg.width, height: msg.height }
            }
          }));
        } else if (msg.type === 'hide') {
          setWidgetVisibility('clock', false);
        } else if (msg.type === 'pin') {
          const next = saveState({ alwaysOnTop: Boolean(msg.value) });
          broadcastState(next);
          if (tray) tray.setContextMenu(buildTrayMenu());
        }
      } catch {}
    }
  });

  clockProc.on('exit', () => {
    clockProc = null;
  });
}

function stopNativeClockWidget() {
  if (clockProc && !clockProc.killed) {
    sendClockCommand('quit');
    setTimeout(() => {
      if (clockProc && !clockProc.killed) {
        try { clockProc.kill(); } catch {}
      }
    }, 500);
  }
  clockProc = null;
}

function createWidgetWindow(id) {
  if (windows[id] && !windows[id].isDestroyed()) {
    return windows[id];
  }

  const spec = WIDGET_SPECS[id];
  const state = loadState();
  const theme = state.theme === 'dark' ? 'dark' : 'light';
  const bounds = getSafeBounds(id, state, spec);

  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: spec.minW,
    minHeight: spec.minH,
    maxWidth: spec.maxW,
    maxHeight: spec.maxH,
    title: spec.title,
    frame: false,
    transparent: false,
    backgroundColor: getThemeBgColor(theme),
    hasShadow: true,
    roundedCorners: true,
    autoHideMenuBar: true,
    resizable: true,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: Boolean(state.alwaysOnTop),
    show: false,
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'renderer', spec.file));

  win.once('ready-to-show', () => {
    const latest = loadState();
    if (latest.widgets[id]?.visible !== false) {
      win.show();
    }
  });

  let saveBoundsTimer = null;
  const scheduleBoundsSave = () => {
    if (!win || win.isDestroyed()) return;
    if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
    saveBoundsTimer = setTimeout(() => {
      if (!win || win.isDestroyed()) return;
      const b = win.getBounds();
      saveState((curr) => ({
        ...curr,
        ...(id === 'todo' ? { x: b.x, y: b.y, width: b.width, height: b.height } : {}),
        widgets: {
          ...curr.widgets,
          [id]: { ...curr.widgets[id], x: b.x, y: b.y, width: b.width, height: b.height }
        }
      }));
    }, 300);
  };

  win.on('move', scheduleBoundsSave);
  win.on('resize', scheduleBoundsSave);

  win.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      setWidgetVisibility(id, false);
    }
  });

  windows[id] = win;
  return win;
}

function setWidgetVisibility(id, visible) {
  saveState((curr) => ({
    ...curr,
    widgets: {
      ...curr.widgets,
      [id]: { ...curr.widgets[id], visible: Boolean(visible) }
    }
  }));

  if (id === 'clock') {
    if (visible) {
      startNativeClockWidget();
    } else {
      sendClockCommand('hide');
    }
    if (tray) tray.setContextMenu(buildTrayMenu());
    return;
  }

  const win = windows[id] && !windows[id].isDestroyed() ? windows[id] : (visible ? createWidgetWindow(id) : null);
  if (win) {
    if (visible) {
      win.show();
      win.focus();
    } else {
      win.hide();
    }
  }

  if (id === 'media') {
    syncMediaBridgeLifecycle();
  }
  if (tray) tray.setContextMenu(buildTrayMenu());
}

function broadcastState(state) {
  Object.entries(windows).forEach(([, win]) => {
    if (win && !win.isDestroyed()) {
      win.setAlwaysOnTop(Boolean(state.alwaysOnTop));
      win.setBackgroundColor(getThemeBgColor(state.theme));
      win.webContents.send('widget:state-updated', state);
    }
  });
  sendClockCommand(`theme:${state.theme === 'light' ? 'light' : 'dark'}`);
  sendClockCommand(`pin:${state.alwaysOnTop ? 'true' : 'false'}`);
}

// --------------------------------------------------------------------------
// Persistent Windows SMTC Media Bridge (Live Spotify / Media Control)
// --------------------------------------------------------------------------
function sendMediaBridgeCommand(cmd) {
  if (!mediaProc || mediaProc.killed || !mediaProc.stdin || !mediaProc.stdin.writable) {
    startMediaBridge();
  }
  try {
    if (mediaProc && mediaProc.stdin && mediaProc.stdin.writable) {
      mediaProc.stdin.write(`${cmd}\n`);
    }
  } catch {}
}

function startMediaBridge() {
  if (mediaProc && !mediaProc.killed) return;
  if (!fs.existsSync(MEDIA_BRIDGE_SCRIPT)) return;

  mediaLineBuffer = '';
  mediaProc = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', MEDIA_BRIDGE_SCRIPT],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }
  );

  mediaProc.stdout.on('data', (chunk) => {
    mediaLineBuffer += chunk.toString('utf8');
    const lines = mediaLineBuffer.split(/\r?\n/);
    mediaLineBuffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) continue;
      try {
        const parsed = JSON.parse(trimmed);
        latestMediaState = parsed;
        if (windows.media && !windows.media.isDestroyed()) {
          windows.media.webContents.send('media:update', parsed);
        }
      } catch {}
    }
  });

  mediaProc.on('exit', () => {
    mediaProc = null;
  });

  sendMediaBridgeCommand('poll');
}

function stopMediaBridge() {
  if (mediaPollTimer) {
    clearInterval(mediaPollTimer);
    mediaPollTimer = null;
  }
  if (mediaProc && !mediaProc.killed) {
    try {
      mediaProc.stdin.write('quit\n');
    } catch {}
    try {
      mediaProc.kill();
    } catch {}
  }
  mediaProc = null;
}

function syncMediaBridgeLifecycle() {
  const state = loadState();
  const shouldRun = Boolean(state.widgets.media?.visible);
  if (shouldRun) {
    startMediaBridge();
    if (!mediaPollTimer) {
      mediaPollTimer = setInterval(() => {
        if (windows.media && !windows.media.isDestroyed() && windows.media.isVisible()) {
          sendMediaBridgeCommand('poll');
        }
      }, 2000);
    }
  } else {
    stopMediaBridge();
  }
}

// --------------------------------------------------------------------------
// System Tray Menu
// --------------------------------------------------------------------------
function buildTrayMenu() {
  const state = loadState();
  const todoVis = Boolean(state.widgets.todo?.visible);
  const clockVis = Boolean(state.widgets.clock?.visible);
  const mediaVis = Boolean(state.widgets.media?.visible);

  return Menu.buildFromTemplate([
    {
      label: 'แสดง To Do List',
      type: 'checkbox',
      checked: todoVis,
      click: (item) => setWidgetVisibility('todo', item.checked)
    },
    {
      label: 'แสดง นาฬิกา & วันที่',
      type: 'checkbox',
      checked: clockVis,
      click: (item) => setWidgetVisibility('clock', item.checked)
    },
    {
      label: 'แสดง เครื่องเล่นเพลง (Spotify)',
      type: 'checkbox',
      checked: mediaVis,
      click: (item) => setWidgetVisibility('media', item.checked)
    },
    { type: 'separator' },
    {
      label: 'ซิงค์งานล่าสุด (To Do + Classroom)',
      click: () => {
        if (windows.todo && !windows.todo.isDestroyed()) {
          windows.todo.webContents.send('widget:trigger-sync');
        }
      }
    },
    {
      label: state.theme === 'dark' ? 'เปลี่ยนเป็นโหมดสว่าง (ทุกวิดเจ็ต)' : 'เปลี่ยนเป็นโหมดมืด (ทุกวิดเจ็ต)',
      click: () => {
        const nextTheme = state.theme === 'dark' ? 'light' : 'dark';
        nativeTheme.themeSource = nextTheme;
        const next = saveState({ theme: nextTheme });
        broadcastState(next);
        if (tray) tray.setContextMenu(buildTrayMenu());
      }
    },
    {
      label: 'ปักหมุดลอยบนสุด (Always on Top)',
      type: 'checkbox',
      checked: Boolean(state.alwaysOnTop),
      click: (item) => {
        const next = saveState({ alwaysOnTop: item.checked });
        broadcastState(next);
      }
    },
    {
      label: 'เปิดอัตโนมัติเมื่อเปิดเครื่อง Windows',
      type: 'checkbox',
      checked: Boolean(state.autoStart),
      click: (item) => {
        saveState({ autoStart: item.checked });
        applyAutoStart(item.checked);
      }
    },
    { type: 'separator' },
    {
      label: 'เปิดเว็บเต็มจอ (To Do List)',
      click: () => shell.openExternal(WEB_APP_URL)
    },
    {
      label: 'ออกจากวิดเจ็ตทั้งหมด',
      click: () => {
        app.isQuitting = true;
        app.quit();
      }
    }
  ]);
}

function createTray() {
  let icon = nativeImage.createEmpty();
  if (fs.existsSync(ICON_PATH)) {
    icon = nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16 });
  }
  tray = new Tray(icon);
  tray.setToolTip('To Do List — Desktop Widgets');
  tray.setContextMenu(buildTrayMenu());

  tray.on('click', () => {
    const state = loadState();
    ['todo', 'media'].forEach((id) => {
      if (state.widgets[id]?.visible && windows[id] && !windows[id].isDestroyed()) {
        windows[id].show();
        windows[id].focus();
      }
    });
    if (state.widgets.clock?.visible) {
      startNativeClockWidget();
    }
  });
}

// --------------------------------------------------------------------------
// 1-Click Web / Google Auth Handoff Loopback Server
// --------------------------------------------------------------------------
function closeAuthServer() {
  if (authServerTimer) {
    clearTimeout(authServerTimer);
    authServerTimer = null;
  }
  if (authServer) {
    try { authServer.close(); } catch {}
    authServer = null;
  }
}

function startBrowserAuthHandoff() {
  closeAuthServer();

  return new Promise((resolve, reject) => {
    const nonce = crypto.randomBytes(16).toString('hex');

    authServer = http.createServer((req, res) => {
      const origin = req.headers.origin || '';
      const allowedOrigins = [WEB_APP_URL, 'http://localhost:3000', 'http://localhost:3099'];
      if (allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
      }
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === 'POST' && req.url === '/callback') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (body.length > 100000) req.destroy();
        });
        req.on('end', () => {
          try {
            const payload = JSON.parse(body || '{}');
            if (payload.state !== nonce || !payload.token || !payload.user) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: false, error: 'Invalid auth handoff' }));
              return;
            }

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));

            if (windows.todo && !windows.todo.isDestroyed()) {
              windows.todo.webContents.send('widget:auth-received', {
                token: payload.token,
                user: payload.user
              });
              windows.todo.show();
              windows.todo.focus();
            }

            setTimeout(closeAuthServer, 500);
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false }));
          }
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    authServer.on('error', (err) => {
      closeAuthServer();
      reject(err);
    });

    authServer.listen(0, '127.0.0.1', () => {
      const { port } = authServer.address();
      const callbackUrl = `http://127.0.0.1:${port}/callback`;
      const targetUrl = `${WEB_APP_URL}/?widget_callback=${encodeURIComponent(callbackUrl)}&widget_state=${encodeURIComponent(nonce)}`;
      shell.openExternal(targetUrl);
      authServerTimer = setTimeout(closeAuthServer, 3 * 60 * 1000);
      resolve({ ok: true });
    });
  });
}

// --------------------------------------------------------------------------
// IPC Handlers
// --------------------------------------------------------------------------
ipcMain.handle('widget:get-state', () => loadState());

ipcMain.handle('widget:get-bounds', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  return win && !win.isDestroyed() ? win.getBounds() : null;
});

ipcMain.on('widget:set-bounds', (e, nextBounds) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || win.isDestroyed() || !nextBounds) return;
  win.setBounds({
    x: Math.round(nextBounds.x),
    y: Math.round(nextBounds.y),
    width: Math.round(nextBounds.width),
    height: Math.round(nextBounds.height)
  });
});

ipcMain.handle('widget:save-bounds', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || win.isDestroyed()) return null;
  const entry = Object.entries(windows).find(([, w]) => w === win);
  if (!entry) return null;
  const [id] = entry;
  const b = win.getBounds();
  return saveState((curr) => ({
    ...curr,
    ...(id === 'todo' ? { x: b.x, y: b.y, width: b.width, height: b.height } : {}),
    widgets: {
      ...curr.widgets,
      [id]: { ...curr.widgets[id], x: b.x, y: b.y, width: b.width, height: b.height }
    }
  }));
});

ipcMain.handle('widget:set-always-on-top', (_e, enabled) => {
  const next = saveState({ alwaysOnTop: Boolean(enabled) });
  broadcastState(next);
  if (tray) tray.setContextMenu(buildTrayMenu());
  return next;
});

ipcMain.handle('widget:set-theme', (_e, theme) => {
  const normalized = theme === 'dark' ? 'dark' : 'light';
  nativeTheme.themeSource = normalized;
  const next = saveState({ theme: normalized });
  broadcastState(next);
  if (tray) tray.setContextMenu(buildTrayMenu());
  return next;
});

ipcMain.handle('widget:set-auto-start', (_e, enabled) => {
  const next = saveState({ autoStart: Boolean(enabled) });
  applyAutoStart(next.autoStart);
  if (tray) tray.setContextMenu(buildTrayMenu());
  return next;
});

ipcMain.handle('widget:hide', () => setWidgetVisibility('todo', false));
ipcMain.handle('widget:hide-widget', (_e, id) => {
  if (id === 'clock' || WIDGET_SPECS[id]) setWidgetVisibility(id, false);
});

ipcMain.handle('widget:open-web', () => shell.openExternal(WEB_APP_URL));

ipcMain.handle('widget:open-external', (_e, url) => {
  if (typeof url === 'string' && /^https:\/\//i.test(url)) {
    shell.openExternal(url);
  }
});

ipcMain.handle('widget:start-browser-auth', async () => startBrowserAuthHandoff());

ipcMain.handle('media:get-state', () => {
  sendMediaBridgeCommand('poll');
  return latestMediaState;
});

ipcMain.handle('media:command', (_e, cmd) => {
  if (['playpause', 'next', 'prev', 'poll'].includes(cmd)) {
    sendMediaBridgeCommand(cmd);
  }
  return { ok: true };
});

ipcMain.handle('media:seek', (_e, seconds) => {
  const sec = Number(seconds);
  if (Number.isFinite(sec) && sec >= 0) {
    sendMediaBridgeCommand(`seek ${Math.round(sec)}`);
  }
  return { ok: true };
});

ipcMain.handle('media:open-spotify', () => {
  shell.openExternal('spotify:').catch(() => {
    shell.openExternal('https://open.spotify.com');
  });
  return { ok: true };
});

app.on('second-instance', () => {
  const state = loadState();
  ['todo', 'media'].forEach((id) => {
    if (state.widgets[id]?.visible && windows[id] && !windows[id].isDestroyed()) {
      windows[id].show();
      windows[id].focus();
    }
  });
  if (state.widgets.clock?.visible) {
    startNativeClockWidget();
  }
});

app.whenReady().then(() => {
  const state = loadState();
  nativeTheme.themeSource = state.theme === 'dark' ? 'dark' : 'light';
  applyAutoStart(state.autoStart);

  createWidgetWindow('todo');
  createWidgetWindow('media');
  if (state.widgets.clock?.visible !== false) {
    startNativeClockWidget();
  }

  createTray();
  syncMediaBridgeLifecycle();
});

app.on('before-quit', () => {
  app.isQuitting = true;
  closeAuthServer();
  stopMediaBridge();
  stopNativeClockWidget();
});

app.on('window-all-closed', () => {
  // Keep running in System Tray on Windows
});
