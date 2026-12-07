# Printshop POS Deployment & Native Packaging Guide

Printshop POS is a full-stack React + Express + SQLite PWA. Choose the deployment path that fits your hardware:

---

## 1. Web / Self-Hosted Server + Installable PWA

Best for running on a local shop server, Raspberry Pi/mini-PC, VPS, or cloud container and installing on desktop Chrome/Edge and Android/iOS via **Install App**.

### Prerequisites
- Node.js `>= 22.12.0`
- Persistent directory for SQLite (`PRINTSHOP_DATA_DIR`, defaults to `./data`)

### Build & Run
```bash
npm ci
npm run build
NODE_ENV=production PORT=3000 npm start
```

Optional environment variables (see `.env.example`):
- `PRINTSHOP_DATA_DIR=/var/lib/printshop-pos` — store SQLite outside the app folder so updates never overwrite shop data.
- `ALLOWED_ORIGINS=https://pos.yourshop.com` — allow cross-origin API calls if serving the frontend separately or via Capacitor.
- `GEMINI_API_KEY=...` — optional Gemini API key on the server.

---

## 2. Windows `.exe` Desktop App (Electron)

Packages the React UI, Express API server, background reorder/alert monitor, and SQLite database into a standalone Windows installer (`.exe`) and portable `.exe` with **no external server required**.

- User database is automatically stored per-user at `%APPDATA%/Printshop POS/data/printshop.db`.
- Config files: `electron/main.cjs`, `electron/preload.cjs`, `electron/server-entry.ts`, `electron-builder.json`.

### One-Time Native Setup (on Windows or CI with Windows runner)
```bash
npm install -D electron electron-builder @electron/rebuild
npx electron-rebuild -f -w better-sqlite3
```

### Build `.exe` Output
```bash
npm run desktop:build:exe
```

Outputs are generated in `release/`:
- `Printshop POS Setup <version>.exe` (NSIS installer with Desktop & Start Menu shortcuts)
- `Printshop POS <version>.exe` (portable executable)

To preview locally with Electron before building the installer:
```bash
npm run desktop:preview
```

---

## 3. Android `.apk` via Capacitor (Offline-Capable Hybrid App)

Wraps the built Vite/PWA frontend in an Android WebView container (`capacitor.config.json`) that connects over HTTPS to your hosted Printshop POS server while keeping offline IndexedDB checkout & sync active.

### Prerequisites
- Android Studio + Android SDK installed (`ANDROID_HOME` configured)
- A hosted HTTPS Printshop POS backend (e.g. `https://pos.yourshop.com`) with `ALLOWED_ORIGINS` allowing `https://localhost` and `capacitor://localhost` (pre-configured in `src/server/app.ts`)

### One-Time Setup
```bash
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap add android
```

### Sync & Build `.apk`
1. Point the mobile bundle at your hosted server:
   ```bash
   VITE_API_BASE_URL=https://pos.yourshop.com npm run mobile:sync
   ```
   *(You can also override the server URL on-device by storing `printshop_api_base_url` in browser storage if needed.)*
2. Build the debug `.apk`:
   ```bash
   npm run mobile:build:apk
   ```
   Output: `android/app/build/outputs/apk/debug/app-debug.apk`.
3. For a Play Store / signed release APK, configure signing in Android Studio (`npx cap open android`) or pass `--release`:
   ```bash
   node scripts/android-build-apk.mjs --release
   ```

`scripts/android-post-sync.mjs` automatically ensures camera permission is declared in `android/app/src/main/AndroidManifest.xml` for QR/barcode scanning.

---

## 4. Android `.apk` via Trusted Web Activity (Bubblewrap TWA)

Wraps your live HTTPS PWA in a lightweight Chrome-backed APK using `twa-manifest.json`.

1. Deploy the Web/PWA build to an HTTPS domain (for example `https://pos.yourshop.com`).
2. Replace `your-printshop-domain.example` in `twa-manifest.json` with your HTTPS hostname.
3. Build the APK with Bubblewrap:
   ```bash
   npx @bubblewrap/cli update
   npx @bubblewrap/cli build
   ```
4. Host your signing key's SHA-256 fingerprint at `https://pos.yourshop.com/.well-known/assetlinks.json` so the app launches full-screen without the Chrome address bar.
