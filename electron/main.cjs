const { app, BrowserWindow, dialog, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

let serverHandle = null;
let mainWindow = null;

function resolveAppPaths() {
  const appRoot = app.getAppPath();
  const unpackedRoot = appRoot.endsWith('.asar')
    ? appRoot.replace(/\.asar$/, '.asar.unpacked')
    : appRoot;
  const distDir = path.join(appRoot, 'dist');
  const serverBundlePath = path.join(appRoot, 'dist-electron', 'server.cjs');
  const rootForDocs = fs.existsSync(path.join(unpackedRoot, 'src', 'server', 'routes.ts'))
    ? unpackedRoot
    : appRoot;

  return { appRoot, distDir, serverBundlePath, rootForDocs };
}

function createMainWindow(startUrl) {
  const win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    icon: path.join(app.getAppPath(), 'public', 'pwa-512x512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  const startOrigin = new URL(startUrl).origin;
  win.webContents.on('will-navigate', (event, navigationUrl) => {
    try {
      const target = new URL(navigationUrl);
      if (target.origin !== startOrigin) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const target = new URL(url);
      if (target.origin === startOrigin) {
        return { action: 'allow' };
      }
      if (/^https?:$/i.test(target.protocol)) {
        void shell.openExternal(url);
      }
      return { action: 'deny' };
    } catch {
      return { action: 'deny' };
    }
  });

  void win.loadURL(startUrl);
  return win;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const { distDir, serverBundlePath, rootForDocs } = resolveAppPaths();

      if (!fs.existsSync(serverBundlePath)) {
        throw new Error(
          `Missing desktop server bundle at ${serverBundlePath}. Run "npm run desktop:build:server" first.`,
        );
      }

      const dataDir = path.join(app.getPath('userData'), 'data');
      process.env.NODE_ENV = 'production';
      process.env.PRINTSHOP_DATA_DIR = dataDir;
      process.env.PRINTSHOP_ROOT_DIR = rootForDocs;

      const { startDesktopServer } = require(serverBundlePath);
      serverHandle = await startDesktopServer({
        host: '127.0.0.1',
        port: 0,
        distDir,
      });

      const localOrigin = new URL(serverHandle.url).origin;
      session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
        try {
          const origin = new URL(webContents.getURL() || serverHandle.url).origin;
          if (origin === localOrigin && (permission === 'media' || permission === 'fullscreen')) {
            callback(true);
            return;
          }
        } catch {
          // Ignore malformed webContents URLs
        }
        callback(false);
      });

      mainWindow = createMainWindow(serverHandle.url);

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0 && serverHandle) {
          mainWindow = createMainWindow(serverHandle.url);
        }
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      dialog.showErrorBox('Printshop POS Startup Error', message);
      app.quit();
    }
  });

  app.on('before-quit', async () => {
    if (serverHandle) {
      try {
        await serverHandle.close();
      } catch {
        // Ignore shutdown errors
      }
      serverHandle = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
