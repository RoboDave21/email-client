'use strict';

// Native Windows-Benachrichtigungen. Was Gmail an Text hergibt und was nicht,
// steht in der README unter "Benachrichtigungen".

const { extractNewestMessage, truncateForToast, describeFollowUp, trackThread } = require('./notification-text');

// Fuellt die zwei Zeilen, die Windows unter dem Betreff anzeigt.
const MAX_BODY_LENGTH = 80;

// So viele Meldungen bleiben anklickbar. Ohne feste Referenz raeumt die
// Speicherbereinigung das Objekt weg, und ein Klick im Info-Center verpufft.
const MAX_KEPT = 100;

// Mit NOTIFY_DEBUG=1 gestartet, protokolliert der Main-Prozess pro
// Benachrichtigung, welche Quellen was geliefert haben.
const NOTIFY_DEBUG = process.env.NOTIFY_DEBUG === '1';

/** Baut Titel und Text; ohne Electron testbar. */
function composeNotification(payload, history, showPreview = true) {
    const { title = '', gmailBody = '', dom = null } = payload || {};
    const subject = (dom && dom.subject) || '';
    const senderEmail = (dom && dom.senderEmail) || '';
    const listSnippet = (dom && dom.snippet) || '';

    // Gmail gibt den Text der neuesten Nachricht nirgends heraus: das
    // Listen-Snippet beschreibt die *Konversation* und bleibt bei der aeltesten
    // ungelesenen Nachricht stehen. Bei Folge-Nachrichten steht deshalb ein
    // Hinweis statt eines falschen Textes.
    const thread = trackThread(history, senderEmail, subject, listSnippet);
    let source = 'keine';
    let text = '';
    if (thread.isFollowUp) {
        source = 'hinweis';
        text = describeFollowUp(thread.newMessages);
    } else if (showPreview) {
        for (const [name, candidate] of [['gmail-body', gmailBody], ['listen-snippet', listSnippet]]) {
            const extracted = extractNewestMessage(candidate, subject, title);
            if (extracted) {
                source = name;
                text = truncateForToast(extracted, MAX_BODY_LENGTH);
                break;
            }
        }
    }

    const lines = [];
    if (subject && subject !== '(Kein Betreff)') lines.push(`Betreff: ${subject}`);
    if (text && text.trim().toLowerCase() !== subject.trim().toLowerCase()) lines.push(text);

    return { title: senderEmail ? `${title} <${senderEmail}>` : title, body: lines.join('\n'), source };
}

/**
 * @param {object} deps
 * @param {function(): object} deps.getSettings
 * @param {function(Electron.WebContents): ?{id: string, name: string}} deps.accountFor
 * @param {function()} deps.showMain          holt das Hauptfenster nach vorn
 * @param {function(string)} deps.switchTo    wechselt zum Konto
 */
function createNotifier({ icon, getSettings, accountFor, showMain, switchTo }) {
    const { Notification } = require('electron');
    const history = new Map();
    const kept = new Set(); // {notification, accountId}

    // Greift auch, wenn die Meldung aus einem frueheren Programmlauf stammt.
    // Dann ist nicht mehr bekannt, zu welcher Mail sie gehoert.
    if (process.platform === 'win32') {
        Notification.handleActivation(details => {
            if (NOTIFY_DEBUG) console.log('[notify] aktiviert:', details.type, details.arguments);
            showMain();
        });
    }

    return {
        show(sender, payload) {
            const settings = getSettings();
            if (!settings.notifications) return;

            const account = accountFor(sender);
            const { title, body, source } = composeNotification(payload, history, settings.notificationPreview);
            if (NOTIFY_DEBUG) console.log('[notify]', { konto: account && account.id, title, body, source, payload });

            const notification = new Notification({
                title,
                body,
                icon,
                silent: !settings.notificationSound,
                // Ordnet das Info-Center nach Konto.
                ...(account ? { groupId: account.id, groupTitle: account.name } : {})
            });
            const entry = { notification, accountId: account && account.id };
            kept.add(entry);
            if (kept.size > MAX_KEPT) kept.delete(kept.values().next().value);

            notification.on('click', () => {
                kept.delete(entry);
                showMain();
                if (account) switchTo(account.id);
                // Gmail weiss selbst, welche Mail gemeint ist (siehe preload.js).
                if (!sender.isDestroyed()) sender.send('notification-clicked', payload.nid);
            });
            notification.on('failed', (event, error) => {
                kept.delete(entry);
                console.warn('[notify] Windows hat die Meldung abgelehnt:', error);
            });
            notification.show();
        },

        /** Alles gelesen: die Meldungen dieses Kontos aus dem Info-Center nehmen. */
        clearAccount(accountId) {
            for (const entry of kept) {
                if (entry.accountId !== accountId) continue;
                entry.notification.close();
                kept.delete(entry);
            }
        }
    };
}

module.exports = { composeNotification, createNotifier };
