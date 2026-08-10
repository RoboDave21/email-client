'use strict';

// Aufbereitung der Vorschautexte fuer die nativen Windows-Benachrichtigungen.
//
// Wichtig: Gmail liefert Vorschautexte HTML-escaped und *einzeilig* - alle
// Zeilenumbrueche der Originalnachricht werden zu Leerzeichen. Zitat-Header
// duerfen deshalb nicht auf "\n" verankert werden, sonst wird der zitierte
// Verlauf eines langen Threads nie abgeschnitten.

const NAMED_ENTITIES = {
    nbsp: ' ',
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    hellip: '…'
};

// Start eines zitierten Bereichs. Bewusst ohne "i"-Flag bei "Am"/"On", weil
// "am"/"on" mitten im Fliesstext sonst falsche Treffer erzeugen.
const QUOTE_MARKERS = [
    // "Am Mo., 10. Aug. 2026 um 13:33 Uhr schrieb David Grbic <x@y.de>:"
    /(^|\s)Am\s.{3,140}?\sschrieb\s.{0,140}?:(\s|$)/,
    // "On Mon, Aug 10, 2026 at 1:33 PM David Grbic <x@y.de> wrote:"
    /(^|\s)On\s.{3,140}?\swrote:(\s|$)/,
    // "David Grbic <x@y.de> schrieb am Mo., 10. Aug. 2026, 13:09:"
    // Es wird ab der Adresse geschnitten - der davor stehende Absendername
    // laesst sich im Deutschen nicht sicher vom Fliesstext trennen (Nomen sind
    // ebenfalls gross geschrieben) und wird weiter unten ueber senderName
    // entfernt.
    /<[^@\s<>]+@[^\s<>]+>\s*(?:schrieb|wrote)\b/i,
    // klassisches Plaintext-Zitat
    /\n\s*>/,
    // "-------- Weitergeleitete Nachricht --------"
    /(^|\n)\s*-{2,}\s*(?:Original|Weitergeleitete|Forwarded)/i,
    // Header-Block einer weitergeleiteten Mail
    /\n\s*(?:Von|From):\s/
];

// Dieselben Header, aber am Textanfang - dann steht die neue Nachricht nicht
// davor und der Header selbst muss weg.
const LEADING_QUOTE_HEADERS = [
    /^Am\s.{3,140}?\sschrieb\s.{0,140}?:\s*/,
    /^On\s.{3,140}?\swrote:\s*/,
    /^[^<>@.!?\n]{0,40}<[^@\s<>]+@[^\s<>]+>\s*(?:schrieb|wrote)\s+(?:am\s)?.{0,140}?:\s*/i
];

function decodeEntities(text) {
    return text
        .replace(/&#(\d+);/g, (match, code) => codePointOrRaw(Number(code), match))
        .replace(/&#x([0-9a-f]+);/gi, (match, code) => codePointOrRaw(parseInt(code, 16), match))
        .replace(/&([a-z]+);/gi, (match, name) => {
            const key = name.toLowerCase();
            return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : match;
        });
}

function codePointOrRaw(code, raw) {
    try {
        return String.fromCodePoint(code);
    } catch (e) {
        return raw;
    }
}

// Index, ab dem der zitierte Verlauf beginnt (-1 = kein Zitat gefunden).
function findQuoteStart(text) {
    let cutAt = -1;

    for (const marker of QUOTE_MARKERS) {
        const match = text.match(marker);
        if (!match || match.index === undefined) continue;

        // Das fuehrende Whitespace des Musters gehoert noch zum Nutztext.
        let index = match.index;
        while (index < text.length && /\s/.test(text[index])) index++;

        if (cutAt === -1 || index < cutAt) cutAt = index;
    }

    return cutAt;
}

function stripLeadingQuoteHeader(text) {
    for (const header of LEADING_QUOTE_HEADERS) {
        const stripped = text.replace(header, '');
        if (stripped !== text) return stripped.trim();
    }
    return text;
}

/**
 * Reduziert einen Gmail-Vorschautext auf den Text der neuesten Nachricht.
 *
 * @param {string} text       Rohtext (Atom-Summary, Notification-Body oder Listen-Snippet)
 * @param {string} subject    Betreff, falls er dem Text vorangestellt ist
 * @param {string} senderName Absendername, den Gmail teilweise anhaengt
 * @returns {string}
 */
function extractNewestMessage(text, subject, senderName) {
    if (!text || typeof text !== 'string') return '';

    let cleaned = decodeEntities(text)
        .replace(/\r\n?/g, '\n')
        .replace(/[\u00a0\u200b]/g, ' ')
        .trim();

    // Gmail stellt Listen-Snippets einen Gedankenstrich voran ("- Text...").
    cleaned = cleaned.replace(/^[-–—]\s*/, '').trim();

    if (subject) {
        const trimmedSubject = subject.trim();
        if (trimmedSubject && cleaned.toLowerCase().startsWith(trimmedSubject.toLowerCase())) {
            cleaned = cleaned
                .substring(trimmedSubject.length)
                .replace(/^[\s\-–—:]+/, '')
                .trim();
        }
    }

    // Verschachtelte Header am Anfang abtragen, bevor geschnitten wird.
    for (let i = 0; i < 3; i++) {
        const stripped = stripLeadingQuoteHeader(cleaned);
        if (stripped === cleaned) break;
        cleaned = stripped;
    }

    const cutAt = findQuoteStart(cleaned);
    if (cutAt > 0) cleaned = cleaned.substring(0, cutAt).trim();

    cleaned = cleaned
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{2,}/g, '\n')
        .trim();

    if (senderName) {
        const escaped = senderName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        cleaned = cleaned.replace(new RegExp('\\s*' + escaped + '\\s*$', 'i'), '').trim();
    }

    // Gmail haengt an gekuerzte Snippets Auslassungspunkte an.
    return cleaned.replace(/\s*(?:…|\.\.\.)$/, '').trim();
}

/**
 * Kuerzt auf die maximale Toast-Laenge, ohne mitten im Wort zu schneiden.
 */
function truncateForToast(text, maxLength) {
    if (!text || text.length <= maxLength) return text || '';

    const slice = text.substring(0, maxLength);
    const lastSpace = slice.lastIndexOf(' ');
    const base = lastSpace > maxLength * 0.6 ? slice.substring(0, lastSpace) : slice;

    return base.replace(/[\s,;:.\-–—]+$/, '') + '…';
}

const THREAD_HISTORY_LIMIT = 50;

/**
 * Merkt sich pro Thread das zuletzt gesehene Listen-Snippet.
 *
 * Gmail aktualisiert dieses Snippet erst, wenn der Thread gelesen wird. Kommt
 * eine Benachrichtigung mit unveraendertem Snippet, ist es eine Folge-Nachricht
 * in einem noch ungelesenen Thread - der angezeigte Text gehoert dann zu einer
 * aelteren Nachricht und darf nicht verwendet werden.
 *
 * @param {Map} history   Zustand ueber alle Threads (lebt im Main-Prozess)
 * @param {string} senderEmail
 * @param {string} subject
 * @param {string} snippet aktuelles Listen-Snippet
 * @returns {{isFollowUp: boolean, newMessages: number}}
 */
function trackThread(history, senderEmail, subject, snippet) {
    const key = (senderEmail || '').toLowerCase() + '|' + (subject || '').toLowerCase();
    const previous = history.get(key);

    // Ohne Snippet laesst sich nichts vergleichen - dann nicht als Folge-
    // Nachricht behandeln, sonst verschwindet der Text grundlos.
    const isFollowUp = Boolean(snippet) && Boolean(previous) && previous.snippet === snippet;
    const newMessages = isFollowUp ? previous.newMessages + 1 : 1;

    if (!history.has(key) && history.size >= THREAD_HISTORY_LIMIT) {
        history.delete(history.keys().next().value);
    }
    history.set(key, { snippet, newMessages });

    return { isFollowUp, newMessages };
}

/**
 * Hinweistext fuer Folge-Nachrichten, deren Inhalt Gmail nicht herausgibt.
 */
function describeFollowUp(newMessages) {
    return newMessages + '. neue Nachricht in diesem Thread';
}

module.exports = { extractNewestMessage, truncateForToast, trackThread, describeFollowUp };
