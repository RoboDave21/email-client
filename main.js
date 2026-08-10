const { app, BrowserWindow, nativeTheme, session, ipcMain, Notification, shell, nativeImage } = require('electron');
const path = require('path');

// Im gepackten Programm liegt das Icon über extraResources neben dem asar-Archiv
// und nicht darin: native Windows-APIs können aus einem asar nicht lesen. Zeigt
// der Pfad ins Archiv, schlägt das Laden still fehl und Electron nimmt sein
// eigenes Standardlogo - genau so kam es zum Electron-Symbol in der Taskleiste.
// Unter Windows die .ico: sie enthaelt eigene Kacheln von 16 bis 256 Pixel.
// Ein einzelnes 256er-PNG muesste Windows fuer die Taskleiste herunterrechnen.
const ICON_DATEI = process.platform === 'win32' ? 'icon.ico' : 'icon.png';

const APP_ICON_PATH = app.isPackaged
    ? path.join(process.resourcesPath, ICON_DATEI)
    : path.join(__dirname, 'assets', ICON_DATEI);

const APP_ICON = nativeImage.createFromPath(APP_ICON_PATH);
if (APP_ICON.isEmpty()) {
    console.warn('[icon] App-Icon konnte nicht geladen werden:', APP_ICON_PATH);
} else {
    const size = APP_ICON.getSize();
    console.log(`[icon] App-Icon geladen (${size.width}x${size.height}): ${APP_ICON_PATH}`);
}
const { extractNewestMessage, truncateForToast, describeFollowUp, trackThread } = require('./notification-text');
const { applyLinkPolicy } = require('./link-policy');
const { startAutoUpdates } = require('./auto-update');

// Strictly cap preview length to 80 characters to ensure it stays within max 2 lines
const MAX_BODY_LENGTH = 80;

// Mit NOTIFY_DEBUG=1 gestartet, protokolliert der Main-Prozess pro
// Benachrichtigung, welche Quellen was geliefert haben.
const NOTIFY_DEBUG = process.env.NOTIFY_DEBUG === '1';

// Gmail gibt den Text der neuesten Nachricht nirgends heraus: der
// Notification-Body enthaelt nur den Betreff, und sowohl das Listen-Snippet als
// auch der Atom-Feed beschreiben die *Konversation* - beide bleiben bei der
// aeltesten ungelesenen Nachricht stehen (im Feed nachgewiesen: fullcount 1 und
// view=conv bei drei ungelesenen Mails). Fuer Folge-Nachrichten in einem
// ungelesenen Thread gibt es deshalb keinen korrekten Vorschautext, und statt
// eines falschen zeigt die Benachrichtigung einen Hinweis.
const threadHistory = new Map();

ipcMain.on('show-notification', (event, payload) => {
    const { title = '', gmailBody = '', gmailOptionKeys = [], dom = null } = payload || {};

    const senderName = title;
    const subject = (dom && dom.subject) || '';
    const senderEmail = (dom && dom.senderEmail) || '';
    const listSnippet = (dom && dom.snippet) || '';

    // Build title with email address: "David Grbic <david@gmail.com>"
    const notificationTitle = senderEmail ? `${senderName} <${senderEmail}>` : senderName;

    const thread = trackThread(threadHistory, senderEmail, subject, listSnippet);

    let bodySource;
    let finalBody;

    if (thread.isFollowUp) {
        // Das Snippet hat sich seit der letzten Benachrichtigung nicht bewegt,
        // beschreibt also weiterhin die aeltere Nachricht.
        bodySource = 'hinweis';
        finalBody = describeFollowUp(thread.newMessages);
    } else {
        bodySource = 'keine';
        finalBody = '';
        const candidates = [
            { source: 'gmail-body', text: gmailBody },
            { source: 'listen-snippet', text: listSnippet }
        ];
        for (const candidate of candidates) {
            const extracted = extractNewestMessage(candidate.text, subject, senderName);
            if (extracted) {
                bodySource = candidate.source;
                finalBody = truncateForToast(extracted, MAX_BODY_LENGTH);
                break;
            }
        }
    }

    if (NOTIFY_DEBUG) {
        const cut = value => (value || '').replace(/\s+/g, ' ').substring(0, 130);
        console.log('\n[notify] ============================================');
        console.log('[notify] titel         :', title);
        console.log('[notify] betreff       :', subject || '(leer)');
        console.log('[notify] gmail-optionen:', gmailOptionKeys.join(', ') || '(keine)');
        console.log('[notify] gmail-body    :', cut(gmailBody) || '(leer)');
        console.log('[notify] listen-snippet:', cut(listSnippet) || '(leer)');
        console.log('[notify] thread        :', thread.isFollowUp
            ? 'Folge-Nachricht Nr. ' + thread.newMessages + ' (Snippet unveraendert)'
            : 'frisches Snippet');
        console.log('[notify] gewaehlt      :', bodySource, '->', finalBody || '(leer)');
    }

    // Capture the sender's webContentsId immediately (not lazily in the click handler)
    const senderWebContentsId = event.sender.id;
    const senderWebContents = event.sender;

    let textLines = [];
    if (subject && subject !== "(Kein Betreff)") {
        textLines.push(`Betreff: ${subject}`);
    }
    
    if (finalBody) {
        const bodyNorm = finalBody.trim().toLowerCase();
        const subjectNorm = (subject || '').trim().toLowerCase();
        if (bodyNorm !== subjectNorm) {
            textLines.push(finalBody);
        }
    }

    const notification = new Notification({
        title: notificationTitle,
        body: textLines.join('\n'),
        icon: APP_ICON,
        silent: false // let Windows play the default sound
    });
    
    notification.on('click', () => {
        // 1. Force-focus the main window (Windows requires the alwaysOnTop trick)
        const mainWindow = BrowserWindow.getAllWindows()[0];
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.setAlwaysOnTop(true);
            mainWindow.focus();
            mainWindow.setAlwaysOnTop(false);
            
            // 2. Tell the renderer to switch to the account that received the notification
            mainWindow.webContents.send('switch-to-webview', senderWebContentsId);
        }
        
        // 3. Tell the specific webview to open the newest unread email (with delay so view is visible)
        setTimeout(() => {
            try {
                senderWebContents.executeJavaScript(`
                    (function() {
                        const unreadRows = document.querySelectorAll('tr.zE');
                        if (unreadRows.length > 0) {
                            unreadRows[0].click();
                        }
                    })();
                `).catch(e => console.log(e));
            } catch(e) {
                console.log('Could not execute JS in webview:', e);
            }
        }, 500);
    });

    notification.show();
});

// Die Fensterknöpfe sitzen als Overlay über der App und müssen bei jedem
// Theme-Wechsel nachgezogen werden, sonst werden sie unsichtbar.
function titleBarOverlayOptions() {
  return {
    color: '#00000000', // transparent background
    symbolColor: nativeTheme.shouldUseDarkColors ? '#ffffff' : '#000000', // match theme
    height: 28 // Slimmer design
  };
}

nativeTheme.on('updated', () => {
  const mainWindow = BrowserWindow.getAllWindows()[0];
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setTitleBarOverlay(titleBarOverlayOptions());
  }
});

// Setzt das Theme für die gesamte App inklusive der Gmail-Webviews.
ipcMain.on('set-theme', (event, preference) => {
  nativeTheme.themeSource = ['light', 'dark', 'system'].includes(preference) ? preference : 'system';
});

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    icon: APP_ICON,
    titleBarStyle: 'hidden', // Apple-inspired aesthetic (hides default title bar)
    titleBarOverlay: titleBarOverlayOptions(),
    webPreferences: {
      webviewTag: true, // Needed to embed Gmail securely
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  mainWindow.loadFile('index.html');
}

// Ensure Windows notifications show the correct app name/icon
app.setAppUserModelId("de.davidgrbic.gmailworkspace");

// Automatically grant Notification permissions for all Gmail accounts (partitions)
app.on('web-contents-created', (event, contents) => {
  applyLinkPolicy(contents);

  contents.on('before-input-event', (event, input) => {
    if (input.control && input.type === 'keyDown') {
      const isZoomIn = input.key === '+' || input.key === '=';
      const isZoomOut = input.key === '-';
      const isZoomReset = input.key === '0';

      if (isZoomIn || isZoomOut || isZoomReset) {
        event.preventDefault();
        
        if (contents.getType() === 'webview') {
          const currentZoom = contents.getZoomLevel();
          if (isZoomIn) contents.setZoomLevel(currentZoom + 0.5);
          else if (isZoomOut) contents.setZoomLevel(currentZoom - 0.5);
          else if (isZoomReset) contents.setZoomLevel(0);
        } else {
          const mainWindow = BrowserWindow.getAllWindows()[0];
          if (mainWindow) {
            let direction = isZoomIn ? 'in' : (isZoomOut ? 'out' : 'reset');
            mainWindow.webContents.send('zoom-active-webview', direction);
          }
        }
      }
    }
  });

  if (contents.getType() === 'webview') {
    contents.on('did-fail-load', (e, code, description, url, isMainFrame) => {
      if (isMainFrame && code !== -3) { // -3 = vom Benutzer abgebrochen
        console.error(`[webview] Laden fehlgeschlagen: ${url} (${code} ${description})`);
      }
    });
  }

  contents.session.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'notifications') {
      callback(true); // Allow native notifications
    } else {
      callback(false);
    }
  });

  contents.session.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    if (permission === 'notifications') {
      return true;
    }
    return false;
  });
});

// Nur eine Instanz zulassen: zwei Kopien teilen sich dasselbe Profil und
// sperren sich gegenseitig die Sitzungsdateien (Chromium meldet dann
// "Unable to create cache"). Ein zweiter Start holt stattdessen das
// vorhandene Fenster nach vorn.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createWindow();
    startAutoUpdates(app);

    app.on('activate', function () {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});
