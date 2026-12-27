'use strict';

// Rechtsklick-Menue. Electron bringt keines mit, auch nicht in <webview>.

/** Reine Beschreibung des Menues, damit sie ohne Electron testbar bleibt. */
function buildTemplate(params, actions) {
    const groups = [];
    const flags = params.editFlags || {};

    if (params.misspelledWord) {
        const words = (params.dictionarySuggestions || []).slice(0, 5);
        groups.push([
            ...(words.length
                ? words.map(word => ({ label: word, click: () => actions.replaceMisspelling(word) }))
                : [{ label: 'Keine Vorschläge', enabled: false }]),
            { label: 'Zum Wörterbuch hinzufügen', click: () => actions.learnWord(params.misspelledWord) }
        ]);
    }

    if (/^(https?|mailto):/i.test(params.linkURL || '')) {
        groups.push([
            { label: 'Link im Browser öffnen', click: () => actions.openLink(params.linkURL) },
            { label: 'Link kopieren', click: () => actions.copyText(params.linkURL.replace(/^mailto:/i, '')) }
        ]);
    }

    if (params.mediaType === 'image' && params.hasImageContents) {
        groups.push([{ label: 'Bild kopieren', click: () => actions.copyImage(params.x, params.y) }]);
    }

    if (params.isEditable) {
        groups.push([
            { label: 'Rückgängig', role: 'undo', enabled: flags.canUndo !== false },
            { label: 'Wiederholen', role: 'redo', enabled: flags.canRedo !== false }
        ], [
            { label: 'Ausschneiden', role: 'cut', enabled: flags.canCut !== false },
            { label: 'Kopieren', role: 'copy', enabled: flags.canCopy !== false },
            { label: 'Einfügen', role: 'paste', enabled: flags.canPaste !== false },
            { label: 'Ohne Formatierung einfügen', role: 'pasteAndMatchStyle', enabled: flags.canPaste !== false },
            { label: 'Alles auswählen', role: 'selectAll' }
        ]);
    } else if ((params.selectionText || '').trim()) {
        groups.push([{ label: 'Kopieren', role: 'copy' }]);
    }

    return groups.flatMap((group, i) => (i ? [{ type: 'separator' }, ...group] : group));
}

function attachContextMenu(contents, windowFor) {
    const { Menu, clipboard } = require('electron');
    const { classifyUrl, openExternal } = require('./link-policy');

    contents.on('context-menu', (event, params) => {
        const template = buildTemplate(params, {
            replaceMisspelling: word => contents.replaceMisspelling(word),
            learnWord: word => contents.session.addWordToSpellCheckerDictionary(word),
            // classifyUrl packt Googles Weiterleiter aus.
            openLink: url => openExternal(classifyUrl(url).url || url),
            copyText: text => clipboard.writeText(text),
            copyImage: (x, y) => contents.copyImageAt(x, y)
        });
        if (template.length) Menu.buildFromTemplate(template).popup({ window: windowFor(contents) });
    });
}

module.exports = { buildTemplate, attachContextMenu };
