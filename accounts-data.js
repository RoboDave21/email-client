'use strict';

// Sitzungsdaten entfernter Konten. Chromium haelt die Dateien offen, solange die
// App laeuft. Deshalb werden Anmeldung und Speicher sofort geleert, der Ordner
// selbst aber erst beim naechsten Start geloescht.

const fs = require('fs');
const path = require('path');

const VALID_ID = /^acc[_\d]*\d$/;

function partitionsDir(userData) {
    return path.join(userData, 'Partitions');
}

function deletePending(userData, settings) {
    const left = settings.get().pendingDeletes.filter(id => {
        if (!VALID_ID.test(id)) return false;
        try {
            fs.rmSync(path.join(partitionsDir(userData), id), { recursive: true, force: true });
            fs.rmSync(path.join(userData, `window-state-kalender-${id}.json`), { force: true });
            return false;
        } catch (error) {
            console.warn('[konten] Ordner noch nicht loeschbar:', id, error.code);
            return true; // beim naechsten Start erneut
        }
    });
    if (left.length !== settings.get().pendingDeletes.length) settings.set({ pendingDeletes: left });
}

/** Ordner ohne zugehoeriges Konto. */
function findOrphans(userData, accountIds, pendingDeletes) {
    let names = [];
    try {
        names = fs.readdirSync(partitionsDir(userData));
    } catch (e) { /* noch keine Konten */ }
    const known = new Set([...accountIds, ...pendingDeletes]);
    return names.filter(name => VALID_ID.test(name) && !known.has(name));
}

async function removeAccountData(id, settings) {
    if (!VALID_ID.test(id)) return;
    const { session } = require('electron');
    const ses = session.fromPartition(`persist:${id}`);
    // Zuerst vormerken: schlaegt das Leeren fehl, raeumt der naechste Start auf.
    settings.set({ pendingDeletes: [...new Set([...settings.get().pendingDeletes, id])] });
    await ses.clearStorageData();
    await ses.clearCache();
}

module.exports = { VALID_ID, deletePending, findOrphans, removeAccountData };
