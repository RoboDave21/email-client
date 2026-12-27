// Laeuft in jeder Gmail-Ansicht, ohne Node (Sandbox): hier laesst sich nur
// 'electron' laden, keine eigenen Module.
const { ipcRenderer } = require('electron');

// Gmail gibt im Notification-Objekt nur den Betreff mit, keinen Nachrichtentext.
// Das Snippet der Mailliste (".y2") beschreibt wiederum die *Konversation*: es
// bleibt bei der aeltesten ungelesenen Nachricht stehen, solange diese ungelesen
// ist. In einem Thread mit mehreren ungelesenen Mails ist es damit systematisch
// falsch - der Main-Prozess erkennt das und zeigt dann einen Hinweis statt des
// falschen Textes.
//
// Auch Gmails Atom-Feed hilft nicht: er zaehlt und beschreibt ebenfalls
// Konversationen (fullcount 1 und view=conv bei drei ungelesenen Nachrichten).

const DOM_SETTLE_MS = 250; // Gmail Zeit geben, die Liste zu aktualisieren
const UNREAD_POLL_MS = 2000;
const CLICK_SETTLE_MS = 800; // so lange darf Gmail zum Oeffnen der Mail brauchen
const MAX_KEPT = 100;

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function unreadRows() {
    const rows = Array.from(document.querySelectorAll('div[role="main"] tr.zE'))
        .filter(row => row.offsetParent !== null);
    // Ist gerade eine Konversation geoeffnet, existiert keine sichtbare
    // Liste - dann greift die alte, dokumentweite Suche.
    return rows.length ? rows : Array.from(document.querySelectorAll('tr.zE'));
}

function rowSubject(row) {
    const el = row.querySelector('.bog span') || row.querySelector('.bqe');
    return el ? (el.textContent || '').trim() : '';
}

function rowSenderEmail(row) {
    const el = row.querySelector('.zF') || row.querySelector('.yW span[email]');
    return el ? el.getAttribute('email') || '' : '';
}

// Betreff, Absenderadresse und Snippet aus der Mailliste lesen.
function readListRow(senderNameHint) {
    try {
        const rows = unreadRows();
        if (rows.length === 0) return null;

        // Nicht blind die oberste ungelesene Zeile nehmen, sondern die des
        // benachrichtigten Absenders, falls vorhanden.
        const hint = (senderNameHint || '').trim().toLowerCase();
        const row = (hint && rows.find(candidate => {
            const senderCell = candidate.querySelector('.yW');
            return senderCell && (senderCell.textContent || '').toLowerCase().includes(hint);
        })) || rows[0];

        const snipEl = row.querySelector('.y2');
        let snippet = snipEl ? (snipEl.textContent || '').trim() : '';
        if (snippet.length < 5) {
            const altEl = row.querySelector('.Zt');
            if (altEl && altEl.parentElement) snippet = (altEl.parentElement.textContent || '').trim();
        }

        return { subject: rowSubject(row), snippet, senderEmail: rowSenderEmail(row) };
    } catch (e) {
        return null;
    }
}

// --- Benachrichtigungen ------------------------------------------------------

const kept = new Map(); // nid -> {instance, dom}
let nextId = 1;

class CustomNotification extends EventTarget {
    constructor(title, options) {
        super();
        this.title = title || '';
        this.body = options && typeof options.body === 'string' ? options.body : '';
        this.tag = (options && options.tag) || '';
        this.data = options ? options.data : null;
        this.onclick = null;
        this.onclose = null;
        this.onerror = null;
        this.onshow = null;

        const nid = nextId++;
        delay(DOM_SETTLE_MS).then(() => {
            const dom = readListRow(this.title);
            kept.set(nid, { instance: this, dom });
            if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value);
            ipcRenderer.send('show-notification', { nid, title: this.title, gmailBody: this.body, dom });
        });
    }
    static get permission() { return 'granted'; }
    static requestPermission(cb) {
        if (cb) cb('granted');
        return Promise.resolve('granted');
    }
    close() {}
}

window.Notification = CustomNotification;

// Klick auf die Windows-Meldung: zuerst Gmails eigenen Handler ausfuehren, der
// kennt die gemeinte Mail genau. Tut sich daraufhin nichts, wird die Zeile mit
// demselben Betreff und Absender geoeffnet - nie einfach die oberste.
ipcRenderer.on('notification-clicked', async (event, nid) => {
    const entry = kept.get(nid);
    if (!entry) return;
    kept.delete(nid);

    const before = location.href;
    try {
        const click = new Event('click', { cancelable: true });
        entry.instance.dispatchEvent(click);
        if (typeof entry.instance.onclick === 'function') entry.instance.onclick.call(entry.instance, click);
    } catch (e) {
        console.warn('[notify] Gmails Klick-Handler ist fehlgeschlagen:', e);
    }

    await delay(CLICK_SETTLE_MS);
    if (location.href !== before || !entry.dom) return;
    const row = unreadRows().find(candidate =>
        rowSubject(candidate) === entry.dom.subject && rowSenderEmail(candidate) === entry.dom.senderEmail);
    if (row) row.click();
});

// --- Zahl der ungelesenen Mails ----------------------------------------------
// Hier wird nur abgelesen, die Auswertung steht in unread.js.

function readUnread() {
    if (location.hostname !== 'mail.google.com') return null; // Anmeldeseite
    const link = document.querySelector('a.n0[href$="#inbox"], .aim a[href$="#inbox"]');
    const entry = link && link.closest('.aim, .TO');
    const badge = entry && entry.querySelector('.bsU');
    return {
        navFound: Boolean(link),
        navCount: badge ? badge.textContent : '',
        navLabel: link ? link.getAttribute('aria-label') || '' : '',
        hash: location.hash,
        title: document.title
    };
}

if (window.top === window) {
    let lastSent;
    const report = () => {
        const raw = readUnread();
        const key = JSON.stringify(raw);
        if (key === lastSent) return;
        lastSent = key;
        ipcRenderer.send('unread-raw', raw);
    };
    setInterval(report, UNREAD_POLL_MS);
}
