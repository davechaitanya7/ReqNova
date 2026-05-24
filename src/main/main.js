'use strict';

const { app, BrowserWindow, ipcMain, Menu, shell, dialog, nativeTheme } = require('electron');
const path    = require('path');
const fs      = require('fs');
const http    = require('http');
const https   = require('https');
const { URL } = require('url');
const WebSocket = require('ws');
const crypto  = require('crypto');

// ─────────────────────────────────────────────────────────
//  BACKEND LOGGER
//  Every log goes BOTH to terminal (process.stdout) AND
//  is forwarded to the renderer's Console panel via IPC.
// ─────────────────────────────────────────────────────────
let mainWindow = null;
const logBuffer = [];   // hold logs that arrive before window is ready

function backendLog(level, ...parts) {
  const ts  = new Date().toLocaleTimeString('en', { hour12: false });
  const msg = parts.map(p =>
    (typeof p === 'object') ? JSON.stringify(p, null, 2) : String(p)
  ).join(' ');

  // 1️⃣  Always print to terminal so the person running npm start sees everything
  const prefix = {
    info:    '\x1b[36m[INFO ]\x1b[0m',
    success: '\x1b[32m[OK   ]\x1b[0m',
    warning: '\x1b[33m[WARN ]\x1b[0m',
    error:   '\x1b[31m[ERROR]\x1b[0m',
    req:     '\x1b[35m[REQ  ]\x1b[0m',
    res:     '\x1b[34m[RES  ]\x1b[0m',
    ws:      '\x1b[96m[WS   ]\x1b[0m',
  }[level] || '[LOG  ]';
  process.stdout.write(`${prefix} ${ts}  ${msg}\n`);

  const entry = { level, ts, msg };

  // 2️⃣  Forward to renderer if window exists
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.send('backend-log', entry); }
    catch(e) { /* window not ready yet */ }
  } else {
    logBuffer.push(entry);   // queue until window ready
  }
}

// Flush buffered logs once window is fully loaded
function flushLogBuffer() {
  while (logBuffer.length) {
    const entry = logBuffer.shift();
    try { mainWindow.webContents.send('backend-log', entry); } catch(e) {}
  }
}

// Override console.* so any require()'d module also shows in UI
const _origLog  = console.log.bind(console);
console.log   = (...a) => { _origLog(...a);   backendLog('info',    ...a); };
console.warn  = (...a) => { _origLog(...a);   backendLog('warning', ...a); };
console.error = (...a) => { _origLog(...a);   backendLog('error',   ...a); };
console.info  = (...a) => { _origLog(...a);   backendLog('info',    ...a); };

// ─────────────────────────────────────────────────────────
//  APP STARTUP
// ─────────────────────────────────────────────────────────
backendLog('info', '═══════════════════════════════════════════════════');
backendLog('info', '  ReqNova v' + app.getVersion() + '  —  Electron ' + process.versions.electron);
backendLog('info', '  Node ' + process.versions.node + '  |  Platform: ' + process.platform);
backendLog('info', '═══════════════════════════════════════════════════');

function createWindow() {
  nativeTheme.themeSource = 'dark';

  mainWindow = new BrowserWindow({
    width:     1440,
    height:    900,
    minWidth:  960,
    minHeight: 640,
    backgroundColor: '#1c1d21',
    frame: true,
    show: false,
    icon: path.join(__dirname, '../assets/icon.ico'),
    webPreferences: {
      nodeIntegration:  false,
      contextIsolation: true,
      sandbox:          false,
      preload: path.join(__dirname, 'preload.js'),
      webSecurity: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
    backendLog('success', 'Window ready — flushing ' + logBuffer.length + ' queued log entries');
    flushLogBuffer();
  });

  mainWindow.webContents.on('did-finish-load', () => {
    backendLog('info', 'Renderer loaded: ' + path.join(__dirname, '../renderer/index.html'));
    flushLogBuffer();
  });

  mainWindow.webContents.on('render-process-gone', (e, details) => {
    backendLog('error', 'Renderer crash: ' + JSON.stringify(details));
  });

  mainWindow.webContents.on('did-fail-load', (e, errCode, errDesc) => {
    backendLog('error', 'Page load failed: ' + errCode + ' ' + errDesc);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  buildMenu();
  backendLog('info', 'Window created OK');
}

app.whenReady().then(() => {
  backendLog('info', 'App ready — userData: ' + app.getPath('userData'));
  createWindow();
});

app.on('window-all-closed', () => {
  backendLog('info', 'All windows closed — quitting');
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// ─────────────────────────────────────────────────────────
//  APPLICATION MENU
// ─────────────────────────────────────────────────────────
function buildMenu() {
  const isMac = process.platform === 'darwin';
  const send  = (ch) => { if (mainWindow) mainWindow.webContents.send(ch); };

  const template = [
    ...(isMac ? [{ label: app.name, submenu: [
      { role: 'about' }, { type: 'separator' }, { role: 'services' }, { type: 'separator' },
      { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }
    ]}] : []),
    { label: 'File', submenu: [
      { label: 'New Tab',       accelerator: 'CmdOrCtrl+T', click: () => send('menu-new-tab') },
      { label: 'Close Tab',     accelerator: 'CmdOrCtrl+W', click: () => send('menu-close-tab') },
      { type: 'separator' },
      { label: 'Save Request',  accelerator: 'CmdOrCtrl+S', click: () => send('menu-save') },
      { type: 'separator' },
      { label: 'Import Collection…', click: async () => {
        const { filePaths, canceled } = await dialog.showOpenDialog(mainWindow, {
          title: 'Import ReqNova Collection',
          filters: [{ name: 'JSON', extensions: ['json'] }],
          properties: ['openFile']
        });
        if (!canceled && filePaths[0]) {
          try {
            const data = fs.readFileSync(filePaths[0], 'utf8');
            mainWindow.webContents.send('import-collection', data);
            backendLog('success', 'Imported collection from: ' + filePaths[0]);
          } catch(e) {
            backendLog('error', 'Import failed: ' + e.message);
            dialog.showErrorBox('Import Error', e.message);
          }
        }
      }},
      { label: 'Export Collections…', click: () => send('menu-export') },
      { type: 'separator' },
      ...(!isMac ? [{ role: 'quit' }] : [])
    ]},
    { label: 'Edit', submenu: [
      { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }
    ]},
    { label: 'View', submenu: [
      { label: 'Toggle DevTools', accelerator: 'F12',
        click: () => mainWindow?.webContents.toggleDevTools() },
      { role: 'reload',       accelerator: 'CmdOrCtrl+R' },
      { role: 'forceReload',  accelerator: 'CmdOrCtrl+Shift+R' },
      { type: 'separator' },
      { role: 'zoomIn',    accelerator: 'CmdOrCtrl+=' },
      { role: 'zoomOut',   accelerator: 'CmdOrCtrl+-' },
      { role: 'resetZoom', accelerator: 'CmdOrCtrl+0' },
      { type: 'separator' },
      { role: 'togglefullscreen' }
    ]},
    { label: 'Help', submenu: [
      { label: 'About ReqNova', click: () => {
        dialog.showMessageBox(mainWindow, {
          type: 'info', title: 'About ReqNova',
          message: 'ReqNova v' + app.getVersion(),
          detail: [
            'Free & Open-Source Desktop API Client',
            'Built with Electron ' + process.versions.electron,
            'Node.js ' + process.versions.node,
            '',
            'MIT License — Free forever. No subscription. No tracking.',
            '',
            'Data stored at:',
            app.getPath('userData')
          ].join('\n'),
          buttons: ['OK'],
          icon: path.join(__dirname, '../assets/icon.png')
        });
      }}
    ]}
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function getDigestChallenge(wwwAuth) {
  if (!wwwAuth) return null;
  if (Array.isArray(wwwAuth)) {
    for (const header of wwwAuth) {
      if (typeof header === 'string' && header.trim().toLowerCase().includes('digest')) {
        return header;
      }
    }
  } else if (typeof wwwAuth === 'string') {
    const lower = wwwAuth.toLowerCase();
    const digestIdx = lower.indexOf('digest');
    if (digestIdx !== -1) {
      return wwwAuth.substring(digestIdx);
    }
  }
  return null;
}

function generateDigestAuth(challenge, method, uri, authData, body) {
  const parseStr = (str) => {
    const res = {};
    const regex = /(\w+)\s*=\s*(?:"([^"]*)"|([^,;\s"'\(\)\[\]\{\}]+))/g;
    let match;
    while ((match = regex.exec(str)) !== null) {
      const key = match[1];
      const val = match[2] !== undefined ? match[2] : match[3];
      res[key] = val;
    }
    return res;
  };

  const digestIdx = challenge.toLowerCase().indexOf('digest');
  if (digestIdx === -1) return null;

  const paramsPart = challenge.substring(digestIdx + 6).trim();
  const parts = parseStr(paramsPart);

  const data = authData || {};
  const user = data.user || '';
  const pass = data.pass || '';
  
  // Use overrides if provided, otherwise default to server values
  const realm = data.realm || parts.realm;
  const nonce = data.nonce || parts.nonce;

  if (!realm || !nonce) {
    return null;
  }

  // Use override algorithm if provided, otherwise default to server or MD5
  const algo = (data.algorithm || parts.algorithm || 'MD5').toUpperCase();
  let hashAlgo = 'md5';
  if (algo.includes('SHA-256')) {
    hashAlgo = 'sha256';
  } else if (algo.includes('SHA-512')) {
    hashAlgo = 'sha512';
  }

  // Use override nonce count or default
  const nc = data.nc || '00000001';
  // Use override client nonce or generate one
  const cnonce = data.cnonce || crypto.randomBytes(8).toString('hex');

  let ha1;
  const rawHa1 = `${user}:${realm}:${pass}`;
  if (algo.endsWith('-SESS')) {
    const ha1Prime = crypto.createHash(hashAlgo).update(rawHa1).digest('hex');
    ha1 = crypto.createHash(hashAlgo).update(`${ha1Prime}:${nonce}:${cnonce}`).digest('hex');
  } else {
    ha1 = crypto.createHash(hashAlgo).update(rawHa1).digest('hex');
  }

  // Select qop: check override first (support forcing "none" explicitly by selecting none/empty), then default to server qop
  let selectedQop = '';
  if (data.qop === 'none') {
    selectedQop = '';
  } else if (data.qop) {
    selectedQop = data.qop.toLowerCase();
  } else if (parts.qop) {
    const qops = parts.qop.split(',').map(q => q.trim().toLowerCase());
    if (qops.includes('auth')) {
      selectedQop = 'auth';
    } else if (qops.includes('auth-int')) {
      selectedQop = 'auth-int';
    }
  }

  let ha2;
  if (selectedQop === 'auth-int') {
    const bodyStr = body || '';
    const bodyHash = crypto.createHash(hashAlgo).update(bodyStr).digest('hex');
    ha2 = crypto.createHash(hashAlgo).update(`${method}:${uri}:${bodyHash}`).digest('hex');
  } else {
    ha2 = crypto.createHash(hashAlgo).update(`${method}:${uri}`).digest('hex');
  }

  let response;
  if (selectedQop === 'auth' || selectedQop === 'auth-int') {
    response = crypto.createHash(hashAlgo).update(`${ha1}:${nonce}:${nc}:${cnonce}:${selectedQop}:${ha2}`).digest('hex');
  } else {
    response = crypto.createHash(hashAlgo).update(`${ha1}:${nonce}:${ha2}`).digest('hex');
  }

  let authStr = `Digest username="${user}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${response}"`;
  if (selectedQop) authStr += `, qop=${selectedQop}, nc=${nc}, cnonce="${cnonce}"`;
  const opaque = data.opaque || parts.opaque;
  if (opaque) authStr += `, opaque="${opaque}"`;
  authStr += `, algorithm=${algo}`;
  return authStr;
}

// ─────────────────────────────────────────────────────────
//  HTTP REQUEST  (Node.js → no CORS, no browser limits)
// ─────────────────────────────────────────────────────────
ipcMain.handle('http-request', async (event, opts) => {
  return new Promise((resolve) => {
    let t0 = Date.now();

    try {
      const parsedUrl = new URL(opts.url);
      const isHttps   = parsedUrl.protocol === 'https:';
      const lib       = isHttps ? https : http;
      const port      = parsedUrl.port ? parseInt(parsedUrl.port, 10) : (isHttps ? 443 : 80);

      const initialReqOpts = {
        hostname: parsedUrl.hostname,
        port,
        path:    parsedUrl.pathname + parsedUrl.search,
        method:  (opts.method || 'GET').toUpperCase(),
        headers: opts.headers || {},
        rejectUnauthorized: false
      };

      function executeRequest(reqOpts, isRetry = false) {
        if (!isRetry) t0 = Date.now();

        backendLog('req', `→ ${reqOpts.method}  ${opts.url}`);
        if (reqOpts.headers && Object.keys(reqOpts.headers).length)
          backendLog('info', 'Request Headers: ' + JSON.stringify(reqOpts.headers, null, 2));
        if (!isRetry && opts.body)
          backendLog('info', `Request Body (${fmtBytes(Buffer.byteLength(opts.body||'','utf8'))}): ` +
            (opts.body.length > 500 ? opts.body.slice(0,500)+'…' : opts.body));
        backendLog('info', `path="${reqOpts.path}"`);

        const req = lib.request(reqOpts, (res) => {
          backendLog('info', `← HTTP ${res.statusCode} ${res.statusMessage}  headers: ${JSON.stringify(res.headers)}`);

          if (res.statusCode === 401 && !isRetry && opts.auth && opts.auth.type === 'digest') {
            const wwwAuth = res.headers['www-authenticate'];
            const challenge = getDigestChallenge(wwwAuth);
            if (challenge) {
              backendLog('info', 'Received 401 Digest challenge. Retrying...');
              const authHeader = generateDigestAuth(challenge, reqOpts.method, reqOpts.path, opts.auth.data, opts.body);
              if (authHeader) {
                const retryOpts = { ...reqOpts, headers: { ...reqOpts.headers, 'Authorization': authHeader } };
                // Read stream to allow clean socket reuse
                res.on('data', () => {});
                res.on('end', () => executeRequest(retryOpts, true));
                return;
              }
            }
          }

          const chunks = [];
          res.on('data',  chunk => chunks.push(chunk));
          res.on('error', err  => {
            backendLog('error', 'Response stream error: ' + err.message);
            resolve({ ok: false, error: err.message });
          });
          res.on('end', () => {
            const body    = Buffer.concat(chunks);
            const elapsed = Date.now() - t0;
            const headers = {};
            Object.entries(res.headers).forEach(([k, v]) => { headers[k] = Array.isArray(v) ? v.join('; ') : v; });

            backendLog('res', `← ${res.statusCode} ${res.statusMessage}  ${fmtTime(elapsed)}  ${fmtBytes(body.length)}`);
            const preview = body.toString('utf8');
            backendLog('res', 'Response Body: ' + (preview.length > 1000 ? preview.slice(0,1000)+'…' : preview));

            resolve({ ok: true, status: res.statusCode, statusText: res.statusMessage || '', headers, body: preview, elapsed, size: body.length });
          });
        });

        req.on('error', err => {
          backendLog('error', 'Request error: ' + err.message + ' (code=' + err.code + ')');
          resolve({ ok: false, error: err.message + (err.code ? ' (' + err.code + ')' : '') });
        });

        req.on('socket', sock => {
          sock.on('connect', () => backendLog('info', `Socket connected to ${reqOpts.hostname}:${reqOpts.port}`));
        });

        if (opts.body) req.write(opts.body);

        // Apply request timeout if specified (0 = no timeout)
        if (opts.timeout && opts.timeout > 0) {
          req.setTimeout(opts.timeout, () => {
            req.destroy();
            backendLog('warning', `Request timed out after ${opts.timeout}ms  ${opts.url}`);
            resolve({ ok: false, error: `Request timed out after ${(opts.timeout/1000).toFixed(1)}s` });
          });
        }

        req.end();
      }

      executeRequest(initialReqOpts);

    } catch(err) {
      backendLog('error', 'Fatal request error: ' + err.message);
      resolve({ ok: false, error: err.message });
    }
  });
});

// ─────────────────────────────────────────────────────────
//  WEBSOCKET  (ws library — no browser restrictions)
// ─────────────────────────────────────────────────────────
const wsConnections = {};

ipcMain.handle('ws-connect', async (event, { tabId, url, protocols, headers, rejectUnauthorized, handshakeTimeout }) => {
  if (wsConnections[tabId]) {
    backendLog('ws', `[${tabId}] Closing existing connection before reconnecting`);
    try { wsConnections[tabId].terminate(); } catch(e) {}
    delete wsConnections[tabId];
  }

  backendLog('ws', `[${tabId}] Connecting → ${url}` +
    (protocols?.length ? `  protocols=[${protocols.join(',')}]` : ''));
  if (headers && Object.keys(headers).length) backendLog('ws', `[${tabId}] Headers: ${JSON.stringify(headers)}`);

  try {
    const wsOpts = { 
      // Only reject unauthorized if the user explicitly enables cert verification.
      // Default is false (skip verify) to avoid "unable to verify the first certificate"
      // errors with self-signed or internal-CA certificates.
      rejectUnauthorized: rejectUnauthorized === true,
      handshakeTimeout: handshakeTimeout || 10000,
      headers: headers || {}
    };
    const ws = protocols?.length
      ? new WebSocket(url, protocols, wsOpts)
      : new WebSocket(url, wsOpts);

    wsConnections[tabId] = ws;

    ws.on('open', () => {
      backendLog('ws', `[${tabId}] ✓ Connected  protocol="${ws.protocol}"  extensions="${ws.extensions}"`);
      sendToRenderer('ws-event', { tabId, type:'open', protocol:ws.protocol||'', extensions:ws.extensions||'' });
    });

    ws.on('message', (data, isBinary) => {
      const payload = Buffer.isBuffer(data)
        ? (isBinary ? data.toString('base64') : data.toString('utf8'))
        : String(data);
      const size = Buffer.isBuffer(data) ? data.length : Buffer.byteLength(payload,'utf8');
      backendLog('ws', `[${tabId}] ← Message (${fmtBytes(size)}): ` +
        (payload.length > 300 ? payload.slice(0,300)+'…' : payload));
      sendToRenderer('ws-event', { tabId, type:'message', data:payload, binary:isBinary, size });
    });

    ws.on('close', (code, reason) => {
      const r = reason?.toString() || '';
      backendLog('ws', `[${tabId}] Disconnected  code=${code}  reason="${r}"`);
      sendToRenderer('ws-event', { tabId, type:'close', code, reason:r });
      delete wsConnections[tabId];
    });

    ws.on('error', err => {
      backendLog('error', `[${tabId}] WS Error: ${err.message}`);
      sendToRenderer('ws-event', { tabId, type:'error', error:err.message });
    });

    ws.on('ping', data => {
      backendLog('ws', `[${tabId}] ← Ping received`);
      sendToRenderer('ws-event', { tabId, type:'ping', data:data?.toString()||'' });
    });

    ws.on('pong', data => {
      backendLog('ws', `[${tabId}] ← Pong received`);
      sendToRenderer('ws-event', { tabId, type:'pong', data:data?.toString()||'' });
    });

    ws.on('unexpected-response', (req, res) => {
      backendLog('error', `[${tabId}] Unexpected HTTP response: ${res.statusCode} ${res.statusMessage}`);
    });

    return { ok: true };
  } catch(err) {
    backendLog('error', `[${tabId}] ws-connect failed: ${err.message}`);
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ws-send', async (event, { tabId, data }) => {
  const ws = wsConnections[tabId];
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    const err = 'Not connected (state=' + (ws ? ws.readyState : 'null') + ')';
    backendLog('error', `[${tabId}] ws-send: ${err}`);
    return { ok: false, error: err };
  }
  try {
    ws.send(data);
    backendLog('ws', `[${tabId}] → Sent (${fmtBytes(Buffer.byteLength(data,'utf8'))}): ` +
      (data.length > 300 ? data.slice(0,300)+'…' : data));
    return { ok: true };
  } catch(err) {
    backendLog('error', `[${tabId}] ws-send error: ${err.message}`);
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ws-disconnect', async (event, { tabId }) => {
  const ws = wsConnections[tabId];
  if (ws) {
    backendLog('ws', `[${tabId}] User requested disconnect`);
    try { ws.close(1000, 'User disconnected'); } catch(e) {}
    delete wsConnections[tabId];
  }
  return { ok: true };
});

ipcMain.handle('ws-ping', async (event, { tabId }) => {
  const ws = wsConnections[tabId];
  if (!ws || ws.readyState !== WebSocket.OPEN)
    return { ok: false, error: 'Not connected' };
  try {
    ws.ping();
    backendLog('ws', `[${tabId}] → Ping sent`);
    return { ok: true };
  } catch(e) {
    backendLog('error', `[${tabId}] ping error: ${e.message}`);
    return { ok: false, error: e.message };
  }
});

// ─────────────────────────────────────────────────────────
//  PERSISTENT STORAGE  (files in userData, survive updates)
// ─────────────────────────────────────────────────────────
const DATA_FILES = {};  // built after app is ready

app.whenReady().then(() => {
  const base = app.getPath('userData');
  DATA_FILES.collections  = path.join(base, 'collections.json');
  DATA_FILES.globals      = path.join(base, 'globals.json');
  DATA_FILES.history      = path.join(base, 'history.json');
  DATA_FILES.environments = path.join(base, 'environments.json');
  DATA_FILES.settings     = path.join(base, 'settings.json');
  DATA_FILES.user         = path.join(base, 'user.json');
  DATA_FILES.tabs         = path.join(base, 'tabs.json');
  DATA_FILES.appsettings  = path.join(base, 'appsettings.json');
  backendLog('info', 'Storage directory: ' + base);
});

ipcMain.handle('store-get', (event, key) => {
  const file = DATA_FILES[key];
  if (!file) { backendLog('warning', 'store-get unknown key: ' + key); return null; }
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    backendLog('info', `store-get "${key}"  → ${Array.isArray(data) ? data.length + ' items' : typeof data}`);
    return data;
  } catch(e) {
    if (e.code !== 'ENOENT') backendLog('warning', `store-get "${key}" read error: ${e.message}`);
    return null;
  }
});

ipcMain.handle('store-set', (event, key, value) => {
  const file = DATA_FILES[key];
  if (!file) { backendLog('warning', 'store-set unknown key: ' + key); return false; }
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8');
    backendLog('info', `store-set "${key}"  saved ${fmtBytes(fs.statSync(file).size)}`);
    return true;
  } catch(e) {
    backendLog('error', `store-set "${key}" write error: ${e.message}`);
    return false;
  }
});

// ─────────────────────────────────────────────────────────
//  FILE EXPORT / MISC IPC
// ─────────────────────────────────────────────────────────
ipcMain.handle('export-file', async (event, { defaultName, content, filters }) => {
  backendLog('info', 'Export dialog opened: ' + defaultName);
  const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
    defaultPath: defaultName || 'export.json',
    filters:     filters || [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePath) { backendLog('info', 'Export canceled'); return { ok: false }; }
  try {
    fs.writeFileSync(filePath, content, 'utf8');
    backendLog('success', 'Exported to: ' + filePath + '  (' + fmtBytes(content.length) + ')');
    return { ok: true, filePath };
  } catch(e) {
    backendLog('error', 'Export write error: ' + e.message);
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('open-external', (event, url) => {
  backendLog('info', 'Opening external URL: ' + url);
  shell.openExternal(url);
});

ipcMain.handle('get-version', () => ({
  app:      app.getVersion(),
  electron: process.versions.electron,
  node:     process.versions.node,
  platform: process.platform,
  userData: app.getPath('userData')
}));

// ─────────────────────────────────────────────────────────
//  HELPERS
// ─────────────────────────────────────────────────────────
function sendToRenderer(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.send(channel, data); } catch(e) {}
  }
}

function fmtBytes(b) {
  b = Number(b) || 0;
  if (b < 1024)    return b + ' B';
  if (b < 1048576) return (b/1024).toFixed(1) + ' KB';
  return (b/1048576).toFixed(2) + ' MB';
}

function fmtTime(ms) {
  return ms < 1000 ? ms + ' ms' : (ms/1000).toFixed(2) + ' s';
}
