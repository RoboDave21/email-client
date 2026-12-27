'use strict';

// Ein Kalenderfenster je Konto. Es wird wiederverwendet, merkt sich seinen Platz
// und nutzt die Sitzung des Kontos, ist also immer richtig angemeldet.

const path = require('path');
const { resolveWindowState, readState, trackWindowState } = require('./window-state');

const windows = new Map(); // Konto-ID -> BrowserWindow

function title(account) {
    return `Kalender – ${account.name}`;
}

/** Die nackte Startseite muss nicht neu geladen werden, ein Termin schon. */
function isCalendarHome(url) {
    return /^\/(calendar(\/u\/\d+)?(\/r)?)?\/?$/.test(new URL(url).pathname);
}

function openCalendar({ account, session, url, icon, mainWindow }) {
    const { BrowserWindow, app, screen } = require('electron');

    const existing = windows.get(account.id);
    if (existing && !existing.isDestroyed()) {
        if (!isCalendarHome(url)) existing.loadURL(url);
        if (existing.isMinimized()) existing.restore();
        existing.show();
        existing.focus();
        return existing;
    }

    const file = path.join(app.getPath('userData'), `window-state-kalender-${account.id}.json`);
    const state = resolveWindowState(readState(file), screen.getAllDisplays());
    if (state.options.x === undefined && mainWindow) {
        // Beim ersten Mal mittig auf dem Bildschirm, auf dem die App gerade liegt.
        const area = screen.getDisplayMatching(mainWindow.getBounds()).workArea;
        state.options.x = Math.round(area.x + (area.width - state.options.width) / 2);
        state.options.y = Math.round(area.y + (area.height - state.options.height) / 2);
    }

    const win = new BrowserWindow({
        ...state.options,
        show: !state.maximized,
        icon,
        title: title(account),
        autoHideMenuBar: true,
        webPreferences: { session, nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    if (state.maximized) win.maximize();
    trackWindowState(win, file, state.displayMissing);

    win.on('page-title-updated', event => event.preventDefault());
    win.on('closed', () => windows.delete(account.id));
    windows.set(account.id, win);
    win.loadURL(url);
    return win;
}

/** Nach Umbenennen den Titel nachziehen, Fenster entfernter Konten schliessen. */
function syncCalendarWindows(accounts) {
    for (const [id, win] of windows) {
        const account = accounts.find(a => a.id === id);
        if (account) win.setTitle(title(account));
        else win.close();
    }
}

module.exports = { openCalendar, syncCalendarWindows, isCalendarHome };
