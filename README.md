<div align="center">
  <h1>🌊 ReqNova</h1>
  <p><strong>Free, Open-Source Desktop API Client</strong></p>
  <p>A fully-featured Postman alternative built with Electron.<br>
  No subscription · No account · No tracking · MIT Licensed · 100% Local</p>
</div>

---

## ⚡ Quick Start

```bash
# 1. Install Node.js from https://nodejs.org (LTS)
# 2. Open terminal in this folder

npm install    # install dependencies (~110MB, one time)
npm start      # launch ReqNova instantly
```

---

## 🏗 Build Your .exe

### Portable .exe (no admin needed — recommended)
Double-click **`FIX_BUILD_WIN.bat`**
→ Output: `dist/ReqNova-Portable-1.0.0.exe`
→ Run directly, no installation, no admin rights

### NSIS Installer (needs admin for symlinks)
Right-click **`BUILD_INSTALLER_AS_ADMIN.bat`** → Run as administrator
→ Output: `dist/ReqNova Setup 1.0.0.exe`

### macOS / Linux
```bash
npm run build:mac    # → dist/ReqNova-1.0.0.dmg
npm run build:linux  # → dist/ReqNova-1.0.0.AppImage
```

---

## ✨ Features

### HTTP Client — Zero CORS
All requests go through Node.js (not the browser), so **CORS never blocks you**.
Self-signed SSL certificates are accepted automatically.

| Feature | Details |
|---|---|
| Methods | GET POST PUT PATCH DELETE HEAD OPTIONS |
| Auth | Bearer Token · Basic Auth · API Key · OAuth 2.0 |
| Body | JSON · XML · Text · HTML · form-data · urlencoded · **GraphQL** |
| Scripts | Pre-request + Test scripts with full `pm.*` API |
| Variables | `{{variableName}}` interpolation in URLs, headers, body |
| Response | Pretty JSON · Syntax highlight · Headers · Cookies · Test results |

### WebSocket Client
- Connect to `ws://` and `wss://` servers
- Send Text or JSON messages (JSON validated before send)
- Sub-protocols · Ping/Pong control · Auto-ping timer
- Per-message size tracking · Export message log

### Backend Log Console
Every action in Node.js main process streams **live** to the Console panel:
- HTTP request/response with full headers and body
- WebSocket events (connect, message, close, ping, pong)
- File storage reads/writes
- Errors with full stack context
- **BE** (backend) vs **FE** (frontend) tags on every entry

### Collections & Environments
- Folder-based collections with sidebar tree + search
- Multiple named environments with variable editor
- `{{variable}}` substitution in any field
- Export/Import as JSON
- Request history (last 100)

### Developer UX
- Unlimited tabs · Persistent tab state
- Resizable request/response split
- Resizable console panel
- Sidebar collapse
- Dark theme

---

## ⌨️ Shortcuts

| Keys | Action |
|---|---|
| `Ctrl+Enter` | Send request / Connect WebSocket |
| `Ctrl+T` | New tab |
| `Ctrl+S` | Save request |
| `Ctrl+W` | Close tab |
| `F12` | Developer Tools |
| `Esc` | Cancel request |

---

## 💾 Data Storage

ReqNova stores everything locally — **no cloud, no servers**:

| OS | Path |
|---|---|
| Windows | `%APPDATA%\reqnova\` |
| macOS | `~/Library/Application Support/reqnova/` |
| Linux | `~/.config/reqnova/` |

Files: `collections.json` · `history.json` · `environments.json` · `settings.json`

---

## 🔒 License & Publishing

**MIT License** — You are free to:
- Use commercially
- Modify and distribute
- Publish to GitHub, npm, or any platform
- Fork and rebrand

No copyright claims will ever be made. All dependencies are open-source:
- `electron` — MIT
- `ws` — MIT
- `electron-builder` — MIT

---

## 🌊 About ReqNova

ReqNova was built because developers deserve a **free**, **local**, and **fully capable**
API client without paywalls or forced accounts.

The name "ReqNova" = **Req**uest + **Nova** (new star) — a fresh start for API testing.

---

<div align="center">
  <sub>MIT License · Free Forever · Built with Electron</sub>
</div>
