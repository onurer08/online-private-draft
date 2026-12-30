import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, Menu, app, protocol, session, shell } from 'electron';
import { registerIpcHandlers, type ActiveSessionState } from './ipc/registerIpc';
import { AssetCacheService } from './services/assetCache';
import { initLogger, logger } from './services/logger';
import { SquadsEngineService } from './services/squadsEngine';
import { UserDataStorage } from './services/storage';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Must be called BEFORE app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'opd-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

// Allow multiple local instances ONLY when caller explicitly passes --user-data-dir (e.g. QA 2-client test)
const hasCustomUserDataDir = process.argv.some((arg) => arg.startsWith('--user-data-dir'));
const gotLock = hasCustomUserDataDir ? true : app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  let mainWindow: BrowserWindow | null = null;
  let allowClose = false;
  const activeSession: ActiveSessionState = { active: false, fileName: null };

  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception in main process', err);
  });
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection in main process', reason);
  });

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  function installCsp(isDev: boolean): void {
    const devScript = isDev ? " 'unsafe-inline' 'unsafe-eval'" : '';
    const devConnect = isDev ? ' ws://localhost:* http://localhost:*' : '';
    const csp = [
      "default-src 'self'",
      `script-src 'self'${devScript}`,
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      "img-src 'self' data: blob: opd-asset: https://ratings-images-prod.pulse.ea.com https://drop-assets.ea.com",
      `connect-src 'self'${devConnect} wss: https://ratings-images-prod.pulse.ea.com https://drop-api.ea.com https://drop-assets.ea.com https://api.github.com https://raw.githubusercontent.com`,
      "media-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ].join('; ');

    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      const headers = { ...details.responseHeaders };
      headers['Content-Security-Policy'] = [csp];
      callback({ responseHeaders: headers });
    });
  }

  async function createMainWindow(storage: UserDataStorage): Promise<BrowserWindow> {
    const settings = await storage.loadSettings('Player');
    const bounds = settings.windowBounds;
    const isWin = process.platform === 'win32';
    const isMac = process.platform === 'darwin';
    const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);

    const win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: Math.max(1024, bounds.width || 1280),
      height: Math.max(640, bounds.height || 720),
      minWidth: 1024,
      minHeight: 640,
      resizable: true,
      fullscreen: false,
      alwaysOnTop: false,
      show: false,
      backgroundColor: '#080A0D',
      title: 'Online Private Draft',
      titleBarStyle: isWin ? 'hidden' : isMac ? 'hiddenInset' : 'default',
      ...(isWin
        ? {
            titleBarOverlay: {
              color: '#080A0D',
              symbolColor: '#F4F6F8',
              height: 36,
            },
          }
        : {}),
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        spellcheck: false,
        devTools: isDev,
      },
    });

    if (bounds.isMaximized) {
      win.maximize();
    }

    win.once('ready-to-show', () => {
      win.show();
    });

    win.on('focus', () => {
      if (!win.isDestroyed()) {
        win.webContents.send('opd:windowFocusChange', true);
      }
    });

    win.on('blur', () => {
      if (!win.isDestroyed()) {
        win.webContents.send('opd:windowFocusChange', false);
      }
    });

    let boundsTimer: ReturnType<typeof setTimeout> | null = null;
    const persistBounds = (): void => {
      if (boundsTimer) clearTimeout(boundsTimer);
      boundsTimer = setTimeout(() => {
        if (win.isDestroyed()) return;
        const isMaximized = win.isMaximized();
        const rect = isMaximized ? win.getNormalBounds() : win.getBounds();
        void storage.patchSettings({
          windowBounds: {
            x: rect.x,
            y: rect.y,
            width: Math.max(1024, rect.width),
            height: Math.max(640, rect.height),
            isMaximized,
          },
        });
      }, 300);
    };
    win.on('resize', persistBounds);
    win.on('move', persistBounds);

    win.on('close', (e) => {
      if (activeSession.active && !allowClose) {
        e.preventDefault();
        if (!win.isDestroyed()) {
          win.webContents.send('opd:closeRequested');
        }
      }
    });

    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) {
        void shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    if (isDev && process.env.ELECTRON_RENDERER_URL) {
      await win.loadURL(process.env.ELECTRON_RENDERER_URL);
    } else {
      await win.loadFile(path.join(__dirname, '../renderer/index.html'));
    }

    return win;
  }

  app.whenReady().then(async () => {
    const userDataPath = app.getPath('userData');
    initLogger(userDataPath);
    Menu.setApplicationMenu(null);

    const storage = new UserDataStorage(userDataPath);
    const assetCache = new AssetCacheService(storage.assetsCacheDir());
    const squadsEngine = new SquadsEngineService(storage);

    const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);
    installCsp(isDev);
    assetCache.configureRefererStrip();
    assetCache.registerProtocol();

    registerIpcHandlers({
      getWindow: () => mainWindow,
      storage,
      squadsEngine,
      assetCache,
      activeSession,
      allowCloseNow: () => {
        allowClose = true;
      },
    });

    mainWindow = await createMainWindow(storage);

    app.on('activate', async () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        allowClose = false;
        mainWindow = await createMainWindow(storage);
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
