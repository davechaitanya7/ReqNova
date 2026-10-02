'use strict';
/* ══════════════════════════════════════════════════════════
   ReqNova — Complete App (Postman-identical features)
   Fixes: Save, Collections tree, Postman import, Login,
          Folders, Context menus, Env manager, Full pm API
══════════════════════════════════════════════════════════ */

// ─── STATE ────────────────────────────────────────────────
let tabs = [], activeTabId = null, tabSeq = 0;
let collections = [], environments = [], globals = [], activeEnvId = null;
let requestHistory = [], allLogs = [];
let splitRatio = 0.52, consoleH = 160, sidebarWidth = 260;
let editingEnvId = null, envDirty = false;
let currentUser = null;        // {name, email, avatar}
let wsSentCount = 0, wsRecvCount = 0, wsConnectTime = null;
const wsConnected = {};
let reqAborted = false, runnerAborted = false;
let ctxMenuTarget = null;
let appSettings = { followRedirects: true, sslVerify: false, maxLogs: 5000, requestTimeout: 30000 };
let resSearchMatches = [], resSearchIdx = 0;

// ─── INIT ─────────────────────────────────────────────────
async function init() {
  // Load user from storage
  currentUser = await window.api.storeGet('user') || null;

  if (currentUser) {
    showMainApp();
  } else {
    showLoginScreen();
  }
}

// ─── LOGIN SYSTEM ─────────────────────────────────────────
function showLoginScreen() {
  document.getElementById('login-screen').style.display = 'flex';
  document.getElementById('main-app').style.display = 'none';
}

function showMainApp() {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('main-app').style.display = 'flex';
  startApp();
}

function switchLoginTab(tab) {
  document.getElementById('lt-signin').classList.toggle('active', tab === 'signin');
  document.getElementById('lt-signup').classList.toggle('active', tab === 'signup');
  document.getElementById('lf-signin').style.display = tab === 'signin' ? '' : 'none';
  document.getElementById('lf-signup').style.display = tab === 'signup' ? '' : 'none';
}

function doSignIn() {
  const email = document.getElementById('li-email').value.trim();
  const pass  = document.getElementById('li-pass').value;
  const err   = document.getElementById('li-err');
  err.textContent = '';
  if (!email) { err.textContent = 'Email is required'; return; }
  if (!pass)  { err.textContent = 'Password is required'; return; }
  if (!/\S+@\S+\.\S+/.test(email)) { err.textContent = 'Invalid email address'; return; }

  // Load stored user and verify
  window.api.storeGet('user').then(stored => {
    if (!stored) { err.textContent = 'No account found. Please sign up first.'; return; }
    if (stored.email !== email) { err.textContent = 'Email or password incorrect'; return; }
    if (stored.password !== btoa(pass)) { err.textContent = 'Email or password incorrect'; return; }
    currentUser = stored;
    showMainApp();
  });
}

function doSignUp() {
  const name  = document.getElementById('su-name').value.trim();
  const email = document.getElementById('su-email').value.trim();
  const pass  = document.getElementById('su-pass').value;
  const err   = document.getElementById('su-err');
  err.textContent = '';
  if (!name)  { err.textContent = 'Name is required'; return; }
  if (!email) { err.textContent = 'Email is required'; return; }
  if (!/\S+@\S+\.\S+/.test(email)) { err.textContent = 'Invalid email address'; return; }
  if (pass.length < 8) { err.textContent = 'Password must be at least 8 characters'; return; }

  const user = { name, email, password: btoa(pass), avatar: name[0].toUpperCase() };
  window.api.storeSet('user', user).then(() => {
    currentUser = user;
    showMainApp();
  });
}

function skipLogin() {
  currentUser = { name: 'Guest', email: '', avatar: 'G', guest: true };
  showMainApp();
}

function signOut() {
  closeUserMenu();
  if (currentUser?.guest) {
    currentUser = null;
    showLoginScreen();
    return;
  }
  const ok = confirm('Sign out of ReqNova?');
  if (!ok) return;
  currentUser = null;
  showLoginScreen();
}

function openProfileModal() {
  closeUserMenu();
  if (!currentUser || currentUser.guest) { toast('Sign in to edit profile', 'info'); return; }
  document.getElementById('profile-display-name').textContent = currentUser.name;
  document.getElementById('profile-email-disp').textContent   = currentUser.email;
  document.getElementById('profile-avatar-big').textContent   = currentUser.avatar || currentUser.name[0];
  document.getElementById('prf-name').value  = currentUser.name;
  document.getElementById('prf-email').value = currentUser.email;
  document.getElementById('prf-pass').value  = '';
  document.getElementById('prf-err').textContent = '';
  openModal('profile-modal');
}

function saveProfile() {
  const name  = document.getElementById('prf-name').value.trim();
  const email = document.getElementById('prf-email').value.trim();
  const pass  = document.getElementById('prf-pass').value;
  const err   = document.getElementById('prf-err');
  err.textContent = '';
  if (!name)  { err.textContent = 'Name is required'; return; }
  if (!email) { err.textContent = 'Email is required'; return; }
  if (pass && pass.length < 8) { err.textContent = 'Password must be at least 8 characters'; return; }
  currentUser.name   = name;
  currentUser.email  = email;
  currentUser.avatar = name[0].toUpperCase();
  if (pass) currentUser.password = btoa(pass);
  window.api.storeSet('user', currentUser).then(() => {
    updateUserBadge();
    closeModal('profile-modal');
    toast('Profile saved', 'success');
  });
}

function toggleUserMenu() {
  const menu = document.getElementById('user-menu');
  menu.classList.toggle('hidden');
}
function closeUserMenu() {
  document.getElementById('user-menu')?.classList.add('hidden');
}

function updateUserBadge() {
  if (!currentUser) return;
  const av = document.getElementById('user-avatar');
  const nm = document.getElementById('user-name-badge');
  const pb = document.getElementById('user-plan-badge');
  const umN = document.getElementById('um-name');
  const umE = document.getElementById('um-email');
  const umU = document.getElementById('um-upgrade-btn');
  
  if (av) av.textContent = currentUser.avatar || currentUser.name[0] || '?';
  if (nm) nm.textContent = currentUser.guest ? 'Guest' : currentUser.name;
  
  const tier = currentUser.subscription_tier || 'free';
  if (pb) {
    pb.textContent = tier.toUpperCase();
    pb.className = 'plan-badge ' + tier;
    pb.style.display = currentUser.guest ? 'none' : 'inline-block';
  }
  
  if (umU) {
    umU.style.display = (tier === 'pro') ? 'none' : 'block';
  }
  
  if (umN) umN.textContent = currentUser.name;
  if (umE) umE.textContent = currentUser.email || 'Guest (not signed in)';
}

function openFeedbackModal() {
  closeUserMenu();
  document.getElementById('fb-category').value = 'Bug Report';
  document.getElementById('fb-name').value = (currentUser && !currentUser.guest) ? currentUser.name : '';
  document.getElementById('fb-email').value = (currentUser && !currentUser.guest) ? currentUser.email : '';
  document.getElementById('fb-message').value = '';
  document.getElementById('fb-err').textContent = '';
  openModal('feedback-modal');
}

async function submitFeedbackForm() {
  const category = document.getElementById('fb-category').value;
  const name = document.getElementById('fb-name').value.trim();
  const email = document.getElementById('fb-email').value.trim();
  const message = document.getElementById('fb-message').value.trim();
  const err = document.getElementById('fb-err');
  
  err.textContent = '';
  if (!message) { err.textContent = 'Feedback message is required'; return; }

  try {
    const response = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, name, email, message })
    });
    const data = await response.json();
    if (data.ok) {
      closeModal('feedback-modal');
      toast('Feedback submitted successfully! Thank you.', 'success');
    } else {
      err.textContent = data.error || 'Failed to submit feedback';
    }
  } catch (e) {
    err.textContent = 'Feedback submission is only available in hosted web mode.';
  }
}

function openUpgradeModal() {
  closeUserMenu();
  const btn = document.getElementById('upgrade-checkout-btn');
  if (btn) {
    btn.disabled = false;
    btn.textContent = (currentUser && currentUser.guest) ? 'Sign In to Upgrade' : 'Upgrade Now →';
  }
  openModal('upgrade-modal');
}

async function startProCheckout() {
  if (currentUser && currentUser.guest) {
    closeModal('upgrade-modal');
    signOut();
    toast('Please sign in or sign up to upgrade to Pro', 'info');
    return;
  }
  const btn = document.getElementById('upgrade-checkout-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Redirecting to Stripe...';
  }
  
  try {
    const response = await fetch('/api/billing/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    const data = await response.json();
    if (data.ok && data.url) {
      window.location.href = data.url;
    } else {
      toast(data.error || 'Checkout redirect failed', 'error');
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Upgrade Now →';
      }
    }
  } catch (e) {
    toast('Stripe checkout is only available in hosted web mode.', 'error');
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Upgrade Now →';
    }
  }
}

// ─── APP START (after login) ───────────────────────────────
async function startApp() {
  collections    = await window.api.storeGet('collections')  || [];
  environments   = await window.api.storeGet('environments') || [];
  globals        = await window.api.storeGet('globals')      || [];
  requestHistory = await window.api.storeGet('history')      || [];
  const settings = await window.api.storeGet('settings')     || {};
  const saved_as = await window.api.storeGet('appsettings')  || {};
  appSettings    = { ...appSettings, ...saved_as };
  activeEnvId    = settings.activeEnvId || null;

  updateUserBadge();
  renderEnvSelect();
  renderEnvSidebarList();
  updateTopEnvSelect();
  renderCollections();
  renderHistory();

  // Restore persisted tabs
  const savedTabs = await window.api.storeGet('tabs');
  if (savedTabs?.tabs?.length) {
    tabs = savedTabs.tabs;
    tabSeq = tabs.length;
    const prevActive = savedTabs.activeTabId;
    const found = tabs.find(t => t.id === prevActive);
    activeTabId = found ? prevActive : tabs[0].id;
    renderTabStrip();
    renderContent();
  } else {
    newTab();
  }

  window.api.onBackendLog(entry => addLog(entry.level, '[BACKEND] ' + entry.msg, true));
  window.api.onWsEvent(handleWsEvent);
  window.api.onMenuEvent((ev, data) => {
    if (ev === 'menu-new-tab')      newTab();
    if (ev === 'menu-close-tab')    closeTab(activeTabId);
    if (ev === 'menu-save')         openSaveModal();
    if (ev === 'menu-export')       exportAllData();
    if (ev === 'import-collection') importCollectionData(data);
  });

  document.addEventListener('keydown', onKey);
  document.addEventListener('click', e => {
    if (!e.target.closest('#user-menu') && !e.target.closest('.user-badge')) closeUserMenu();
    if (!e.target.closest('#ctx-menu')) hideCtxMenu();
  });

  addLog('success', '🌊 ReqNova ready — MIT License, free & open-source');
  addLog('info', 'Ctrl+Enter=Send  Ctrl+T=New Tab  Ctrl+S=Save  Ctrl+W=Close  Ctrl+K=Search  ?=Shortcuts');
}

// ─── TABS ──────────────────────────────────────────────────
function newTab(cfg = {}) {
  const id = 'tab_' + Date.now() + '_' + (tabSeq++);
  const t = {
    id, name: cfg.name || 'New Request',
    method: cfg.method || 'GET', url: cfg.url || '',
    params: cfg.params || [], headers: cfg.headers || [],
    bodyType: cfg.bodyType || 'none', rawFmt: cfg.rawFmt || 'json',
    rawBody: cfg.rawBody || '', formData: cfg.formData || [],
    urlenc: cfg.urlenc || [], gqlQuery: cfg.gqlQuery || '', gqlVars: cfg.gqlVars || '',
    authType: cfg.authType || 'none', authData: cfg.authData || {},
    preScript: cfg.preScript || '', testScript: cfg.testScript || '',
    wsProtos: cfg.wsProtos || '',
    wsCert: cfg.wsCert !== undefined ? cfg.wsCert : false,  // false = skip SSL verify (avoids self-signed cert errors)
    wsTimeout: cfg.wsTimeout || 0,
    response: null, wsMessages: []
  };
  tabs.push(t);
  switchTab(id);
  renderTabStrip();
  return t;
}

function closeTab(id) {
  if (tabs.length === 1) { newTab(); return; }
  const idx = tabs.findIndex(t => t.id === id);
  if (wsConnected[id]) window.api.wsDisconnect({ tabId: id });
  tabs.splice(idx, 1);
  if (activeTabId === id) switchTab(tabs[Math.min(idx, tabs.length-1)].id);
  renderTabStrip();
}

function switchTab(id) {
  saveState();
  activeTabId = id;
  renderTabStrip();
  renderContent();
}

function saveState() {
  const t = tabs.find(t => t.id === activeTabId);
  if (!t) return;
  const g = id => document.getElementById(id);
  const gv = id => { const el = g(id); return el ? el.value : undefined; };
  if (gv('method-sel') !== undefined) t.method = gv('method-sel') || t.method;
  if (gv('url-inp')    !== undefined) t.url    = gv('url-inp');
  if (gv('raw-body')   !== undefined) t.rawBody = gv('raw-body');  // allow empty
  if (gv('raw-fmt')    !== undefined) t.rawFmt  = gv('raw-fmt') || t.rawFmt;
  if (gv('auth-type-sel') !== undefined) t.authType = gv('auth-type-sel') || t.authType;
  if (gv('pre-script')   !== undefined) t.preScript  = gv('pre-script');
  if (gv('test-script')  !== undefined) t.testScript = gv('test-script');
  if (gv('ws-protos')    !== undefined) t.wsProtos   = gv('ws-protos');
  if (gv('gql-query')    !== undefined) t.gqlQuery   = gv('gql-query');
  if (gv('gql-vars')     !== undefined) t.gqlVars    = gv('gql-vars');
  // Save WS-specific settings from the Settings pane
  const wsCertEl = document.getElementById('ws-cert');
  if (wsCertEl !== null) t.wsCert = wsCertEl.checked;
  const wsTimeoutEl = document.getElementById('ws-timeout');
  if (wsTimeoutEl !== null) t.wsTimeout = parseInt(wsTimeoutEl.value) || 0;
  const br = document.querySelector('input[name="btype"]:checked');
  if (br) t.bodyType = br.value;
  t.params   = kvRows('params-tbl');
  t.headers  = kvRows('headers-tbl');
  t.formData = kvRows('form-tbl');
  t.urlenc   = kvRows('urlenc-tbl');
  saveAuthFields(t);
  persistTabs();
}

function saveAuthFields(t) {
  t.authData = {};
  const v = id => document.getElementById(id)?.value || '';
  if (t.authType === 'bearer') t.authData.token = v('a-token');
  if (t.authType === 'basic') { t.authData.user = v('a-user'); t.authData.pass = v('a-pass'); }
  if (t.authType === 'digest') {
    t.authData.user = v('a-user');
    t.authData.pass = v('a-pass');
    t.authData.realm = v('a-realm');
    t.authData.nonce = v('a-nonce');
    t.authData.algorithm = v('a-algo');
    t.authData.qop = v('a-qop');
    t.authData.nc = v('a-nc');
    t.authData.cnonce = v('a-cnonce');
    t.authData.opaque = v('a-opaque');
  }
  if (t.authType === 'apikey') { t.authData.key = v('a-key'); t.authData.val = v('a-val'); t.authData.to = v('a-to') || 'header'; }
  if (t.authType === 'oauth2') { t.authData.token = v('a-oauth'); t.authData.prefix = v('a-prefix') || 'Bearer'; }
}

function renderTabStrip() {
  const strip = document.getElementById('tabs-scroll');
  if (!strip) return;
  strip.innerHTML = tabs.map(t => `
    <div class="tab-pill${t.id === activeTabId ? ' active' : ''}" onclick="switchTab('${t.id}')" ondblclick="renameTab('${t.id}')" title="Double-click to rename">
      <span class="mb m-${t.method}" style="font-size:9px;min-width:34px">${t.method}</span>
      <span class="tab-name-txt">${esc(t.name)}</span>
      <span class="tab-x" onclick="event.stopPropagation();closeTab('${t.id}')">✕</span>
    </div>`).join('');
}

// ─── CONTENT RENDER ────────────────────────────────────────
function renderContent() {
  const t  = tabs.find(t => t.id === activeTabId);
  const tc = document.getElementById('tab-content');
  if (!tc || !t) return;
  tc.innerHTML = t.method === 'WS' ? wsViewHtml(t) : requestViewHtml(t);
  bindContent(t);
  updateMethodColor(t.method);
  if (t.response && t.method !== 'WS') restoreRes(t.response);
  if (t.method === 'WS') restoreWs(t);
  // Restore logs
  const ce = document.getElementById('console-entries');
  if (ce) { ce.innerHTML = ''; allLogs.forEach(l => renderLogRow(l)); }
}

function requestViewHtml(t) {
  return `<div class="request-view">
  <div class="url-bar">
    <select class="method-sel" id="method-sel" onchange="onMethodChange(this.value)">
      ${['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'].map(m => `<option${t.method===m?' selected':''}>${m}</option>`).join('')}
      <option${t.method==='WS'?' selected':''} value="WS" style="color:#a855f7">WS — WebSocket</option>
    </select>
    <input class="url-inp" id="url-inp" value="${esc(t.url)}"
      placeholder="Enter URL or paste cURL… e.g. https://api.example.com/users"
      onkeydown="if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){event.preventDefault();sendRequest()}">
    <button class="save-btn2" onclick="openSaveModal()">💾 Save</button>
    <button class="send-btn" id="send-btn" onclick="sendRequest()">▶  Send</button>
    <button class="send-dl-btn" id="send-dl-btn" onclick="sendAndDownload()" title="Send & save response to file">⬇ Save</button>
    <button class="cancel-btn hidden" id="cancel-btn" onclick="cancelReq()">✕ Cancel</button>
  </div>
  <div class="ptabs" id="req-ptabs">
    <div class="ptab active" onclick="switchReqTab('params',this)">Params <span class="cpill" id="cnt-params"></span></div>
    <div class="ptab" onclick="switchReqTab('auth',this)">Authorization</div>
    <div class="ptab" onclick="switchReqTab('headers',this)">Headers <span class="cpill" id="cnt-headers"></span></div>
    <div class="ptab" onclick="switchReqTab('body',this)">Body</div>
    <div class="ptab" onclick="switchReqTab('prescript',this)">Pre-request</div>
    <div class="ptab" onclick="switchReqTab('tests',this)">Tests</div>
  </div>
  <div class="split" id="split">
    <div class="req-pane" id="req-pane" style="flex:${splitRatio} 0 0;overflow:hidden;display:flex;flex-direction:column">
      <div id="pane-params" class="kv-area">
        <div class="kv-hint">Query params auto-appended to URL. Use <code style="background:var(--bg4);padding:1px 4px;border-radius:3px;font-family:var(--mono);color:var(--cyan);font-size:10px">{{variable}}</code> for env variables.</div>
        <table class="kv-tbl"><thead><tr><th></th><th>Key</th><th>Value</th><th>Description</th><th></th></tr></thead><tbody id="params-tbl"></tbody></table>
        <button class="add-row" onclick="addKvRow('params-tbl')">+ Add Parameter</button>
      </div>
      <div id="pane-auth" class="auth-area hidden">
        <div class="auth-type-row"><span class="auth-lbl">Type</span>
          <select class="auth-sel" id="auth-type-sel" onchange="renderAuthFields(this.value)">
            <option value="none">No Auth</option><option value="bearer">Bearer Token</option>
            <option value="basic">Basic Auth</option><option value="digest">Digest Auth</option><option value="apikey">API Key</option>
            <option value="oauth2">OAuth 2.0</option>
          </select>
        </div>
        <div class="auth-fields" id="auth-fields"></div>
      </div>
      <div id="pane-headers" class="kv-area hidden">
        <div class="kv-hint">Custom headers. Content-Type is auto-added based on body type.</div>
        <table class="kv-tbl"><thead><tr><th></th><th>Key</th><th>Value</th><th>Description</th><th></th></tr></thead><tbody id="headers-tbl"></tbody></table>
        <button class="add-row" onclick="addKvRow('headers-tbl')">+ Add Header</button>
      </div>
      <div id="pane-body" class="body-pane hidden">
        <div class="body-type-row">
          <div class="radio-grp">
            ${['none','raw','form-data','urlencoded','GraphQL'].map(v =>
              `<label class="rl"><input type="radio" name="btype" value="${v}"${t.bodyType===v?' checked':''} onchange="onBodyType('${v}')"> ${v}</label>`).join('')}
          </div>
          <select class="fsel" id="raw-fmt" style="display:${t.bodyType==='raw'?'':'none'}" onchange="">
            ${['json','text','xml','html'].map(f=>`<option value="${f}"${t.rawFmt===f?' selected':''}>${f.toUpperCase()}</option>`).join('')}
          </select>
          <button class="btn-ghost" id="beautify-btn" onclick="beautify()" style="font-size:11px;display:${t.bodyType==='raw'?'':'none'}">✦ Beautify</button>
        </div>
        <div class="body-editor" id="body-editor">
          <div class="body-ph" id="body-none" style="${t.bodyType!=='none'?'display:none':''}">This request has no body</div>
          <textarea class="code-ta${t.bodyType!=='raw'?' hidden':''}" id="raw-body" placeholder="Request body…" spellcheck="false">${esc(t.rawBody)}</textarea>
          <div class="${t.bodyType!=='form-data'?'hidden':''} kv-area" id="form-area">
            <table class="kv-tbl"><thead><tr><th></th><th>Key</th><th>Value</th><th>Description</th><th></th></tr></thead><tbody id="form-tbl"></tbody></table>
            <button class="add-row" onclick="addKvRow('form-tbl')">+ Add Field</button>
          </div>
          <div class="${t.bodyType!=='urlencoded'?'hidden':''} kv-area" id="urlenc-area">
            <table class="kv-tbl"><thead><tr><th></th><th>Key</th><th>Value</th><th>Description</th><th></th></tr></thead><tbody id="urlenc-tbl"></tbody></table>
            <button class="add-row" onclick="addKvRow('urlenc-tbl')">+ Add Field</button>
          </div>
          <div class="${t.bodyType!=='GraphQL'?'hidden':''} p14" id="gql-area" style="flex:1;overflow:auto">
            <div style="font-size:11px;color:var(--text3);margin-bottom:5px">Query</div>
            <textarea class="code-ta" id="gql-query" placeholder="{ users { id name } }" style="height:120px;margin-bottom:10px">${esc(t.gqlQuery)}</textarea>
            <div style="font-size:11px;color:var(--text3);margin-bottom:5px">Variables (JSON)</div>
            <textarea class="code-ta" id="gql-vars" placeholder='{"id": 1}' style="height:80px">${esc(t.gqlVars)}</textarea>
          </div>
        </div>
      </div>
      <div id="pane-prescript" class="script-pane hidden">
        <textarea class="code-ta" id="pre-script" style="flex:1" spellcheck="false"
          placeholder="// Runs before each request&#10;// pm.environment.set('token', 'abc');&#10;// console.log('ready');">${esc(t.preScript)}</textarea>
        <div class="script-note"><code>pm.environment.set/get(key,val)</code> &nbsp;<code>pm.globals.set/get(key,val)</code> &nbsp;<code>pm.variables.get(key)</code> &nbsp;<code>console.log()</code></div>
      </div>
      <div id="pane-tests" class="script-pane hidden">
        <textarea class="code-ta" id="test-script" style="flex:1" spellcheck="false"
          placeholder="pm.test('Status 200', () => {&#10;  pm.response.to.have.status(200);&#10;});&#10;pm.test('Has id', () => {&#10;  pm.expect(pm.response.json()).to.have.property('id');&#10;});">${esc(t.testScript)}</textarea>
        <div class="script-note"><code>pm.test(name,fn)</code> &nbsp;<code>pm.expect(val).to.equal/include/have.property...</code> &nbsp;<code>pm.response.json()</code> &nbsp;<code>pm.response.status</code></div>
      </div>
    </div>
    <div class="drag-handle" id="drag-handle" onmousedown="startSplitDrag(event)"></div>
    <div class="res-pane" id="res-pane" style="flex:1 0 0">
      <div class="res-stat-bar">
        <span class="res-tag">Response</span>
        <div id="res-stats" style="display:none;display:flex;gap:14px;align-items:center">
          <span style="display:flex;align-items:center;gap:5px"><span class="res-tag">Status</span><span class="stat-chip" id="res-status">—</span></span>
          <span style="display:flex;align-items:center;gap:5px"><span class="res-tag">Time</span><span id="res-time">—</span></span>
          <span style="display:flex;align-items:center;gap:5px"><span class="res-tag">Size</span><span id="res-size">—</span></span>
        </div>
        <div id="res-hint" style="color:var(--text3);font-size:12px">Click Send to get a response</div>
        <div class="res-actions">
          <button class="copy-curl-btn hidden" id="copy-curl-btn" onclick="copyAsCurl()">⊂ cURL</button>
          <button class="icon-btn hidden" id="copy-btn" onclick="copyRes()">📋 Copy</button>
          <button class="icon-btn hidden" id="save-res-btn" onclick="saveRes()">⬇ Save</button>
          <select class="fsel" id="view-mode" onchange="reRender()"><option value="pretty">Pretty</option><option value="raw">Raw</option></select>
          <select class="fsel" id="wrap-mode" onchange="reRender()" title="Word wrap"><option value="wrap">Wrap</option><option value="nowrap">No Wrap</option></select>
        </div>
      </div>
      <div class="ptabs" id="res-ptabs">
        <div class="ptab active" onclick="switchResTab('body',this)">Body</div>
        <div class="ptab" onclick="switchResTab('res-headers',this)">Headers <span class="cpill" id="cnt-res-h">0</span></div>
        <div class="ptab" onclick="switchResTab('cookies',this)">Cookies</div>
        <div class="ptab" onclick="switchResTab('test-results',this)">Test Results <span class="cpill" id="cnt-tests">0</span></div>
      </div>
      <div class="res-body-area">
        <div class="res-empty" id="res-empty"><div class="ei">🚀</div><div class="et">Enter a URL and click Send</div><div class="es">Response will appear here</div></div>
        <pre class="res-pre hidden" id="res-body-pre"></pre>
        <div class="hidden ov-auto p14" id="res-headers-panel" style="flex:1">
          <table class="res-tbl"><thead><tr><th style="font-size:10px;font-weight:600;text-transform:uppercase;color:var(--text3);padding:4px 9px">Header</th><th style="font-size:10px;font-weight:600;text-transform:uppercase;color:var(--text3);padding:4px 9px">Value</th></tr></thead><tbody id="res-headers-tbl"></tbody></table>
        </div>
        <div class="hidden ov-auto p14" id="res-cookies-panel" style="flex:1;color:var(--text3);font-size:12px"><div id="res-cookies-body">No Set-Cookie headers in this response.</div></div>
        <div class="hidden ov-auto p14" id="res-tests-panel" style="flex:1"><div id="res-tests-body"><div style="color:var(--text3);font-size:12px">No tests ran yet.</div></div></div>
      </div>
      <div class="res-search-wrap hidden" id="res-search-wrap">
        <input class="res-search-inp" id="res-search-inp" placeholder="Search in response… (Ctrl+F)" oninput="searchInResponse(this.value)" onkeydown="if(event.key==='Escape')clearResSearch();if(event.key==='Enter')nextResMatch(event.shiftKey)">
        <span class="res-match-count" id="res-match-count"></span>
        <button class="btn-ghost" onclick="prevResMatch()" style="font-size:11px">▲</button>
        <button class="btn-ghost" onclick="nextResMatch()" style="font-size:11px">▼</button>
        <button class="btn-ghost" onclick="clearResSearch()" style="font-size:11px">✕</button>
      </div>
    </div>
  </div>
  <div class="console-panel" id="console-panel" style="height:${consoleH}px">
    <div class="console-resize" onmousedown="startConsoleDrag(event)"></div>
    <div class="console-toolbar">
      <span class="console-title"><span class="console-dot"></span>Console <span style="font-size:10px;color:var(--text3);font-weight:400;margin-left:4px">Backend + Frontend</span></span>
      <select class="cfsel" id="log-filter" onchange="filterLogs()">
        <option value="all">All</option><option value="req">Requests</option><option value="res">Responses</option><option value="ws">WebSocket</option><option value="error">Errors</option><option value="info">Info</option>
      </select>
      <div style="display:flex;gap:5px;margin-left:auto">
        <button class="btn-ghost" onclick="copyAllLogs()" style="font-size:11px">📋 Copy</button>
        <button class="btn-ghost" onclick="clearLogs()" style="font-size:11px">🗑 Clear</button>
      </div>
    </div>
    <div class="console-entries" id="console-entries"></div>
  </div>
</div>`;
}

function bindContent(t) {
  setKvRows('params-tbl',  t.params);
  setKvRows('headers-tbl', t.headers);
  setKvRows('form-tbl',    t.formData);
  setKvRows('urlenc-tbl',  t.urlenc);
  const as = document.getElementById('auth-type-sel');
  if (as) { as.value = t.authType; renderAuthFields(t.authType, t.authData); }
  updateBadges();
}

// ─── SIDEBAR TAB SWITCHING ────────────────────────────────
function switchSidebarTab(name) {
  ['collections','environments','history'].forEach(n => {
    document.getElementById('stab-'+n)?.classList.toggle('active', n === name);
    document.getElementById('stabcontent-'+n)?.classList.toggle('hidden', n !== name);
  });
}

// ─── PANE SWITCHING ───────────────────────────────────────
function switchReqTab(name, el) {
  document.getElementById('req-ptabs')?.querySelectorAll('.ptab').forEach(e => e.classList.remove('active'));
  el.classList.add('active');
  ['params','auth','headers','body','prescript','tests','message','settings'].forEach(p => {
    const pane = document.getElementById('pane-'+p);
    if (pane) pane.classList.toggle('hidden', p !== name);
  });
}

function switchResTab(name, el) {
  document.getElementById('res-ptabs')?.querySelectorAll('.ptab').forEach(e => e.classList.remove('active'));
  el.classList.add('active');
  const t = tabs.find(t => t.id === activeTabId);
  const hasRes = !!t?.response;
  const map = {'body':'res-body-pre','res-headers':'res-headers-panel','cookies':'res-cookies-panel','test-results':'res-tests-panel'};
  Object.entries(map).forEach(([k,id]) => {
    const el2 = document.getElementById(id);
    if (!el2) return;
    if (k === 'body') {
      el2.classList.toggle('hidden', !(name === 'body' && hasRes));
    } else {
      el2.classList.toggle('hidden', k !== name);
    }
  });
  document.getElementById('res-empty')?.classList.toggle('hidden', name !== 'body' || hasRes);
}

// ─── METHOD ───────────────────────────────────────────────
function onMethodChange(m) {
  saveState();
  const t = tabs.find(t => t.id === activeTabId);
  if (t) t.method = m;
  renderTabStrip();
  updateMethodColor(m);
  if (m === 'WS') renderContent();
}

function updateMethodColor(m) {
  const el = document.getElementById('method-sel');
  if (!el) return;
  const c = {GET:'#49cc90',POST:'#61affe',PUT:'#fca130',PATCH:'#50e3c2',DELETE:'#f93e3e',HEAD:'#9012fe',OPTIONS:'#61affe',WS:'#a855f7'};
  el.style.color = c[m] || 'var(--text)';
}

// ─── BODY TYPE ────────────────────────────────────────────
function onBodyType(type) {
  ['body-none','raw-body','form-area','urlenc-area','gql-area'].forEach(id => document.getElementById(id)?.classList.add('hidden'));
  const rfmt = document.getElementById('raw-fmt');
  const bBtn = document.getElementById('beautify-btn');
  if (rfmt) rfmt.style.display = type === 'raw' ? '' : 'none';
  if (bBtn) bBtn.style.display = type === 'raw' ? '' : 'none';
  const map = {none:'body-none',raw:'raw-body','form-data':'form-area',urlencoded:'urlenc-area',GraphQL:'gql-area'};
  document.getElementById(map[type])?.classList.remove('hidden');
  const t = tabs.find(t => t.id === activeTabId);
  if (t) t.bodyType = type;
}

function beautify() {
  const el  = document.getElementById('raw-body');
  const fmt = document.getElementById('raw-fmt')?.value;
  if (!el?.value.trim()) return;
  try {
    if (fmt === 'json') {
      el.value = JSON.stringify(JSON.parse(el.value), null, 2);
      toast('Beautified ✦','success',1500);
    } else if (fmt === 'xml') {
      el.value = beautifyXml(el.value);
      toast('Beautified ✦','success',1500);
    } else if (fmt === 'html') {
      el.value = beautifyHtml(el.value);
      toast('Beautified ✦','success',1500);
    } else {
      toast('Beautify not available for this format','info');
    }
  } catch(e) { toast('Parse error: ' + e.message,'error'); }
}

// ─── KV ROWS ──────────────────────────────────────────────
function addKvRow(id) {
  const tbody = document.getElementById(id);
  if (!tbody) return;
  const tr = makeKvRow('','','',true);
  tbody.appendChild(tr);
  tr.querySelector('.kvi').focus();
  updateBadges();
}
function makeKvRow(key, val, desc, enabled) {
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td style="width:32px;text-align:center"><input type="checkbox" ${enabled?'checked':''} onchange="updateBadges()"></td>
    <td><input class="kvi" placeholder="Key" value="${esc(key)}" oninput="updateBadges();resolveVar(this)"></td>
    <td><input class="kvi" placeholder="Value" value="${esc(val)}" oninput="resolveVar(this)"></td>
    <td><input class="kvi" placeholder="Description" value="${esc(desc)}"></td>
    <td><button class="kv-del" onclick="this.closest('tr').remove();updateBadges()">✕</button></td>`;
  return tr;
}
function setKvRows(id, rows) {
  const tbody = document.getElementById(id);
  if (!tbody) return;
  tbody.innerHTML = '';
  (rows||[]).forEach(r => tbody.appendChild(makeKvRow(r[0]||'',r[1]||'',r[2]||'',r[3]!==false)));
}
function kvRows(id) {
  const tbody = document.getElementById(id);
  if (!tbody) return [];
  return Array.from(tbody.rows).map(tr => {
    const inps = tr.querySelectorAll('.kvi');
    return [inps[0]?.value||'', inps[1]?.value||'', inps[2]?.value||'', tr.querySelector('input[type=checkbox]')?.checked !== false];
  });
}
function updateBadges() {
  const cp = document.getElementById('cnt-params'); if(cp){const n=kvRows('params-tbl').filter(r=>r[0]&&r[3]).length;cp.textContent=n||'';}
  const ch = document.getElementById('cnt-headers');if(ch){const n=kvRows('headers-tbl').filter(r=>r[0]&&r[3]).length;ch.textContent=n||'';}
}

// ─── AUTH ─────────────────────────────────────────────────
function renderAuthFields(type, data={}) {
  const form = document.getElementById('auth-fields');
  if (!form) return;
  const fi=(id,lbl,val,t2='text',ph='')=>`<div class="auth-row"><label>${lbl}</label><input id="${id}" type="${t2}" value="${esc(val)}" placeholder="${ph}" oninput="resolveVar(this)"></div>`;
  if (type==='none')   form.innerHTML='<div class="auth-note" style="margin-top:6px">No authentication will be sent with this request.</div>';
  else if(type==='bearer') form.innerHTML=fi('a-token','Token',data.token||'','text','Enter token… e.g. {{access_token}}')+`<div class="auth-note" style="margin-top:8px">Sent as: <code>Authorization: Bearer &lt;token&gt;</code>. Use <code style="color:var(--cyan)">{{variable}}</code> to reference env/global values.</div>`;
  else if(type==='basic') form.innerHTML=fi('a-user','Username',data.user||'','text','{{username}} or literal')+fi('a-pass','Password',data.pass||'','password','{{password}} or literal');
  else if(type==='digest') {
    form.innerHTML =
      fi('a-user','Username',data.user||'','text','{{username}} or literal') +
      fi('a-pass','Password',data.pass||'','password','{{password}} or literal') +
      `<div class="auth-divider" style="margin: 15px 0 10px 0; border-top: 1px dashed var(--border); padding-top: 10px; font-size: 11px; font-weight: 600; color: var(--text3)">ADVANCED OPTIONS (OPTIONAL OVERRIDES)</div>` +
      fi('a-realm','Realm',data.realm||'','text','Server Realm (default: read from server)') +
      fi('a-nonce','Nonce',data.nonce||'','text','Server Nonce (default: read from server)') +
      `<div class="auth-row">
         <label>Algorithm</label>
         <select id="a-algo" onchange="saveState()" style="background:var(--bg1);border:1px solid var(--border);color:var(--text);padding:6px;border-radius:4px;width:100%">
           <option value=""${!data.algorithm?' selected':''}>Auto (Default: MD5)</option>
           <option value="MD5"${data.algorithm==='MD5'?' selected':''}>MD5</option>
           <option value="MD5-sess"${data.algorithm==='MD5-sess'?' selected':''}>MD5-sess</option>
           <option value="SHA-256"${data.algorithm==='SHA-256'?' selected':''}>SHA-256</option>
           <option value="SHA-256-sess"${data.algorithm==='SHA-256-sess'?' selected':''}>SHA-256-sess</option>
           <option value="SHA-512"${data.algorithm==='SHA-512'?' selected':''}>SHA-512</option>
           <option value="SHA-512-sess"${data.algorithm==='SHA-512-sess'?' selected':''}>SHA-512-sess</option>
         </select>
       </div>` +
      `<div class="auth-row">
         <label>qop (Quality of Protection)</label>
         <select id="a-qop" onchange="saveState()" style="background:var(--bg1);border:1px solid var(--border);color:var(--text);padding:6px;border-radius:4px;width:100%">
           <option value=""${!data.qop?' selected':''}>Auto (Default: auth)</option>
           <option value="auth"${data.qop==='auth'?' selected':''}>auth</option>
           <option value="auth-int"${data.qop==='auth-int'?' selected':''}>auth-int</option>
           <option value="none"${data.qop==='none'?' selected':''}>none (Legacy/No qop)</option>
         </select>
       </div>` +
      fi('a-nc','Nonce Count (nc)',data.nc||'','text','e.g. 00000001') +
      fi('a-cnonce','Client Nonce (cnonce)',data.cnonce||'','text','Auto-generated if empty') +
      fi('a-opaque','Opaque',data.opaque||'','text','Opaque value (default: read from server)');
  }
  else if(type==='apikey') form.innerHTML=fi('a-key','Key Name',data.key||'','text','e.g. X-API-Key')+fi('a-val','Key Value',data.val||'','text','{{api_key}} or literal')+`<div class="auth-row"><label>Add to</label><select id="a-to"><option value="header"${(data.to||'header')==='header'?' selected':''}>Header</option><option value="query"${data.to==='query'?' selected':''}>Query Param</option></select></div>`;
  else if(type==='oauth2') form.innerHTML=fi('a-oauth','Access Token',data.token||'','text','{{access_token}} or literal')+fi('a-prefix','Prefix',data.prefix||'Bearer','text','Bearer');
  const sel=document.getElementById('auth-type-sel');if(sel)sel.value=type;
}

function resolveAuthData(data) {
  const resolved = {};
  for (const [k, v] of Object.entries(data || {})) {
    resolved[k] = typeof v === 'string' ? resolveStr(v) : v;
  }
  return resolved;
}

function authHeaders(type,data){
  const h={};
  if(type==='bearer'&&data.token)   h['Authorization']='Bearer '+data.token;
  if(type==='basic'&&data.user)     h['Authorization']='Basic '+btoa((data.user||'')+':'+(data.pass||''));
  if(type==='apikey'&&data.key&&data.val&&(data.to||'header')==='header') h[data.key]=data.val;
  if(type==='oauth2'&&data.token)   h['Authorization']=(data.prefix||'Bearer')+' '+data.token;
  return h;
}
function authQP(type,data){ return type==='apikey'&&data.key&&data.val&&data.to==='query' ? [[data.key,data.val]] : []; }

// ─── SEND HTTP REQUEST ────────────────────────────────────
async function sendRequest() {
  saveState();
  const t = tabs.find(t => t.id === activeTabId);
  if (!t||t.method==='WS') { if(t?.method==='WS') wsToggle(); return; }
  let url = resolveStr(t.url.trim());
  if (!url) { toast('Enter a URL','error'); return; }
  if (!url.match(/^https?:\/\//i)) url = 'https://' + url;
  if (t.preScript.trim()) { try { runScript(t.preScript); } catch(e) { addLog('error','Pre-script: '+e.message); } }
  // Resolve auth data so {{variables}} in auth fields are substituted
  const resolvedAuth = resolveAuthData(t.authData);
  // Params
  const paramRows = t.params.filter(r=>r[0]&&r[3]).map(r=>[resolveStr(r[0]),resolveStr(r[1])]);
  const aqp = authQP(t.authType, resolvedAuth);
  const allQP = [...paramRows,...aqp];
  if (allQP.length) url += (url.includes('?')?'&':'?') + allQP.map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&');
  // Headers
  const reqH = {};
  t.headers.filter(r=>r[0]&&r[3]).forEach(r=>{reqH[resolveStr(r[0])]=resolveStr(r[1]);});
  Object.assign(reqH, authHeaders(t.authType, resolvedAuth));
  // Body
  let body = null;
  if (!['GET','HEAD'].includes(t.method) && t.bodyType!=='none') {
    if (t.bodyType==='raw') {
      body = resolveStr(document.getElementById('raw-body')?.value||t.rawBody);
      if (!reqH['Content-Type']) { const ct={json:'application/json',xml:'application/xml',html:'text/html',text:'text/plain'}; reqH['Content-Type']=ct[t.rawFmt]||'text/plain'; }
    } else if (t.bodyType==='urlencoded') {
      body = t.urlenc.filter(r=>r[0]&&r[3]).map(r=>encodeURIComponent(r[0])+'='+encodeURIComponent(r[1])).join('&');
      if (!reqH['Content-Type']) reqH['Content-Type']='application/x-www-form-urlencoded';
    } else if (t.bodyType==='form-data') {
      body = t.formData.filter(r=>r[0]&&r[3]).map(r=>encodeURIComponent(r[0])+'='+encodeURIComponent(r[1])).join('&');
      if (!reqH['Content-Type']) reqH['Content-Type']='application/x-www-form-urlencoded';
    } else if (t.bodyType==='GraphQL') {
      const q2=document.getElementById('gql-query')?.value||t.gqlQuery;
      const v2=document.getElementById('gql-vars')?.value||t.gqlVars;
      body=JSON.stringify({query:q2,variables:v2?JSON.parse(v2):undefined});
      reqH['Content-Type']='application/json';
    }
  }
  const sb=document.getElementById('send-btn'); const cb=document.getElementById('cancel-btn');
  sb?.classList.add('sending'); cb?.classList.remove('hidden');
  reqAborted = false;
  addLog('req','→ '+t.method+'  '+url);
  const t0 = performance.now();
  try {
    const result = await window.api.httpRequest({method:t.method,url,headers:reqH,body,timeout:appSettings.requestTimeout||0,auth:{type:t.authType,data:resolvedAuth}});
    if (reqAborted) return;
    if (!result.ok) throw new Error(result.error||'Request failed');
    const resp = {status:result.status,statusText:result.statusText,headers:result.headers,body:result.body,time:result.elapsed||Math.round(performance.now()-t0),size:result.size||result.body.length};
    addLog('res','← '+resp.status+' '+resp.statusText+'  '+fmtTime(resp.time)+'  '+fmtBytes(resp.size));
    t.response = resp;
    renderRes(resp);
    if (t.testScript.trim()) { try { runTests(t.testScript,resp); } catch(e) { addLog('error','Test: '+e.message); } }
    addHistory(t.method,url,resp.status);
    if (t.name==='New Request') { try { t.name=new URL(url).pathname.split('/').filter(Boolean).pop()||new URL(url).hostname; renderTabStrip(); } catch(e){} }
    toast(resp.status+' '+resp.statusText+' · '+fmtTime(resp.time), resp.status<400?'success':'warning', 2500);
  } catch(e) {
    if (reqAborted) { addLog('warning','Request cancelled'); toast('Cancelled','info'); }
    else { addLog('error','✗ '+e.message); toast(e.message,'error',5000); }
  } finally { sb?.classList.remove('sending'); cb?.classList.add('hidden'); }
}

function cancelReq() { reqAborted=true; }

// ─── RESPONSE ─────────────────────────────────────────────
function renderRes(r) {
  const {status,statusText,headers,body,time,size}=r;
  const rs=document.getElementById('res-stats'); if(rs)rs.style.display='';
  const rh=document.getElementById('res-hint');  if(rh)rh.style.display='none';
  const chip=document.getElementById('res-status');
  if(chip){chip.textContent=status+' '+statusText;chip.className='stat-chip '+(status>=500?'s5xx':status>=400?'s4xx':status>=300?'s3xx':'s2xx');}
  const tv=document.getElementById('res-time');if(tv){tv.textContent=fmtTime(time);tv.style.color=time<300?'var(--green)':time<1500?'var(--yellow)':'var(--red)';}
  const sv=document.getElementById('res-size');if(sv)sv.textContent=fmtBytes(size);
  document.getElementById('copy-btn')?.classList.remove('hidden');
  document.getElementById('save-res-btn')?.classList.remove('hidden');
  document.getElementById('copy-curl-btn')?.classList.remove('hidden');
  document.getElementById('res-empty')?.classList.add('hidden');
  renderResBody(body,headers['content-type']||'');
  const htbl=document.getElementById('res-headers-tbl');
  if(htbl)htbl.innerHTML=Object.entries(headers).map(([k,v])=>`<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('');
  const cntH=document.getElementById('cnt-res-h');if(cntH)cntH.textContent=Object.keys(headers).length;
  const sc=headers['set-cookie'];
  const cb2=document.getElementById('res-cookies-body');
  if(cb2)cb2.innerHTML=sc?`<pre style="font-family:var(--mono);font-size:12px">${esc(sc)}</pre>`:'No Set-Cookie headers in this response.';
}
function restoreRes(r){if(r)renderRes(r);}
function renderResBody(body,ct){
  const pre=document.getElementById('res-body-pre');
  if(!pre)return;
  pre.classList.remove('hidden');
  const mode=document.getElementById('view-mode')?.value||'pretty';
  const wrap=document.getElementById('wrap-mode')?.value!=='nowrap';
  pre.style.whiteSpace=wrap?'pre-wrap':'pre';
  if(mode==='raw'){pre.innerHTML=esc(body);return;}
  if(ct.includes('json')||isJson(body)){try{pre.innerHTML=jsonHL(JSON.stringify(JSON.parse(body),null,2));return;}catch(e){}}
  pre.innerHTML=esc(body);
}
function reRender(){const t=tabs.find(t=>t.id===activeTabId);if(t?.response)renderResBody(t.response.body,t.response.headers['content-type']||'');}
function jsonHL(json){return json.replace(/("(\\u[\da-fA-F]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,m=>{let c='jn';if(/^"/.test(m))c=/:$/.test(m)?'jk':'js';else if(/true|false/.test(m))c='jb';else if(/null/.test(m))c='jnl';return`<span class="${c}">${esc(m)}</span>`;});}
function copyRes(){const t=tabs.find(t=>t.id===activeTabId);if(!t?.response)return;navigator.clipboard.writeText(t.response.body).then(()=>toast('Copied!','success',1500));}
async function saveRes(){const t=tabs.find(t=>t.id===activeTabId);if(!t?.response)return;const ct=t.response.headers['content-type']||'';const ext=ct.includes('json')?'.json':ct.includes('xml')?'.xml':ct.includes('html')?'.html':'.txt';await window.api.exportFile({defaultName:'response'+ext,content:t.response.body});}

// ─── TEST RUNNER ──────────────────────────────────────────
function runTests(script, response) {
  const results=[];
  const assert=(cond,msg)=>{if(!cond)throw new Error(msg);};
  const chainFor=actual=>{const c={to:{equal:(v)=>{assert(actual===v,`Expected ${JSON.stringify(v)}, got ${JSON.stringify(actual)}`);return c;},eql:(v)=>{assert(JSON.stringify(actual)===JSON.stringify(v),'Not deeply equal');return c;},include:(v)=>{assert(String(actual).includes(v),`Expected to include "${v}"`);return c;},match:(re)=>{assert(re.test(String(actual)),`Expected to match ${re}`);return c;},be:{below:(n)=>{assert(actual<n,`${actual}<${n}`);return c;},above:(n)=>{assert(actual>n,`${actual}>${n}`);return c;},a:(tp)=>{assert(typeof actual===tp,`Expected type ${tp}`);return c;},ok:()=>{assert(!!actual,'Expected truthy');return c;}},have:{status:(s)=>{assert(response.status===s,`Expected ${s}, got ${response.status}`);return c;},property:(p)=>{assert(actual!=null&&p in Object(actual),`Expected property "${p}"`);return c;},lengthOf:(n)=>{assert((actual?.length||0)===n,`Expected length ${n}`);return c;}},not:{equal:(v)=>{assert(actual!==v,`Not expected ${JSON.stringify(v)}`);return c;},include:(v)=>{assert(!String(actual).includes(v),`Not expected to include "${v}"`);return c;}}}};return c;};
  const pmApis=buildPmEnvApi();
  const pm={
    test(name,fn){try{fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,err:e.message});}},
    expect:chainFor,
    response:{status:response.status,statusText:response.statusText,time:response.time,size:response.size,body:response.body,headers:response.headers,json(){return JSON.parse(response.body);},text(){return response.body;},to:{have:{status(s){if(response.status!==s)throw new Error(`Expected ${s}`);}}}},
    ...pmApis
  };
  try{new Function('pm',script)(pm);}catch(e){results.push({name:'Script Error',pass:false,err:e.message});}
  const passed=results.filter(r=>r.pass).length;
  const cont=document.getElementById('res-tests-body');
  if(cont)cont.innerHTML=`<div class="test-summary" style="color:${passed===results.length?'var(--green)':'var(--yellow)'}">${passed}/${results.length} passed</div>${results.map(r=>`<div class="test-row"><span class="${r.pass?'tp':'tf'}">${r.pass?'✓':'✗'}</span><span>${esc(r.name)}</span>${!r.pass?`<span class="terr">${esc(r.err||'')}</span>`:''}</div>`).join('')}`;
  const cntT=document.getElementById('cnt-tests');if(cntT)cntT.textContent=results.length;
  addLog(passed===results.length?'success':'warning',`Tests: ${passed}/${results.length} passed`);
}

// ─── SCRIPT RUNNER ────────────────────────────────────────
function runScript(script) {
  const pmApis=buildPmEnvApi();
  const pm={...pmApis};
  const con={log:(...a)=>addLog('info','[Script] '+a.join(' ')),warn:(...a)=>addLog('warning','[Script] '+a.join(' ')),error:(...a)=>addLog('error','[Script] '+a.join(' '))};
  new Function('pm','console',script)(pm,con);
}

// ─── ENVIRONMENT SYSTEM ───────────────────────────────────
function buildPmEnvApi() {
  const env=environments.find(e=>e.id===activeEnvId)||{vars:[]};
  return {
    environment:{
      get:(k)=>{const v=env.vars?.find(v=>v.key===k&&v.enabled!==false);return v?(v.currentValue||v.initialValue||''):'';}
      ,set:(k,v)=>{const vr=env.vars?.find(x=>x.key===k);if(vr)vr.currentValue=String(v);else(env.vars=env.vars||[]).push({id:'v_'+Date.now(),key:k,initialValue:String(v),currentValue:String(v),enabled:true});persistEnvironments();addLog('info',`pm.env.set("${k}","${v}")`);},
      unset:(k)=>{if(env.vars)env.vars=env.vars.filter(v=>v.key!==k);persistEnvironments();},
      has:(k)=>!!(env.vars?.find(v=>v.key===k&&v.enabled!==false)),
      clear:()=>{if(env.vars)env.vars=[];persistEnvironments();},
      toObject:()=>{const o={};(env.vars||[]).filter(v=>v.enabled!==false).forEach(v=>o[v.key]=v.currentValue||v.initialValue||'');return o;},
      name:env.name||''
    },
    globals:{
      get:(k)=>{const g=globals.find(v=>v.key===k&&v.enabled!==false);return g?(g.currentValue||g.initialValue||''):'';}
      ,set:(k,v)=>{const g=globals.find(x=>x.key===k);if(g)g.currentValue=String(v);else globals.push({id:'g_'+Date.now(),key:k,initialValue:String(v),currentValue:String(v),enabled:true});window.api.storeSet('globals',globals);addLog('info',`pm.globals.set("${k}","${v}")`);},
      unset:(k)=>{globals=globals.filter(v=>v.key!==k);window.api.storeSet('globals',globals);},
      has:(k)=>!!globals.find(v=>v.key===k&&v.enabled!==false),
      clear:()=>{globals=[];window.api.storeSet('globals',globals);},
      toObject:()=>{const o={};globals.filter(v=>v.enabled!==false).forEach(v=>o[v.key]=v.currentValue||v.initialValue||'');return o;}
    },
    variables:{
      get:(k)=>{const v=env.vars?.find(v=>v.key===k&&v.enabled!==false);if(v)return v.currentValue||v.initialValue||'';const g=globals.find(v=>v.key===k&&v.enabled!==false);return g?(g.currentValue||g.initialValue||''):'';},
      set:(k,v)=>{}
    }
  };
}

function resolveStr(str) {
  if(!str)return str;
  const env=environments.find(e=>e.id===activeEnvId);
  return str.replace(/\{\{([^}]+)\}\}/g,(_,k)=>{
    k=k.trim();
    if(env){const v=env.vars?.find(v=>v.key===k&&v.enabled!==false);if(v)return v.currentValue||v.initialValue||_;}
    const g=globals.find(v=>v.key===k&&v.enabled!==false);if(g)return g.currentValue||g.initialValue||_;
    return _;
  });
}

function resolveVar(inp) {
  const raw=inp.value;if(!/\{\{/.test(raw)){inp.classList.remove('resolved');return;}
  const resolved=resolveStr(raw);inp.classList.toggle('resolved',resolved!==raw);
}

// Env select in sidebar Environments tab
function renderEnvSelect() {
  const sel=document.getElementById('env-select');
  if(!sel)return;
  sel.innerHTML='<option value="">No Environment</option>'+environments.map(e=>`<option value="${e.id}"${e.id===activeEnvId?' selected':''}>${esc(e.name)}</option>`).join('');
}

function renderEnvSidebarList() {
  const list=document.getElementById('env-sidebar-list');
  if(!list)return;
  if(!environments.length){list.innerHTML='<div style="padding:14px 10px;color:var(--text3);font-size:12px">No environments yet.<br>Click + Add Env to create one.</div>';return;}
  list.innerHTML=environments.map(e=>`
    <div class="env-sb-item${e.id===activeEnvId?' active-env':''}" onclick="switchEnvironment('${e.id}')">
      <div class="env-sb-dot"></div>
      <span class="env-sb-name">${esc(e.name)}</span>
      ${e.id===activeEnvId?'<span class="env-sb-badge">Active</span>':''}
      <div class="env-sb-actions">
        <button class="hdr-action-btn" onclick="event.stopPropagation();openEnvForEdit('${e.id}')" title="Edit">✏</button>
        <button class="hdr-action-btn" onclick="event.stopPropagation();deleteEnvById('${e.id}')" title="Delete" style="color:var(--red)">🗑</button>
      </div>
    </div>`).join('');
}

function switchEnvironment(id) {
  activeEnvId = id || null;
  window.api.storeSet('settings', { activeEnvId });
  renderEnvSelect();
  renderEnvSidebarList();
  updateTopEnvSelect();
  const env = environments.find(e => e.id === id);
  toast(env ? `Active: ${env.name}` : 'No environment active', 'info', 1500);
}

// ── Env Manager Modal ──
function openEnvManager() {
  renderEnvModalList();
  const toSel=editingEnvId||activeEnvId||environments[0]?.id;
  if(toSel)selectEnvForEdit(toSel);else showEnvEditorEmpty();
  openModal('env-modal');
}

function openEnvForEdit(id) {
  selectEnvForEdit(id);
  openModal('env-modal');
}

function renderEnvModalList() {
  const el=document.getElementById('env-modal-list');
  if(!el)return;
  if(!environments.length){el.innerHTML='<div style="padding:14px 12px;color:var(--text3);font-size:12px;text-align:center">No environments.<br>Click + Add Environment.</div>';return;}
  el.innerHTML=environments.map(e=>`
    <div class="env-modal-item${e.id===editingEnvId?' active':''}" onclick="selectEnvForEdit('${e.id}')">
      <div class="env-modal-dot"></div>
      <span class="env-modal-name">${esc(e.name)}</span>
      ${e.id===activeEnvId?'<span class="env-modal-active-badge">Active</span>':''}
    </div>`).join('');
}

function showEnvEditorEmpty() {
  editingEnvId = null;
  envDirty = false;
  const empty   = document.getElementById('env-editor-empty');
  const content = document.getElementById('env-editor-content');
  if (empty)   empty.style.display   = 'flex';
  if (content) content.style.display = 'none';
}

function selectEnvForEdit(id) {
  // Only warn about unsaved changes when SWITCHING to a different env
  if (envDirty && editingEnvId && editingEnvId !== id) {
    if (!confirm('You have unsaved changes. Discard them?')) return;
  }
  editingEnvId = id;
  envDirty = false;
  renderEnvModalList();

  const env = environments.find(e => e.id === id);
  if (!env) { showEnvEditorEmpty(); return; }

  const empty   = document.getElementById('env-editor-empty');
  const content = document.getElementById('env-editor-content');
  if (empty)   empty.style.display   = 'none';
  if (content) content.style.display = 'flex';

  const nameInp = document.getElementById('env-name-inp');
  if (nameInp) nameInp.value = env.name;

  updateDirtyBadge(false);
  renderEnvVarRows(env.vars || []);
}

function renderEnvVarRows(vars) {
  const tbody=document.getElementById('env-vars-tbody');
  if(!tbody)return;
  tbody.innerHTML='';
  vars.forEach(v=>tbody.appendChild(makeEnvVarRow(v)));
}

function makeEnvVarRow(v={}) {
  const tr=document.createElement('tr');
  tr.dataset.varId=v.id||('var_'+Date.now()+'_'+Math.random().toString(36).slice(2,6));
  const enabled=v.enabled!==false;
  tr.innerHTML=`
    <td style="width:32px;text-align:center"><input type="checkbox" ${enabled?'checked':''} onchange="markEnvDirty()" style="accent-color:var(--accent)"></td>
    <td><input class="env-inp" placeholder="variable_name" value="${esc(v.key||'')}" oninput="markEnvDirty()" style="font-weight:500"></td>
    <td><input class="env-inp" placeholder="Initial value" value="${esc(v.initialValue!==undefined?v.initialValue:(v.value||''))}" oninput="markEnvDirty()" title="Shared — exported in JSON"></td>
    <td><input class="env-inp current-val" placeholder="Current value (local)" value="${esc(v.currentValue!==undefined?v.currentValue:(v.value||''))}" oninput="markEnvDirty()" title="Local override — never exported"></td>
    <td><button class="kv-del" onclick="this.closest('tr').remove();markEnvDirty()">✕</button></td>`;
  return tr;
}

function addEnvVar() {
  // If no env is selected, open the new-env-modal to create one first
  if (!editingEnvId) {
    // Store a flag so confirmNewEnv() knows to add a row after creation
    window._addVarAfterEnvCreate = true;
    createEnvironment();
    return;
  }
  const tbody = document.getElementById('env-vars-tbody');
  if (!tbody) { toast('Open the environment editor first', 'warning'); return; }
  const row = makeEnvVarRow({ key: '', initialValue: '', currentValue: '', enabled: true });
  tbody.appendChild(row);
  row.querySelector('.env-inp')?.focus();
  markEnvDirty();
}

function markEnvDirty(){envDirty=true;updateDirtyBadge(true);}
function updateDirtyBadge(d){envDirty=d;document.getElementById('env-dirty-badge')?.classList.toggle('hidden',!d);}

function saveEnv() {
  if (!editingEnvId) { toast('Select an environment first', 'warning'); return; }
  const env = environments.find(e => e.id === editingEnvId);
  if (!env) { toast('Environment not found', 'error'); return; }
  const nameInp = document.getElementById('env-name-inp');
  const newName = nameInp?.value?.trim();
  if (!newName) { toast('Name cannot be empty', 'error'); return; }
  env.name = newName;
  const tbody = document.getElementById('env-vars-tbody');
  if (!tbody) { toast('Variable table not visible — open the environment editor', 'warning'); return; }
  env.vars = Array.from(tbody?.rows||[]).map(tr=>{
    const inps=tr.querySelectorAll('.env-inp');
    const enabled=tr.querySelector('input[type=checkbox]')?.checked!==false;
    return{id:tr.dataset.varId||('var_'+Date.now()),key:inps[0]?.value?.trim()||'',initialValue:inps[1]?.value||'',currentValue:inps[2]?.value||'',enabled};
  }).filter(v=>v.key);
  persistEnvironments();renderEnvModalList();renderEnvSidebarList();renderEnvSelect();
  updateDirtyBadge(false);toast(`"${env.name}" saved`,'success');
  addLog('success',`Environment "${env.name}" saved — ${env.vars.length} variables`);
}

function resetEnvChanges(){if(!editingEnvId)return;if(!confirm('Discard changes?'))return;selectEnvForEdit(editingEnvId);}

function createEnvironment() {
  const tier = currentUser?.subscription_tier || 'free';
  const isGuest = currentUser?.guest;
  if (!isGuest && tier !== 'pro' && environments.length >= 3) {
    openUpgradeModal();
    toast('Upgrade to Pro to sync unlimited environments!', 'info');
    return;
  }
  const inp = document.getElementById('new-env-name-inp');
  if (inp) inp.value = 'Development';
  openModal('new-env-modal');
  setTimeout(() => { const el = document.getElementById('new-env-name-inp'); if (el) { el.focus(); el.select(); } }, 60);
}

function confirmNewEnv() {
  const name = document.getElementById('new-env-name-inp')?.value?.trim();
  if (!name) { toast('Enter an environment name', 'error'); return; }
  const env = { id: 'env_' + Date.now(), name, vars: [] };
  environments.push(env);
  persistEnvironments();
  renderEnvModalList();
  renderEnvSidebarList();
  renderEnvSelect();
  updateTopEnvSelect();
  closeModal('new-env-modal');
  // Open the env-modal and select the new environment for editing
  openModal('env-modal');
  setTimeout(() => {
    selectEnvForEdit(env.id);
    // If called from addEnvVar(), add a blank row
    if (window._addVarAfterEnvCreate) {
      window._addVarAfterEnvCreate = false;
      setTimeout(() => {
        const tbody = document.getElementById('env-vars-tbody');
        if (!tbody) return;
        const row = makeEnvVarRow({ key: '', initialValue: '', currentValue: '', enabled: true });
        tbody.appendChild(row);
        row.querySelector('.env-inp')?.focus();
        markEnvDirty();
      }, 60);
    }
  }, 60);
  addLog('info', 'Created environment: ' + name);
  toast('"' + name + '" created', 'success');
}

function duplicateEnv() {
  if(!editingEnvId)return;
  saveEnv();
  const src=environments.find(e=>e.id===editingEnvId);if(!src)return;
  const copy={id:'env_'+Date.now(),name:src.name+' (Copy)',vars:JSON.parse(JSON.stringify(src.vars||[]))};
  copy.vars.forEach(v=>v.id='var_'+Date.now()+'_'+Math.random().toString(36).slice(2,6));
  environments.push(copy);persistEnvironments();renderEnvModalList();renderEnvSidebarList();renderEnvSelect();
  selectEnvForEdit(copy.id);toast(`Duplicated as "${copy.name}"`,'success');
}

function deleteEnvConfirm() {
  if(!editingEnvId)return;
  const env=environments.find(e=>e.id===editingEnvId);if(!env)return;
  if(!confirm(`Delete environment "${env.name}"?`))return;
  deleteEnvById(editingEnvId);
  showEnvEditorEmpty();
}

function deleteEnvById(id) {
  const env=environments.find(e=>e.id===id);
  environments=environments.filter(e=>e.id!==id);
  if(activeEnvId===id){activeEnvId=null;window.api.storeSet('settings',{activeEnvId:null});}
  persistEnvironments();renderEnvModalList();renderEnvSidebarList();renderEnvSelect();
  if(editingEnvId===id){editingEnvId=null;envDirty=false;showEnvEditorEmpty();}
  toast(`Deleted "${env?.name||'environment'}"`,'info');
}

async function exportEnvFile() {
  if(!editingEnvId)return;
  saveEnv();
  const env=environments.find(e=>e.id===editingEnvId);if(!env)return;
  const exported={id:env.id,name:env.name,values:(env.vars||[]).map(v=>({key:v.key,value:v.initialValue||'',enabled:v.enabled!==false,type:'default'})),_postman_variable_scope:'environment',_exporter_id:'reqnova'};
  const result=await window.api.exportFile({defaultName:`${env.name.replace(/\s+/g,'_')}-env.json`,content:JSON.stringify(exported,null,2)});
  if(result?.ok)toast(`Exported "${env.name}"`,'success');
}

function importEnvFile() {
  const inp=document.createElement('input');inp.type='file';inp.accept='.json';
  inp.onchange=async e=>{const file=e.target.files[0];if(!file)return;try{const text=await file.text();importEnvData(JSON.parse(text));}catch(err){toast('Invalid JSON: '+err.message,'error');}};
  inp.click();
}

function importEnvData(data) {
  let name,vars;
  if(data._postman_variable_scope==='environment'||data.values){
    name=data.name||'Imported';
    vars=(data.values||[]).map(v=>({id:'var_'+Date.now()+'_'+Math.random().toString(36).slice(2,6),key:v.key||v.name||'',initialValue:v.value||'',currentValue:v.value||'',enabled:v.enabled!==false}));
  } else if(data.vars){name=data.name||'Imported';vars=data.vars;}
  else{name=data.name||'Imported';vars=Object.entries(data).filter(([k])=>!['name','id'].includes(k)).map(([k,v])=>({id:'var_'+Date.now(),key:k,initialValue:String(v),currentValue:String(v),enabled:true}));}
  let finalName=name;if(environments.find(e=>e.name===finalName))finalName+=' (Imported)';
  const env={id:'env_'+Date.now(),name:finalName,vars};
  environments.push(env);persistEnvironments();renderEnvModalList();renderEnvSidebarList();renderEnvSelect();
  selectEnvForEdit(env.id);toast(`Imported "${finalName}" — ${vars.length} vars`,'success');
}

function persistEnvironments(){window.api.storeSet('environments',environments);}

// Globals
function openGlobalsEditor(){renderGlobalsRows(globals);openModal('globals-modal');}
function renderGlobalsRows(vars){const tbody=document.getElementById('globals-tbody');if(!tbody)return;tbody.innerHTML='';(vars||[]).forEach(v=>tbody.appendChild(makeEnvVarRow(v)));}
function addGlobalVar(){const tbody=document.getElementById('globals-tbody');if(!tbody)return;tbody.appendChild(makeEnvVarRow({key:'',initialValue:'',currentValue:'',enabled:true}));tbody.lastChild.querySelector('.env-inp').focus();}
function saveGlobals(){const tbody=document.getElementById('globals-tbody');if(!tbody)return;globals=Array.from(tbody.rows).map(tr=>{const inps=tr.querySelectorAll('.env-inp');const enabled=tr.querySelector('input[type=checkbox]')?.checked!==false;return{id:tr.dataset.varId||('g_'+Date.now()),key:inps[0]?.value?.trim()||'',initialValue:inps[1]?.value||'',currentValue:inps[2]?.value||'',enabled};}).filter(v=>v.key);window.api.storeSet('globals',globals);closeModal('globals-modal');toast(`Globals saved — ${globals.length} variables`,'success');}

// ─── COLLECTIONS SYSTEM ───────────────────────────────────
// Supports: collections → folders → requests (3 levels, like Postman)
// Full Postman JSON import (v2.0 and v2.1 formats)

function renderCollections(filter='') {
  const tree=document.getElementById('collections-tree');
  if(!tree)return;
  if(!collections.length){
    tree.innerHTML=`<div style="padding:20px 14px;text-align:center;color:var(--text3);font-size:12px;line-height:1.8">
      <div style="font-size:28px;opacity:.2;margin-bottom:8px">📁</div>
      No collections yet.<br>
      <button class="link-btn" onclick="newCollection()" style="margin-top:8px">Create a collection</button>
      or
      <button class="link-btn" onclick="importCollectionDialog()">import one</button>
    </div>`;
    return;
  }
  const f=filter.toLowerCase();
  tree.innerHTML=collections.map(col=>{
    const visibleItems=filterColItems(col.items||[],f);
    const show=!f||col.name.toLowerCase().includes(f)||visibleItems.length;
    if(!show&&f)return '';
    return renderColNode(col,visibleItems,f);
  }).join('');
}

function filterColItems(items,filter) {
  if(!filter)return items;
  return items.map(item=>{
    if(item.type==='folder'){
      const filteredSubs=filterColItems(item.items||[],filter);
      if(item.name.toLowerCase().includes(filter)||filteredSubs.length)
        return{...item,items:filteredSubs};
      return null;
    }
    if((item.name||'').toLowerCase().includes(filter)||(item.url||'').toLowerCase().includes(filter))return item;
    return null;
  }).filter(Boolean);
}

function renderColNode(col, items, filter='') {
  const reqCount=countRequests(col.items||[]);
  return `
  <div class="col-group" id="cg-${col.id}">
    <div class="col-hdr open" id="chdr-${col.id}"
      oncontextmenu="showColCtxMenu(event,'${col.id}')"
      ondblclick="startRenameCol('${col.id}')">
      <button class="col-chevron-btn" onclick="toggleColExpand('${col.id}')">▶</button>
      <span class="col-icon">📁</span>
      <span class="col-name-txt" id="colname-${col.id}">${esc(col.name)}</span>
      <span class="col-req-count">${reqCount}</span>
      <div class="col-hdr-actions">
        <button class="hdr-action-btn" onclick="event.stopPropagation();addRequestToCol('${col.id}')" title="Add request">+</button>
        <button class="hdr-action-btn" onclick="event.stopPropagation();openAddFolderModal('${col.id}')" title="Add folder">📁</button>
        <button class="hdr-action-btn" onclick="event.stopPropagation();showColCtxMenu(event,'${col.id}')" title="More">⋯</button>
      </div>
    </div>
    <div class="col-requests" id="creqs-${col.id}">
      ${renderColItems(items||[],col.id)}
    </div>
  </div>`;
}

function renderColItems(items, colId, folderId='') {
  return items.map(item=>{
    if(item.type==='folder'){
      const fId=item.id;
      return `
        <div class="col-folder" id="folder-${fId}">
          <div class="folder-hdr open" id="fhdr-${fId}"
            oncontextmenu="showFolderCtxMenu(event,'${colId}','${fId}')">
            <button class="col-chevron-btn" onclick="toggleFolderExpand('${fId}')">▶</button>
            <span class="folder-icon">📂</span>
            <span class="folder-name-txt">${esc(item.name)}</span>
            <div class="folder-hdr-actions">
              <button class="hdr-action-btn" onclick="event.stopPropagation();addRequestToFolder('${colId}','${fId}')" title="Add request">+</button>
              <button class="hdr-action-btn" onclick="event.stopPropagation();showFolderCtxMenu(event,'${colId}','${fId}')" title="More">⋯</button>
            </div>
          </div>
          <div class="col-requests" id="freqs-${fId}" style="padding-left:12px">
            ${renderColItems(item.items||[],colId,fId)}
          </div>
        </div>`;
    }
    return `
      <div class="req-item" id="req-${item.id}"
        onclick="loadRequest('${colId}','${item.id}','${folderId}')"
        oncontextmenu="showReqCtxMenu(event,'${colId}','${item.id}','${folderId}')">
        <span class="mb m-${item.method||'GET'}">${item.method||'GET'}</span>
        <span class="req-item-name">${esc(item.name)}</span>
        <div class="req-item-actions">
          <button class="hdr-action-btn" onclick="event.stopPropagation();showReqCtxMenu(event,'${colId}','${item.id}','${folderId}')" title="More">⋯</button>
        </div>
      </div>`;
  }).join('');
}

function countRequests(items) {
  return items.reduce((n,item)=>n+(item.type==='folder'?countRequests(item.items||[]):1),0);
}

function toggleColExpand(colId) {
  const hdr=document.getElementById('chdr-'+colId);
  const reqs=document.getElementById('creqs-'+colId);
  if(!hdr||!reqs)return;
  hdr.classList.toggle('open');
  reqs.style.display=hdr.classList.contains('open')?'':'none';
}

function toggleFolderExpand(fId) {
  const hdr=document.getElementById('fhdr-'+fId);
  const reqs=document.getElementById('freqs-'+fId);
  if(!hdr||!reqs)return;
  hdr.classList.toggle('open');
  reqs.style.display=hdr.classList.contains('open')?'':'none';
}

function filterCollections(val){renderCollections(val);}

function loadRequest(colId,reqId,folderId) {
  const col=collections.find(c=>c.id===colId);if(!col)return;
  let req=null;
  if(folderId){const folder=findFolder(col.items||[],folderId);if(folder)req=(folder.items||[]).find(r=>r.id===reqId);}
  if(!req)req=findReqDeep(col.items||[],reqId);
  if(!req)return;
  newTab(req.config||{method:req.method,url:req.url,name:req.name});
  addLog('info','Loaded: '+req.name);
  // Mark active
  document.querySelectorAll('.req-item').forEach(el=>el.classList.remove('active'));
  document.getElementById('req-'+reqId)?.classList.add('active');
}

function findFolder(items,fId){for(const item of items){if(item.type==='folder'&&item.id===fId)return item;if(item.type==='folder'){const r=findFolder(item.items||[],fId);if(r)return r;}}return null;}
function findReqDeep(items,rId){for(const item of items){if(item.type!=='folder'&&item.id===rId)return item;if(item.type==='folder'){const r=findReqDeep(item.items||[],rId);if(r)return r;}}return null;}

// ─── CONTEXT MENUS ────────────────────────────────────────
function showCtxMenu(e, items) {
  hideCtxMenu();
  const menu=document.getElementById('ctx-menu');
  menu.innerHTML=items.map(item=>
    item==='sep'?'<div class="ctx-sep"></div>'
    :`<div class="ctx-item${item.danger?' danger':''}" onclick="${item.action}">${item.icon||''} ${item.label}</div>`
  ).join('');
  menu.classList.remove('hidden');
  const x=Math.min(e.clientX,window.innerWidth-200);
  const y=Math.min(e.clientY,window.innerHeight-menu.scrollHeight-10);
  menu.style.left=x+'px';menu.style.top=y+'px';
  e.preventDefault();e.stopPropagation();
}
function hideCtxMenu(){document.getElementById('ctx-menu')?.classList.add('hidden');}

function showColCtxMenu(e,colId) {
  showCtxMenu(e,[
    {icon:'＋',label:'Add Request',      action:`hideCtxMenu();addRequestToCol('${colId}')`},
    {icon:'📁',label:'Add Folder',       action:`hideCtxMenu();openAddFolderModal('${colId}')`},
    'sep',
    {icon:'✏',label:'Rename',           action:`hideCtxMenu();startRenameCol('${colId}')`},
    {icon:'⎘',label:'Duplicate',        action:`hideCtxMenu();duplicateCollection('${colId}')`},
    {icon:'⬇',label:'Export',           action:`hideCtxMenu();exportCollection('${colId}')`},
    'sep',
    {icon:'🗑',label:'Delete Collection',action:`hideCtxMenu();deleteCollection('${colId}')`,danger:true}
  ]);
}

function showFolderCtxMenu(e,colId,fId) {
  showCtxMenu(e,[
    {icon:'＋',label:'Add Request',action:`hideCtxMenu();addRequestToFolder('${colId}','${fId}')`},
    'sep',
    {icon:'✏',label:'Rename',    action:`hideCtxMenu();startRenameFolder('${colId}','${fId}')`},
    'sep',
    {icon:'🗑',label:'Delete Folder',action:`hideCtxMenu();deleteFolder('${colId}','${fId}')`,danger:true}
  ]);
}

function showReqCtxMenu(e,colId,reqId,folderId) {
  showCtxMenu(e,[
    {icon:'▶',label:'Open in new tab',action:`hideCtxMenu();loadRequestNewTab('${colId}','${reqId}','${folderId}')`},
    'sep',
    {icon:'✏',label:'Rename',        action:`hideCtxMenu();startRenameReq('${colId}','${reqId}','${folderId}')`},
    {icon:'⎘',label:'Duplicate',     action:`hideCtxMenu();duplicateReq('${colId}','${reqId}','${folderId}')`},
    'sep',
    {icon:'🗑',label:'Delete',       action:`hideCtxMenu();deleteReq('${colId}','${reqId}','${folderId}')`,danger:true}
  ]);
}

// ─── COLLECTION OPERATIONS ────────────────────────────────
function newCollection() {
  const tier = currentUser?.subscription_tier || 'free';
  const isGuest = currentUser?.guest;
  if (!isGuest && tier !== 'pro' && collections.length >= 3) {
    openUpgradeModal();
    toast('Upgrade to Pro to sync unlimited collections!', 'info');
    return;
  }
  const inp = document.getElementById('new-col-name-inp');
  if (inp) inp.value = '';
  openModal('new-col-modal');
  setTimeout(() => document.getElementById('new-col-name-inp')?.focus(), 60);
}

function confirmNewCollection() {
  const name = document.getElementById('new-col-name-inp')?.value?.trim();
  if (!name) { toast('Enter a collection name', 'error'); return; }
  const col = { id: 'col_' + Date.now(), name, items: [] };
  collections.push(col);
  persistCols();
  renderCollections();
  switchSidebarTab('collections');
  closeModal('new-col-modal');
  toast('"' + col.name + '" created', 'success');
  addLog('success', 'Collection created: ' + col.name);
}

function startRenameCol(colId) {
  const col=collections.find(c=>c.id===colId);if(!col)return;
  document.getElementById('rename-col-inp').value=col.name;
  document.getElementById('rename-col-id').value=colId;
  openModal('rename-col-modal');
  setTimeout(()=>document.getElementById('rename-col-inp')?.select(),50);
}
function confirmRenameCol() {
  const colId=document.getElementById('rename-col-id').value;
  const name=document.getElementById('rename-col-inp').value.trim();
  if(!name)return;
  const col=collections.find(c=>c.id===colId);if(!col)return;
  col.name=name;persistCols();renderCollections();closeModal('rename-col-modal');
  toast(`Renamed to "${name}"`,'success');
}

function duplicateCollection(colId) {
  const col=collections.find(c=>c.id===colId);if(!col)return;
  const copy=JSON.parse(JSON.stringify(col));
  copy.id='col_'+Date.now();copy.name=col.name+' (Copy)';
  reIdItems(copy.items||[]);
  collections.push(copy);persistCols();renderCollections();
  toast(`Duplicated "${col.name}"`,'success');
}

function reIdItems(items) {
  items.forEach(item=>{
    item.id=(item.type==='folder'?'fold_':'req_')+Date.now()+'_'+Math.random().toString(36).slice(2,5);
    if(item.type==='folder'&&item.items)reIdItems(item.items);
  });
}

function deleteCollection(colId) {
  const col=collections.find(c=>c.id===colId);if(!col)return;
  if(!confirm(`Delete collection "${col.name}" and all its requests?\nThis cannot be undone.`))return;
  collections=collections.filter(c=>c.id!==colId);
  persistCols();renderCollections();toast('Collection deleted','info');
}

async function exportCollection(colId) {
  const col=collections.find(c=>c.id===colId);if(!col)return;
  // Export as Postman v2.1 format
  const postman=colToPostman(col);
  const result=await window.api.exportFile({defaultName:col.name.replace(/\s+/g,'_')+'.postman_collection.json',content:JSON.stringify(postman,null,2)});
  if(result?.ok)toast(`Exported "${col.name}"`,'success');
}

function colToPostman(col) {
  return {
    info:{_postman_id:col.id,name:col.name,schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},
    item:(col.items||[]).map(itemToPostman)
  };
}
function itemToPostman(item) {
  if(item.type==='folder')return{name:item.name,item:(item.items||[]).map(itemToPostman)};
  const cfg=item.config||{};
  return{
    name:item.name,
    request:{
      method:item.method||'GET',
      header:(cfg.headers||[]).filter(r=>r[0]&&r[3]).map(r=>({key:r[0],value:r[1],description:r[2]})),
      url:{raw:item.url||'',raw:item.url||''},
      body:cfg.rawBody?{mode:'raw',raw:cfg.rawBody,options:{raw:{language:cfg.rawFmt||'json'}}}:undefined
    },
    response:[]
  };
}

function addRequestToCol(colId) {
  openSaveModalForCol(colId);
}

function openSaveModalForCol(colId) {
  saveState();
  const t=tabs.find(t=>t.id===activeTabId);if(!t)return;
  document.getElementById('save-name').value=t.name||'New Request';
  document.getElementById('save-desc').value='';
  const sel=document.getElementById('save-col');
  sel.innerHTML=collections.map(c=>`<option value="${c.id}"${c.id===colId?' selected':''}>${esc(c.name)}</option>`).join('');
  populateFolderSelect(colId);
  openModal('save-modal');
  setTimeout(()=>document.getElementById('save-name')?.select(),50);
}

function openAddFolderModal(colId) {
  document.getElementById('folder-name-inp').value='';
  document.getElementById('folder-parent-col-id').value=colId;
  openModal('add-folder-modal');
  setTimeout(()=>document.getElementById('folder-name-inp')?.focus(),50);
}

function confirmAddFolder() {
  const name=document.getElementById('folder-name-inp').value.trim();
  const colId=document.getElementById('folder-parent-col-id').value;
  if(!name)return;
  const col=collections.find(c=>c.id===colId);if(!col)return;
  col.items=col.items||[];
  col.items.push({id:'fold_'+Date.now(),type:'folder',name,items:[]});
  persistCols();renderCollections();closeModal('add-folder-modal');
  toast(`Folder "${name}" created`,'success');
}

function startRenameFolder(colId,fId) {
  const col=collections.find(c=>c.id===colId);if(!col)return;
  const folder=findFolder(col.items||[],fId);if(!folder)return;
  const name=prompt('Folder name:',folder.name);
  if(!name?.trim())return;
  folder.name=name.trim();persistCols();renderCollections();
}

function deleteFolder(colId,fId) {
  const col=collections.find(c=>c.id===colId);if(!col)return;
  const folder=findFolder(col.items||[],fId);if(!folder)return;
  if(!confirm(`Delete folder "${folder.name}"? All requests inside will also be deleted.`))return;
  col.items=removeFolderDeep(col.items||[],fId);
  persistCols();renderCollections();toast('Folder deleted','info');
}

function removeFolderDeep(items,fId){return items.filter(item=>{if(item.type==='folder'&&item.id===fId)return false;if(item.type==='folder')item.items=removeFolderDeep(item.items||[],fId);return true;});}

function addRequestToFolder(colId,fId) {
  saveState();
  const t=tabs.find(t=>t.id===activeTabId);if(!t)return;
  document.getElementById('save-name').value=t.name||'New Request';
  document.getElementById('save-desc').value='';
  const sel=document.getElementById('save-col');
  sel.innerHTML=collections.map(c=>`<option value="${c.id}"${c.id===colId?' selected':''}>${esc(c.name)}</option>`).join('');
  const fSel=document.getElementById('save-folder');
  populateFolderSelect(colId,fId);
  openModal('save-modal');
  setTimeout(()=>document.getElementById('save-name')?.select(),50);
}

function startRenameReq(colId,reqId,folderId) {
  const col=collections.find(c=>c.id===colId);if(!col)return;
  const req=findReqDeep(col.items||[],reqId);if(!req)return;
  const name=prompt('Request name:',req.name);if(!name?.trim())return;
  req.name=name.trim();persistCols();renderCollections();
}

function duplicateReq(colId,reqId,folderId) {
  const col=collections.find(c=>c.id===colId);if(!col)return;
  const req=findReqDeep(col.items||[],reqId);if(!req)return;
  const copy=JSON.parse(JSON.stringify(req));
  copy.id='req_'+Date.now();copy.name=req.name+' (Copy)';
  if(folderId){const folder=findFolder(col.items||[],folderId);if(folder){folder.items=folder.items||[];folder.items.push(copy);}}
  else col.items.push(copy);
  persistCols();renderCollections();toast(`Duplicated "${req.name}"`,'success');
}

function deleteReq(colId,reqId,folderId) {
  const col=collections.find(c=>c.id===colId);if(!col)return;
  const req=findReqDeep(col.items||[],reqId);
  if(!confirm(`Delete request "${req?.name||'this request'}"?`))return;
  col.items=removeReqDeep(col.items||[],reqId);
  persistCols();renderCollections();
}

function removeReqDeep(items,rId){return items.map(item=>{if(item.type==='folder'){item.items=removeReqDeep(item.items||[],rId);return item;}return item.id===rId?null:item;}).filter(Boolean);}

function loadRequestNewTab(colId,reqId,folderId) {
  const col=collections.find(c=>c.id===colId);if(!col)return;
  const req=findReqDeep(col.items||[],reqId);if(!req)return;
  newTab(req.config||{method:req.method,url:req.url,name:req.name});
}

function persistCols(){window.api.storeSet('collections',collections);}

// ─── SAVE MODAL ───────────────────────────────────────────
function openSaveModal() {
  saveState();
  const t = tabs.find(t => t.id === activeTabId);
  if (!t) return;

  // If no collections exist, create one first then open the modal
  if (!collections.length) {
    const name = prompt('No collections yet. Create one:','My Collection');
    if (!name?.trim()) return;
    const col = { id: 'col_' + Date.now(), name: name.trim(), items: [] };
    collections.push(col);
    persistCols();
    renderCollections();
  }

  // Now open the modal (DOM elements exist)
  openModal('save-modal');

  // Populate after modal is visible
  setTimeout(() => {
    const nameEl = document.getElementById('save-name');
    const descEl = document.getElementById('save-desc');
    const sel    = document.getElementById('save-col');
    if (!nameEl || !sel) return;

    nameEl.value = t.name || 'New Request';
    if (descEl) descEl.value = '';

    sel.innerHTML = collections.map(c =>
      `<option value="${c.id}">${esc(c.name)}</option>`
    ).join('');

    sel.onchange = () => populateFolderSelect(sel.value);
    populateFolderSelect(sel.value);
    nameEl.select();
  }, 30);
}

function populateFolderSelect(colId, selectedFolderId='') {
  const fSel=document.getElementById('save-folder');if(!fSel)return;
  const col=collections.find(c=>c.id===colId);
  fSel.innerHTML='<option value="">— Root of collection —</option>';
  if(col){(col.items||[]).filter(i=>i.type==='folder').forEach(f=>{const opt=document.createElement('option');opt.value=f.id;opt.textContent='📂 '+f.name;if(f.id===selectedFolderId)opt.selected=true;fSel.appendChild(opt);});}
}

function promptNewColInModal() {
  const name = prompt('New collection name:', 'My Collection');
  if (!name?.trim()) return;
  const col = { id: 'col_' + Date.now(), name: name.trim(), items: [] };
  collections.push(col);
  persistCols();
  renderCollections();
  // Re-populate the select inside the already-open modal
  const sel = document.getElementById('save-col');
  if (sel) {
    // Refresh entire list and select new one
    sel.innerHTML = collections.map(c =>
      `<option value="${c.id}"${c.id === col.id ? ' selected' : ''}>${esc(c.name)}</option>`
    ).join('');
    populateFolderSelect(col.id);
  }
  toast('"' + col.name + '" created', 'success');
}

function confirmSave() {
  const t = tabs.find(t => t.id === activeTabId);
  if (!t) return;
  const nameEl = document.getElementById('save-name');
  const colSel = document.getElementById('save-col');
  const fldSel = document.getElementById('save-folder');
  if (!nameEl || !colSel) { toast('Save modal not ready — try again', 'error'); return; }
  const name = nameEl.value.trim();
  const colId = colSel.value;
  const folderId = fldSel?.value || '';
  if (!name)  { toast('Enter a request name', 'error'); return; }
  if (!colId) { toast('Select a collection', 'error'); return; }
  const col=collections.find(c=>c.id===colId);if(!col)return;
  t.name=name;
  const entry={id:'req_'+Date.now(),name,method:t.method,url:t.url,config:JSON.parse(JSON.stringify(t))};
  if(folderId){
    const folder=findFolder(col.items||[],folderId);
    if(folder){
      folder.items=folder.items||[];
      const ex=folder.items.findIndex(r=>r.name===name&&r.type!=='folder');
      if(ex>=0)folder.items[ex]=entry;else folder.items.push(entry);
    }
  } else {
    col.items=col.items||[];
    const ex=col.items.findIndex(r=>r.name===name&&r.type!=='folder');
    if(ex>=0)col.items[ex]=entry;else col.items.push(entry);
  }
  persistCols();renderCollections();renderTabStrip();
  closeModal('save-modal');
  toast(`Saved to "${col.name}"`,'success');
  addLog('success',`Saved "${name}" → "${col.name}"${folderId?' / folder':''}`);
}

// ─── IMPORT (Postman v2.0, v2.1, ReqNova, cURL) ──────────
function importCollectionDialog() {
  const inp=document.createElement('input');inp.type='file';inp.accept='.json';
  inp.onchange=async e=>{const file=e.target.files[0];if(file)importCollectionData(await file.text());};
  inp.click();
}

function importCollectionData(text) {
  try {
    const data=JSON.parse(text);
    let added=0;

    // Postman collection v2.x format
    if(data.info?.schema?.includes('getpostman.com')||data.info?._postman_id) {
      const col=postmanToCol(data);
      collections.push(col);added=1;
      toast(`Imported "${col.name}" (${countRequests(col.items)} requests)`,'success');
      addLog('success',`Postman collection imported: "${col.name}" — ${countRequests(col.items)} requests`);
    }
    // Postman collection v1 format
    else if(data.name&&data.requests&&Array.isArray(data.requests)) {
      const col=postmanV1ToCol(data);
      collections.push(col);added=1;
      toast(`Imported "${col.name}" (${col.items.length} requests)`,'success');
    }
    // ReqNova export format (multiple collections)
    else if(data.collections) {
      data.collections.forEach(c=>{if(!collections.find(ex=>ex.id===c.id)){collections.push(normaliseCol(c));added++;}});
      toast(`Imported ${added} collection(s)`,'success');
    }
    // Single ReqNova collection
    else if(data.items||data.requests) {
      const col=normaliseCol({id:'col_'+Date.now(),name:data.name||'Imported',items:data.items||data.requests||[]});
      collections.push(col);added=1;
      toast(`Imported "${col.name}"`,'success');
    }
    else {
      toast('Unknown format — could not import','error');return;
    }

    persistCols();renderCollections();
  } catch(e) {
    toast('Import failed: '+e.message,'error');
    addLog('error','Import error: '+e.message);
  }
}

// Convert Postman v2.x collection → ReqNova format
function postmanToCol(data) {
  return {
    id: data.info?._postman_id||('col_'+Date.now()),
    name: data.info?.name||'Imported',
    description: data.info?.description||'',
    items: (data.item||[]).map(postmanItemToReqNova)
  };
}

function postmanItemToReqNova(item) {
  // Folder (has item array)
  if(item.item) {
    return {
      id:'fold_'+Date.now()+'_'+Math.random().toString(36).slice(2,5),
      type:'folder',
      name:item.name||'Folder',
      description:item.description||'',
      items:(item.item||[]).map(postmanItemToReqNova)
    };
  }
  // Request
  const req=item.request||{};
  const method=(typeof req.method==='string'?req.method:req.method?.toString()||'GET').toUpperCase();
  const url=typeof req.url==='string'?req.url:(req.url?.raw||req.url?.toString()||'');
  // Headers
  const headers=(req.header||[]).filter(h=>!h.disabled).map(h=>[h.key||h.name||'',h.value||'',h.description||'',true]);
  // Params from URL
  const params=(req.url?.query||[]).filter(q=>!q.disabled).map(q=>[q.key||'',q.value||'',q.description||'',true]);
  // Body
  let bodyType='none',rawBody='',rawFmt='json',formData=[],urlenc=[];
  if(req.body) {
    const b=req.body;
    if(b.mode==='raw'){bodyType='raw';rawBody=b.raw||'';rawFmt=b.options?.raw?.language||'json';}
    else if(b.mode==='urlencoded'){bodyType='urlencoded';urlenc=(b.urlencoded||[]).filter(f=>!f.disabled).map(f=>[f.key||'',f.value||'',f.description||'',true]);}
    else if(b.mode==='formdata'){bodyType='form-data';formData=(b.formdata||[]).filter(f=>!f.disabled).map(f=>[f.key||'',f.value||f.src||'',f.description||'',true]);}
    else if(b.mode==='graphql'){bodyType='GraphQL';const q=b.graphql||{};rawBody=q.query||'';}
  }
  // Auth
  let authType='none',authData={};
  const auth=item.request?.auth||item.auth;
  if(auth){
    authType=auth.type||'none';
    const getAuthVal=(k)=>auth[authType]?.find?.(v=>v.key===k)?.value||auth[authType]?.[k]||'';
    if(authType==='bearer')authData={token:getAuthVal('token')};
    else if(authType==='basic')authData={user:getAuthVal('username'),pass:getAuthVal('password')};
    else if(authType==='apikey')authData={key:getAuthVal('key'),val:getAuthVal('value'),to:getAuthVal('in')||'header'};
  }
  const config={method,url,name:item.name||url,params,headers,bodyType,rawBody,rawFmt,formData,urlenc,authType,authData,preScript:(item.event||[]).find(e=>e.listen==='prerequest')?.script?.exec?.join('\n')||'',testScript:(item.event||[]).find(e=>e.listen==='test')?.script?.exec?.join('\n')||''};
  return{id:'req_'+Date.now()+'_'+Math.random().toString(36).slice(2,5),name:item.name||url,method,url,config};
}

// Postman v1 format
function postmanV1ToCol(data) {
  const items=(data.requests||[]).map(r=>{
    const config={method:r.method||'GET',url:r.url||'',name:r.name||r.url||'Request',headers:(r.headerData||[]).map(h=>[h.key||'',h.value||'',h.description||'',!h.enabled===false]),bodyType:r.dataMode||'none',rawBody:r.rawModeData||''};
    return{id:'req_'+Date.now()+'_'+Math.random().toString(36).slice(2,5),name:r.name||r.url||'Request',method:r.method||'GET',url:r.url||'',config};
  });
  return{id:'col_'+Date.now(),name:data.name||'Imported',items};
}

// Ensure older ReqNova format is normalised (requests → items)
function normaliseCol(col) {
  if(col.requests&&!col.items) { col.items=col.requests.map(r=>({...r,type:undefined})); delete col.requests; }
  (col.items||[]).forEach(item=>{if(item.requests&&!item.items){item.items=item.requests;delete item.requests;}});
  return col;
}

async function exportAllData() {
  const content=JSON.stringify({collections,version:'1.1',exportedAt:new Date().toISOString()},null,2);
  const result=await window.api.exportFile({defaultName:'reqnova-export.json',content});
  if(result?.ok)toast('Exported!','success');
}

async function importAllData() {
  const inp=document.createElement('input');inp.type='file';inp.accept='.json';
  inp.onchange=async e=>{const file=e.target.files[0];if(file)importCollectionData(await file.text());};
  inp.click();
}

// ─── HISTORY ──────────────────────────────────────────────
function addHistory(method,url,status) {
  requestHistory.unshift({id:'h_'+Date.now(),method,url,status,time:Date.now()});
  requestHistory=requestHistory.slice(0,100);
  window.api.storeSet('history',requestHistory);renderHistory();
}
function clearHistory(){if(!confirm('Clear all history?'))return;requestHistory=[];window.api.storeSet('history',requestHistory);renderHistory();}
function renderHistory() {
  const list=document.getElementById('history-items');if(!list)return;
  if(!requestHistory.length){list.innerHTML='<div style="color:var(--text3);font-size:11px;padding:14px 10px;text-align:center">No history yet</div>';return;}
  list.innerHTML=requestHistory.slice(0,50).map(h=>`
    <div class="h-item" onclick="newTab({method:'${h.method}',url:'${esc(h.url)}'})">
      <span class="mb m-${h.method}" style="min-width:34px">${h.method}</span>
      <span class="h-url" title="${esc(h.url)}">${esc(shortUrl(h.url))}</span>
      <span class="h-status" style="color:${h.status>=400?'var(--red)':h.status>=200?'var(--green)':'var(--text3)'}">${h.status}</span>
    </div>`).join('');
}

// ─── WEBSOCKET VIEW ───────────────────────────────────────
function wsViewHtml(t) {
  const activeTab = t.activeReqTab || 'message';
  const getCls = (id) => activeTab === id ? 'ptab active' : 'ptab';
  const getPaneStyle = (id) => activeTab === id ? '' : ' hidden';

  return `<div class="request-view" style="flex-direction:column;height:100%;overflow:hidden">
  <div class="url-bar">
    <select class="method-sel" id="method-sel" onchange="onMethodChange(this.value)">
      ${['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'].map(m=>`<option>${m}</option>`).join('')}
      <option selected value="WS" style="color:#a855f7">WS — WebSocket</option>
    </select>
    <input class="url-inp" id="url-inp" value="${esc(t.url)}" placeholder="wss://echo.websocket.org" onkeydown="if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){event.preventDefault();wsToggle()}">
    <button class="save-btn2" onclick="openSaveModal()">💾 Save</button>
    <button class="send-btn" id="ws-conn-btn" onclick="wsToggle()">${wsConnected[t.id]?'⏹ Disconnect':'🔌 Connect'}</button>
  </div>

  <div class="ptabs" id="req-ptabs">
    <div class="${getCls('message')}" onclick="switchReqTab('message',this)">Message</div>
    <div class="${getCls('params')}" onclick="switchReqTab('params',this)">Params <span class="cpill" id="cnt-params"></span></div>
    <div class="${getCls('headers')}" onclick="switchReqTab('headers',this)">Headers <span class="cpill" id="cnt-headers"></span></div>
    <div class="${getCls('settings')}" onclick="switchReqTab('settings',this)">Settings</div>
  </div>

  <div class="split" id="split" style="flex:1;flex-direction:column">
    <div class="req-pane" id="req-pane" style="flex:${splitRatio} 0 0;overflow:hidden;display:flex;flex-direction:column">
      
      <div id="pane-message" class="body-pane${getPaneStyle('message')}" style="padding:15px;height:100%">
        <div class="ws-send-area" style="height:100%;border:none;padding:0;background:transparent">
          <div class="ws-send-row" style="height:100%">
            <select class="fsel" id="ws-fmt"><option value="text">Text</option><option value="json">JSON</option></select>
            <textarea class="ws-inp" id="ws-inp" placeholder='{"event":"hello"}' onkeydown="if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){event.preventDefault();wsSend();}" style="flex:1;resize:none"></textarea>
            <div class="ws-send-col">
              <button class="btn-pri" id="ws-send-btn" onclick="wsSend()" disabled>▶ Send</button>
              <div style="font-size:10px;color:var(--text3)">Ctrl+Enter</div>
            </div>
          </div>
        </div>
      </div>

      <div id="pane-params" class="kv-area${getPaneStyle('params')}">
        <div class="kv-hint">Query params auto-appended to URL. Use <code style="background:var(--bg4);padding:1px 4px;border-radius:3px;font-family:var(--mono);color:var(--cyan);font-size:10px">{{variable}}</code> for env variables.</div>
        <table class="kv-tbl"><thead><tr><th></th><th>Key</th><th>Value</th><th>Description</th><th></th></tr></thead><tbody id="params-tbl"></tbody></table>
        <button class="add-row" onclick="addKvRow('params-tbl')">+ Add Parameter</button>
      </div>

      <div id="pane-headers" class="kv-area${getPaneStyle('headers')}">
        <div class="kv-hint">WebSocket headers (Initial Handshake).</div>
        <table class="kv-tbl"><thead><tr><th></th><th>Key</th><th>Value</th><th>Description</th><th></th></tr></thead><tbody id="headers-tbl"></tbody></table>
        <button class="add-row" onclick="addKvRow('headers-tbl')">+ Add Header</button>
      </div>

      <div id="pane-settings" class="kv-area${getPaneStyle('settings')}" style="padding:15px">
        <div style="max-width:600px">
          <div class="auth-row" style="margin-bottom:20px;align-items:flex-start">
            <div style="flex:1">
              <div style="font-weight:500;font-size:13px;color:var(--text)">Enable server certificate verification</div>
              <div style="font-weight:400;color:var(--text3);font-size:12px;margin-top:2px">Verify server certificate when connecting over a secure connection.</div>
            </div>
            <label class="switch"><input type="checkbox" id="ws-cert" ${t.wsCert===true?'checked':''} onchange="saveState()"><span class="slider"></span></label>
          </div>
          <div class="auth-row" style="margin-bottom:20px;align-items:center">
            <div style="flex:1">
              <div style="font-weight:500;font-size:13px;color:var(--text)">Handshake request timeout</div>
              <div style="font-weight:400;color:var(--text3);font-size:12px;margin-top:2px">Time in ms before timing out. Set 0 to never timeout.</div>
            </div>
            <input type="number" id="ws-timeout" value="${t.wsTimeout||0}" style="width:100px;background:var(--bg1);border:1px solid var(--border);color:var(--text);padding:6px;border-radius:4px" onchange="saveState()">
          </div>
          <div class="auth-row" style="margin-bottom:20px;align-items:center">
            <div style="flex:1">
              <div style="font-weight:500;font-size:13px;color:var(--text)">Sub-protocols</div>
              <div style="font-weight:400;color:var(--text3);font-size:12px;margin-top:2px">Comma-separated sub-protocols (e.g. chat, superchat).</div>
            </div>
            <input type="text" id="ws-protos" value="${esc(t.wsProtos||'')}" style="width:200px;background:var(--bg1);border:1px solid var(--border);color:var(--text);padding:6px;border-radius:4px" placeholder="e.g. chat" onchange="saveState()">
          </div>
        </div>
      </div>
    </div>

    <div class="res-resize" id="res-resize" onmousedown="startDrag(event)"></div>

    <div class="res-pane" id="res-pane" style="flex:${1-splitRatio} 0 0;overflow:hidden;display:flex;flex-direction:column;position:relative">
      <div class="res-tabs" style="border-bottom:1px solid var(--border);padding:0 10px;display:flex;align-items:center">
        <div class="rtab active" style="font-size:12px;font-weight:600;padding:10px 15px;color:var(--text)">Response</div>
        <div style="flex:1"></div>
        <div class="ws-stat-row" style="border:none;padding:0;height:auto;background:transparent">
          <div class="ws-ind ws-disc" id="ws-ind" style="font-size:11px"><div class="ws-dot"></div><span id="ws-stat-txt">Disconnected</span></div>
          <div id="ws-timing" style="font-size:11px;color:var(--text3);margin-left:10px"></div>
          <div class="ws-tools" style="margin-left:15px">
            <button class="icon-btn" id="ws-ping-btn" onclick="wsPing()" disabled style="font-size:11px;padding:4px 8px">◎ Ping</button>
            <button class="icon-btn" onclick="wsClear()" style="font-size:11px;padding:4px 8px">🗑 Clear</button>
          </div>
        </div>
      </div>
      
      <div class="ws-msgs" id="ws-msgs" style="flex:1;border:none;padding:10px;overflow-y:auto">
        <div class="ws-msg-ph" id="ws-msg-ph" style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;color:var(--text3)">
          <svg width="240" height="200" viewBox="0 0 240 200" fill="none" xmlns="http://www.w3.org/2000/svg" style="margin-bottom:20px;opacity:0.9">
            <!-- Astronaut floating -->
            <path d="M110 50C90 50 70 70 70 95C70 120 90 140 110 140C130 140 150 120 150 95C150 70 130 50 110 50Z" fill="var(--bg2)" stroke="var(--border)" stroke-width="3"/>
            <path d="M110 50C95 50 82 62 82 77C82 92 95 104 110 104C125 104 138 92 138 77C138 62 125 50 110 50Z" fill="var(--bg3)" stroke="var(--border)" stroke-width="3"/>
            <path d="M95 72H125" stroke="var(--border)" stroke-width="3" stroke-linecap="round"/>
            <rect x="85" y="104" width="50" height="40" rx="8" fill="var(--bg1)" stroke="var(--border)" stroke-width="3"/>
            <circle cx="100" cy="120" r="5" fill="var(--cyan)"/>
            <circle cx="120" cy="120" r="5" fill="var(--purple)"/>
            <path d="M60 104L85 120" stroke="var(--border)" stroke-width="3" stroke-linecap="round"/>
            <path d="M160 104L135 120" stroke="var(--border)" stroke-width="3" stroke-linecap="round"/>
            <path d="M95 140L85 170" stroke="var(--border)" stroke-width="3" stroke-linecap="round"/>
            <path d="M125 140L135 170" stroke="var(--border)" stroke-width="3" stroke-linecap="round"/>
            <!-- Floating particles -->
            <circle cx="40" cy="40" r="3" fill="var(--text3)"/>
            <circle cx="190" cy="70" r="4" fill="var(--text3)"/>
            <circle cx="170" cy="160" r="2" fill="var(--text3)"/>
            <circle cx="50" cy="150" r="5" fill="var(--text3)"/>
          </svg>
          <div style="font-weight:500;color:var(--text2);font-size:14px">Establish a connection to send and receive messages.</div>
        </div>
      </div>
      <div class="ws-stats-row" style="border-top:1px solid var(--border);background:var(--bg1)"><span id="ws-cnt-total">0 messages</span><span id="ws-cnt-sent">0 sent</span><span id="ws-cnt-recv">0 received</span></div>
    </div>
  </div>

  <div class="console-panel" id="console-panel" style="height:${consoleH}px">
    <div class="console-resize" onmousedown="startConsoleDrag(event)"></div>
    <div class="console-toolbar">
      <span class="console-title"><span class="console-dot"></span>Console</span>
      <select class="cfsel" id="log-filter" onchange="filterLogs()"><option value="all">All</option><option value="ws">WebSocket</option><option value="error">Errors</option><option value="info">Info</option></select>
      <div style="display:flex;gap:5px;margin-left:auto"><button class="btn-ghost" onclick="copyAllLogs()" style="font-size:11px">📋 Copy</button><button class="btn-ghost" onclick="clearLogs()" style="font-size:11px">🗑 Clear</button></div>
    </div>
    <div class="console-entries" id="console-entries"></div>
  </div>
</div>`;
}

function restoreWs(t){(t.wsMessages||[]).forEach(m=>appendWsMsg(m.dir,m.content,m.size,true));if(wsConnected[t.id]){setWsStatus('connected');setWsSendEnabled(true);}const ce=document.getElementById('console-entries');if(ce){ce.innerHTML='';allLogs.forEach(l=>renderLogRow(l));}}
async function wsToggle() {
  saveState();
  const t = tabs.find(t => t.id === activeTabId);
  if (!t) return;
  if (wsConnected[t.id]) { await window.api.wsDisconnect({ tabId: t.id }); return; }
  
  let url = document.getElementById('url-inp')?.value?.trim() || t.url;
  const paramRows = t.params.filter(r=>r[0]&&r[3]).map(r=>[resolveStr(r[0]),resolveStr(r[1])]);
  if (paramRows.length) url += (url.includes('?')?'&':'?') + paramRows.map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&');

  if (url.startsWith('http://')) url = url.replace('http://', 'ws://');
  if (url.startsWith('https://')) url = url.replace('https://', 'wss://');
  if (!url.match(/^wss?:\/\//i)) url = 'wss://' + url;
  const el = document.getElementById('url-inp'); if (el) el.value = url; t.url = url;
  
  const reqH = {};
  t.headers.filter(r=>r[0]&&r[3]).forEach(r=>{reqH[resolveStr(r[0])]=resolveStr(r[1]);});
  
  const prots = (t.wsProtos || '').split(',').map(p => p.trim()).filter(Boolean);
  const rejectUnauthorized = t.wsCert !== false;
  const handshakeTimeout = parseInt(t.wsTimeout) || 0;

  setWsStatus('connecting');
  appendWsMsg('sys', 'Connecting to ' + url + '…');
  addLog('ws', 'WS → ' + url);
  
  const r = await window.api.wsConnect({ tabId: t.id, url, protocols: prots.length ? prots : undefined, headers: reqH, rejectUnauthorized, handshakeTimeout });
  
  if (!r.ok) {
    setWsStatus('error');
    appendWsMsg('err', 'Failed: ' + r.error);
    addLog('error', 'WS error: ' + r.error);
    toast('WS: ' + r.error, 'error', 5000);
    const btn = document.getElementById('ws-conn-btn'); if (btn) btn.textContent = '🔌 Connect';
  }
}
function handleWsEvent(e){const t=tabs.find(t=>t.id===e.tabId);if(!t)return;if(e.type==='open'){wsConnected[t.id]=true;wsConnectTime=Date.now();wsSentCount=0;wsRecvCount=0;if(activeTabId===t.id){setWsStatus('connected');setWsSendEnabled(true);appendWsMsg('sys',`✓ Connected  protocol="${e.protocol||'none'}"`);document.getElementById('ws-conn-btn')&&(document.getElementById('ws-conn-btn').textContent='⏹ Disconnect');}addLog('ws','WS Connected ✓ protocol='+e.protocol);addHistory('WS',t.url,101);toast('WebSocket connected ✓','success');}else if(e.type==='message'){wsRecvCount++;let content=e.data;if(isJson(content)){try{content=JSON.stringify(JSON.parse(content),null,2);}catch(err){}}const sz=fmtBytes(e.size||content.length);addLog('ws','← ('+sz+'): '+e.data.substring(0,200));if(activeTabId===t.id){appendWsMsg('recv',content,sz);updateWsStats();}t.wsMessages=(t.wsMessages||[]).concat({dir:'recv',content,size:sz}).slice(-300);}else if(e.type==='close'){wsConnected[t.id]=false;const dur=wsConnectTime?((Date.now()-wsConnectTime)/1000).toFixed(1)+'s':'—';addLog('ws','WS Closed code='+e.code+' reason="'+e.reason+'" dur='+dur);if(activeTabId===t.id){setWsStatus('disconnected');setWsSendEnabled(false);appendWsMsg('sys','Disconnected  code='+e.code+' "'+e.reason+'"  '+dur);document.getElementById('ws-conn-btn')&&(document.getElementById('ws-conn-btn').textContent='🔌 Connect');}wsConnectTime=null;toast('Disconnected','info');}else if(e.type==='error'){addLog('error','WS Error: '+e.error);if(activeTabId===t.id){setWsStatus('error');appendWsMsg('err','Error: '+e.error);}}else if(e.type==='ping'||e.type==='pong'){addLog('ws','← WS '+e.type);if(activeTabId===t.id)appendWsMsg('ping',e.type+' ←');}}
async function wsSend(){const t=tabs.find(t=>t.id===activeTabId);if(!t||!wsConnected[t.id]){toast('Not connected','error');return;}const inp=document.getElementById('ws-inp');const fmt=document.getElementById('ws-fmt')?.value||'text';let msg=inp.value.trim();if(!msg)return;if(fmt==='json'&&!isJson(msg)){toast('Invalid JSON','error');return;}if(fmt==='json')try{msg=JSON.stringify(JSON.parse(msg));}catch(e){}const r=await window.api.wsSend({tabId:t.id,data:msg});if(!r.ok){toast('Send failed: '+r.error,'error');return;}const sz=fmtBytes(msg.length);wsSentCount++;const display=fmt==='json'?JSON.stringify(JSON.parse(msg),null,2):msg;appendWsMsg('sent',display,sz);t.wsMessages=(t.wsMessages||[]).concat({dir:'sent',content:display,size:sz}).slice(-300);addLog('ws','→ ('+sz+'): '+msg.substring(0,200));inp.value='';updateWsStats();}
async function wsPing(){const t=tabs.find(t=>t.id===activeTabId);if(!t||!wsConnected[t.id])return;await window.api.wsPing({tabId:t.id});appendWsMsg('ping','Ping → sent');}
function appendWsMsg(dir,content,size='',restore=false){const area=document.getElementById('ws-msgs');if(!area)return;const ph=document.getElementById('ws-msg-ph');if(ph)ph.style.display='none';const labels={sent:'↑ SENT',recv:'↓ RECV',sys:'◆ SYS',err:'✗ ERR',ping:'◎ PING'};const isJ=(dir==='recv')&&(content.trim().startsWith('{')||content.trim().startsWith('['));const div=document.createElement('div');div.className='ws-msg '+dir;div.innerHTML=`<div class="ws-meta"><span class="ws-ts">${nowTime()}</span><span class="ws-dir">${labels[dir]||dir}</span></div><div class="ws-body">${isJ?`<pre>${jsonHL(content)}</pre>`:`<span>${esc(content)}</span>`}</div>${size?`<span class="ws-sz">${size}</span>`:''}`;;area.appendChild(div);if(!restore)area.scrollTop=area.scrollHeight;}
function setWsStatus(s){const el=document.getElementById('ws-ind');const tx=document.getElementById('ws-stat-txt');if(!el)return;const cls={connected:'ws-con',connecting:'ws-cing',error:'ws-err',disconnected:'ws-disc'};el.className='ws-ind '+(cls[s]||'ws-disc');const lb={connected:'Connected',connecting:'Connecting…',error:'Error',disconnected:'Disconnected'};if(tx)tx.textContent=lb[s]||s;}
function setWsSendEnabled(on){const sb=document.getElementById('ws-send-btn');const pb=document.getElementById('ws-ping-btn');if(sb)sb.disabled=!on;if(pb)pb.disabled=!on;}
function updateWsStats(){const t=document.getElementById('ws-cnt-total');if(t)t.textContent=(wsSentCount+wsRecvCount)+' messages';const s=document.getElementById('ws-cnt-sent');if(s)s.textContent=wsSentCount+' sent';const r=document.getElementById('ws-cnt-recv');if(r)r.textContent=wsRecvCount+' received';}
function wsClear(){const area=document.getElementById('ws-msgs');if(area)area.innerHTML='<div class="ws-msg-ph">Cleared</div>';wsSentCount=0;wsRecvCount=0;updateWsStats();const t=tabs.find(t=>t.id===activeTabId);if(t)t.wsMessages=[];}

// ─── CONSOLE ──────────────────────────────────────────────
function addLog(level,msg,isBackend=false){const entry={level,msg,ts:nowTime(),backend:isBackend};allLogs.push(entry);if(allLogs.length>5000)allLogs=allLogs.slice(-5000);const f=document.getElementById('log-filter')?.value||'all';if(f==='all'||f===level)renderLogRow(entry);}
function renderLogRow(entry){const ce=document.getElementById('console-entries');if(!ce)return;const row=document.createElement('div');row.className='log-row '+entry.level+(entry.backend?' backend':'');row.innerHTML=`<span class="log-ts">${entry.ts}</span><span class="log-src ${entry.backend?'be':'fe'}">${entry.backend?'BE':'FE'}</span><span class="log-msg">${esc(entry.msg)}</span>`;ce.appendChild(row);ce.scrollTop=ce.scrollHeight;}
function filterLogs(){const ce=document.getElementById('console-entries');if(!ce)return;ce.innerHTML='';const f=document.getElementById('log-filter')?.value||'all';allLogs.filter(l=>f==='all'||l.level===f).forEach(renderLogRow);}
function clearLogs(){allLogs=[];const ce=document.getElementById('console-entries');if(ce)ce.innerHTML='';addLog('info','Console cleared');}
function copyAllLogs(){navigator.clipboard.writeText(allLogs.map(l=>`[${l.ts}][${l.backend?'BE':'FE'}][${l.level.toUpperCase()}] ${l.msg}`).join('\n')).then(()=>toast('Logs copied','success',1500));}

// ─── DRAG RESIZE ──────────────────────────────────────────
let splitDrag=false;
function startSplitDrag(e){splitDrag=true;const startY=e.clientY;const rp=document.getElementById('req-pane');const sp=document.getElementById('split');const startH=rp.offsetHeight;const totalH=sp.offsetHeight;document.getElementById('drag-handle')?.classList.add('active');const move=e2=>{if(!splitDrag)return;const newH=Math.max(80,Math.min(totalH-80,startH+e2.clientY-startY));splitRatio=newH/totalH;rp.style.flex=splitRatio+' 0 0';};const up=()=>{splitDrag=false;document.getElementById('drag-handle')?.classList.remove('active');document.removeEventListener('mousemove',move);document.removeEventListener('mouseup',up);};document.addEventListener('mousemove',move);document.addEventListener('mouseup',up);e.preventDefault();}
let consoleDrag=false;
function startConsoleDrag(e){consoleDrag=true;const startY=e.clientY;const startH=consoleH;const move=e2=>{if(!consoleDrag)return;consoleH=Math.max(60,Math.min(500,startH-(e2.clientY-startY)));const cp=document.getElementById('console-panel');if(cp)cp.style.height=consoleH+'px';};const up=()=>{consoleDrag=false;document.removeEventListener('mousemove',move);document.removeEventListener('mouseup',up);};document.addEventListener('mousemove',move);document.addEventListener('mouseup',up);e.preventDefault();}

// ─── SIDEBAR TOGGLE ───────────────────────────────────────
function toggleSidebar(){document.querySelector('.sidebar')?.classList.toggle('collapsed');}

// ─── MODAL ────────────────────────────────────────────────
function openModal(id){
  document.getElementById(id).style.display='flex';
  if(id==='env-modal'){renderEnvModalList();const toSel=editingEnvId||activeEnvId||environments[0]?.id;if(toSel)selectEnvForEdit(toSel);else showEnvEditorEmpty();}
}
function closeModal(id){document.getElementById(id).style.display='none';}

// ─── KEYBOARD ─────────────────────────────────────────────
function onKey(e) {
  const inInput = ['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName);
  if ((e.ctrlKey||e.metaKey) && e.key === 'Enter') { e.preventDefault(); sendRequest(); }
  if ((e.ctrlKey||e.metaKey) && e.key === 't' && !inInput) { e.preventDefault(); newTab(); }
  if ((e.ctrlKey||e.metaKey) && e.key === 's') { e.preventDefault(); openSaveModal(); }
  if ((e.ctrlKey||e.metaKey) && e.key === 'w' && !inInput) { e.preventDefault(); closeTab(activeTabId); }
  if ((e.ctrlKey||e.metaKey) && e.key === 'd' && !inInput) { e.preventDefault(); duplicateTab(); }
  if ((e.ctrlKey||e.metaKey) && e.key === 'k') { e.preventDefault(); const s=document.getElementById('global-search'); s?.focus(); s?.select(); }
  if ((e.ctrlKey||e.metaKey) && e.key === '\\') { e.preventDefault(); toggleSidebar(); }
  if ((e.ctrlKey||e.metaKey) && e.key === 'F' && !inInput) { e.preventDefault(); toggleResSearch(); }
  if ((e.ctrlKey||e.metaKey) && e.shiftKey && e.key === 'C') { e.preventDefault(); copyRes(); }
  if (e.key === '?' && !inInput) { e.preventDefault(); openShortcutsModal(); }
  if (e.key === 'Escape') { reqAborted = true; clearResSearch(); }
}

// ─── GLOBAL SEARCH ────────────────────────────────────────
function globalSearch(val) {
  if(!val){renderCollections();return;}
  filterCollections(val);
  switchSidebarTab('collections');
}

// ─── TOASTS ───────────────────────────────────────────────
function toast(msg,type='info',dur=3000){const c=document.getElementById('toasts');const el=document.createElement('div');el.className='toast t-'+type;el.textContent=msg;c.appendChild(el);setTimeout(()=>{el.style.opacity='0';el.style.transition='opacity .3s';setTimeout(()=>el.remove(),300);},dur);}

// ─── UTILS ────────────────────────────────────────────────
const esc=s=>String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const isJson=s=>{if(!s||typeof s!=='string')return false;s=s.trim();if(s[0]!=='{'&&s[0]!=='[')return false;try{JSON.parse(s);return true;}catch(e){return false;}};
const nowTime=()=>new Date().toLocaleTimeString('en',{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'});
const fmtBytes=b=>{b=Number(b)||0;if(b<1024)return b+' B';if(b<1048576)return(b/1024).toFixed(1)+' KB';return(b/1048576).toFixed(2)+' MB';};
const fmtTime=ms=>ms<1000?ms+' ms':(ms/1000).toFixed(2)+' s';
const shortUrl=url=>{try{const u=new URL(url);return u.hostname+u.pathname;}catch(e){return url.substring(0,40);}};

// ─── START ────────────────────────────────────────────────
init();

// ─── TAB PERSISTENCE ──────────────────────────────────────
function persistTabs() {
  const slim = tabs.map(t => ({...t, response: null, wsMessages: []}));
  window.api.storeSet('tabs', { tabs: slim, activeTabId });
}

// ─── DUPLICATE TAB ────────────────────────────────────────
function duplicateTab() {
  saveState();
  const t = tabs.find(t => t.id === activeTabId);
  if (!t) return;
  const copy = JSON.parse(JSON.stringify(t));
  copy.id = 'tab_' + Date.now() + '_' + (tabSeq++);
  copy.name = t.name + ' (Copy)';
  copy.response = null; copy.wsMessages = [];
  tabs.push(copy);
  switchTab(copy.id);
  renderTabStrip();
  toast('Tab duplicated', 'info', 1500);
}

// ─── RENAME TAB ───────────────────────────────────────────
function renameTab(id) {
  const t = tabs.find(t => t.id === id);
  if (!t) return;
  const name = prompt('Tab name:', t.name);
  if (name?.trim()) { t.name = name.trim(); renderTabStrip(); persistTabs(); }
}

// ─── ENV TOP-NAV SELECT ───────────────────────────────────
function updateTopEnvSelect() {
  const sel = document.getElementById('top-env-select');
  const dot = document.getElementById('top-env-dot');
  if (!sel) return;
  sel.innerHTML = '<option value="">No Environment</option>' +
    environments.map(e => `<option value="${e.id}"${e.id === activeEnvId ? ' selected' : ''}>${esc(e.name)}</option>`).join('');
  if (dot) dot.classList.toggle('active', !!activeEnvId);
}

// ─── CURL IMPORT ──────────────────────────────────────────
function pasteCurlDialog() { openModal('curl-modal'); setTimeout(() => document.getElementById('curl-input')?.focus(), 50); }

function confirmPasteCurl() {
  const raw = document.getElementById('curl-input')?.value?.trim();
  const err = document.getElementById('curl-err');
  if (!raw) { if (err) err.textContent = 'Paste a cURL command first'; return; }
  try {
    const cfg = parseCurl(raw);
    newTab(cfg);
    closeModal('curl-modal');
    document.getElementById('curl-input').value = '';
    if (err) err.textContent = '';
    toast('cURL imported as new tab', 'success');
  } catch(e) {
    if (err) err.textContent = 'Parse error: ' + e.message;
  }
}

function parseCurl(raw) {
  // Normalize line continuations and collapse whitespace
  const s = raw.replace(/\\\n/g, ' ').replace(/\s+/g, ' ').trim();
  const cfg = { method: 'GET', url: '', headers: [], params: [], bodyType: 'none', rawBody: '', rawFmt: 'json', authType: 'none', authData: {} };

  // Tokenize respecting single and double quotes
  const tokens = [];
  let cur = '', inSQ = false, inDQ = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" && !inDQ) { inSQ = !inSQ; }
    else if (c === '"' && !inSQ) { inDQ = !inDQ; }
    else if (c === ' ' && !inSQ && !inDQ) { if (cur) { tokens.push(cur); cur = ''; } }
    else cur += c;
  }
  if (cur) tokens.push(cur);

  let i = 0;
  // Skip 'curl' keyword
  if (tokens[0]?.toLowerCase() === 'curl') i++;

  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok === '-X' || tok === '--request') { cfg.method = tokens[++i]?.toUpperCase() || 'GET'; }
    else if (tok === '-H' || tok === '--header') {
      const hdr = tokens[++i] || '';
      const ci = hdr.indexOf(':');
      if (ci > 0) cfg.headers.push([hdr.slice(0, ci).trim(), hdr.slice(ci + 1).trim(), '', true]);
    }
    else if (tok === '-d' || tok === '--data' || tok === '--data-raw' || tok === '--data-binary') {
      cfg.rawBody = tokens[++i] || '';
      cfg.bodyType = 'raw';
      cfg.method = cfg.method === 'GET' ? 'POST' : cfg.method;
      cfg.rawFmt = isJson(cfg.rawBody) ? 'json' : 'text';
    }
    else if (tok === '--data-urlencode') {
      cfg.bodyType = 'urlencoded'; cfg.method = cfg.method === 'GET' ? 'POST' : cfg.method;
      const kv = (tokens[++i] || '').split('=');
      cfg.urlenc = cfg.urlenc || [];
      cfg.urlenc.push([kv[0] || '', kv.slice(1).join('=') || '', '', true]);
    }
    else if (tok === '-u' || tok === '--user') {
      const up = (tokens[++i] || '').split(':');
      cfg.authType = 'basic'; cfg.authData = { user: up[0] || '', pass: up.slice(1).join(':') || '' };
    }
    else if (tok === '-A' || tok === '--user-agent') {
      cfg.headers.push(['User-Agent', tokens[++i] || '', '', true]);
    }
    else if (tok === '--compressed' || tok === '-L' || tok === '-v' || tok === '-s' || tok === '-i') { /* ignore */ }
    else if (!tok.startsWith('-')) {
      // URL
      if (!cfg.url) cfg.url = tok;
    }
    i++;
  }

  // Extract query params from URL
  try {
    const u = new URL(cfg.url);
    u.searchParams.forEach((v, k) => cfg.params.push([k, v, '', true]));
    cfg.url = u.origin + u.pathname;
  } catch(e) { /* keep url as-is */ }

  cfg.name = cfg.url ? (new URL('https://' + cfg.url.replace(/^https?:\/\//, '')).pathname.split('/').filter(Boolean).pop() || 'Imported') : 'Imported cURL';
  return cfg;
}

// ─── CURL EXPORT ──────────────────────────────────────────
function copyAsCurl() {
  saveState();
  const t = tabs.find(t => t.id === activeTabId);
  if (!t) return;
  let url = resolveStr(t.url.trim());
  if (!url.match(/^https?:\/\//i)) url = 'https://' + url;

  const paramRows = t.params.filter(r => r[0] && r[3]).map(r => [resolveStr(r[0]), resolveStr(r[1])]);
  if (paramRows.length) url += (url.includes('?') ? '&' : '?') + paramRows.map(([k,v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');

  const parts = [`curl '${url}'`];
  if (t.method !== 'GET') parts.push(`  -X ${t.method}`);

  const allH = { ...Object.fromEntries(t.headers.filter(r => r[0] && r[3]).map(r => [r[0], r[1]])), ...authHeaders(t.authType, t.authData) };
  Object.entries(allH).forEach(([k, v]) => parts.push(`  -H '${k}: ${v}'`));

  if (t.rawBody && t.bodyType === 'raw') parts.push(`  -d '${t.rawBody.replace(/'/g, "'\\''")}'`);
  else if (t.bodyType === 'urlencoded' && t.urlenc?.length) {
    const body = t.urlenc.filter(r => r[0] && r[3]).map(r => `${encodeURIComponent(r[0])}=${encodeURIComponent(r[1])}`).join('&');
    parts.push(`  -d '${body}'`);
  }

  const curlCmd = parts.join(' \\\n');
  navigator.clipboard.writeText(curlCmd).then(() => toast('cURL copied to clipboard!', 'success'));
}

// ─── SEND & DOWNLOAD ──────────────────────────────────────
async function sendAndDownload() {
  saveState();
  const t = tabs.find(t => t.id === activeTabId);
  if (!t || t.method === 'WS') return;
  let url = resolveStr(t.url.trim());
  if (!url) { toast('Enter a URL', 'error'); return; }
  if (!url.match(/^https?:\/\//i)) url = 'https://' + url;
  toast('Sending…', 'info', 1500);
  try {
    const paramRows = t.params.filter(r => r[0] && r[3]).map(r => [resolveStr(r[0]), resolveStr(r[1])]);
    if (paramRows.length) url += (url.includes('?') ? '&' : '?') + paramRows.map(([k,v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
    const reqH = {};
    t.headers.filter(r => r[0] && r[3]).forEach(r => { reqH[resolveStr(r[0])] = resolveStr(r[1]); });
    Object.assign(reqH, authHeaders(t.authType, t.authData));
    let body = null;
    if (!['GET','HEAD'].includes(t.method) && t.bodyType === 'raw') { body = t.rawBody; if (!reqH['Content-Type']) reqH['Content-Type'] = 'application/json'; }
    const result = await window.api.httpRequest({ method: t.method, url, headers: reqH, body });
    if (!result.ok) throw new Error(result.error);
    const ct = result.headers['content-type'] || '';
    const ext = ct.includes('json') ? '.json' : ct.includes('xml') ? '.xml' : ct.includes('html') ? '.html' : '.txt';
    await window.api.exportFile({ defaultName: 'response' + ext, content: result.body });
    toast(`${result.status} — response saved`, 'success');
  } catch(e) { toast('Error: ' + e.message, 'error', 5000); }
}

// ─── SETTINGS MODAL ───────────────────────────────────────
function openSettingsModal() {
  document.getElementById('st-redirects').checked = appSettings.followRedirects;
  document.getElementById('st-ssl').checked        = appSettings.sslVerify;
  document.getElementById('st-maxlogs').value      = appSettings.maxLogs;
  document.getElementById('st-timeout').value      = appSettings.requestTimeout ?? 30000;
  openModal('settings-modal');
}
function saveSettings() {
  appSettings.followRedirects  = document.getElementById('st-redirects').checked;
  appSettings.sslVerify        = document.getElementById('st-ssl').checked;
  appSettings.maxLogs          = parseInt(document.getElementById('st-maxlogs').value) || 5000;
  appSettings.requestTimeout   = parseInt(document.getElementById('st-timeout').value) || 0;
  window.api.storeSet('appsettings', appSettings);
  closeModal('settings-modal');
  toast('Settings saved', 'success');
}

// ─── SHORTCUTS MODAL ──────────────────────────────────────
function openShortcutsModal() { openModal('shortcuts-modal'); }

// ─── COLLECTION RUNNER ────────────────────────────────────
function openRunnerModal() {
  const sel = document.getElementById('runner-col-sel');
  if (sel) {
    sel.innerHTML = collections.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    if (collections.length) loadRunnerRequests();
  }
  document.getElementById('runner-results').style.display = 'none';
  openModal('runner-modal');
}

function loadRunnerRequests() {
  const colId = document.getElementById('runner-col-sel')?.value;
  const col = collections.find(c => c.id === colId);
  const list = document.getElementById('runner-req-list');
  if (!list) return;
  if (!col) { list.innerHTML = '<div style="padding:14px;color:var(--text3);font-size:12px">No collection selected</div>'; return; }
  const reqs = flattenRequests(col.items || []);
  if (!reqs.length) { list.innerHTML = '<div style="padding:14px;color:var(--text3);font-size:12px">No requests in this collection</div>'; return; }
  list.innerHTML = reqs.map((r, i) => `
    <div class="runner-req-row">
      <input type="checkbox" id="run-chk-${i}" checked>
      <span class="mb m-${r.method || 'GET'}">${r.method || 'GET'}</span>
      <span class="runner-req-name" title="${esc(r.url || '')}">${esc(r.name)}</span>
    </div>`).join('');
}

function flattenRequests(items, prefix = '') {
  const out = [];
  for (const item of items) {
    if (item.type === 'folder') { out.push(...flattenRequests(item.items || [], prefix + item.name + ' / ')); }
    else { out.push({ ...item, displayName: prefix + item.name }); }
  }
  return out;
}

async function runCollection() {
  const colId = document.getElementById('runner-col-sel')?.value;
  const col = collections.find(c => c.id === colId);
  if (!col) { toast('Select a collection first', 'error'); return; }
  const reqs = flattenRequests(col.items || []);
  const delay      = parseInt(document.getElementById('runner-delay')?.value) || 0;
  const stopErr    = document.getElementById('runner-stop-err')?.checked;
  const iterations = Math.max(1, parseInt(document.getElementById('runner-iterations')?.value) || 1);

  const resDiv  = document.getElementById('runner-results');
  const resList = document.getElementById('runner-results-list');
  const runBtn  = document.getElementById('runner-run-btn');
  resDiv.style.display = '';
  resList.innerHTML = '';
  runBtn.disabled = true;
  runBtn.textContent = '⏸ Running…';
  runnerAborted = false;

  let totalPassed = 0, totalFailed = 0;

  for (let iter = 1; iter <= iterations; iter++) {
    if (runnerAborted) break;

    // Show iteration header when running multiple iterations
    if (iterations > 1) {
      const hdr = document.createElement('div');
      hdr.className = 'runner-iter-hdr';
      hdr.innerHTML = `<span style="font-size:11px;font-weight:700;color:var(--accent);letter-spacing:.5px">▷ ITERATION ${iter} / ${iterations}</span>`;
      resList.appendChild(hdr);
    }

    let iterPassed = 0, iterFailed = 0;
    for (let i = 0; i < reqs.length; i++) {
      const chk = document.getElementById(`run-chk-${i}`);
      if (chk && !chk.checked) { appendRunnerResult(resList, reqs[i], 'skip', null, 0); continue; }
      if (runnerAborted) break;
      const req = reqs[i];
      const cfg = req.config || { method: req.method, url: req.url };
      let url = resolveStr(cfg.url || req.url || '');
      if (!url.match(/^https?:\/\//i)) url = 'https://' + url;
      const t0 = Date.now();
      try {
        const reqH = {};
        (cfg.headers || []).filter(r => r[0] && r[3]).forEach(r => { reqH[r[0]] = r[1]; });
        if (cfg.authType) Object.assign(reqH, authHeaders(cfg.authType, resolveAuthData(cfg.authData || {})));
        const body = cfg.bodyType === 'raw' ? cfg.rawBody : null;
        const result = await window.api.httpRequest({ method: cfg.method || req.method || 'GET', url, headers: reqH, body, timeout: appSettings.requestTimeout || 0 });
        const ms = Date.now() - t0;
        if (!result.ok) throw new Error(result.error);
        const ok = result.status < 400;
        if (ok) { iterPassed++; totalPassed++; } else { iterFailed++; totalFailed++; }
        appendRunnerResult(resList, req, ok ? 'pass' : 'fail', result.status, ms);
        if (!ok && stopErr) { runnerAborted = true; break; }
      } catch(e) {
        iterFailed++; totalFailed++;
        appendRunnerResult(resList, req, 'fail', 'ERR', Date.now() - t0, e.message);
        if (stopErr) { runnerAborted = true; break; }
      }
      if (delay > 0) await new Promise(r => setTimeout(r, delay));
    }

    // Show per-iteration summary when multiple iterations
    if (iterations > 1) {
      const sumRow = document.createElement('div');
      sumRow.style.cssText = 'padding:4px 12px 8px;font-size:11px;color:var(--text3);border-bottom:1px solid var(--border);margin-bottom:4px';
      sumRow.textContent = `  Iteration ${iter}: ${iterPassed} passed, ${iterFailed} failed`;
      resList.appendChild(sumRow);
    }
  }

  const sum = document.getElementById('runner-summary');
  if (sum) sum.innerHTML = `Results: <span style="color:var(--green);font-weight:600">${totalPassed} passed</span>, <span style="color:var(--red);font-weight:600">${totalFailed} failed</span>${iterations>1?` &nbsp;(${iterations} iterations)`:''}`;
  runBtn.disabled = false; runBtn.textContent = '▶ Run';
  addLog(totalFailed===0?'success':'warning', `Runner: ${totalPassed}/${totalPassed+totalFailed} passed${iterations>1?` over ${iterations} iterations`:''}`);
}

function appendRunnerResult(list, req, cls, status, ms, errMsg = '') {
  const icons  = { pass: '✓', fail: '✗', skip: '—' };
  const colors = { pass: 'var(--green)', fail: 'var(--red)', skip: 'var(--text3)' };
  const div = document.createElement('div');
  div.className = `runner-result-row ${cls}`;
  div.innerHTML = `<span class="rr-icon" style="color:${colors[cls]}">${icons[cls]}</span>
    <span class="mb m-${req.method || 'GET'}">${req.method || 'GET'}</span>
    <span class="rr-name" title="${esc(req.url || '')}">${esc(req.displayName || req.name)}</span>
    ${status !== null ? `<span class="rr-status" style="color:${cls==='pass'?'var(--green)':'var(--red)'}">${status}</span>` : ''}
    <span class="rr-time">${fmtTime(ms)}</span>
    ${errMsg ? `<span style="font-size:11px;color:var(--red);font-family:var(--mono);margin-left:4px">${esc(errMsg)}</span>` : ''}`;
  list.appendChild(div);
  list.scrollTop = list.scrollHeight;
}

function clearRunnerResults() {
  document.getElementById('runner-results-list').innerHTML = '';
  document.getElementById('runner-results').style.display = 'none';
}

// ─── SIDEBAR RESIZE ───────────────────────────────────────
function startSidebarResize(e) {
  const handle = document.getElementById('sidebar-resize');
  handle?.classList.add('dragging');
  const startX = e.clientX;
  const startW = document.getElementById('sidebar')?.offsetWidth || 260;
  const move = e2 => {
    sidebarWidth = Math.max(180, Math.min(500, startW + e2.clientX - startX));
    const sb = document.getElementById('sidebar');
    if (sb) { sb.style.width = sidebarWidth + 'px'; sb.style.minWidth = sidebarWidth + 'px'; }
  };
  const up = () => {
    handle?.classList.remove('dragging');
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
  e.preventDefault();
}

// ─── RESPONSE SEARCH ──────────────────────────────────────
function toggleResSearch() {
  const wrap = document.getElementById('res-search-wrap');
  if (!wrap) return;
  const isHidden = wrap.classList.contains('hidden');
  wrap.classList.toggle('hidden', !isHidden);
  if (isHidden) { document.getElementById('res-search-inp')?.focus(); }
  else { clearResSearch(); }
}
function searchInResponse(query) {
  const pre = document.getElementById('res-body-pre');
  const countEl = document.getElementById('res-match-count');
  if (!pre) return;
  if (!query) { clearResSearch(); return; }
  const t = tabs.find(t => t.id === activeTabId);
  if (!t?.response) return;
  const html = pre.innerHTML.replace(/<mark[^>]*>(.*?)<\/mark>/g, '$1');
  pre.innerHTML = html; // reset
  const text = pre.textContent;
  const regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  let match; resSearchMatches = []; const indices = [];
  while ((match = regex.exec(text)) !== null) indices.push(match.index);
  if (!indices.length) { if (countEl) countEl.textContent = 'No matches'; return; }
  resSearchIdx = 0;
  if (countEl) countEl.textContent = `1 / ${indices.length}`;
  reRender(); // re-render clean first
  highlightResSearch(query, 0);
}
function highlightResSearch(query, current) {
  const pre = document.getElementById('res-body-pre');
  const countEl = document.getElementById('res-match-count');
  if (!pre || !query) return;
  let idx = 0;
  pre.innerHTML = pre.innerHTML.replace(/<mark[^>]*>(.*?)<\/mark>/g, '$1');
  pre.innerHTML = pre.innerHTML.replace(
    new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'),
    m => `<mark class="res-hl${idx++ === current ? ' current' : ''}">${esc(m)}</mark>`
  );
  resSearchMatches = Array.from(pre.querySelectorAll('mark.res-hl'));
  resSearchMatches[current]?.scrollIntoView({ block: 'nearest' });
  if (countEl) countEl.textContent = `${current + 1} / ${resSearchMatches.length}`;
}
function nextResMatch(shift = false) { if (shift) { prevResMatch(); return; } resSearchIdx = (resSearchIdx + 1) % Math.max(1, resSearchMatches.length); highlightResSearch(document.getElementById('res-search-inp')?.value, resSearchIdx); }
function prevResMatch() { resSearchIdx = (resSearchIdx - 1 + Math.max(1, resSearchMatches.length)) % Math.max(1, resSearchMatches.length); highlightResSearch(document.getElementById('res-search-inp')?.value, resSearchIdx); }
function clearResSearch() { document.getElementById('res-search-inp') && (document.getElementById('res-search-inp').value = ''); document.getElementById('res-match-count') && (document.getElementById('res-match-count').textContent = ''); document.getElementById('res-search-wrap')?.classList.add('hidden'); resSearchMatches = []; reRender(); }

// ─── XML / HTML BEAUTIFY ──────────────────────────────────
function beautifyXml(xml) {
  let indent = 0;
  return xml.replace(/>\s*</g, '><').replace(/(<[^/!][^>]*[^/]>|<[^/!][^>]*[^/][^>]>)/g, m => m).split(/</).filter(Boolean).map(node => {
    node = '<' + node;
    if (node.match(/^<\//) || node.match(/\/>$/)) { if (node.match(/^<\//)) indent = Math.max(0, indent - 1); const s = '  '.repeat(indent) + node; if (node.match(/\/>$/)) indent = Math.max(0, indent); return s; }
    if (!node.match(/\/>/)) indent++;
    return '  '.repeat(Math.max(0, indent - 1)) + node;
  }).join('\n');
}

function beautifyHtml(html) {
  const voids = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
  let indent = 0, out = '';
  html.replace(/(<[^>]+>|[^<]+)/g, token => {
    if (token.startsWith('</')) { indent = Math.max(0, indent - 1); out += '  '.repeat(indent) + token + '\n'; }
    else if (token.startsWith('<') && !token.startsWith('<!--')) {
      out += '  '.repeat(indent) + token + '\n';
      const tag = (token.match(/<([a-z][a-z0-9-]*)/i) || [])[1]?.toLowerCase();
      if (tag && !voids.has(tag) && !token.endsWith('/>')) indent++;
    } else if (token.trim()) { out += '  '.repeat(indent) + token.trim() + '\n'; }
  });
  return out.trim();
}


/* ══════════════════════════════════════════════════════════════════
   REQNOVA AI INTELLIGENCE ENGINE
   ✦ Zero external API key required
   ✦ 100% built-in smart analysis — works offline & privately
   ✦ Features: Response Explainer · Test Generator · Error Debugger
               Request Builder · API Docs · Optimizer · Chat
══════════════════════════════════════════════════════════════════ */

// ── AI State ──────────────────────────────────────────────────────
let aiPanelOpen = false;
let aiChatHistory = [];   // [{role:'user'|'ai', text, time}]
let aiLastApplyData = null; // stores last generated test/request for apply

// ── Panel Toggle ─────────────────────────────────────────────────
function toggleAiPanel() {
  aiPanelOpen = !aiPanelOpen;
  const panel = document.getElementById('ai-panel');
  const navBtn = document.getElementById('ai-nav-btn');
  if (panel) panel.classList.toggle('open', aiPanelOpen);
  if (navBtn) {
    navBtn.style.color = aiPanelOpen ? '#c4b5fd' : '#818cf8';
    navBtn.style.borderColor = aiPanelOpen ? 'rgba(139,92,246,.7)' : 'rgba(99,102,241,.4)';
  }
}

// ── Quick Action Dispatcher ───────────────────────────────────────
function aiAction(action) {
  if (!aiPanelOpen) toggleAiPanel();
  const t = tabs.find(t => t.id === activeTabId);
  const resp = t?.response;

  // Show thinking indicator
  aiAppendThinking();

  setTimeout(() => {
    aiRemoveThinking();
    let result;
    switch (action) {
      case 'explain':
        result = resp ? aiExplainResponse(t, resp) : { text: '⚠️ No response yet. Send a request first, then click **Explain Response**.' };
        break;
      case 'tests':
        result = resp ? aiGenerateTests(t, resp) : { text: '⚠️ No response yet. Send a request first, then click **Generate Tests**.' };
        break;
      case 'debug':
        result = resp ? aiDebugError(t, resp) : { text: '⚠️ No response yet. Send a request to debug.' };
        break;
      case 'build':
        result = { text: '🏗️ **Request Builder**\n\nDescribe the API request you want to make in the chat below, and I\'ll build it for you.\n\nExamples:\n• *"GET all posts from JSONPlaceholder"*\n• *"POST login with email and password JSON body"*\n• *"DELETE user by ID with Bearer token"*', prompt: true };
        break;
      case 'docs':
        result = aiGenerateDocs(t);
        break;
      case 'optimize':
        result = resp ? aiOptimizeRequest(t, resp) : aiOptimizeRequest(t, null);
        break;
    }
    aiAppendMessage('ai', result.text, result.applyLabel, result.applyData, result.applyFn);
  }, 600 + Math.random() * 400); // realistic thinking delay
}

// ── Chat Send ─────────────────────────────────────────────────────
async function aiSendChat() {
  const inp = document.getElementById('ai-input');
  const msg = inp?.value?.trim();
  if (!msg) return;
  inp.value = '';
  inp.style.height = 'auto';

  aiAppendMessage('user', msg);
  aiAppendThinking();

  const t = tabs.find(t => t.id === activeTabId);
  const resp = t?.response;

  setTimeout(() => {
    aiRemoveThinking();
    const result = aiProcessChat(msg, t, resp);
    aiAppendMessage('ai', result.text, result.applyLabel, result.applyData, result.applyFn);
  }, 700 + Math.random() * 500);
}

// ── Main Chat Processor ───────────────────────────────────────────
function aiProcessChat(msg, tab, resp) {
  const lower = msg.toLowerCase();

  // ── Request building from natural language ─────────────────────
  const buildKeywords = ['build', 'create', 'make', 'generate a request', 'new request', 'write a request'];
  if (buildKeywords.some(k => lower.includes(k)) && (lower.includes('request') || lower.includes('api') || lower.includes('get') || lower.includes('post'))) {
    return aiBuildRequestFromText(msg);
  }

  // ── Explain response ────────────────────────────────────────────
  if (lower.includes('explain') && (lower.includes('response') || lower.includes('result') || lower.includes('output'))) {
    return resp ? aiExplainResponse(tab, resp) : { text: 'Please send a request first, then ask me to explain the response.' };
  }

  // ── Generate tests ──────────────────────────────────────────────
  if ((lower.includes('generate') || lower.includes('write') || lower.includes('create')) && (lower.includes('test') || lower.includes('assertion'))) {
    return resp ? aiGenerateTests(tab, resp) : { text: 'Please send a request first, then I can generate tests for the response.' };
  }

  // ── Debug errors ────────────────────────────────────────────────
  if (lower.includes('debug') || lower.includes('error') || lower.includes('fix') || lower.includes('why') || lower.includes('not working') || lower.includes('failed')) {
    return resp ? aiDebugError(tab, resp) : aiAnswerFromKnowledge(msg);
  }

  // ── Auth questions ──────────────────────────────────────────────
  if (lower.includes('auth') || lower.includes('bearer') || lower.includes('token') || lower.includes('api key') || lower.includes('oauth') || lower.includes('basic auth') || lower.includes('jwt')) {
    return aiAnswerAuth(msg);
  }

  // ── HTTP status code questions ──────────────────────────────────
  const codeMatch = msg.match(/\b(1\d\d|2\d\d|3\d\d|4\d\d|5\d\d)\b/);
  if (codeMatch) return aiExplainStatusCode(parseInt(codeMatch[1]));

  // ── CORS questions ──────────────────────────────────────────────
  if (lower.includes('cors')) return aiAnswerCors();

  // ── Rate limit questions ────────────────────────────────────────
  if (lower.includes('rate limit') || lower.includes('429') || lower.includes('too many request')) return aiAnswerRateLimit();

  // ── REST/API design questions ───────────────────────────────────
  if (lower.includes('rest') || lower.includes('restful') || lower.includes('api design') || lower.includes('best practice')) return aiAnswerRestDesign(msg);

  // ── JSON questions ──────────────────────────────────────────────
  if (lower.includes('json') && (lower.includes('parse') || lower.includes('format') || lower.includes('invalid') || lower.includes('syntax'))) return aiAnswerJson(msg);

  // ── Pagination ──────────────────────────────────────────────────
  if (lower.includes('pagina') || lower.includes('page') || lower.includes('limit') || lower.includes('offset') || lower.includes('cursor')) return aiAnswerPagination();

  // ── Webhook ─────────────────────────────────────────────────────
  if (lower.includes('webhook')) return aiAnswerWebhook();

  // ── GraphQL ─────────────────────────────────────────────────────
  if (lower.includes('graphql') || lower.includes('query') || lower.includes('mutation') || lower.includes('subscription')) return aiAnswerGraphQL();

  // ── cURL conversion ─────────────────────────────────────────────
  if (lower.includes('curl') || lower.includes('command line') || lower.includes('terminal')) return aiAnswerCurl(tab);

  // ── Timeout ─────────────────────────────────────────────────────
  if (lower.includes('timeout') || lower.includes('time out') || lower.includes('slow')) return aiAnswerTimeout();

  // ── Headers ─────────────────────────────────────────────────────
  if (lower.includes('header') || lower.includes('content-type') || lower.includes('accept')) return aiAnswerHeaders(msg);

  // ── Environment variables ───────────────────────────────────────
  if (lower.includes('environment') || lower.includes('variable') || lower.includes('{{') || lower.includes('secret')) return aiAnswerEnvVars();

  // ── General knowledge fallback ──────────────────────────────────
  return aiAnswerFromKnowledge(msg);
}

// ══════════════════════════════════════════════════════════════════
//  AI FEATURE ENGINES
// ══════════════════════════════════════════════════════════════════

// ── 1. Response Explainer ─────────────────────────────────────────
function aiExplainResponse(tab, resp) {
  const { status, statusText, headers, body, time, size } = resp;
  const ct = (headers['content-type'] || '').toLowerCase();
  const isJson = ct.includes('json') || (body || '').trim().startsWith('{') || (body || '').trim().startsWith('[');
  const isXml = ct.includes('xml') || (body || '').trim().startsWith('<');
  const isHtml = ct.includes('html');

  let explanation = `## 🔍 Response Analysis\n\n`;

  // Status
  const statusInfo = aiGetStatusInfo(status);
  explanation += `**Status:** \`${status} ${statusText}\` — ${statusInfo.meaning}\n\n`;

  // Timing
  if (time < 200)       explanation += `**Speed:** ⚡ Excellent (${time}ms) — very fast response\n`;
  else if (time < 500)  explanation += `**Speed:** ✅ Good (${time}ms) — within acceptable range\n`;
  else if (time < 1500) explanation += `**Speed:** ⚠️ Slow (${time}ms) — consider optimizing server or caching\n`;
  else                  explanation += `**Speed:** 🐌 Very slow (${time}ms) — investigate server performance\n`;

  // Size
  explanation += `**Size:** ${size < 1024 ? size + ' B' : (size/1024).toFixed(1) + ' KB'} — ${size > 50000 ? '⚠️ large payload, consider pagination or compression' : '✅ reasonable'}\n\n`;

  // Content type
  explanation += `**Format:** ${isJson ? '📦 JSON' : isXml ? '📄 XML' : isHtml ? '🌐 HTML' : '📃 ' + (ct || 'unknown')}\n\n`;

  // Body analysis
  if (isJson && body) {
    try {
      const parsed = JSON.parse(body);
      if (Array.isArray(parsed)) {
        explanation += `**Data:** Array with **${parsed.length} items**\n`;
        if (parsed.length > 0) {
          const keys = Object.keys(parsed[0]).slice(0, 8);
          explanation += `Each item has: \`${keys.join('`, `')}\`\n\n`;
        }
      } else if (typeof parsed === 'object' && parsed !== null) {
        const keys = Object.keys(parsed).slice(0, 12);
        explanation += `**Fields:** \`${keys.join('`, `')}\`\n\n`;
        // Detect common patterns
        if (parsed.error || parsed.message || parsed.msg)
          explanation += `⚠️ **Error message detected:** "${parsed.error || parsed.message || parsed.msg}"\n\n`;
        if (parsed.token || parsed.access_token)
          explanation += `🔑 **Auth token present** — store this in an environment variable!\n\n`;
        if (parsed.data && typeof parsed.data === 'object')
          explanation += `📂 Response uses \`data\` wrapper pattern (common in REST APIs)\n\n`;
        if (parsed.pagination || parsed.meta || parsed.page || parsed.total)
          explanation += `📑 Paginated response detected — check \`${Object.keys(parsed).find(k => ['pagination','meta','page','total','next','links'].includes(k))}\` for navigation info\n\n`;
      }
    } catch(e) {
      explanation += `⚠️ Response body is not valid JSON despite the Content-Type header.\n\n`;
    }
  }

  // Auth-related headers
  const auth = headers['www-authenticate'];
  if (auth) explanation += `🔐 **Auth Challenge:** \`${auth.substring(0,80)}\` — server requires authentication\n\n`;

  // Rate limit headers
  const rLimit = headers['x-ratelimit-remaining'] || headers['x-rate-limit-remaining'];
  const rReset = headers['x-ratelimit-reset'] || headers['retry-after'];
  if (rLimit !== undefined) explanation += `⏱️ **Rate Limit:** ${rLimit} requests remaining\n`;
  if (rReset) explanation += `↺ **Rate Reset:** ${rReset}\n\n`;

  // CORS headers
  const cors = headers['access-control-allow-origin'];
  if (cors) explanation += `🌐 **CORS:** Allowed origin = \`${cors}\`\n\n`;

  // Suggestions based on status
  if (statusInfo.tip) explanation += `💡 **Tip:** ${statusInfo.tip}\n`;

  return { text: explanation };
}

// ── 2. Test Generator ─────────────────────────────────────────────
function aiGenerateTests(tab, resp) {
  const { status, body, headers, time } = resp;
  const isJson = (headers['content-type'] || '').includes('json') || (body||'').trim().startsWith('{') || (body||'').trim().startsWith('[');
  let tests = `// ✦ Auto-generated tests by ReqNova AI\n// Apply these to the Tests tab of your request\n\n`;

  // Status test
  tests += `pm.test("Status code is ${status}", () => {\n  pm.response.to.have.status(${status});\n});\n\n`;

  // Timing test
  const timeLimit = Math.ceil(time * 3 / 1000) * 1000;
  tests += `pm.test("Response time under ${timeLimit}ms", () => {\n  pm.expect(pm.response.time).to.be.below(${timeLimit});\n});\n\n`;

  // Content-type test
  const ct = headers['content-type'];
  if (ct) {
    const ctCheck = ct.includes('json') ? 'application/json' : ct.split(';')[0].trim();
    tests += `pm.test("Content-Type is correct", () => {\n  pm.expect(pm.response.headers.get("Content-Type")).to.include("${ctCheck}");\n});\n\n`;
  }

  // JSON-specific tests
  if (isJson && body) {
    tests += `pm.test("Response body is valid JSON", () => {\n  pm.response.to.be.json;\n});\n\n`;
    try {
      const parsed = JSON.parse(body);
      if (Array.isArray(parsed)) {
        tests += `pm.test("Response is an array", () => {\n  const data = pm.response.json();\n  pm.expect(data).to.be.an("array");\n});\n\n`;
        if (parsed.length > 0) {
          tests += `pm.test("Array is not empty", () => {\n  const data = pm.response.json();\n  pm.expect(data.length).to.be.above(0);\n});\n\n`;
          const keys = Object.keys(parsed[0]).slice(0, 5);
          keys.forEach(key => {
            tests += `pm.test("Each item has '${key}' field", () => {\n  const data = pm.response.json();\n  data.forEach(item => pm.expect(item).to.have.property("${key}"));\n});\n\n`;
          });
        }
      } else if (typeof parsed === 'object' && parsed !== null) {
        const keys = Object.keys(parsed).slice(0, 8);
        if (keys.length > 0) {
          tests += `pm.test("Response has required fields", () => {\n  const body = pm.response.json();\n`;
          keys.slice(0, 4).forEach(k => { tests += `  pm.expect(body).to.have.property("${k}");\n`; });
          tests += `});\n\n`;
        }
        // Check for error field
        if (parsed.error || parsed.message) {
          tests += `pm.test("No error in response", () => {\n  const body = pm.response.json();\n  pm.expect(body).to.not.have.property("error");\n});\n\n`;
        }
        // Token tests
        if (parsed.token || parsed.access_token) {
          const tokenKey = parsed.token ? 'token' : 'access_token';
          tests += `pm.test("Auth token present", () => {\n  const body = pm.response.json();\n  pm.expect(body.${tokenKey}).to.be.a("string").and.not.empty;\n});\n\n`;
          tests += `// Save token for use in other requests:\n// pm.environment.set("auth_token", pm.response.json().${tokenKey});\n\n`;
        }
      }
    } catch(e) { /* non-JSON */ }
  }

  // Success range check
  if (status >= 200 && status < 300) {
    tests += `pm.test("Status code is success (2xx)", () => {\n  pm.expect(pm.response.code).to.be.within(200, 299);\n});\n\n`;
  }

  const testCode = tests.trim();

  return {
    text: `## 🧪 Generated Tests\n\nHere are **${(testCode.match(/pm\.test\(/g)||[]).length} tests** auto-generated from your response:\n\n<pre>${esc(testCode)}</pre>`,
    applyLabel: '✅ Apply to Test Script',
    applyData: testCode,
    applyFn: 'tests'
  };
}

// ── 3. Error Debugger ─────────────────────────────────────────────
function aiDebugError(tab, resp) {
  const { status, body, headers } = resp;
  if (status < 400) {
    return { text: `✅ **No errors detected!** Your request returned \`${status}\`, which is a success status. No debugging needed.` };
  }

  let debug = `## 🐛 Error Analysis: \`${status}\`\n\n`;
  const info = aiGetStatusInfo(status);
  debug += `**What happened:** ${info.meaning}\n\n`;

  // Parse error body for messages
  let errMsg = '';
  try {
    const parsed = JSON.parse(body);
    errMsg = parsed.error || parsed.message || parsed.msg || parsed.detail || parsed.description || parsed.errors?.[0]?.message || '';
  } catch(e) { errMsg = body?.slice(0, 200) || ''; }

  if (errMsg) debug += `**Server says:** "${errMsg}"\n\n`;

  // Status-specific diagnosis
  debug += `**Common Causes:**\n`;
  const causes = aiGetErrorCauses(status, tab, headers, body);
  causes.forEach(c => { debug += `• ${c}\n`; });

  debug += `\n**How to Fix:**\n`;
  const fixes = aiGetErrorFixes(status, tab, headers, body);
  fixes.forEach(f => { debug += `→ ${f}\n`; });

  return { text: debug };
}

// ── 4. Request Builder from Natural Language ──────────────────────
function aiBuildRequestFromText(msg) {
  const lower = msg.toLowerCase();

  // Method detection
  let method = 'GET';
  if (/\b(post|create|add|insert|submit|send)\b/.test(lower)) method = 'POST';
  else if (/\b(put|update|replace|modify)\b/.test(lower)) method = 'PUT';
  else if (/\b(patch|partial|edit)\b/.test(lower)) method = 'PATCH';
  else if (/\b(delete|remove|destroy)\b/.test(lower)) method = 'DELETE';

  // URL detection or construction
  let url = '';
  const urlMatch = msg.match(/https?:\/\/[^\s]+/);
  if (urlMatch) {
    url = urlMatch[0];
  } else {
    // Detect known APIs
    if (lower.includes('jsonplaceholder') || lower.includes('placeholder')) {
      if (lower.includes('post')) url = 'https://jsonplaceholder.typicode.com/posts';
      else if (lower.includes('user')) url = 'https://jsonplaceholder.typicode.com/users';
      else if (lower.includes('comment')) url = 'https://jsonplaceholder.typicode.com/comments';
      else if (lower.includes('todo')) url = 'https://jsonplaceholder.typicode.com/todos';
      else if (lower.includes('photo')) url = 'https://jsonplaceholder.typicode.com/photos';
      else url = 'https://jsonplaceholder.typicode.com/posts';
    } else if (lower.includes('github')) {
      const repoMatch = msg.match(/([a-z0-9-]+)\/([a-z0-9-]+)/i);
      url = repoMatch ? `https://api.github.com/repos/${repoMatch[1]}/${repoMatch[2]}` : 'https://api.github.com/user';
    } else if (lower.includes('weather') || lower.includes('openweather')) {
      url = 'https://api.openweathermap.org/data/2.5/weather?q=London&appid={{openweather_api_key}}';
    } else if (lower.includes('httpbin')) {
      url = `https://httpbin.org/${method.toLowerCase()}`;
    } else {
      // Generic construction
      const resource = (msg.match(/\b(user|post|product|order|item|comment|task|customer|employee|article|blog|category|tag)s?\b/i) || [])[0] || 'items';
      url = `https://api.example.com/${resource.toLowerCase()}s`;
    }
  }

  // Headers suggestion
  let headers = [];
  const needsAuth = /\b(auth|token|bearer|key|secret|api.?key|protected|secure|login)\b/.test(lower);
  const needsJson = ['POST','PUT','PATCH'].includes(method);
  if (needsJson) headers.push(['Content-Type', 'application/json', 'Request body format']);
  headers.push(['Accept', 'application/json', 'Expected response format']);
  if (needsAuth) headers.push(['Authorization', 'Bearer {{auth_token}}', 'Auth token — set in environment variables']);

  // Body suggestion
  let body = '';
  if (needsJson) {
    if (lower.includes('user') || lower.includes('login') || lower.includes('register')) {
      body = JSON.stringify({ name: '{{user_name}}', email: '{{user_email}}', password: '{{password}}' }, null, 2);
    } else if (lower.includes('post') || lower.includes('article')) {
      body = JSON.stringify({ title: 'Sample Post', body: 'Post content here', userId: 1 }, null, 2);
    } else if (lower.includes('product') || lower.includes('item')) {
      body = JSON.stringify({ name: '{{product_name}}', price: 0.00, description: '' }, null, 2);
    } else {
      body = JSON.stringify({ name: '{{name}}', value: '{{value}}' }, null, 2);
    }
  }

  const applyData = { method, url, headers, body, bodyType: body ? 'raw' : 'none' };

  let text = `## 🏗️ Built Request\n\n**Method:** \`${method}\`\n**URL:** \`${url}\`\n`;
  if (headers.length) text += `**Headers:**\n${headers.map(h=>`• \`${h[0]}: ${h[1]}\``).join('\n')}\n`;
  if (body) text += `**Body:**\n<pre>${esc(body)}</pre>\n`;
  if (needsAuth) text += `\n💡 Use **environment variables** to store your tokens: \`{{auth_token}}\`\n`;

  return {
    text,
    applyLabel: '⚡ Apply to Current Tab',
    applyData,
    applyFn: 'request'
  };
}

// ── 5. API Documentation Generator ───────────────────────────────
function aiGenerateDocs(tab) {
  if (!tab || !tab.url) {
    return { text: '⚠️ No active request found. Open or create a request first.' };
  }

  const method = tab.method;
  const url = tab.url || 'N/A';
  const headers = (tab.headers || []).filter(h => h[0]);
  const resp = tab.response;

  let doc = `# ${tab.name || 'API Endpoint'}\n\n`;
  doc += `## Overview\n\n`;
  doc += `| Property | Value |\n|---|---|\n`;
  doc += `| **Method** | \`${method}\` |\n`;
  doc += `| **URL** | \`${url}\` |\n`;
  doc += `| **Auth** | ${tab.authType !== 'none' ? '✅ ' + (tab.authType || 'none') : '❌ None'} |\n\n`;

  if (headers.length) {
    doc += `## Request Headers\n\n| Header | Value |\n|---|---|\n`;
    headers.forEach(h => { doc += `| \`${h[0]}\` | \`${h[1]}\` |\n`; });
    doc += '\n';
  }

  if (tab.params?.filter(p=>p[0]).length) {
    doc += `## Query Parameters\n\n| Parameter | Value | Description |\n|---|---|---|\n`;
    tab.params.filter(p=>p[0]).forEach(p => { doc += `| \`${p[0]}\` | \`${p[1]}\` | ${p[2]||'—'} |\n`; });
    doc += '\n';
  }

  if (tab.rawBody && tab.bodyType === 'raw') {
    doc += `## Request Body\n\n\`\`\`${tab.rawFmt || 'json'}\n${tab.rawBody}\n\`\`\`\n\n`;
  }

  if (resp) {
    doc += `## Response\n\n`;
    doc += `**Status:** \`${resp.status} ${resp.statusText}\`  \n`;
    doc += `**Time:** ${resp.time}ms | **Size:** ${resp.size} bytes\n\n`;
    if (resp.body) {
      const preview = resp.body.length > 500 ? resp.body.slice(0, 500) + '\n// ... truncated' : resp.body;
      doc += `\`\`\`json\n${preview}\n\`\`\`\n\n`;
    }
  }

  doc += `---\n*Generated by ReqNova AI · ${new Date().toLocaleDateString()}*`;

  return {
    text: `## 📝 API Documentation\n\nHere's the generated Markdown documentation:\n\n<pre>${esc(doc)}</pre>`,
    applyLabel: '📋 Copy Documentation',
    applyData: doc,
    applyFn: 'copy'
  };
}

// ── 6. Request Optimizer ──────────────────────────────────────────
function aiOptimizeRequest(tab, resp) {
  const suggestions = [];
  const method = tab?.method || 'GET';
  const headers = (tab?.headers || []).filter(h => h[0]);
  const headerKeys = headers.map(h => h[0].toLowerCase());

  // Header suggestions
  if (!headerKeys.includes('accept')) suggestions.push('➕ Add `Accept: application/json` header to tell the server what format you expect');
  if (['POST','PUT','PATCH'].includes(method) && !headerKeys.includes('content-type')) suggestions.push('➕ Add `Content-Type: application/json` header for request body');
  if (!headerKeys.includes('user-agent')) suggestions.push('💡 Consider adding a `User-Agent` header for API traceability (e.g., `ReqNova/1.0`)');

  // Auth suggestions
  if (tab?.authType === 'none') suggestions.push('🔐 No authentication set — if this is a protected endpoint, add Bearer Token or API Key auth');

  // Response-based suggestions
  if (resp) {
    if (resp.time > 1000) suggestions.push('⚡ Response is slow (>1s) — consider adding a `Cache-Control` header or checking if the server supports compression (`Accept-Encoding: gzip, deflate, br`)');
    if (resp.size > 50000) suggestions.push('📦 Large response payload — consider requesting pagination: add `?limit=20&offset=0` query params if supported');
    if (!resp.headers['cache-control'] && method === 'GET') suggestions.push('💾 No cache headers in response — ask server team about adding caching to improve performance');
    const ct = resp.headers['content-type'] || '';
    if (ct && !ct.includes('json') && !headerKeys.includes('accept')) suggestions.push('⚠️ Response is not JSON — ensure the `Accept` header matches what the server returns');
  }

  // URL suggestions
  if (tab?.url?.includes('localhost')) suggestions.push('🌐 Using localhost — set base URL as an environment variable `{{base_url}}` for easy switching between dev/staging/prod');
  if (tab?.url && !tab.url.includes('https') && !tab.url.includes('localhost')) suggestions.push('🔒 Consider using HTTPS instead of HTTP for security');

  // Script suggestions
  if (!tab?.testScript) suggestions.push('🧪 No test scripts set — click **Generate Tests** to automatically validate this endpoint');
  if (!tab?.preScript && (tab?.authType === 'bearer')) suggestions.push('⚙️ Consider a Pre-request Script to auto-refresh your Bearer token before it expires');

  if (suggestions.length === 0) suggestions.push('✅ Request looks well-optimized! Nothing major to improve.');

  return {
    text: `## ⚡ Optimization Suggestions\n\nFound **${suggestions.length} suggestion${suggestions.length !== 1 ? 's' : ''}**:\n\n${suggestions.map(s => `• ${s}`).join('\n\n')}`
  };
}

// ══════════════════════════════════════════════════════════════════
//  KNOWLEDGE BASE — API Q&A (No external calls needed)
// ══════════════════════════════════════════════════════════════════

function aiAnswerAuth(msg) {
  const lower = msg.toLowerCase();
  if (lower.includes('bearer') || lower.includes('jwt') || lower.includes('token')) {
    return { text: `## 🔑 Bearer Token Authentication\n\nBearer tokens (usually JWTs) are sent in the \`Authorization\` header:\n\n<pre>Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...</pre>\n\n**In ReqNova:**\n1. Go to **Authorization** tab\n2. Select **Bearer Token** type\n3. Paste your token (or use \`{{auth_token}}\` env variable)\n\n**Pro tip:** Store the token in an environment variable and use a Pre-request Script to auto-refresh it.\n\n**JWT Structure:**\n• Header (algorithm)\n• Payload (claims: user ID, roles, expiry)\n• Signature (verification)\n\nTo decode a JWT without verification, visit jwt.io` };
  }
  if (lower.includes('api key') || lower.includes('apikey') || lower.includes('x-api-key')) {
    return { text: `## 🗝️ API Key Authentication\n\nAPI keys can be sent as:\n\n**Header (most common):**\n<pre>X-API-Key: your-api-key-here\nAuthorization: ApiKey your-key\nApi-Key: your-key</pre>\n\n**Query Parameter:**\n<pre>GET https://api.example.com/data?api_key=your-key</pre>\n\n**In ReqNova:** Authorization tab → **API Key** → choose Header or Query Param\n\n💡 Always store API keys in **environment variables** — never hard-code them in saved requests!` };
  }
  if (lower.includes('oauth')) {
    return { text: `## 🔐 OAuth 2.0 Overview\n\nOAuth 2.0 has multiple flows:\n\n| Flow | Use Case |\n|---|---|\n| **Authorization Code** | Web apps (most secure) |\n| **Client Credentials** | Server-to-server (no user) |\n| **Implicit** | Legacy SPAs (deprecated) |\n| **Resource Owner Password** | Trusted apps only |\n\n**Steps for Client Credentials:**\n1. POST to token endpoint with \`client_id\` + \`client_secret\`\n2. Get \`access_token\` in response\n3. Use token as Bearer in subsequent requests\n\n**In ReqNova:** Authorization tab → **OAuth 2.0**` };
  }
  if (lower.includes('basic')) {
    return { text: `## 🔒 Basic Authentication\n\nBasic Auth encodes \`username:password\` in Base64:\n\n<pre>Authorization: Basic dXNlcjpwYXNzd29yZA==</pre>\n\n⚠️ **Always use HTTPS with Basic Auth** — Base64 is encoding, not encryption!\n\n**In ReqNova:** Authorization tab → **Basic Auth** → enter username & password (ReqNova encodes it automatically)` };
  }
  if (lower.includes('digest')) {
    return { text: `## 🔐 Digest Authentication\n\nDigest Auth is a challenge-response mechanism more secure than Basic Auth:\n\n1. Client sends request → Server responds with \`401 + WWW-Authenticate: Digest...\`\n2. Client computes MD5/SHA hash of credentials + server nonce\n3. Client retries with computed \`Authorization: Digest...\` header\n\n**ReqNova fully handles this automatically** — just select **Digest Auth** in the Authorization tab and enter your username & password. The challenge-response is handled server-side.` };
  }
  return { text: `## 🔐 Authentication in APIs\n\nCommon auth methods:\n\n| Type | Best For |\n|---|---|\n| **Bearer/JWT** | Modern APIs, SPAs |\n| **API Key** | Simple integrations |\n| **Basic Auth** | Simple + HTTPS only |\n| **OAuth 2.0** | Third-party access |\n| **Digest Auth** | Legacy systems |\n\nIn ReqNova, set auth in the **Authorization** tab. Use environment variables to store secrets: \`{{api_key}}\`, \`{{auth_token}}\`.` };
}

function aiExplainStatusCode(code) {
  const info = aiGetStatusInfo(code);
  return { text: `## HTTP ${code} — ${info.short}\n\n${info.meaning}\n\n**Causes:**\n${(info.causes||[]).map(c=>`• ${c}`).join('\n')}\n\n**Solutions:**\n${(info.fixes||[]).map(f=>`→ ${f}`).join('\n')}${info.tip ? `\n\n💡 **Tip:** ${info.tip}` : ''}` };
}

function aiAnswerCors() {
  return { text: `## 🌐 CORS — Cross-Origin Resource Sharing\n\nCORS is a browser security feature that blocks requests from different origins.\n\n**ReqNova Web Mode:** All requests go through the **server-side proxy** — CORS is completely bypassed! You can hit any API without CORS issues.\n\n**If you see CORS errors in a browser app:**\n\n**Server-side fix (preferred):**\n<pre>Access-Control-Allow-Origin: *\nAccess-Control-Allow-Methods: GET, POST, PUT, DELETE\nAccess-Control-Allow-Headers: Content-Type, Authorization</pre>\n\n**Quick workarounds:**\n• Use a proxy (like ReqNova Web mode does)\n• Add CORS headers to your server\n• Use a browser extension for development (not production)\n\n**Pre-flight requests:** For non-simple requests (POST with JSON, custom headers), browsers send an OPTIONS request first — make sure your server handles it.` };
}

function aiAnswerRateLimit() {
  return { text: `## ⏱️ Rate Limiting (HTTP 429)\n\n**What it means:** Too many requests — you've hit the API's usage limit.\n\n**How to handle it:**\n\n<pre>// Exponential backoff strategy:\nconst delay = Math.pow(2, retryCount) * 1000;\nawait new Promise(r => setTimeout(r, delay));</pre>\n\n**Common rate limit headers to check:**\n<pre>X-RateLimit-Limit: 100       // Max requests per window\nX-RateLimit-Remaining: 0     // Requests left\nX-RateLimit-Reset: 1620000   // Unix timestamp of reset\nRetry-After: 60              // Seconds to wait</pre>\n\n**Best practices:**\n• Cache responses when possible\n• Implement backoff & retry logic\n• Check \`Retry-After\` header before retrying\n• Use webhooks instead of polling when available\n• Request higher rate limits from the provider` };
}

function aiAnswerRestDesign(msg) {
  return { text: `## 📐 REST API Best Practices\n\n**URL Design:**\n<pre>GET    /users          → List users\nPOST   /users          → Create user\nGET    /users/{id}     → Get user\nPUT    /users/{id}     → Replace user\nPATCH  /users/{id}     → Update user\nDELETE /users/{id}     → Delete user</pre>\n\n**Key Principles:**\n• Use **nouns** in URLs, not verbs (\`/users\` not \`/getUsers\`)\n• Use **plural** resource names (\`/users\` not \`/user\`)\n• Use **HTTP methods** to express actions\n• Return consistent **JSON responses**\n• Use proper **HTTP status codes**\n• Version your API: \`/api/v1/users\`\n\n**Response structure:**\n<pre>{\n  "data": { ... },      // The actual data\n  "meta": { "total": 100 },  // Metadata\n  "links": { "next": "..." } // Pagination\n}</pre>\n\n**Status code guide:**\n• 200 OK, 201 Created, 204 No Content\n• 400 Bad Request, 401 Unauthorized, 403 Forbidden, 404 Not Found\n• 429 Rate Limited, 500 Internal Server Error` };
}

function aiAnswerJson(msg) {
  return { text: `## 📦 JSON Troubleshooting\n\n**Common JSON Errors:**\n\n| Error | Cause | Fix |\n|---|---|---|\n| Unexpected token | Unquoted key | Use \`"key"\` not \`key\` |\n| Trailing comma | Extra comma | Remove last comma |\n| Undefined | JavaScript value | Use \`null\` instead |\n| Single quotes | Wrong quotes | Use double quotes \`"\` |\n\n**Validate JSON quickly:**\n<pre>JSON.parse(yourString)  // Throws if invalid</pre>\n\n**Quick reference:**\n<pre>{\n  "string": "value",\n  "number": 42,\n  "float": 3.14,\n  "boolean": true,\n  "null_value": null,\n  "array": [1, 2, 3],\n  "object": { "nested": "value" }\n}</pre>\n\n💡 Use the **Beautify** button in ReqNova to auto-format JSON in the request body!` };
}

function aiAnswerPagination() {
  return { text: `## 📑 API Pagination\n\n**Offset-based (most common):**\n<pre>GET /api/users?page=2&limit=20\nGET /api/users?offset=40&limit=20</pre>\n\n**Cursor-based (better for real-time data):**\n<pre>GET /api/events?cursor=eyJpZCI6MTAwfQ&limit=20</pre>\n\n**Link header style:**\n<pre>Link: &lt;/api/users?page=3&gt;; rel="next",\n      &lt;/api/users?page=1&gt;; rel="prev"</pre>\n\n**Typical response structure:**\n<pre>{\n  "data": [...],\n  "pagination": {\n    "total": 500,\n    "page": 2,\n    "per_page": 20,\n    "total_pages": 25,\n    "next": "/api/users?page=3"\n  }\n}</pre>\n\n**In ReqNova:** Use environment variables for dynamic pagination: \`{{page}}\`, \`{{limit}}\`` };
}

function aiAnswerWebhook() {
  return { text: `## 🔔 Webhooks\n\nWebhooks send data TO your server when events happen — the reverse of REST!\n\n**Flow:**\n1. You register a URL with the provider\n2. When an event occurs, they POST to your URL\n3. You process the event and return \`200 OK\`\n\n**Testing webhooks locally:**\n• Use **ngrok** to expose localhost: \`ngrok http 3000\`\n• Use **webhook.site** for quick testing\n• **Requestbin** for logging webhook payloads\n\n**Always verify signatures:**\n<pre>const sig = req.headers['x-webhook-signature'];\nconst hash = hmac('sha256', secret, JSON.stringify(body));\nif (sig !== hash) return res.status(401).send('Invalid');</pre>\n\n**Always respond fast:**\n• Return \`200 OK\` immediately\n• Process the payload asynchronously (queue it)\n• If you take too long, the provider may retry` };
}

function aiAnswerGraphQL() {
  return { text: `## ⬡ GraphQL\n\nGraphQL is an alternative to REST where the client specifies exactly what data it needs.\n\n**Query (read data):**\n<pre>query {\n  user(id: "1") {\n    name\n    email\n    posts { title }\n  }\n}</pre>\n\n**Mutation (write data):**\n<pre>mutation {\n  createUser(name: "Alice", email: "a@example.com") {\n    id\n    name\n  }\n}</pre>\n\n**In ReqNova:**\n1. Set method to **POST**\n2. URL = your GraphQL endpoint (usually \`/graphql\`)\n3. Body tab → select **GraphQL**\n4. Write your query and variables\n\n**Headers needed:**\n<pre>Content-Type: application/json\nAuthorization: Bearer {{token}}</pre>` };
}

function aiAnswerCurl(tab) {
  if (!tab?.url) return { text: 'Open a request tab first, then I can show you the cURL equivalent.' };
  const t = tab;
  let curl = `curl -X ${t.method} '${t.url}'`;
  (t.headers||[]).filter(h=>h[0]).forEach(h => { curl += ` \\\n  -H '${h[0]}: ${h[1]}'`; });
  if (t.rawBody && t.bodyType === 'raw') curl += ` \\\n  -d '${t.rawBody.replace(/'/g, "'\\''")}'`;
  return { text: `## ⊂ cURL Equivalent\n\nCurrent request as cURL:\n\n<pre>${esc(curl)}</pre>\n\n💡 You can also use **⊂ cURL** button in the response area to copy the current request as cURL.` };
}

function aiAnswerTimeout() {
  return { text: `## ⏰ Request Timeouts\n\n**Timeout in ReqNova:** Set in **Settings** → Request Timeout (ms). Default is 30,000ms (30s). Set to 0 for no timeout.\n\n**Common causes of slow/timing out requests:**\n• Server is overloaded or under heavy traffic\n• Large payload being transferred\n• No CDN/caching for read-heavy endpoints\n• Database queries not optimized (missing indexes)\n• Server doing synchronous work (should be async)\n• Network latency (test from closer region)\n\n**Quick diagnostics:**\n• Try the same request from your browser directly\n• Check if other endpoints on the same server are also slow\n• Look for N+1 query problems\n• Add server-side request logging to find the bottleneck\n\n**Best practice timeouts:**\n• Simple GET: 5-10s\n• Writes/complex: 15-30s\n• File upload/AI: 60-120s` };
}

function aiAnswerHeaders(msg) {
  return { text: `## 📬 Common HTTP Headers\n\n**Request Headers:**\n<pre>Content-Type: application/json    // Body format\nAccept: application/json          // Expected response\nAuthorization: Bearer token       // Auth\nUser-Agent: MyApp/1.0             // Client ID\nX-Request-ID: uuid                // Tracing\nIf-None-Match: "etag-value"       // Conditional GET\nAccept-Encoding: gzip, deflate    // Compression</pre>\n\n**Response Headers:**\n<pre>Content-Type: application/json\nCache-Control: max-age=3600       // Caching\nETag: "abc123"                    // Cache validation\nX-RateLimit-Remaining: 99        // Rate limit info\nRetry-After: 60                   // 429 retry hint</pre>\n\n**Content-Type values:**\n| Format | Content-Type |\n|---|---|\n| JSON | \`application/json\` |\n| Form | \`application/x-www-form-urlencoded\` |\n| Multipart | \`multipart/form-data\` |\n| XML | \`application/xml\` |\n| Text | \`text/plain\` |` };
}

function aiAnswerEnvVars() {
  return { text: `## 🌍 Environment Variables in ReqNova\n\nEnvironment variables let you switch between dev/staging/prod without changing your requests.\n\n**Usage in requests:** Wrap variable names in double curly braces:\n<pre>URL:  {{base_url}}/api/users\nHeader: Authorization: Bearer {{auth_token}}\nBody: { "key": "{{api_key}}" }</pre>\n\n**Setup:**\n1. Click **Environments** in the sidebar\n2. Create environments (Development, Staging, Production)\n3. Add variables and their values\n4. Switch active environment from the top-right dropdown\n\n**Variable scoping (priority order):**\n1. Environment variables (highest priority)\n2. Global variables\n3. Literal values in the request\n\n**Security tip:** Use **Initial Value** for shared/non-secret values, and **Current Value** for secrets — Current Value is never synced to the cloud.` };
}

function aiAnswerFromKnowledge(msg) {
  const lower = msg.toLowerCase();

  // Greetings
  if (/^(hi|hello|hey|howdy|good morning|good afternoon)/.test(lower)) {
    return { text: `👋 Hello! I'm the **ReqNova AI Assistant** — your built-in API expert.\n\nI can help you with:\n• **Explaining** response bodies and status codes\n• **Generating** pm.test() assertion scripts\n• **Debugging** 4xx and 5xx errors\n• **Building** requests from plain English\n• **Documenting** your API endpoints\n• **Answering** questions about REST, GraphQL, auth flows, CORS, and more\n\nTry the quick action buttons above, or just ask me anything!` };
  }

  // What can you do
  if (lower.includes('what can you') || lower.includes('help me') || lower.includes('feature') || lower.includes('capability')) {
    return { text: `## ✦ What I Can Do\n\n**Quick Actions** (buttons above):\n• 🔍 **Explain Response** — plain-English analysis\n• 🧪 **Generate Tests** — auto-write pm.test() assertions\n• 🐛 **Debug Error** — diagnose 4xx/5xx errors\n• 🏗️ **Build Request** — from natural language description\n• 📝 **Generate Docs** — Markdown API documentation\n• ⚡ **Optimize** — header & performance suggestions\n\n**Chat Q&A about:**\n• Authentication (Bearer, OAuth, API Key, Basic, Digest)\n• HTTP status codes (any 1xx-5xx)\n• REST best practices & API design\n• CORS, rate limiting, webhooks\n• JSON, GraphQL, cURL\n• Environment variables & secrets\n• Pagination, timeouts, headers` };
  }

  // Default helpful response
  const topics = ['authentication', 'HTTP status codes', 'REST design', 'CORS', 'rate limiting', 'JSON', 'GraphQL', 'pagination', 'webhooks', 'headers', 'environment variables'];
  const topic = topics[Math.floor(Math.random() * topics.length)];
  return { text: `I can help with that! To give you the best answer, could you be more specific?\n\nFor example, ask about:\n• A specific HTTP status code (e.g., "explain 401")\n• An auth flow (e.g., "how does OAuth work?")\n• A debugging question (e.g., "why am I getting 403?")\n\nOr try asking me about **${topic}** — that's a common API topic!` };
}

// ══════════════════════════════════════════════════════════════════
//  APPLY ACTIONS — plug AI results back into the UI
// ══════════════════════════════════════════════════════════════════

function aiApply(fn, data) {
  if (fn === 'tests') {
    // Apply to test script textarea
    const t = tabs.find(t => t.id === activeTabId);
    if (!t) { toast('No active tab', 'error'); return; }
    t.testScript = data;
    // If test pane is visible, update it
    const ta = document.getElementById('test-script');
    if (ta) ta.value = data;
    // Switch to test tab
    const testTab = document.querySelector('#req-ptabs .ptab:nth-child(6)');
    if (testTab) switchReqTab('tests', testTab);
    toast('✅ Tests applied to Test Script!', 'success', 3000);
  } else if (fn === 'request') {
    const t = tabs.find(t => t.id === activeTabId);
    if (!t) { toast('No active tab', 'error'); return; }
    if (data.method) { t.method = data.method; const sel = document.getElementById('method-sel'); if (sel) { sel.value = data.method; updateMethodColor(data.method); } }
    if (data.url) { t.url = data.url; const inp = document.getElementById('url-inp'); if (inp) inp.value = data.url; }
    if (data.headers?.length) {
      t.headers = data.headers.map(h => [h[0], h[1], h[2]||'', true]);
      setKvRows('headers-tbl', t.headers);
    }
    if (data.body && data.bodyType === 'raw') {
      t.rawBody = data.body; t.bodyType = 'raw'; t.rawFmt = 'json';
      const ta = document.getElementById('raw-body'); if (ta) ta.value = data.body;
    }
    renderTabStrip();
    toast('⚡ Request applied!', 'success', 2500);
  } else if (fn === 'copy') {
    navigator.clipboard.writeText(data).then(() => toast('📋 Copied to clipboard!', 'success', 2000));
  }
}

// ══════════════════════════════════════════════════════════════════
//  HELPER FUNCTIONS
// ══════════════════════════════════════════════════════════════════

function aiAppendMessage(role, text, applyLabel, applyData, applyFn) {
  const chatArea = document.getElementById('ai-chat-area');
  if (!chatArea) return;

  // Hide welcome screen
  const welcome = document.getElementById('ai-welcome');
  if (welcome) welcome.style.display = 'none';

  const div = document.createElement('div');
  div.className = `ai-msg ${role}`;

  const time = new Date().toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' });

  // Convert simple markdown to HTML
  const html = aiMarkdownToHtml(text);

  div.innerHTML = `
    <div class="ai-msg-bubble">${html}</div>
    ${applyLabel && applyFn ? `<button class="ai-apply-btn" onclick="aiApply('${applyFn}', aiLastApplyData)">✅ ${applyLabel}</button>` : ''}
    <div class="ai-msg-time">${role === 'ai' ? '✦ AI' : '👤 You'} · ${time}</div>
  `;

  if (applyData !== undefined) aiLastApplyData = applyData;

  chatArea.appendChild(div);
  chatArea.scrollTop = chatArea.scrollHeight;
  aiChatHistory.push({ role, text, time });
}

function aiAppendThinking() {
  const chatArea = document.getElementById('ai-chat-area');
  if (!chatArea) return;
  const welcome = document.getElementById('ai-welcome');
  if (welcome) welcome.style.display = 'none';
  const div = document.createElement('div');
  div.className = 'ai-thinking';
  div.id = 'ai-thinking-indicator';
  div.innerHTML = `<div class="ai-thinking-dots"><span></span><span></span><span></span></div> Analyzing…`;
  chatArea.appendChild(div);
  chatArea.scrollTop = chatArea.scrollHeight;
}

function aiRemoveThinking() {
  document.getElementById('ai-thinking-indicator')?.remove();
}

function aiMarkdownToHtml(text) {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')  // escape first
    .replace(/&lt;pre&gt;([\s\S]*?)&lt;\/pre&gt;/g, (_, c) => `<pre>${c}</pre>`) // restore pre blocks
    .replace(/## (.*?)$/gm, '<strong style="font-size:13px;color:var(--text);display:block;margin:10px 0 6px">$1</strong>')
    .replace(/# (.*?)$/gm, '<strong style="font-size:14px;color:var(--text);display:block;margin:8px 0 5px">$1</strong>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/`(.*?)`/g, '<code>$1</code>')
    .replace(/\|(.*?)\|/g, (m) => m) // keep table pipes as-is for now
    .replace(/^\|(.*)\|$/gm, (row) => {
      if (row.includes('---|')) return ''; // skip separator
      const cells = row.split('|').filter(c => c.trim());
      return `<div style="display:flex;gap:8px;font-size:11px;border-bottom:1px solid var(--border);padding:3px 0">${cells.map(c=>`<span style="flex:1">${c.trim()}</span>`).join('')}</div>`;
    })
    .replace(/^• (.*?)$/gm, '<div style="display:flex;gap:6px;margin:2px 0"><span style="color:var(--accent)">•</span><span>$1</span></div>')
    .replace(/^→ (.*?)$/gm, '<div style="display:flex;gap:6px;margin:2px 0"><span style="color:var(--green)">→</span><span>$1</span></div>')
    .replace(/^• (.*?)$/gm, '<div style="margin:2px 0">• $1</div>')
    .replace(/\n\n/g, '<br>')
    .replace(/\n/g, '<br>');
}

function aiGetStatusInfo(code) {
  const map = {
    200: { short:'OK', meaning:'Request successful — server returned the expected data.', tip:'Check the response body for the data you requested.' },
    201: { short:'Created', meaning:'Resource was successfully created.', tip:'Check the `Location` header or response body for the new resource\'s ID.' },
    204: { short:'No Content', meaning:'Success — but no response body (expected for DELETE, some PUTs).', tip:'Don\'t expect a body on 204 responses.' },
    301: { short:'Moved Permanently', meaning:'Resource has permanently moved to a new URL.', tip:'Update your request URL to the new location.' },
    302: { short:'Found (Redirect)', meaning:'Temporary redirect — follow the `Location` header.', tip:'Enable "Follow Redirects" in ReqNova Settings.' },
    304: { short:'Not Modified', meaning:'Cached version is still valid — server skipped sending the body.', tip:'Your client should use the cached response.' },
    400: { short:'Bad Request', meaning:'The server could not understand the request due to invalid syntax or missing required fields.',
           causes:['Missing required fields in request body','Invalid JSON format','Wrong Content-Type header','Invalid parameter values','Validation errors'],
           fixes:['Check request body format and required fields','Validate JSON syntax (use Beautify button)','Ensure Content-Type matches body format','Read the API\'s error message in the response body','Check API documentation for required parameters'] },
    401: { short:'Unauthorized', meaning:'Authentication is required or has failed.',
           causes:['Missing Authorization header','Expired access token','Wrong API key or credentials','Token sent in wrong format'],
           fixes:['Add Authorization header (Bearer token, API key, etc.)','Refresh or regenerate your access token','Double-check credentials are correct','Verify the auth header format: `Authorization: Bearer <token>`','Check if API key has the required scopes'] },
    403: { short:'Forbidden', meaning:'Authenticated but not authorized — you don\'t have permission.',
           causes:['Account lacks required permissions or roles','IP address is blocked','API key has limited scope','Resource belongs to another user','Plan/tier restriction'],
           fixes:['Check your account permissions in the provider dashboard','Verify your API key has the correct scopes','Contact the API provider to request access','Check if you\'re using the right account'] },
    404: { short:'Not Found', meaning:'The requested resource doesn\'t exist.',
           causes:['Typo in the URL','Resource was deleted','Wrong API version','ID doesn\'t exist'],
           fixes:['Double-check the URL for typos','Verify the resource ID exists (try listing first)','Check API version in URL (e.g., /v1/ vs /v2/)','Ensure you\'re hitting the correct environment (dev vs prod)'] },
    405: { short:'Method Not Allowed', meaning:'HTTP method is not supported for this endpoint.',
           causes:['Using POST instead of GET, or vice versa','Endpoint only supports specific methods'],
           fixes:['Check API docs for the correct HTTP method','Try GET instead of POST, or check what methods are allowed in the `Allow` response header'] },
    408: { short:'Request Timeout', meaning:'Server timed out waiting for the complete request.',
           causes:['Slow network connection','Large file upload','Server under heavy load'],
           fixes:['Check network connection speed','Increase ReqNova request timeout in Settings','Split large uploads into chunks','Try again during off-peak hours'] },
    409: { short:'Conflict', meaning:'Request conflicts with current state of the server.',
           causes:['Duplicate record (unique constraint)','Optimistic locking conflict','Resource already exists'],
           fixes:['Check if resource already exists before creating','Handle duplicate key errors in your logic','Use upsert (PUT or PATCH) instead of POST if updating'] },
    422: { short:'Unprocessable Entity', meaning:'Request is well-formed but contains semantic errors.',
           causes:['Validation failed (invalid email, out-of-range value)','Business rule violation','Invalid field types'],
           fixes:['Read the validation errors in the response body','Check field types match what API expects','Ensure values are within valid ranges'] },
    429: { short:'Too Many Requests', meaning:'Rate limit exceeded — too many requests in a short time.',
           causes:['Sending requests too rapidly','Hitting API\'s rate limit quota'],
           fixes:['Wait for the time specified in `Retry-After` header','Implement exponential backoff','Cache responses to reduce API calls','Request higher rate limits from the provider'] },
    500: { short:'Internal Server Error', meaning:'Server encountered an unexpected error.',
           causes:['Bug in server code','Database connection failure','Unhandled exception','Misconfigured server'],
           fixes:['Check if other endpoints work (is it just this one?)','Try again — might be transient','Report to the API provider with the request details','Check the API\'s status page for outages'] },
    502: { short:'Bad Gateway', meaning:'Proxy or gateway received an invalid response from upstream.',
           causes:['Backend server is down','Deployment in progress','Network issue between servers'],
           fixes:['Wait and retry','Check the API\'s status page','Verify the server is running'] },
    503: { short:'Service Unavailable', meaning:'Server is temporarily unavailable.',
           causes:['Server overloaded','Scheduled maintenance','High traffic spike'],
           fixes:['Check `Retry-After` header','Visit the API status page','Try again in a few minutes'] },
    504: { short:'Gateway Timeout', meaning:'Proxy timed out waiting for the upstream server.',
           causes:['Backend processing takes too long','Heavy computation or database query','Server unresponsive'],
           fixes:['Increase client timeout', 'Ask server team to optimize slow operations','Use async processing with webhooks for long tasks'] }
  };
  return map[code] || { short: 'Unknown', meaning: `HTTP status code ${code}. Check the API documentation for details.`, causes: [], fixes: ['Check API documentation'] };
}

function aiGetErrorCauses(status, tab, headers, body) {
  const info = aiGetStatusInfo(status);
  return info.causes || ['Check the response body for a detailed error message'];
}

function aiGetErrorFixes(status, tab, headers, body) {
  const info = aiGetStatusInfo(status);
  return info.fixes || ['Read the API documentation', 'Check the response body for error details'];
}

// Auto-trigger AI debug on 4xx/5xx after response
function aiAutoTrigger(status) {
  if (status >= 400 && aiPanelOpen) {
    // Silently prepare debug in background
    setTimeout(() => {
      const t = tabs.find(t => t.id === activeTabId);
      if (t?.response) {
        const info = aiGetStatusInfo(status);
        const chatArea = document.getElementById('ai-chat-area');
        const welcome = document.getElementById('ai-welcome');
        if (welcome) welcome.style.display = 'none';
        if (chatArea && chatArea.children.length <= 1) {
          // Only auto-trigger if chat is empty
          aiAppendMessage('ai', `## 🐛 Error Detected: \`${status} ${info.short}\`\n\n${info.meaning}\n\nClick **Debug Error** above for a full diagnosis.`);
        }
      }
    }, 300);
  }
}
