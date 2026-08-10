'use strict';

// Stille Aktualisierung: im Hintergrund prüfen, im Hintergrund laden, beim
// nächsten Beenden installieren. Bewusst ohne jeden Dialog - dass man ständig
// Update-Meldungen wegklicken muss, war der Grund, WebCatalog zu ersetzen.
//
// electron-updater wird erst bei Bedarf geladen, damit die Datei auch ohne
// Electron-Umgebung importierbar bleibt.

const FIRST_CHECK_DELAY_MS = 20 * 1000; // den Programmstart nicht ausbremsen
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // danach alle sechs Stunden

/**
 * @param {Electron.App} app
 * @returns {?NodeJS.Timeout} Timer der wiederkehrenden Prüfung, null wenn inaktiv
 */
function startAutoUpdates(app) {
    // Im Entwicklungsmodus gibt es keine installierte Version zum Ersetzen.
    if (!app.isPackaged) {
        console.log('[update] Entwicklungsmodus - Aktualisierung übersprungen.');
        return null;
    }

    let autoUpdater;
    try {
        ({ autoUpdater } = require('electron-updater'));
    } catch (error) {
        console.warn('[update] electron-updater nicht verfügbar:', error.message);
        return null;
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

    autoUpdater.on('update-available', info => {
        console.log(`[update] Version ${info.version} gefunden, wird geladen.`);
    });

    autoUpdater.on('update-downloaded', info => {
        console.log(`[update] Version ${info.version} liegt bereit und wird beim Beenden installiert.`);
    });

    // Kein Netz, noch kein Release, Serverfehler: alles kein Grund, den Benutzer
    // zu behelligen. Ohne Handler wuerde Electron den Fehler als unbehandelt
    // melden; die Ausgabe uebernimmt der Logger oben.
    autoUpdater.on('error', () => {});

    const check = () => {
        // Der Fehler wird bereits ueber den Logger gemeldet; hier nur schlucken,
        // damit kein unbehandeltes Promise entsteht.
        autoUpdater.checkForUpdates().catch(() => {});
    };

    setTimeout(check, FIRST_CHECK_DELAY_MS);
    return setInterval(check, CHECK_INTERVAL_MS);
}

module.exports = { startAutoUpdates };
