'use strict';

// Merkt sich, auf welchem Bildschirm und wie gross das Hauptfenster zuletzt war,
// und stellt das beim naechsten Start wieder her. Hintergrund und Alternativen:
// docs/bewertung-2026-12.md
//
// electron wird erst bei Bedarf geladen, damit die Berechnung in den Tests ohne
// Electron-Umgebung importierbar bleibt.

const fs = require('fs');

const DEFAULT_SIZE = { width: 1200, height: 800 };
const SAVE_DELAY_MS = 500;

function isRect(r) {
    return Boolean(r) && ['x', 'y', 'width', 'height'].every(k => Number.isFinite(r[k])) && r.width > 0 && r.height > 0;
}

function sameRect(a, b) {
    return ['x', 'y', 'width', 'height'].every(k => a[k] === b[k]);
}

/**
 * Rechnet den gespeicherten Zustand in Fensteroptionen um.
 *
 * @param {?object} saved    Inhalt der Zustandsdatei
 * @param {Array}   displays screen.getAllDisplays()
 * @returns {{options: object, maximized: boolean, displayMissing: boolean}}
 */
function resolveWindowState(saved, displays) {
    if (!saved || !isRect(saved.bounds) || !isRect(saved.display)) {
        return { options: { ...DEFAULT_SIZE }, maximized: false, displayMissing: false };
    }

    const maximized = saved.maximized === true;
    const display = displays.find(d => sameRect(d.bounds, saved.display));

    // Bildschirm abgesteckt oder umgestellt: auf dem Hauptbildschirm oeffnen,
    // sonst laege das Fenster unsichtbar ausserhalb.
    if (!display) return { options: { ...DEFAULT_SIZE }, maximized, displayMissing: true };

    // In die Arbeitsflaeche einpassen. Wird ein maximiertes Fenster per
    // Win+Umschalt+Pfeil verschoben, kann die gemerkte Normalgroesse noch zum
    // anderen Bildschirm gehoeren.
    const area = display.workArea;
    const width = Math.min(saved.bounds.width, area.width);
    const height = Math.min(saved.bounds.height, area.height);
    const x = Math.min(Math.max(saved.bounds.x, area.x), area.x + area.width - width);
    const y = Math.min(Math.max(saved.bounds.y, area.y), area.y + area.height - height);
    return { options: { x, y, width, height }, maximized, displayMissing: false };
}

function readState(file) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
        return null; // erster Start oder beschaedigte Datei
    }
}

/**
 * Speichert jede Aenderung kurz verzoegert - nicht erst beim Schliessen, denn
 * beim Herunterfahren von Windows kommt das Ereignis nicht verlaesslich an.
 *
 * @param {boolean} waitForUser Fenster steht nur ersatzweise auf dem
 *   Hauptbildschirm: erst speichern, wenn der Benutzer es selbst bewegt.
 */
function trackWindowState(win, file, waitForUser) {
    const { screen } = require('electron');
    let active = !waitForUser;
    let timer = null;

    const save = () => {
        clearTimeout(timer);
        if (!active || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
        const state = {
            bounds: win.getNormalBounds(),
            maximized: win.isMaximized(),
            display: screen.getDisplayMatching(win.getBounds()).bounds
        };
        try {
            fs.writeFileSync(file, JSON.stringify(state));
        } catch (error) {
            console.warn('[fenster] Position konnte nicht gespeichert werden:', error.message);
        }
    };
    const saveSoon = () => {
        clearTimeout(timer);
        timer = setTimeout(save, SAVE_DELAY_MS);
    };

    // will-move und will-resize meldet Electron nur bei Bewegungen von Hand.
    win.on('will-move', () => { active = true; });
    win.on('will-resize', () => { active = true; });
    ['move', 'resize', 'maximize', 'unmaximize'].forEach(name => win.on(name, saveSoon));
    win.on('close', save);
}

module.exports = { resolveWindowState, readState, trackWindowState };
