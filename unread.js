'use strict';

// Ermittelt die Zahl ungelesener Mails aus dem, was preload.js in Gmail abliest.
//
// Der Seitentitel allein taugt nicht: bei geoeffneter Mail steht dort der
// Betreff, und "Rechnung (2)" sah wie zwei ungelesene Mails aus. Vorrang hat
// deshalb der Eintrag "Posteingang" in Gmails Navigation; er ist immer sichtbar
// und zeigt dieselbe Zahl, die auch der Benutzer sieht.

function parseCount(text) {
    // Tausender kommen je nach Sprache als "1.234", "1,234" oder "1 234".
    const match = /\d[\d.,'\u00a0\u202f ]*/.exec(text || '');
    return match ? parseInt(match[0].replace(/\D/g, ''), 10) : null;
}

const UNKNOWN = Object.freeze({ count: 0, navReliable: false });

/**
 * @param {?object} raw   {navFound, navCount, navLabel, hash, title}; null = nicht angemeldet
 * @param {object} previous letzter Zustand dieses Kontos
 * @returns {{count: number, navReliable: boolean}}
 */
function resolveUnread(raw, previous = UNKNOWN) {
    if (!raw) return UNKNOWN;

    const nav = raw.navFound ? (parseCount(raw.navCount) ?? parseCount(raw.navLabel)) : null;
    if (nav !== null) return { count: nav, navReliable: true };

    // Die Navigation hat schon einmal eine Zahl geliefert: keine Zahl heisst null.
    if (raw.navFound && previous.navReliable) return { count: 0, navReliable: true };

    // Ersatzweise der Titel, aber nur in der Posteingangsliste selbst.
    if (/^#inbox\/?$/.test(raw.hash || '')) {
        const inTitle = /\(([\d.,'\u00a0\u202f ]+)\)/.exec(raw.title || '');
        return { count: inTitle ? parseCount(inTitle[1]) || 0 : 0, navReliable: false };
    }

    return { count: previous.count, navReliable: false }; // Mail geoeffnet: letzter Stand
}

/** Beschriftung des 16-Pixel-Symbols in der Taskleiste. */
function overlayLabel(total) {
    if (total <= 0) return '';
    return total > 9 ? '9+' : String(total);
}

function describeTotal(total) {
    if (total <= 0) return 'Gmail Workspace';
    return `Gmail Workspace – ${total.toLocaleString('de-DE')} ungelesen`;
}

module.exports = { parseCount, resolveUnread, overlayLabel, describeTotal };
