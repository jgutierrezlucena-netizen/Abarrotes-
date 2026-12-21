const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');

const DEV_URL = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:3000';
const isDev = process.argv.includes('--dev') || Boolean(process.env.VITE_DEV_SERVER_URL);

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:', 'whatsapp:', 'rawbt:']);

function isAuthPopupUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'accounts.google.com' ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.web.app') ||
      host.endsWith('.googleapis.com') ||
      host === 'localhost' ||
      host === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

function openExternalSafely(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
      void shell.openExternal(parsed.toString());
    }
  } catch {
    // Ignore malformed URLs
  }
}

function isSameAppOrigin(rawUrl) {
  if (rawUrl.startsWith('file://')) return true;
  if (!isDev) return false;
  try {
    return new URL(rawUrl).origin === new URL(DEV_URL).origin;
  } catch {
    return false;
  }
}

function createMainWindow() {
  const mainWindow = new BrowserWindow({
    width: 1366,
    height: 840,
    minWidth: 960,
    minHeight: 600,
    title: 'CajaNube POS',
    backgroundColor: '#F8FAFC',
    icon: path.join(__dirname, '../public/pwa-512x512.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      // Allow local WebSocket / printing bridges (e.g., QZ Tray) without interference.
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Open WhatsApp, driver downloads, and external links in the system browser.
  // Keep Google / Firebase Auth popups inside a controlled child window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 500,
          height: 680,
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    openExternalSafely(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isSameAppOrigin(url) || isAuthPopupUrl(url)) {
      return;
    }
    event.preventDefault();
    openExternalSafely(url);
  });

  if (isDev) {
    void mainWindow.loadURL(DEV_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  return mainWindow;
}

app.setName('CajaNube POS');
app.setPath('userData', path.join(app.getPath('appData'), 'CajaNube POS'));
if (process.platform === 'win32') {
  app.setAppUserModelId('com.cajanube.pos');
}

const gotSingleInstanceLock = app.requestSingleInstanceLock({ appId: 'com.cajanube.pos' });

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  let win = null;

  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    win = createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        win = createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
