const { app, BrowserWindow, Menu, Tray, nativeTheme, session, ipcMain, nativeImage, screen } = require('electron');
const path = require('path');

const { applyLinkPolicy } = require('./link-policy');
const { createUpdater } = require('./auto-update');
const { createNotifier } = require('./notifications');
const taskbar = require('./taskbar-overlay');
const { createSettings, DEFAULTS } = require('./settings-store');
const { resolveUnread, overlayLabel, describeTotal } = require('./unread');
const { resolveWindowState, readState, trackWindowState } = require('./window-state');
const { openCalendar, syncCalendarWindows } = require('./child-windows');
const { attachContextMenu } = require('./context-menu');
const { VALID_ID, deletePending, findOrphans, removeAccountData } = require('./accounts-data');
const { isAutostartOn, setAutostart } = require('./login-item');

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
if (APP_ICON.isEmpty()) console.warn('[icon] App-Icon konnte nicht geladen werden:', APP_ICON_PATH);

// Eigene Kennung im Entwicklungsmodus: startet electron.exe unter der echten,
// kann sich Windows das falsche Taskleisten-Symbol merken (docs/taskleisten-icon.md).
app.setAppUserModelId(app.isPackaged ? 'de.davidgrbic.gmailworkspace' : 'de.davidgrbic.gmailworkspace.dev');

// Namen loest Windows auf, nicht Chromium selbst: dessen Resolver fragt den Router
// direkt und oeffnet bei Stoerungen massenhaft TCP-Verbindungen. Als Startschalter,
// denn app.configureHostResolver gilt nach einem Neustart des Netzwerkdienstes
// nicht mehr (docs/bewertung-2026-12.md, "Namensauflösung über Windows").
app.commandLine.appendSwitch('disable-features', 'AsyncDns');

// Das Hauptfenster ausdruecklich merken: BrowserWindow.getAllWindows()[0] ist
// bei offenem Kalender- oder Google-Fenster ein anderes.
let mainWindow = null;
let tray = null;
let quitting = false;
let settings = null;
let updater = null;
let notifier = null;
let accounts = []; // {id, name}, gemeldet vom Hauptfenster
const unread = new Map(); // Konto-ID -> Zustand aus resolveUnread

function sendToMain(channel, ...args) {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args);
}

function showMain() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    // Windows verweigert Programmen im Hintergrund den Fokus, ausser so.
    mainWindow.setAlwaysOnTop(true);
    mainWindow.focus();
    mainWindow.setAlwaysOnTop(false);
}

function accountFor(contents) {
    return accounts.find(acc => session.fromPartition(`persist:${acc.id}`) === contents.session) || null;
}

// --- Fenster -----------------------------------------------------------------

// Die Fensterknöpfe sitzen als Overlay über der App und müssen bei jedem
// Theme-Wechsel nachgezogen werden, sonst werden sie unsichtbar.
function titleBarOverlayOptions() {
    return {
        color: '#00000000',
        symbolColor: nativeTheme.shouldUseDarkColors ? '#ffffff' : '#000000',
        height: 28
    };
}

nativeTheme.on('updated', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitleBarOverlay(titleBarOverlayOptions());
});

function createWindow() {
    const stateFile = path.join(app.getPath('userData'), 'window-state.json');
    const { options, maximized, displayMissing } = resolveWindowState(readState(stateFile), screen.getAllDisplays());

    mainWindow = new BrowserWindow({
        ...options,
        show: !maximized, // sonst blitzt vor dem Maximieren das kleine Fenster auf
        minWidth: 720,
        minHeight: 480,
        icon: APP_ICON,
        titleBarStyle: 'hidden',
        titleBarOverlay: titleBarOverlayOptions(),
        webPreferences: {
            webviewTag: true, // bettet die Gmail-Ansichten ein
            nodeIntegration: true,
            contextIsolation: false
        }
    });

    if (maximized) mainWindow.maximize(); // zeigt das Fenster zugleich an
    trackWindowState(mainWindow, stateFile, displayMissing);

    mainWindow.on('close', event => {
        if (quitting || !settings.get().closeToTray) return;
        event.preventDefault();
        mainWindow.hide();
    });
    // Beim Herunterfahren nicht im Infobereich haengen bleiben.
    mainWindow.on('query-session-end', () => { quitting = true; });
    mainWindow.on('session-end', () => { quitting = true; });
    // Kalenderfenster sollen die App nicht unsichtbar am Leben halten.
    mainWindow.on('closed', () => {
        mainWindow = null;
        app.quit();
    });
    mainWindow.on('show', redrawOverlay); // Windows vergisst das Symbol beim Ausblenden
    mainWindow.on('page-title-updated', event => event.preventDefault());

    mainWindow.loadFile('index.html');
}

// --- Infobereich und Zaehler ---------------------------------------------------

function unreadTotal() {
    return accounts.reduce((sum, acc) => sum + (unread.has(acc.id) ? unread.get(acc.id).count : 0), 0);
}

function updateTray() {
    if (!settings.get().closeToTray) {
        if (tray) tray.destroy();
        tray = null;
        return;
    }
    if (!tray) {
        tray = new Tray(APP_ICON);
        tray.on('click', showMain);
    }
    const update = updater.getState();
    tray.setToolTip(describeTotal(unreadTotal()));
    tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Öffnen', click: showMain },
        ...(update.status === 'ready'
            ? [{ label: `Version ${update.version} installieren und neu starten`, click: installUpdate }]
            : []),
        { type: 'separator' },
        { label: 'Beenden', click: () => { quitting = true; app.quit(); } }
    ]));
}

// Die Zeichengroesse haengt von der Skalierung der Bildschirme ab.
function redrawOverlay() {
    sendToMain('redraw-overlay', taskbar.overlaySize());
}

function publishUnread() {
    const total = unreadTotal();
    const counts = Object.fromEntries(accounts.map(acc => [acc.id, unread.has(acc.id) ? unread.get(acc.id).count : 0]));
    // Das kleine Symbol zeichnet das Hauptfenster (Canvas) und schickt es zurueck.
    sendToMain('unread', { counts, overlay: overlayLabel(total), overlaySize: taskbar.overlaySize() });
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle(describeTotal(total));
    updateTray();
}

ipcMain.on('unread-raw', (event, raw) => {
    const account = accountFor(event.sender);
    if (!account) return;
    const before = unread.get(account.id);
    const next = resolveUnread(raw, before);
    unread.set(account.id, next);
    if (before && before.count === next.count) return;
    if (before && before.count > 0 && next.count === 0) notifier.clearAccount(account.id);
    publishUnread();
});

ipcMain.on('show-notification', (event, payload) => notifier.show(event.sender, payload));

// --- Aufrufe aus dem Hauptfenster ------------------------------------------------
// Die Gmail-Ansichten haben ebenfalls ipcRenderer. Einstellungen, Updates und
// das Loeschen von Kontodaten nimmt die App deshalb nur vom Hauptfenster an.

function isMain(event) {
    return Boolean(mainWindow) && event.sender === mainWindow.webContents;
}

function handleMain(channel, fn) {
    ipcMain.handle(channel, (event, ...args) => {
        if (!isMain(event)) throw new Error('nicht erlaubt');
        return fn(...args);
    });
}

function onMain(channel, fn) {
    ipcMain.on(channel, (event, ...args) => { if (isMain(event)) fn(...args); });
}

function installUpdate() {
    quitting = true; // sonst faengt "in den Infobereich" den Neustart ab
    if (!updater.install()) quitting = false;
}

// Setzt das Theme für die gesamte App inklusive der Gmail-Webviews.
onMain('set-theme', preference => {
    nativeTheme.themeSource = ['light', 'dark', 'system'].includes(preference) ? preference : 'system';
});

onMain('accounts-changed', list => {
    accounts = list.filter(acc => acc && VALID_ID.test(acc.id)).map(acc => ({ id: acc.id, name: String(acc.name || '') }));
    syncCalendarWindows(accounts);
    publishUnread();
});

onMain('overlay-image', dataUrl => {
    const total = unreadTotal();
    taskbar.setOverlay(mainWindow, total > 0 && dataUrl ? dataUrl : null, describeTotal(total));
});

onMain('update-check', () => updater.check());
onMain('update-install', installUpdate);

handleMain('get-settings', () => ({
    ...settings.get(),
    autostart: isAutostartOn(),
    update: updater.getState(),
    versions: { app: app.getVersion(), electron: process.versions.electron, chromium: process.versions.chrome }
}));

handleMain('set-setting', async (key, value) => {
    if (key === 'autostart') return setAutostart(Boolean(value));
    if (!(key in DEFAULTS)) throw new Error(`unbekannte Einstellung: ${key}`);
    const result = settings.set({ [key]: Boolean(value) })[key];
    if (key === 'closeToTray') updateTray();
    return result;
});

const orphans = () => findOrphans(app.getPath('userData'), accounts.map(acc => acc.id), settings.get().pendingDeletes);
handleMain('remove-account-data', async id => {
    unread.delete(id);
    await removeAccountData(id, settings);
});
handleMain('count-orphans', () => orphans().length);
handleMain('delete-orphans', async () => {
    for (const id of orphans()) await removeAccountData(id, settings);
});

// --- Tastenkuerzel -----------------------------------------------------------------

function zoom(contents, direction) {
    contents.setZoomLevel(direction === 0 ? 0 : contents.getZoomLevel() + direction * 0.5);
}

/** @returns {boolean} true, wenn das Kuerzel verarbeitet wurde */
function handleShortcut(contents, input) {
    // Alt ausschliessen: AltGr meldet Windows als Strg+Alt.
    if (input.type !== 'keyDown' || input.alt || input.meta) return false;
    const inMain = Boolean(mainWindow) && contents === mainWindow.webContents;
    const inMail = contents.getType() === 'webview';
    const key = input.key.length === 1 ? input.key.toLowerCase() : input.key;

    if (key === 'F5' || (input.control && !input.shift && key === 'r')) {
        if (inMain) sendToMain('reload-active');
        else contents.reload();
        return true;
    }
    if (!input.control) return false;

    const direction = { '+': 1, '=': 1, '-': -1, '0': 0 }[key];
    if (direction !== undefined) {
        if (inMain) sendToMain('zoom-active', direction);
        else zoom(contents, direction);
        return true;
    }
    if (input.shift && key === 'i' && !app.isPackaged) {
        contents.openDevTools({ mode: 'detach' });
        return true;
    }
    if (!inMain && !inMail) { // Kalender und Google-Fenster
        if (key !== 'w') return false;
        BrowserWindow.fromWebContents(contents).close();
        return true;
    }
    if (key === 'Tab') sendToMain('switch-account', { step: input.shift ? -1 : 1 });
    else if (!input.shift && /^[1-9]$/.test(key)) sendToMain('switch-account', { index: Number(key) - 1 });
    else if (key === ',') sendToMain('open-settings');
    else return false;
    return true;
}

app.on('web-contents-created', (event, contents) => {
    applyLinkPolicy(contents, (source, url) => {
        const account = accountFor(source);
        if (account) openCalendar({ account, session: source.session, url, icon: APP_ICON, mainWindow });
    }, { icon: APP_ICON });

    attachContextMenu(contents, source =>
        BrowserWindow.fromWebContents(source.hostWebContents || source) || mainWindow);

    contents.on('before-input-event', (e, input) => {
        if (handleShortcut(contents, input)) e.preventDefault();
    });

    // Nur Meldungen, Vollbild und das Kopieren per Knopf ("Link kopieren").
    // Kamera, Mikrofon, Standort und alles andere bleiben gesperrt.
    const allowed = new Set(['notifications', 'fullscreen', 'clipboard-sanitized-write']);
    contents.session.setPermissionRequestHandler((wc, permission, callback) => callback(allowed.has(permission)));
    contents.session.setPermissionCheckHandler((wc, permission) => allowed.has(permission));
});

// --- Start ---------------------------------------------------------------------------

// Nur eine Instanz zulassen: zwei Kopien teilen sich dasselbe Profil und
// sperren sich gegenseitig die Sitzungsdateien (Chromium meldet dann
// "Unable to create cache"). Ein zweiter Start holt stattdessen das
// vorhandene Fenster nach vorn.
if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', showMain);
    app.on('before-quit', () => { quitting = true; });
    app.on('window-all-closed', () => app.quit());

    app.whenReady().then(() => {
        // Ohne eigenes Menue gelten Electrons unsichtbare Standardkuerzel, und
        // Strg+W beendet die App. Kopieren und Einfuegen brauchen es nicht.
        Menu.setApplicationMenu(null);

        settings = createSettings(path.join(app.getPath('userData'), 'settings.json'));
        deletePending(app.getPath('userData'), settings);
        updater = createUpdater(app, state => {
            sendToMain('update-state', state);
            updateTray();
        });
        notifier = createNotifier({
            icon: APP_ICON,
            getSettings: settings.get,
            accountFor,
            showMain,
            switchTo: id => sendToMain('switch-account', { id })
        });

        createWindow();
        for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(event, redrawOverlay);
        updateTray();
        updater.start();
    });
}
