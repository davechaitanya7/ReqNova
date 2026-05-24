/**
 * ReqNova Web API Adapter
 * Replaces window.api.* (Electron IPC) with fetch() calls to the Express server.
 * This file is loaded BEFORE app.js in the web version.
 */
(function() {
  'use strict';

  // WebSocket connection for real-time global variable sync
  let syncWs = null;
  const wsListeners = [];

  function connectSyncWs() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    syncWs = new WebSocket(`${proto}//${location.host}`);
    syncWs.onopen = () => console.log('[WS-Sync] Connected');
    syncWs.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        wsListeners.forEach(fn => fn(msg));
      } catch(err) {}
    };
    syncWs.onclose = () => { setTimeout(connectSyncWs, 3000); }; // auto-reconnect
    syncWs.onerror = () => {};
  }

  function addWsListener(fn) { wsListeners.push(fn); }

  // ── Logging bridge ────────────────────────────────────────
  const backendLogListeners = [];

  // ── api object (mirrors Electron preload) ─────────────────
  window.api = {
    // ── HTTP proxy request ──────────────────────────────────
    async httpRequest(opts) {
      try {
        const res = await fetch('/api/request', {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(opts)
        });
        return await res.json();
      } catch(e) { return { ok: false, error: e.message }; }
    },

    // ── Persistent storage ──────────────────────────────────
    async storeGet(key) {
      try {
        let url;
        switch(key) {
          case 'collections':  url = '/api/collections';  break;
          case 'environments': url = '/api/environments'; break;
          case 'globals':      url = '/api/globals';      break;
          case 'history':      url = '/api/history';      break;
          case 'settings':
          case 'appsettings':  url = '/api/settings';     break;
          case 'user':         url = '/api/auth/me';      break;
          case 'tabs':         return JSON.parse(sessionStorage.getItem('rn_tabs') || 'null');
          default: return JSON.parse(localStorage.getItem('rn_' + key) || 'null');
        }
        const res = await fetch(url, { credentials: 'include' });
        if (!res.ok) return null;
        const data = await res.json();
        // /api/auth/me returns { user: ... }
        if (key === 'user') return data.user || null;
        return data;
      } catch(e) { return null; }
    },

    async storeSet(key, value) {
      try {
        switch(key) {
          case 'collections': {
            await fetch('/api/collections', {
              method: 'PUT', credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(value)
            });
            break;
          }
          case 'environments': {
            await fetch('/api/environments', {
              method: 'PUT', credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(value)
            });
            break;
          }
          case 'globals': {
            await fetch('/api/globals', {
              method: 'PUT', credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(value)
            });
            // Also push to other sessions via WS
            if (syncWs && syncWs.readyState === WebSocket.OPEN) {
              syncWs.send(JSON.stringify({ type: 'globals-update', data: value }));
            }
            break;
          }
          case 'history': {
            // Store as individual entries; here we just replace bulk
            // (simplified — no per-entry API)
            localStorage.setItem('rn_history', JSON.stringify(value));
            break;
          }
          case 'settings':
          case 'appsettings': {
            await fetch('/api/settings', {
              method: 'PUT', credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(value)
            });
            break;
          }
          case 'user': {
            // Guest or user data stored in session (no explicit API)
            sessionStorage.setItem('rn_user', JSON.stringify(value));
            break;
          }
          case 'tabs': {
            sessionStorage.setItem('rn_tabs', JSON.stringify(value));
            break;
          }
          default:
            localStorage.setItem('rn_' + key, JSON.stringify(value));
        }
        return true;
      } catch(e) { return false; }
    },

    // ── WebSocket pass-through (not needed for web, stub) ───
    async wsConnect(opts)    { return { ok: false, error: 'WS proxy not supported in web mode — use native WebSocket in browser' }; },
    async wsDisconnect(opts) { return { ok: true }; },
    async wsSend(opts)       { return { ok: false, error: 'Not connected' }; },
    async wsPing(opts)       { return { ok: false, error: 'Not connected' }; },

    // ── File export (browser download) ──────────────────────
    async exportFile({ defaultName, content, filters }) {
      const blob = new Blob([content], { type: 'application/octet-stream' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = defaultName || 'export.json';
      a.click();
      URL.revokeObjectURL(a.href);
      return { ok: true };
    },

    // ── Event listeners (stub — no Electron IPC events) ─────
    onBackendLog(fn)  { backendLogListeners.push(fn); },
    onWsEvent(fn)     {},  // stub
    onMenuEvent(fn)   {
      // Listen to WS sync messages and route as pseudo-menu events
      addWsListener(msg => {
        if (msg.type === 'globals-update') {
          // Already handled by globals subscription in app.js
        }
      });
    },

    // ── Version info ─────────────────────────────────────────
    async getVersion() {
      return { app: '1.7.1-web', electron: 'N/A', node: 'N/A', platform: navigator.platform };
    },
    async openExternal(url) { window.open(url, '_blank'); }
  };

  // ── Override app sign-in/out to use REST API ──────────────
  window.WEB_MODE = true;

  // ── Patch auth functions after DOM is ready ───────────────
  document.addEventListener('DOMContentLoaded', () => {
    // Connect WebSocket sync after auth
    connectSyncWs();

    // Listen for globals updates from other sessions
    addWsListener(msg => {
      if (msg.type === 'globals-update') {
        // Update in-memory globals and re-resolve UI
        if (window.globals !== undefined) {
          window.globals = msg.data;
          if (typeof updateTopEnvSelect === 'function') updateTopEnvSelect();
          console.log('[WS-Sync] Globals updated from another session —', msg.data.length, 'vars');
        }
      }
    });
  });

  // ── Auth override patches (applied after app.js defines them) ──
  // We monkey-patch doSignIn / doSignUp / skipLogin after app.js loads
  window.addEventListener('load', () => {
    const origDoSignIn = window.doSignIn;
    window.doSignIn = async function() {
      const email = document.getElementById('li-email')?.value?.trim();
      const pass  = document.getElementById('li-pass')?.value;
      const err   = document.getElementById('li-err');
      if (err) err.textContent = '';
      if (!email) { if(err) err.textContent = 'Email is required'; return; }
      if (!pass)  { if(err) err.textContent = 'Password is required'; return; }
      try {
        const res  = await fetch('/api/auth/signin', {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password: pass })
        });
        const data = await res.json();
        if (!data.ok) { if(err) err.textContent = data.error || 'Sign in failed'; return; }
        window.currentUser = data.user;
        window.showMainApp();
      } catch(e) { if(err) err.textContent = 'Network error: ' + e.message; }
    };

    const origDoSignUp = window.doSignUp;
    window.doSignUp = async function() {
      const name  = document.getElementById('su-name')?.value?.trim();
      const email = document.getElementById('su-email')?.value?.trim();
      const pass  = document.getElementById('su-pass')?.value;
      const err   = document.getElementById('su-err');
      if (err) err.textContent = '';
      if (!name)  { if(err) err.textContent = 'Name is required'; return; }
      if (!email) { if(err) err.textContent = 'Email is required'; return; }
      if (pass.length < 8) { if(err) err.textContent = 'Password must be 8+ characters'; return; }
      try {
        const res  = await fetch('/api/auth/signup', {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, password: pass })
        });
        const data = await res.json();
        if (!data.ok) { if(err) err.textContent = data.error || 'Sign up failed'; return; }
        window.currentUser = data.user;
        window.showMainApp();
      } catch(e) { if(err) err.textContent = 'Network error: ' + e.message; }
    };

    const origSkip = window.skipLogin;
    window.skipLogin = async function() {
      try {
        const res  = await fetch('/api/auth/guest', { method: 'POST', credentials: 'include' });
        const data = await res.json();
        window.currentUser = data.user;
        window.showMainApp();
      } catch(e) { window.currentUser = { name:'Guest', email:'', avatar:'G', guest:true }; window.showMainApp(); }
    };

    const origSignOut = window.signOut;
    window.signOut = async function() {
      if (window.currentUser?.guest) {
        window.currentUser = null;
        window.showLoginScreen();
        return;
      }
      if (!confirm('Sign out?')) return;
      await fetch('/api/auth/signout', { method: 'POST', credentials: 'include' });
      window.currentUser = null;
      window.showLoginScreen();
    };
  });

})();
