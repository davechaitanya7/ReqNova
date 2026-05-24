# 🔨 How to Build APIForge.exe

## Step 1 — Install Node.js
Download from https://nodejs.org (LTS version)

## Step 2 — Open terminal in this folder
Right-click the `apiforge-app` folder → "Open in Terminal" (or PowerShell)

## Step 3 — Install dependencies
```
npm install
```

## Step 4 — Build the Windows installer
```
npm run build:win
```

## Step 5 — Find your .exe
Look in the `dist/` folder:
```
dist/
  APIForge Setup 1.0.0.exe   ← Run this to install!
```

Double-click `APIForge Setup 1.0.0.exe` to install APIForge on your PC.

---

## 🚀 OR: Run without building
```
npm start
```
This runs the app directly without creating an installer.
