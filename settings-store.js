'use strict';

// Einstellungen, die der Main-Prozess braucht (settings.json im Profilordner).
// Konten und Theme-Wahl liegen weiterhin im localStorage des Hauptfensters.

const fs = require('fs');

const DEFAULTS = Object.freeze({
    closeToTray: false,
    notifications: true,
    notificationSound: true,
    notificationPreview: true
});

function sanitize(raw) {
    const clean = { ...DEFAULTS };
    for (const key of Object.keys(DEFAULTS)) {
        if (raw && typeof raw[key] === 'boolean') clean[key] = raw[key];
    }
    // Kontoordner, die beim naechsten Start geloescht werden (accounts-data.js).
    clean.pendingDeletes = raw && Array.isArray(raw.pendingDeletes)
        ? raw.pendingDeletes.filter(id => typeof id === 'string')
        : [];
    return clean;
}

function createSettings(file) {
    let values;
    try {
        values = sanitize(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (e) {
        values = sanitize(null); // erster Start oder beschaedigte Datei
    }

    return {
        get: () => ({ ...values }),
        set(changes) {
            values = sanitize({ ...values, ...changes });
            try {
                fs.writeFileSync(file, JSON.stringify(values, null, 2));
            } catch (error) {
                console.warn('[einstellungen] Speichern fehlgeschlagen:', error.message);
            }
            return { ...values };
        }
    };
}

module.exports = { DEFAULTS, sanitize, createSettings };
