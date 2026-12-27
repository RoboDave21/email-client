'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { resolveUnread, overlayLabel, describeTotal } = require('../unread');
const { sanitize, createSettings } = require('../settings-store');
const { deletePending, findOrphans } = require('../accounts-data');
const { createUpdater } = require('../auto-update');
const { composeNotification } = require('../notifications');
const { classifyUrl } = require('../link-policy');
const { isCalendarHome } = require('../child-windows');
const { buildTemplate } = require('../context-menu');

const nav = (navCount, rest = {}) => ({ navFound: true, navCount, navLabel: '', hash: '#inbox', title: '', ...rest });
const ohneNav = (hash, title) => ({ navFound: false, navCount: '', navLabel: '', hash, title });
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gw-test-'));

const tests = {
    // --- Zähler ---
    'Zahl kommt aus der Navigation, auch mit Tausenderpunkt': () => {
        assert.strictEqual(resolveUnread(nav('12')).count, 12);
        assert.strictEqual(resolveUnread(nav('1.234')).count, 1234);
        assert.strictEqual(resolveUnread(nav('', { navLabel: 'Posteingang 7 ungelesen' })).count, 7);
    },
    'Betreff mit Klammerzahl verfälscht den Zähler nicht': () => {
        const vorher = resolveUnread(nav('5'));
        assert.strictEqual(resolveUnread(nav('5', { hash: '#inbox/abc', title: 'Rechnung (2) - a@b.at - Gmail' }), vorher).count, 5);
        assert.strictEqual(resolveUnread(ohneNav('#inbox/abc', 'Angebot (2026) - a@b.at'), { count: 5, navReliable: false }).count, 5);
    },
    'keine Zahl in der Navigation heißt alles gelesen': () => {
        assert.strictEqual(resolveUnread(nav('', { hash: '#inbox/abc' }), { count: 3, navReliable: true }).count, 0);
    },
    'ohne Navigation zählt der Titel der Posteingangsliste': () => {
        assert.strictEqual(resolveUnread(ohneNav('#inbox', 'Posteingang (1.234) - a@b.at - Gmail')).count, 1234);
        assert.strictEqual(resolveUnread(ohneNav('#inbox', 'Posteingang - a@b.at - Gmail'), { count: 4, navReliable: false }).count, 0);
    },
    'abgemeldetes Konto zählt nicht': () => {
        assert.strictEqual(resolveUnread(null, { count: 9, navReliable: true }).count, 0);
    },
    'Taskleisten-Symbol zeigt bis 9, darüber 9+': () => {
        assert.deepStrictEqual([0, 1, 9, 10, 500].map(overlayLabel), ['', '1', '9', '9+', '9+']);
        assert.strictEqual(describeTotal(1234), 'Gmail Workspace – 1.234 ungelesen');
        assert.strictEqual(describeTotal(0), 'Gmail Workspace');
    },

    // --- Einstellungen und Kontodaten ---
    'Einstellungen überstehen Neustart und beschädigte Datei': () => {
        const file = path.join(tempDir(), 'settings.json');
        createSettings(file).set({ closeToTray: true });
        assert.strictEqual(createSettings(file).get().closeToTray, true);
        fs.writeFileSync(file, '{kaputt');
        assert.deepStrictEqual(createSettings(file).get(), sanitize(null));
        assert.strictEqual(sanitize({ notifications: 'ja', fremd: 1 }).notifications, true);
        assert.strictEqual('fremd' in sanitize({ fremd: 1 }), false);
    },
    'nur vorgemerkte Kontoordner werden gelöscht': () => {
        const dir = tempDir();
        for (const id of ['acc1', 'acc_123', 'acc_456']) fs.mkdirSync(path.join(dir, 'Partitions', id), { recursive: true });
        fs.writeFileSync(path.join(dir, 'wichtig.txt'), 'x');
        const settings = createSettings(path.join(dir, 'settings.json'));
        assert.deepStrictEqual(findOrphans(dir, ['acc1'], []), ['acc_123', 'acc_456']);
        settings.set({ pendingDeletes: ['acc_123', '../wichtig.txt', '..', ''] });
        deletePending(dir, settings);
        assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'Partitions')).sort(), ['acc1', 'acc_456']);
        assert.ok(fs.existsSync(path.join(dir, 'wichtig.txt')));
        assert.deepStrictEqual(settings.get().pendingDeletes, []);
    },

    // --- Updates ---
    'Update durchläuft prüfen, laden, bereit und installiert erst dann': () => {
        const fake = new EventEmitter();
        const calls = [];
        fake.checkForUpdates = () => { calls.push('check'); return Promise.resolve(); };
        fake.quitAndInstall = (...args) => calls.push(['install', ...args]);
        const seen = [];
        const updater = createUpdater({ isPackaged: true }, s => seen.push(s.status), fake);
        assert.strictEqual(updater.install(), false);
        updater.check();
        fake.emit('checking-for-update');
        fake.emit('update-available', { version: '2.0.0' });
        updater.check(); // läuft schon, darf nicht doppelt laden
        fake.emit('download-progress', { percent: 41.7 });
        assert.strictEqual(updater.getState().percent, 41);
        fake.emit('update-downloaded', { version: '2.0.0' });
        fake.emit('error', new Error('kein Netz')); // späterer Fehler ändert nichts
        fake.emit('update-available', { version: '2.0.0' });
        assert.strictEqual(updater.getState().status, 'ready');
        assert.strictEqual(updater.install(), true);
        assert.deepStrictEqual(calls, ['check', ['install', true, true]]);
        assert.deepStrictEqual(seen, ['checking', 'downloading', 'downloading', 'ready']);
    },
    'fehlgeschlagene Prüfung wird sichtbar': () => {
        const fake = new EventEmitter();
        const updater = createUpdater({ isPackaged: true }, () => {}, fake);
        fake.emit('error', new Error('kein Netz'));
        assert.strictEqual(updater.getState().status, 'error');
    },

    // --- Benachrichtigungen ---
    'Meldung enthält Absender, Betreff und Vorschau': () => {
        const payload = { title: 'Eva', gmailBody: 'Termin', dom: { subject: 'Termin', senderEmail: 'eva@x.at', snippet: 'Passt dir Montag?' } };
        const n = composeNotification(payload, new Map());
        assert.strictEqual(n.title, 'Eva <eva@x.at>');
        assert.strictEqual(n.body, 'Betreff: Termin\nPasst dir Montag?');
        assert.strictEqual(composeNotification(payload, new Map(), false).body, 'Betreff: Termin');
    },

    // --- Links, Kalender, Menü ---
    'Google-Seiten mit fremdem Inhalt gehen in den Browser': () => {
        for (const url of ['https://sites.google.com/view/x', 'https://script.google.com/macros/s/x/exec',
            'https://n-abc.script.googleusercontent.com/x', 'https://docs.google.com/forms/d/x', 'https://meet.google.com/abc',
            'https://www.google.com/search?q=x']) {
            assert.strictEqual(classifyUrl(url).action, 'extern', url);
        }
        for (const url of ['https://docs.google.com/document/d/x', 'https://drive.google.com/file/d/x', 'https://www.google.com/accounts/x']) {
            assert.strictEqual(classifyUrl(url).action, 'intern', url);
        }
    },
    'Kalender wird erkannt, Termine laden neu': () => {
        assert.strictEqual(classifyUrl('https://calendar.google.com/calendar/u/0/r').action, 'kalender');
        assert.strictEqual(classifyUrl('https://www.google.com/calendar/event?eid=x').action, 'kalender');
        assert.ok(isCalendarHome('https://calendar.google.com/') && isCalendarHome('https://calendar.google.com/calendar/u/0/r'));
        assert.ok(!isCalendarHome('https://calendar.google.com/calendar/event?eid=x'));
    },
    'Rechtsklick bietet Passendes an': () => {
        const labels = params => buildTemplate(params, {}).map(i => i.label || '-');
        assert.deepStrictEqual(labels({ selectionText: 'x' }), ['Kopieren']);
        assert.deepStrictEqual(labels({}), []);
        assert.deepStrictEqual(labels({ linkURL: 'https://x.at' }), ['Link im Browser öffnen', 'Link kopieren']);
        assert.deepStrictEqual(labels({ linkURL: 'javascript:alert(1)' }), []);
        assert.strictEqual(labels({ isEditable: true, misspelledWord: 'Haus', dictionarySuggestions: ['Haus'] })[0], 'Haus');
    }
};

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
    try {
        run();
        console.log('  ok   ' + name);
    } catch (error) {
        failed++;
        console.log('  FAIL ' + name + '\n' + error.stack);
    }
}
console.log(`\n${Object.keys(tests).length - failed}/${Object.keys(tests).length} Tests bestanden`);
process.exit(failed ? 1 : 0);
