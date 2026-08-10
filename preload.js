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

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// Fallback: Betreff, Absenderadresse und Snippet aus der Mailliste lesen.
function readListRow(senderNameHint) {
    try {
        let rows = Array.from(document.querySelectorAll('div[role="main"] tr.zE'))
            .filter(row => row.offsetParent !== null);

        // Ist gerade eine Konversation geoeffnet, existiert keine sichtbare
        // Liste - dann greift die alte, dokumentweite Suche.
        if (rows.length === 0) rows = Array.from(document.querySelectorAll('tr.zE'));
        if (rows.length === 0) return null;

        let row = rows[0];

        // Nicht blind die oberste ungelesene Zeile nehmen, sondern die des
        // benachrichtigten Absenders, falls vorhanden.
        const hint = (senderNameHint || '').trim().toLowerCase();
        if (hint) {
            const match = rows.find(candidate => {
                const senderCell = candidate.querySelector('.yW');
                return senderCell && (senderCell.textContent || '').toLowerCase().includes(hint);
            });
            if (match) row = match;
        }

        const senderEl = row.querySelector('.zF') || row.querySelector('.yW .zF') || row.querySelector('.yW span[email]');
        const senderEmail = senderEl ? senderEl.getAttribute('email') || '' : '';

        const subjEl = row.querySelector('.bog span') || row.querySelector('.bqe');
        const subject = subjEl ? (subjEl.textContent || '').trim() : '';

        let snippet = '';
        const snipEl = row.querySelector('.y2');
        if (snipEl) snippet = (snipEl.textContent || '').trim();

        if (!snippet || snippet.length < 5) {
            const altEl = row.querySelector('.xT .y2') || row.querySelector('.Zt');
            if (altEl && altEl.parentElement) snippet = (altEl.parentElement.textContent || '').trim();
        }

        return { subject, snippet, senderEmail };
    } catch (e) {
        return null;
    }
}

function optionKeys(options) {
    try {
        return options ? Object.keys(options) : [];
    } catch (e) {
        return [];
    }
}

class CustomNotification {
    constructor(title, options) {
        const gmailBody = options && typeof options.body === 'string' ? options.body : '';
        const gmailOptionKeys = optionKeys(options);

        delay(DOM_SETTLE_MS).then(() => {
            ipcRenderer.send('show-notification', {
                title: title || '',
                gmailBody,
                gmailOptionKeys,
                dom: readListRow(title)
            });
        });
    }
    static get permission() { return 'granted'; }
    static requestPermission(cb) {
        if (cb) cb('granted');
        return Promise.resolve('granted');
    }
    close() {}
    addEventListener() {}
    removeEventListener() {}
}

window.Notification = CustomNotification;
