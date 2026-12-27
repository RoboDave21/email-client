'use strict';

// Alles, was nicht zu Mail, Kalender und Anmeldung gehört, gehört in den
// Standardbrowser. In einem App-Fenster ohne Adresszeile ließe sich bei einer
// Phishing-Mail nicht erkennen, wo man gelandet ist.
//
// electron wird bewusst erst bei Bedarf geladen, damit die Klassifizierung in
// den Tests ohne Electron-Umgebung importierbar bleibt.

// Feste Liste statt "*.google.com": auf sites.google.com oder script.google.com
// kann jeder eigene Seiten anlegen. Meet fehlt absichtlich, weil die App Kamera
// und Mikrofon verweigert.
const INTERNAL_HOSTS = new Set([
    'accounts.google.com',
    'myaccount.google.com',
    'mail.google.com',
    'calendar.google.com',
    'contacts.google.com',
    'drive.google.com',
    'docs.google.com',
    'keep.google.com',
    'tasks.google.com',
    'chat.google.com',
    'drive.usercontent.google.com'
]);

// Anhänge und Bilder liefert Google von diesen Adressen aus.
const CONTENT_SUFFIXES = ['.googleusercontent.com', '.gstatic.com'];
const FOREIGN_CONTENT = /(^|\.)script\.googleusercontent\.com$/;

const MAX_REDIRECT_DEPTH = 3;

function isGoogleHost(hostname) {
    return hostname === 'google.com' || hostname.endsWith('.google.com');
}

function isInternal(url) {
    const { hostname, pathname } = url;
    if (hostname === 'docs.google.com' && pathname.startsWith('/forms')) return false; // beliebige Umfragen
    if (hostname === 'www.google.com') return pathname.startsWith('/accounts/'); // Teil der Anmeldung
    if (FOREIGN_CONTENT.test(hostname)) return false;
    return INTERNAL_HOSTS.has(hostname) || CONTENT_SUFFIXES.some(suffix => hostname.endsWith(suffix));
}

function isCalendar(url) {
    return url.hostname === 'calendar.google.com'
        || (url.hostname === 'www.google.com' && /^\/calendar(\/|$)/.test(url.pathname));
}

/**
 * Entscheidet, wohin eine URL gehört.
 *
 * @param {string} rawUrl
 * @param {number} depth  Schutz vor verschachtelten Weiterleitern
 * @returns {{action: 'intern'}|{action: 'kalender', url: string}|{action: 'extern', url: string}|{action: 'block'}}
 */
function classifyUrl(rawUrl, depth = 0) {
    let parsed;
    try {
        parsed = new URL(rawUrl);
    } catch (e) {
        return { action: 'block' };
    }

    if (parsed.protocol === 'mailto:') return { action: 'extern', url: rawUrl };

    // Alles außer http/https gar nicht erst an das Betriebssystem reichen.
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return { action: 'block' };

    // Gmail verpackt Links aus E-Mails in einen Google-Weiterleiter. Auspacken,
    // damit im Browser die echte Zieladresse in der Adresszeile steht.
    if (depth < MAX_REDIRECT_DEPTH && isGoogleHost(parsed.hostname) && parsed.pathname === '/url') {
        const target = parsed.searchParams.get('q') || parsed.searchParams.get('url');
        if (target) return classifyUrl(target, depth + 1);
    }

    if (isCalendar(parsed)) return { action: 'kalender', url: parsed.toString() };
    if (isInternal(parsed)) return { action: 'intern' };
    return { action: 'extern', url: parsed.toString() };
}

function openExternal(url) {
    const { shell } = require('electron');
    shell.openExternal(url).catch(error => console.warn('[link] Öffnen fehlgeschlagen:', error.message));
}

/**
 * Hängt die Regel an einen webContents: Pop-ups und Navigationen zu fremden
 * Zielen wandern in den Standardbrowser, der Kalender in sein eigenes Fenster.
 *
 * @param {function(Electron.WebContents, string)} onCalendar
 * @param {object} windowOptions gemeinsame Optionen für Google-Pop-ups
 */
function applyLinkPolicy(contents, onCalendar, windowOptions = {}) {
    contents.setWindowOpenHandler(({ url, features }) => {
        const target = classifyUrl(url);

        if (target.action === 'extern') openExternal(target.url);
        if (target.action === 'kalender') onCalendar(contents, target.url);
        if (target.action !== 'intern') return { action: 'deny' };

        // Google-eigene Pop-ups (vor allem die Anmeldung) dürfen sich öffnen,
        // aber ohne jede Node-Anbindung.
        return {
            action: 'allow',
            overrideBrowserWindowOptions: {
                ...windowOptions,
                // Gibt Google selbst eine Größe vor (Anmeldung), gilt die.
                ...(/\b(width|height)=/.test(features || '') ? {} : { width: 1100, height: 800 }),
                autoHideMenuBar: true,
                webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
            }
        };
    });

    contents.on('will-navigate', (event, url) => {
        const target = classifyUrl(url);
        // Innerhalb eines Fensters darf der Kalender laden: die Anmeldung springt
        // am Ende dorthin zurück.
        if (target.action === 'intern' || target.action === 'kalender') return;

        event.preventDefault();
        if (target.action === 'extern') openExternal(target.url);
    });
}

module.exports = { classifyUrl, applyLinkPolicy, openExternal };
