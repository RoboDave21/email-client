'use strict';

// Prueft die fertig gepackte App: npm run build && npm run test:packaged
// Der Probelauf sieht nur den Quellordner. Fehlt im Paket eine Datei von koffi,
// startet die App trotzdem und zeigt nur wieder ein unscharfes Zahlensymbol.

const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const exe = path.join(__dirname, '..', 'dist', 'win-unpacked', 'Gmail Workspace.exe');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-packaged-'));
const app = spawn(exe, [`--user-data-dir=${profile}`], { stdio: 'ignore' });
const loaded = () => execFileSync('tasklist', ['/m', 'koffi.node', '/fi', `PID eq ${app.pid}`, '/nh', '/fo', 'csv'], { encoding: 'utf8' }).includes(`"${app.pid}"`);

const deadline = Date.now() + 40000;
const timer = setInterval(() => {
    const ok = app.exitCode === null && loaded();
    if (!ok && app.exitCode === null && Date.now() < deadline) return;
    clearInterval(timer);
    app.on('exit', () => {
        try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) { /* noch in Benutzung */ }
    });
    app.kill();
    console.log(ok ? '  ok   Gepackte App läuft und lädt koffi' : '  FAIL Gepackte App lädt koffi nicht');
    process.exitCode = ok ? 0 : 1;
}, 1000);
