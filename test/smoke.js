'use strict';

// Probelauf mit der echten App: npm run smoke
// Wird per "electron -r" vor main.js geladen, nutzt ein leeres Wegwerf-Profil
// und zeigt keine echten Benachrichtigungen. SMOKE_SHOTS=<ordner> speichert Bilder.

const { app, BrowserWindow, Notification, ipcMain, nativeImage, nativeTheme, session, webContents } = require('electron');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Profile frueherer Laeufe aufraeumen: Windows gibt sie erst nach dem Ende frei.
for (const name of fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('gw-smoke-'))) {
    try { fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true }); } catch (e) { /* noch in Benutzung */ }
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-smoke-'));
app.setPath('userData', profile);
fs.mkdirSync(path.join(profile, 'Partitions', 'acc_999'), { recursive: true }); // Rest eines entfernten Kontos

const toasts = [];
Notification.prototype.show = function () { toasts.push(this); };
Notification.prototype.close = function () { this.wasClosed = true; };

// Nur die Testwerte zaehlen: die echten Ansichten melden "nicht angemeldet" und
// wuerden sie zu einem zufaelligen Zeitpunkt ueberschreiben.
const originalOn = ipcMain.on.bind(ipcMain);
ipcMain.on = (channel, fn) => originalOn(channel, channel === 'unread-raw' ? (e, raw) => { if (e.test) fn(e, raw); } : fn);

const problems = [];
process.on('uncaughtException', e => problems.push(e.stack));
process.on('unhandledRejection', e => problems.push(String(e && e.stack || e)));

const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(check, what, ms = 8000) {
    for (const end = Date.now() + ms; Date.now() < end; await wait(50)) if (await check()) return;
    throw new Error('Zeit abgelaufen: ' + what);
}
const guests = () => webContents.getAllWebContents().filter(c => c.getType() === 'webview');
const overlays = [];
const taskbar = require('../taskbar-overlay');
const setOverlay = taskbar.setOverlay;
taskbar.setOverlay = (win, dataUrl, text) => overlays.push({ icon: dataUrl && nativeImage.createFromDataURL(dataUrl), text, native: setOverlay(win, dataUrl, text) });

const steps = {
    async 'Start: zwei Konten, kein Fehler'(ctx) {
        await until(() => BrowserWindow.getAllWindows().length === 1, 'Hauptfenster');
        ctx.main = BrowserWindow.getAllWindows()[0];
        ctx.main.webContents.on('console-message', e => { if (e.level === 'error') problems.push('Oberfläche: ' + e.message); });
        ctx.js = code => ctx.main.webContents.executeJavaScript(code, true);
        ctx.shot = async name => {
            if (!process.env.SMOKE_SHOTS) return;
            await wait(450);
            fs.writeFileSync(path.join(process.env.SMOKE_SHOTS, name + '.png'), (await ctx.main.webContents.capturePage()).toPNG());
        };
        await until(() => guests().length === 2, 'Gmail-Ansichten');
    },
    // Schlaegt an, falls ein neues Electron den Startschalter nicht mehr kennt.
    async 'DNS: Windows löst Namen auf, nicht Chromium selbst'() {
        const file = path.join(profile, 'netlog.json');
        const { netLog } = session.defaultSession;
        await netLog.startLogging(file);
        await session.defaultSession.resolveHost('gw-probe.invalid', { cacheUsage: 'disallowed' }).catch(() => {});
        await netLog.stopLogging();
        const { constants, events } = JSON.parse(fs.readFileSync(file, 'utf8'));
        const count = name => events.filter(e => e.type === constants.logEventTypes[name]).length;
        assert.ok(count('HOST_RESOLVER_SYSTEM_TASK') > 0, 'Windows wurde nicht gefragt');
        assert.ok('HOST_RESOLVER_DNS_TASK' in constants.logEventTypes, 'Ereignis umbenannt, Test anpassen');
        assert.strictEqual(count('HOST_RESOLVER_DNS_TASK'), 0, 'Chromium fragt den Router selbst');
    },
    async 'Einstellungen: öffnen und schließen lädt Gmail nicht neu'(ctx) {
        const before = guests().map(g => g.id).join();
        await ctx.js(`document.getElementById('btn-settings').click()`);
        await until(() => ctx.js(`document.getElementById('app-version').textContent.includes('.')`), 'Version');
        for (const name of ['allgemein', 'konten', 'meldungen', 'tasten', 'updates']) {
            await ctx.js(`document.querySelector('#settings-nav [data-section="${name}"]').click()`);
            assert.strictEqual(await ctx.js(`document.querySelectorAll('#settings-main section:not([hidden])').length`), 1);
            await ctx.shot('einstellungen-' + name);
        }
        await ctx.js(`document.getElementById('btn-close-settings').click()`);
        assert.ok(await ctx.js(`document.getElementById('settings-page').hidden`));
        assert.strictEqual(guests().map(g => g.id).join(), before);
    },
    async 'Zähler: Seitenleiste, Taskleiste und Fenstertitel'(ctx) {
        const raw = count => ({ navFound: true, navCount: count, navLabel: '', hash: '#inbox', title: '' });
        const [a, b] = guests();
        ipcMain.emit('unread-raw', { sender: a, test: true }, raw('7'));
        ipcMain.emit('unread-raw', { sender: b, test: true }, raw('1.234'));
        await until(() => overlays.some(o => o.icon && /1\.241/.test(o.text)), 'Symbol in der Taskleiste');
        // Nur so bleibt die Zahl scharf: Originalgröße und direkter Weg zu Windows.
        assert.strictEqual(overlays.at(-1).icon.getSize().width, taskbar.overlaySize());
        assert.ok(taskbar.isNativeAvailable(), 'koffi lädt nicht');
        console.log(`       Symbol ${taskbar.overlaySize()} px, direkter Weg: ${overlays.at(-1).native ? 'ja' : 'nein'}`);
        assert.match(ctx.main.getTitle(), /1\.241 ungelesen/);
        const labels = await ctx.js(`[...document.querySelectorAll('.badge')].map(b => b.innerText).sort().join()`);
        assert.strictEqual(labels, '7,99+');
        if (process.env.SMOKE_SHOTS) fs.writeFileSync(path.join(process.env.SMOKE_SHOTS, 'taskleiste.png'), overlays.at(-1).icon.toPNG());
        await ctx.shot('zaehler');
    },
    async 'Benachrichtigung: Klick landet beim richtigen Konto und bei Gmail'(ctx) {
        const guest = guests().at(-1);
        await until(() => !guest.isLoading(), 'Ansicht geladen', 20000);
        await guest.executeJavaScript(`window.geklickt = 0; new Notification('Eva', { body: 'Termin' }).onclick = () => { window.geklickt++; }; 1`);
        await until(() => toasts.length === 1, 'Meldung');
        assert.match(toasts[0].groupId, /^acc/);
        toasts[0].emit('click', {});
        await until(() => guest.executeJavaScript('window.geklickt === 1'), 'Klick bei Gmail');
        const active = await ctx.js(`document.querySelector('.gmail-view.active').getWebContentsId()`);
        assert.strictEqual(active, guest.id);
        // Alles gelesen: übrige Meldungen verschwinden aus dem Info-Center.
        await guest.executeJavaScript(`new Notification('Eva', { body: 'Zweite' }); 1`);
        await until(() => toasts.length === 2, 'zweite Meldung');
        const count = navCount => ({ navFound: true, navCount, navLabel: '', hash: '#inbox', title: '' });
        ipcMain.emit('unread-raw', { sender: guest, test: true }, count('3'));
        ipcMain.emit('unread-raw', { sender: guest, test: true }, count(''));
        assert.ok(toasts[1].wasClosed);
    },
    async 'Kalender: ein Fenster je Konto, Theme-Wechsel ohne Fehler'(ctx) {
        for (let i = 0; i < 2; i++) {
            await guests()[0].executeJavaScript(`window.open('https://calendar.google.com/', '_blank'); 1`, true);
            await wait(400);
        }
        const others = BrowserWindow.getAllWindows().filter(w => w !== ctx.main);
        assert.strictEqual(others.length, 1);
        assert.match(others[0].getTitle(), /^Kalender – /);
        nativeTheme.themeSource = 'dark';
        await wait(200);
        nativeTheme.themeSource = 'light';
        await wait(200);
        app.emit('second-instance');
        await wait(200);
        others[0].close();
    },
    async 'Tastenkürzel: Konto wechseln, Strg+W beendet nicht'(ctx) {
        const press = async (keyCode, modifiers = ['control']) => {
            ctx.main.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
            ctx.main.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
            await wait(200);
        };
        const active = () => ctx.js(`[...document.querySelectorAll('.accounts-list .account-item')].findIndex(e => e.classList.contains('active'))`);
        await ctx.js(`document.getElementById('btn-settings').focus()`);
        await press('2');
        assert.strictEqual(await active(), 1);
        await press('1');
        assert.strictEqual(await active(), 0);
        await press('Tab');
        assert.strictEqual(await active(), 1);
        await press('w');
        assert.ok(!ctx.main.isDestroyed());
    },
    async 'Update-Knopf erscheint, sobald ein Update bereitliegt'(ctx) {
        ctx.main.webContents.send('update-state', { status: 'ready', version: '9.9.9', percent: 100, checkedAt: Date.now() });
        await until(() => ctx.js(`!document.getElementById('btn-update').hidden`), 'Knopf');
        await ctx.js(`document.getElementById('btn-settings').click()`);
        await wait(200);
        ctx.main.webContents.send('update-state', { status: 'ready', version: '9.9.9', percent: 100, checkedAt: Date.now() });
        await ctx.js(`document.querySelector('#settings-nav [data-section="updates"]').click()`);
        await ctx.shot('update-bereit');
        nativeTheme.themeSource = 'dark';
        await ctx.shot('update-bereit-dunkel');
        nativeTheme.themeSource = 'light';
    },
    async 'Konto entfernen löscht Ansicht und Daten'(ctx) {
        assert.strictEqual(await ctx.js(`require('electron').ipcRenderer.invoke('count-orphans')`), 1);
        await ctx.js(`document.querySelector('#settings-nav [data-section="konten"]').click(); document.querySelector('.btn-delete').click()`);
        await ctx.shot('konto-entfernen');
        await ctx.js(`document.getElementById('dialog-ok').click()`);
        await until(() => guests().length === 1, 'Ansicht entfernt');
        const file = path.join(profile, 'settings.json');
        await until(() => fs.existsSync(file) && JSON.parse(fs.readFileSync(file)).pendingDeletes.includes('acc1'), 'Vormerkung');
    },
    async 'Infobereich: Schließen versteckt nur'(ctx) {
        await ctx.js(`document.querySelector('[data-setting="closeToTray"]').click()`);
        await until(() => JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'))).closeToTray, 'Einstellung');
        ctx.main.close();
        await wait(300);
        assert.ok(!ctx.main.isDestroyed() && !ctx.main.isVisible());
        app.emit('second-instance');
        await wait(200);
        assert.ok(ctx.main.isVisible());
    }
};

const giveUp = setTimeout(() => { console.log('  FAIL Zeitlimit'); app.exit(1); }, 75000);

app.whenReady().then(async () => {
    const ctx = {};
    let failed = 0;
    for (const [name, run] of Object.entries(steps)) {
        const started = Date.now();
        try {
            await run(ctx);
            if (problems.length) throw new Error(problems.splice(0).join('\n'));
            console.log(`  ok   ${name} (${Date.now() - started} ms)`);
        } catch (error) {
            failed++;
            problems.length = 0;
            console.log(`  FAIL ${name}\n${error.stack}`);
        }
    }
    console.log(`\n${Object.keys(steps).length - failed}/${Object.keys(steps).length} Schritte bestanden (Electron ${process.versions.electron})`);
    clearTimeout(giveUp);
    app.exit(failed ? 1 : 0);
});
