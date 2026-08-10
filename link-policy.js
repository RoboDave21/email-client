'use strict';

// Alles, was nicht zu Google gehört, gehört in den Standardbrowser. In einem
// App-Fenster ohne Adresszeile ließe sich bei einer Phishing-Mail nicht
// erkennen, wo man gelandet ist.
//
// electron wird bewusst erst bei Bedarf geladen, damit die Klassifizierung in
// den Tests ohne Electron-Umgebung importierbar bleibt.

// Google-Dienste bleiben in der App, sonst bricht die Anmeldung ab.
const INTERNAL_HOST_SUFFIXES = ['.google.com', '.googleusercontent.com', '.gstatic.com'];

const MAX_REDIRECT_DEPTH = 3;

function isInternalHost(hostname) {
    return INTERNAL_HOST_SUFFIXES.some(
        suffix => hostname === suffix.slice(1) || hostname.endsWith(suffix)
    );
}

/**
 * Entscheidet, wohin eine URL gehört.
 *
 * @param {string} rawUrl
 * @param {number} depth  Schutz vor verschachtelten Weiterleitern
 * @returns {{action: 'intern'}|{action: 'extern', url: string}|{action: 'block'}}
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
    if (depth < MAX_REDIRECT_DEPTH && isInternalHost(parsed.hostname) && parsed.pathname === '/url') {
        const target = parsed.searchParams.get('q') || parsed.searchParams.get('url');
        if (target) return classifyUrl(target, depth + 1);
    }

    if (isInternalHost(parsed.hostname)) return { action: 'intern' };
    return { action: 'extern', url: parsed.toString() };
}

/**
 * Hängt die Regel an einen webContents: Pop-ups und Navigationen zu fremden
 * Zielen wandern in den Standardbrowser.
 */
function applyLinkPolicy(contents) {
    const { shell } = require('electron');

    contents.setWindowOpenHandler(({ url }) => {
        const target = classifyUrl(url);

        if (target.action === 'extern') {
            shell.openExternal(target.url);
            return { action: 'deny' };
        }
        if (target.action === 'block') return { action: 'deny' };

        // Google-eigene Pop-ups (vor allem die Anmeldung) dürfen sich öffnen,
        // aber ohne jede Node-Anbindung.
        return {
            action: 'allow',
            overrideBrowserWindowOptions: {
                autoHideMenuBar: true,
                webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
            }
        };
    });

    contents.on('will-navigate', (event, url) => {
        const target = classifyUrl(url);
        if (target.action === 'intern') return;

        event.preventDefault();
        if (target.action === 'extern') shell.openExternal(target.url);
    });
}

module.exports = { classifyUrl, applyLinkPolicy };
