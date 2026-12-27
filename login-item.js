'use strict';

// "Mit Windows starten". Beruecksichtigt auch eine von Hand in den
// Autostart-Ordner gelegte Verknuepfung, sonst zeigte der Schalter "aus",
// obwohl die App startet.

const fs = require('fs');
const path = require('path');

function startupShortcuts() {
    const { app, shell } = require('electron');
    const dir = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
    try {
        return fs.readdirSync(dir)
            .filter(name => name.toLowerCase().endsWith('.lnk'))
            .map(name => path.join(dir, name))
            .filter(file => {
                try {
                    return shell.readShortcutLink(file).target.toLowerCase() === process.execPath.toLowerCase();
                } catch (e) {
                    return false;
                }
            });
    } catch (e) {
        return [];
    }
}

/** null = nicht verfuegbar (Entwicklungsmodus: es gibt kein installiertes Programm) */
function isAutostartOn() {
    const { app } = require('electron');
    if (!app.isPackaged) return null;
    return app.getLoginItemSettings().executableWillLaunchAtLogin || startupShortcuts().length > 0;
}

async function setAutostart(on) {
    const { app, shell } = require('electron');
    if (!app.isPackaged) return null;
    const shortcuts = startupShortcuts();
    if (on) {
        if (shortcuts.length === 0) app.setLoginItemSettings({ openAtLogin: true });
    } else {
        app.setLoginItemSettings({ openAtLogin: false });
        for (const file of shortcuts) await shell.trashItem(file); // Papierkorb, nicht endgueltig
    }
    return isAutostartOn();
}

module.exports = { isAutostartOn, setAutostart };
