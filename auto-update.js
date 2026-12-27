'use strict';

// Aktualisierung ohne Dialoge: im Hintergrund prüfen und laden. Installiert wird
// beim Beenden oder sofort über den Update-Knopf. Dass man ständig
// Update-Meldungen wegklicken muss, war der Grund, WebCatalog zu ersetzen.
//
// electron-updater wird erst bei Bedarf geladen, damit die Datei auch ohne
// Electron-Umgebung importierbar bleibt.

const FIRST_CHECK_DELAY_MS = 20 * 1000; // den Programmstart nicht ausbremsen
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // danach alle sechs Stunden

/**
 * @param {Electron.App} app
 * @param {function(object)} onChange bekommt bei jeder Änderung den Zustand
 * @param {object} [updater] nur für Tests: Ersatz für electron-updater
 *
 * Zustand: status = idle | checking | current | downloading | ready | error | off
 */
function createUpdater(app, onChange, updater) {
    const state = { status: 'idle', version: null, percent: 0, checkedAt: null };
    const update = changes => {
        Object.assign(state, changes);
        onChange({ ...state });
    };
    const api = {
        getState: () => ({ ...state }),
        check: () => {},
        install: () => false,
        start: () => {}
    };

    // Im Entwicklungsmodus gibt es keine installierte Version zum Ersetzen.
    if (!app.isPackaged && !updater) {
        console.log('[update] Entwicklungsmodus - Aktualisierung übersprungen.');
        state.status = 'off';
        return api;
    }

    let autoUpdater = updater;
    try {
        if (!autoUpdater) ({ autoUpdater } = require('electron-updater'));
    } catch (error) {
        console.warn('[update] electron-updater nicht verfügbar:', error.message);
        state.status = 'off';
        return api;
    }

    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;

    // electron-updater haengt bei HTTP-Fehlern die kompletten Antwort-Header an
    // die Meldung. Fuer das Protokoll reicht die erste Zeile.
    const kurz = wert => String(wert && wert.message ? wert.message : wert).split('\n')[0].trim().substring(0, 200);
    autoUpdater.logger = {
        info: wert => console.log('[update]', kurz(wert)),
        warn: wert => console.warn('[update]', kurz(wert)),
        error: wert => console.warn('[update]', kurz(wert)),
        debug: () => {}
    };

    // Ein fertig geladenes Update bleibt "ready", auch wenn eine spätere Prüfung
    // nichts Neues findet oder ohne Netz scheitert.
    const unlessReady = changes => {
        if (state.status !== 'ready') update(changes);
    };
    autoUpdater.on('checking-for-update', () => unlessReady({ status: 'checking' }));
    autoUpdater.on('update-not-available', () => unlessReady({ status: 'current', checkedAt: Date.now() }));
    autoUpdater.on('update-available', info => {
        if (state.status === 'ready' && state.version === info.version) return;
        update({ status: 'downloading', version: info.version, percent: 0, checkedAt: Date.now() });
    });
    autoUpdater.on('download-progress', progress => {
        const percent = Math.floor(progress.percent || 0);
        if (state.status === 'downloading' && percent !== state.percent) update({ percent });
    });
    autoUpdater.on('update-downloaded', info => update({ status: 'ready', version: info.version, percent: 100 }));
    // Die Meldung selbst uebernimmt der Logger oben.
    autoUpdater.on('error', () => unlessReady({ status: 'error', checkedAt: Date.now() }));

    api.check = () => {
        if (state.status === 'checking' || state.status === 'downloading') return;
        // Der Fehler kommt bereits als Ereignis an; hier nur schlucken, damit
        // kein unbehandeltes Promise entsteht.
        Promise.resolve(autoUpdater.checkForUpdates()).catch(() => {});
    };
    api.install = () => {
        if (state.status !== 'ready') return false;
        autoUpdater.quitAndInstall(true, true); // ohne Installer-Fenster, danach neu starten
        return true;
    };
    api.start = () => {
        setTimeout(api.check, FIRST_CHECK_DELAY_MS);
        setInterval(api.check, CHECK_INTERVAL_MS);
    };
    return api;
}

module.exports = { createUpdater };
