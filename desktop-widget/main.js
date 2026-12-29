const { app, BrowserWindow, Tray, Menu, ipcMain, screen, shell, nativeImage, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');

const WEB_APP_URL = 'https://to-do-list-eta-rose.vercel.app';
const ICON_PATH = path.join(__dirname, '..', 'public', 'icons', 'logo_sm.jpg');
const STATE_FILE = path.join(app.getPath('userData'), 'widget-state.json');

let mainWindow = null;
let tray = null;
let authServer = null;
let authServerTimer = null;

// Single-instance lock so double-clicking shortcut focuses existing widget
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function loadState() {
  const defaults = {
    x: null,
    y: null,
    width: 356,
    height: 540,
    alwaysOnTop: false,
    autoStart: true,
    theme: 'light'
  };
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      return { ...defaults, ...parsed };
    }
  } catch (err) {
    console.error('Failed to load widget state:', err.message);
  }
  return defaults;
}

function saveState(partial) {
  try {
    const current = loadState();
    const next = { ...current, ...partial };
    fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2), 'utf8');
    return next;
  } catch (err) {
    console.error('Failed to save widget state:', err.message);
    return loadState();
  }
}

const STARTUP_SHORTCUT_PATH = path.join(
  app.getPath('appData'),
  'Microsoft',
  'Windows',
  'Start Menu',
  'Programs',
  'Startup',
  'To Do List Widget.lnk'
);

function applyAutoStart(enabled) {
  try {
    // Clear Electron's default unquoted Run registry entry so Windows never fails on paths with spaces
    app.setLoginItemSettings({ openAtLogin: false });

    const { execFile } = require('child_process');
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

function getSafeInitialBounds(state) {
  const display = screen.getPrimaryDisplay();
  const workArea = display.workArea;
  const width = Math.max(260, Math.min(state.width || 356, workArea.width - 24));
  const height = Math.max(280, Math.min(state.height || 540, workArea.height - 24));

  let x = typeof state.x === 'number' ? state.x : workArea.x + workArea.width - width - 22;
  let y = typeof state.y === 'number' ? state.y : workArea.y + 22;

  // Keep window visible on screen if display geometry changed
  const displays = screen.getAllDisplays();
  const isOnAnyDisplay = displays.some((d) => {
    const b = d.workArea;
    return x + 80 > b.x && x < b.x + b.width - 80 && y + 40 > b.y && y < b.y + b.height - 40;
  });

  if (!isOnAnyDisplay) {
    x = workArea.x + workArea.width - width - 22;
    y = workArea.y + 22;
  }

  return { x, y, width, height };
}

function getThemeBgColor(theme) {
  return theme === 'dark' ? '#13161E' : '#F8F8F6';
}

function createWindow() {
  const state = loadState();
  const bounds = getSafeInitialBounds(state);
  const theme = state.theme === 'dark' ? 'dark' : 'light';
  nativeTheme.themeSource = theme;

  mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 260,
    minHeight: 280,
    maxWidth: 1200,
    maxHeight: 1000,
    title: 'To Do List',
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

  mainWindow.setMenu(null);

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  let saveBoundsTimer = null;
  const scheduleBoundsSave = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
    saveBoundsTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const b = mainWindow.getBounds();
      saveState({ x: b.x, y: b.y, width: b.width, height: b.height });
    }, 300);
  };

  mainWindow.on('move', scheduleBoundsSave);
  mainWindow.on('resize', scheduleBoundsSave);

  mainWindow.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function buildTrayMenu() {
  const state = loadState();
  const isVisible = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible();

  return Menu.buildFromTemplate([
    {
      label: isVisible ? 'ซ่อน Widget' : 'แสดง Widget',
      click: () => {
        if (!mainWindow) return;
        if (mainWindow.isVisible()) {
          mainWindow.hide();
        } else {
          mainWindow.show();
          mainWindow.focus();
        }
        if (tray) tray.setContextMenu(buildTrayMenu());
      }
    },
    {
      label: 'ซิงค์งานล่าสุด',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('widget:trigger-sync');
        }
      }
    },
    { type: 'separator' },
    {
      label: 'ปักหมุดลอยบนสุด (Always on Top)',
      type: 'checkbox',
      checked: Boolean(state.alwaysOnTop),
      click: (item) => {
        const next = saveState({ alwaysOnTop: item.checked });
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setAlwaysOnTop(Boolean(next.alwaysOnTop));
          mainWindow.webContents.send('widget:state-updated', next);
        }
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
      label: 'ออกจาก To Do List Widget',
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
  tray.setToolTip('To Do List — Desktop Widget');
  tray.setContextMenu(buildTrayMenu());

  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) {
      mainWindow.focus();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
    tray.setContextMenu(buildTrayMenu());
  });
}

function closeAuthServer() {
  if (authServerTimer) {
    clearTimeout(authServerTimer);
    authServerTimer = null;
  }
  if (authServer) {
    try {
      authServer.close();
    } catch {}
    authServer = null;
  }
}

/**
 * 1-click Google / Web session handoff via temporary 127.0.0.1 loopback server + random nonce
 */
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

            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('widget:auth-received', {
                token: payload.token,
                user: payload.user
              });
              mainWindow.show();
              mainWindow.focus();
            }

            setTimeout(closeAuthServer, 500);
          } catch (err) {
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

      // Auto-close loopback server after 3 minutes if unused
      authServerTimer = setTimeout(closeAuthServer, 3 * 60 * 1000);
      resolve({ ok: true });
    });
  });
}

// IPC Handlers
ipcMain.handle('widget:get-state', () => loadState());

ipcMain.handle('widget:get-bounds', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  return mainWindow.getBounds();
});

ipcMain.on('widget:set-bounds', (_e, nextBounds) => {
  if (!mainWindow || mainWindow.isDestroyed() || !nextBounds) return;
  const width = Math.max(260, Math.min(1200, Math.round(nextBounds.width)));
  const height = Math.max(280, Math.min(1000, Math.round(nextBounds.height)));
  const x = Math.round(nextBounds.x);
  const y = Math.round(nextBounds.y);
  mainWindow.setBounds({ x, y, width, height });
});

ipcMain.handle('widget:save-bounds', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  const b = mainWindow.getBounds();
  return saveState({ x: b.x, y: b.y, width: b.width, height: b.height });
});

ipcMain.handle('widget:set-always-on-top', (_e, enabled) => {
  const next = saveState({ alwaysOnTop: Boolean(enabled) });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(Boolean(next.alwaysOnTop));
  }
  if (tray) tray.setContextMenu(buildTrayMenu());
  return next;
});

ipcMain.handle('widget:set-theme', (_e, theme) => {
  const normalized = theme === 'dark' ? 'dark' : 'light';
  nativeTheme.themeSource = normalized;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setBackgroundColor(getThemeBgColor(normalized));
  }
  return saveState({ theme: normalized });
});

ipcMain.handle('widget:set-auto-start', (_e, enabled) => {
  const next = saveState({ autoStart: Boolean(enabled) });
  applyAutoStart(next.autoStart);
  if (tray) tray.setContextMenu(buildTrayMenu());
  return next;
});

ipcMain.handle('widget:hide', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide();
    if (tray) tray.setContextMenu(buildTrayMenu());
  }
});

ipcMain.handle('widget:open-web', () => {
  shell.openExternal(WEB_APP_URL);
});

ipcMain.handle('widget:open-external', (_e, url) => {
  if (typeof url === 'string' && /^https:\/\//i.test(url)) {
    shell.openExternal(url);
  }
});

ipcMain.handle('widget:start-browser-auth', async () => {
  return startBrowserAuthHandoff();
});

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  const state = loadState();
  applyAutoStart(state.autoStart);
  createWindow();
  createTray();
});

app.on('before-quit', () => {
  app.isQuitting = true;
  closeAuthServer();
});

app.on('window-all-closed', () => {
  // Keep running in System Tray on Windows
});
