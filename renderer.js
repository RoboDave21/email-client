const path = require('path');
const { pathToFileURL } = require('url');
const { ipcRenderer } = require('electron');

document.addEventListener('DOMContentLoaded', () => {
    // --- Befehle aus dem Main-Prozess (Tastenkürzel, Benachrichtigungen) ---
    ipcRenderer.on('switch-account', (e, { id, index, step }) => {
        let target = id;
        if (index !== undefined) target = accounts[index] && accounts[index].id;
        if (step !== undefined && accounts.length) {
            const current = accounts.findIndex(acc => acc.id === activeAccountId);
            target = accounts[(current + step + accounts.length) % accounts.length].id;
        }
        if (accounts.some(acc => acc.id === target)) activateAccount(target);
    });

    ipcRenderer.on('open-settings', () => openSettings());

    ipcRenderer.on('reload-active', () => {
        const wv = activeWebview();
        if (wv) wv.reload();
    });

    // Zoom the active Gmail webview without zooming the UI
    ipcRenderer.on('zoom-active', (e, direction) => {
        const wv = activeWebview();
        if (wv) wv.setZoomLevel(direction === 0 ? 0 : wv.getZoomLevel() + direction * 0.5);
    });

    const accountsList = document.getElementById('accounts-list');
    const webviewContainer = document.getElementById('webview-container');
    const modal = document.getElementById('add-account-modal');
    const btnAdd = document.getElementById('btn-add-account');
    const btnCancel = document.getElementById('btn-cancel-add');
    const btnConfirm = document.getElementById('btn-confirm-add');
    const inputName = document.getElementById('account-name-input');

    // Settings Modal UI
    const btnSettings = document.getElementById('btn-settings');
    const settingsPage = document.getElementById('settings-page');
    const settingsMain = document.getElementById('settings-main');
    const settingsNav = document.getElementById('settings-nav');
    const btnCloseSettings = document.getElementById('btn-close-settings');
    const btnSettingsAddAccount = document.getElementById('btn-settings-add-account');
    const accountSettingsList = document.getElementById('account-settings-list');

    // File Upload & Cropper
    const fileUpload = document.getElementById('file-upload');
    const cropperModal = document.getElementById('cropper-modal');
    const cropperImage = document.getElementById('cropper-image');
    const btnCancelCrop = document.getElementById('btn-cancel-crop');
    const btnConfirmCrop = document.getElementById('btn-confirm-crop');
    let cropperInstance = null;
    let accountToUpdateImage = null;

    // State
    let accounts = JSON.parse(localStorage.getItem('gmail-accounts')) || [];
    let activeAccountId = null;
    let draggedAccountId = null;

    function attachDragAndDropHandlers(el, id) {
        el.addEventListener('dragstart', (e) => {
            draggedAccountId = id;
            el.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', id);
        });

        el.addEventListener('dragend', () => {
            draggedAccountId = null;
            el.classList.remove('dragging');
            document.querySelectorAll('.drag-over').forEach(n => n.classList.remove('drag-over', 'drag-over-top', 'drag-over-bottom'));
        });

        el.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (draggedAccountId !== id) {
                // Determine if hovering over top or bottom half
                const rect = el.getBoundingClientRect();
                const mid = rect.top + rect.height / 2;
                el.classList.remove('drag-over-top', 'drag-over-bottom');
                el.classList.add('drag-over');
                if (e.clientY < mid) {
                    el.classList.add('drag-over-top');
                } else {
                    el.classList.add('drag-over-bottom');
                }
            }
        });

        el.addEventListener('dragleave', () => {
            el.classList.remove('drag-over', 'drag-over-top', 'drag-over-bottom');
        });

        el.addEventListener('drop', (e) => {
            e.preventDefault();
            el.classList.remove('drag-over', 'drag-over-top', 'drag-over-bottom');
            
            if (draggedAccountId && draggedAccountId !== id) {
                const fromIndex = accounts.findIndex(a => a.id === draggedAccountId);
                let toIndex = accounts.findIndex(a => a.id === id);
                
                // Adjust insertion index based on drop half
                const rect = el.getBoundingClientRect();
                if (e.clientY > rect.top + rect.height / 2) {
                    toIndex++; // drop below
                }
                if (fromIndex < toIndex) toIndex--; // compensate for removed element

                if (fromIndex > -1 && toIndex > -1) {
                    const [moved] = accounts.splice(fromIndex, 1);
                    accounts.splice(toIndex, 0, moved);
                    saveAccounts();
                    
                    // Reorder DOM without destroying webviews
                    accounts.forEach(acc => {
                        const sidebarItem = accountsList.querySelector(`.account-item[data-id="${acc.id}"]`);
                        if (sidebarItem) accountsList.appendChild(sidebarItem);
                        
                        const settingsItem = accountSettingsList.querySelector(`.account-setting-item[data-id="${acc.id}"]`);
                        if (settingsItem) accountSettingsList.appendChild(settingsItem);
                    });
                }
            }
        });
    }

    // Farben der Standard-Kachel. Die Klassennamen sind zugleich die Weissliste:
    // nur was hier steht, darf ueber acc.color ins Markup gelangen.
    const COLOR_OPTIONS = [
        { klasse: 'bg-gradient-1', name: 'Rot' },
        { klasse: 'bg-gradient-2', name: 'Blau' },
        { klasse: 'bg-gradient-3', name: 'Grün' },
        { klasse: 'bg-gradient-4', name: 'Violett' },
        { klasse: 'bg-gradient-5', name: 'Orange' },
        { klasse: 'bg-gradient-6', name: 'Türkis' },
        { klasse: 'bg-gradient-7', name: 'Pink' },
        { klasse: 'bg-gradient-8', name: 'Graphit' }
    ];
    const gradients = COLOR_OPTIONS.map(option => option.klasse);

    // Neue Accounts bekommen die erste noch freie Farbe. Ein blosser Zaehler
    // beginnt nach jedem Programmstart wieder vorn und vergibt dann Farben
    // doppelt, obwohl noch unbenutzte da waeren.
    function nextFreeColor() {
        const belegt = new Set(accounts.map(acc => acc.color));
        return gradients.find(klasse => !belegt.has(klasse)) || gradients[accounts.length % gradients.length];
    }

    function saveAccounts() {
        localStorage.setItem('gmail-accounts', JSON.stringify(accounts));
        ipcRenderer.send('accounts-changed', accounts.map(({ id, name }) => ({ id, name })));
    }

    // Kontonamen, Adressen und Bild-URLs landen per innerHTML im Dokument.
    // Ohne Maskierung koennte ein Anführungszeichen aus dem Attribut ausbrechen
    // und Markup einschleusen - in diesem Fenster mit Node-Zugriff waere das
    // gravierend. Die Werte stammen aus Eingaben und aus dem Gmail-DOM.
    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // Ohne eigenes Profilbild zeigt die Kachel den ersten Buchstaben des Namens.
    function accountInitial(name) {
        return (name || '').trim().charAt(0).toUpperCase() || '?';
    }

    // Nur die selbst vergebenen Verlaufsklassen zulassen, damit über acc.color
    // keine fremden Klassen ins Markup gelangen.
    function accountColor(acc) {
        return gradients.includes(acc && acc.color) ? acc.color : gradients[0];
    }

    function avatarMarkup(acc) {
        return acc.image
            ? `<img src="${escapeHtml(acc.image)}" class="profile-img" alt="">`
            : `<div class="icon ${accountColor(acc)}">${escapeHtml(accountInitial(acc.name))}</div>`;
    }

    // Zeichnet nur die Seitenleiste. Die Gmail-Ansichten bleiben unberührt:
    // frueher wurden sie dabei verworfen, und jedes Schließen der Einstellungen
    // lud alle Konten neu.
    function renderSidebar() {
        accountsList.innerHTML = '';
        accounts.forEach(acc => {
            const item = document.createElement('div');
            item.className = 'account-item';
            item.setAttribute('data-id', acc.id);
            // data-tooltip statt title: die App zeigt einen eigenen, gestalteten
            // Tooltip, der native wuerde sonst zusaetzlich aufklappen.
            item.setAttribute('data-tooltip', acc.name);
            item.setAttribute('draggable', 'true');
            item.innerHTML = `${avatarMarkup(acc)}<div class="badge" style="display: none;"></div>`;
            item.addEventListener('click', () => activateAccount(acc.id));
            attachDragAndDropHandlers(item, acc.id);
            accountsList.appendChild(item);
        });
        updateBadges();
        updateActiveState();
    }

    function webviewFor(id) {
        return document.getElementById(`webview-${id}`);
    }

    function activeWebview() {
        return activeAccountId ? webviewFor(activeAccountId) : null;
    }

    const RETRY_MS = [5000, 10000, 30000, 60000];

    // Legt fehlende Ansichten an und entfernt die gelöschter Konten.
    function syncWebviews() {
        webviewContainer.querySelectorAll('.gmail-view').forEach(wv => {
            if (!accounts.some(acc => wv.id === `webview-${acc.id}`)) removeWebview(wv);
        });
        accounts.forEach(acc => {
            if (!webviewFor(acc.id)) createWebview(acc);
        });
        updateActiveState();
    }

    function removeWebview(wv) {
        clearTimeout(wv.retryTimer);
        wv.offlineNote.remove();
        wv.remove();
    }

    function createWebview(acc) {
        const webview = document.createElement('webview');
        webview.id = `webview-${acc.id}`;
        webview.className = 'gmail-view';
        webview.src = 'https://mail.google.com';
        webview.setAttribute('partition', `persist:${acc.id}`);
        webview.setAttribute('allowpopups', '');
        webview.setAttribute('webpreferences', 'contextIsolation=no');
        webview.setAttribute('preload', pathToFileURL(path.join(__dirname, 'preload.js')).href);

        // Startet die App mit Windows, ist das Netz oft noch nicht da. Ohne
        // neuen Versuch bliebe die Ansicht leer.
        const note = document.createElement('div');
        note.className = 'offline-note';
        note.innerHTML = '<b>Keine Verbindung zu Gmail</b><span>Die App versucht es automatisch weiter.</span>' +
            '<button class="btn-primary btn-compact">Jetzt versuchen</button>';
        webview.offlineNote = note;

        let attempt = 0;
        let failedUrl = null;
        webview.retry = () => {
            clearTimeout(webview.retryTimer);
            if (failedUrl) webview.loadURL(failedUrl).catch(() => {}); // meldet did-fail-load
        };
        note.querySelector('button').addEventListener('click', webview.retry);
        webview.addEventListener('did-fail-load', e => {
            if (!e.isMainFrame || e.errorCode === -3) return; // -3 = abgebrochen, z. B. durch Weiterleitung
            console.warn(`[webview] Laden fehlgeschlagen: ${e.errorCode} ${e.errorDescription}`);
            failedUrl = e.validatedURL || 'https://mail.google.com';
            note.classList.toggle('active', acc.id === activeAccountId);
            clearTimeout(webview.retryTimer);
            webview.retryTimer = setTimeout(webview.retry, RETRY_MS[Math.min(attempt++, RETRY_MS.length - 1)]);
            webview.offline = true;
        });
        webview.addEventListener('did-navigate', () => {
            clearTimeout(webview.retryTimer);
            attempt = 0;
            failedUrl = null;
            webview.offline = false;
            note.classList.remove('active');
        });

        webviewContainer.append(webview, note);
    }

    window.addEventListener('online', () => {
        document.querySelectorAll('.gmail-view').forEach(wv => { if (wv.offline) wv.retry(); });
    });

    // --- Zähler ---------------------------------------------------------------
    let unreadCounts = {};

    function updateBadges() {
        accountsList.querySelectorAll('.account-item').forEach(item => {
            const badge = item.querySelector('.badge');
            const count = unreadCounts[item.getAttribute('data-id')] || 0;
            const label = count > 99 ? '99+' : String(count);
            const wasVisible = badge.style.display === 'flex';
            const changed = badge.innerText !== label;

            badge.innerText = label;
            badge.style.display = count > 0 ? 'flex' : 'none';

            // War die Bubble schon sichtbar, spielt die Einblend-Animation
            // nicht erneut - dann kurz "bump" auslösen, damit eine neue Mail
            // auch am aktiven Konto auffällt.
            if (count > 0 && wasVisible && changed) {
                badge.classList.remove('bump');
                void badge.offsetWidth; // Reflow erzwingen, sonst startet die Animation nicht neu
                badge.classList.add('bump');
            }
        });
    }

    // Symbol für die Taskleiste, gezeichnet in genau der Größe, in der Windows es
    // anzeigt. Größer wäre schlechter: Beim Verkleinern werden die Kanten weich.
    let overlayText = '';
    let overlaySize = 16;

    function sendOverlay() {
        if (!overlayText) return ipcRenderer.send('overlay-image', '');
        const canvas = document.createElement('canvas');
        const size = canvas.width = canvas.height = overlaySize;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#e0281c';
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${Math.round(size * (overlayText.length > 1 ? 0.6 : 0.75))}px "Segoe UI", sans-serif`;
        ctx.textBaseline = 'alphabetic';
        // An der tatsächlichen Glyphe ausrichten ("middle" sitzt zu tief) und auf
        // ganze Pixel runden, sonst verschwimmen die Kanten.
        const box = ctx.measureText(overlayText);
        ctx.fillText(overlayText,
            Math.round((size + box.actualBoundingBoxLeft - box.actualBoundingBoxRight) / 2),
            Math.round((size + box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2));
        ipcRenderer.send('overlay-image', canvas.toDataURL('image/png'));
    }

    ipcRenderer.on('unread', (e, { counts, overlay, overlaySize: size }) => {
        overlaySize = size;
        unreadCounts = counts;
        overlayText = overlay;
        updateBadges();
        sendOverlay();
    });
    ipcRenderer.on('redraw-overlay', (e, size) => {
        overlaySize = size;
        sendOverlay();
    });

    function activateAccount(id) {
        activeAccountId = id;
        closeSettings();
        updateActiveState();
        const wv = webviewFor(id);
        if (wv) wv.focus();
    }

    function updateActiveState() {
        if (!accounts.some(acc => acc.id === activeAccountId)) {
            activeAccountId = accounts.length ? accounts[0].id : null;
        }
        const inSettings = !settingsPage.hidden;
        accountsList.querySelectorAll('.account-item').forEach(el => {
            el.classList.toggle('active', !inSettings && el.getAttribute('data-id') === activeAccountId);
        });
        btnSettings.classList.toggle('active', inSettings);
        webviewContainer.querySelectorAll('.gmail-view').forEach(wv => {
            const active = wv.id === `webview-${activeAccountId}`;
            wv.classList.toggle('active', active);
            wv.offlineNote.classList.toggle('active', active && Boolean(wv.offline));
        });
    }

    // --- Rückfragen und Hinweise im Stil der App ----------------------------------
    const dialogModal = document.getElementById('dialog-modal');
    const dialogOk = document.getElementById('dialog-ok');
    const dialogCancel = document.getElementById('dialog-cancel');
    let dialogDone = null;

    function showDialog({ title, text, ok = 'OK', cancel = true, danger = false }) {
        document.getElementById('dialog-title').textContent = title;
        document.getElementById('dialog-text').textContent = text;
        dialogOk.textContent = ok;
        dialogOk.classList.toggle('danger', danger);
        dialogCancel.hidden = !cancel;
        dialogModal.classList.add('active');
        (cancel ? dialogCancel : dialogOk).focus(); // Enter soll nichts löschen
        return new Promise(resolve => { dialogDone = resolve; });
    }

    function finishDialog(result) {
        dialogModal.classList.remove('active');
        if (dialogDone) dialogDone(result);
        dialogDone = null;
    }
    dialogOk.addEventListener('click', () => finishDialog(true));
    dialogCancel.addEventListener('click', () => finishDialog(false));

    // Modal Logic (Add Account)
    const openAddModal = () => {
        inputName.value = '';
        modal.classList.add('active');
        inputName.focus();
    };

    btnAdd.addEventListener('click', openAddModal);
    btnSettingsAddAccount.addEventListener('click', () => {
        openAddModal();
    });

    btnCancel.addEventListener('click', () => {
        modal.classList.remove('active');
    });

    btnConfirm.addEventListener('click', () => {
        const name = inputName.value.trim();
        if (name) {
            const newId = 'acc_' + Date.now();
            accounts.push({ id: newId, name, color: nextFreeColor() });
            saveAccounts();
            renderSidebar();
            syncWebviews();
            activateAccount(newId); // direkt zur Anmeldung
        }
        modal.classList.remove('active');
    });

    inputName.addEventListener('keyup', (e) => {
        if (e.key === 'Enter') btnConfirm.click();
        if (e.key === 'Escape') btnCancel.click();
    });

    // --- DARSTELLUNG (Hell / Dunkel / System) ---
    // Umgesetzt über nativeTheme im Main-Prozess: dann folgen die Oberfläche,
    // die Fensterknöpfe und die eingebetteten Gmail-Ansichten derselben Wahl.
    const themeSwitch = document.getElementById('theme-switch');
    const THEMES = ['system', 'light', 'dark'];

    function applyTheme(preference) {
        const theme = THEMES.includes(preference) ? preference : 'system';
        localStorage.setItem('gmail-theme', theme);
        ipcRenderer.send('set-theme', theme);
        themeSwitch.querySelectorAll('.segment').forEach(segment => {
            segment.classList.toggle('active', segment.dataset.theme === theme);
        });
    }

    themeSwitch.addEventListener('click', (e) => {
        const segment = e.target.closest('.segment');
        if (segment) applyTheme(segment.dataset.theme);
    });

    applyTheme(localStorage.getItem('gmail-theme') || 'system');

    // --- EINSTELLUNGEN ---
    const SECTIONS = Array.from(settingsNav.querySelectorAll('button')).map(b => b.dataset.section);

    function showSection(name) {
        const section = SECTIONS.includes(name) ? name : SECTIONS[0];
        closeColorPicker();
        settingsNav.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.section === section));
        settingsMain.querySelectorAll('section').forEach(s => { s.hidden = s.dataset.section !== section; });
        settingsMain.scrollTop = 0;
    }

    async function openSettings(section) {
        renderSettings();
        settingsPage.hidden = false;
        showSection(section || 'allgemein');
        updateActiveState();
        settingsNav.querySelector('.active').focus({ focusVisible: false });
        applySettings(await ipcRenderer.invoke('get-settings'));
        updateOrphans();
    }

    function closeSettings() {
        if (settingsPage.hidden) return;
        closeColorPicker();
        settingsPage.hidden = true;
        updateActiveState();
    }

    settingsNav.addEventListener('click', e => {
        const button = e.target.closest('button');
        if (button) showSection(button.dataset.section);
    });
    btnSettings.addEventListener('click', () => (settingsPage.hidden ? openSettings() : closeSettings()));
    btnCloseSettings.addEventListener('click', closeSettings);
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        if (dialogModal.classList.contains('active')) finishDialog(false);
        else if (!document.querySelector('.modal-overlay.active')) closeSettings();
    });

    // Schalter
    function setSwitch(key, value) {
        const input = settingsMain.querySelector(`[data-setting="${key}"]`);
        input.checked = value === true;
        input.disabled = value === null; // im Entwicklungsmodus nicht verfügbar
        input.closest('.setting-row').classList.toggle('disabled', value === null);
        settingsMain.querySelectorAll(`[data-needs="${key}"]`).forEach(row => row.classList.toggle('disabled', !value));
    }

    function applySettings(settings) {
        for (const input of settingsMain.querySelectorAll('[data-setting]')) {
            setSwitch(input.dataset.setting, settings[input.dataset.setting]);
        }
        document.getElementById('app-version').textContent = `Version ${settings.versions.app}`;
        document.getElementById('electron-version').textContent = settings.versions.electron;
        document.getElementById('chromium-version').textContent = settings.versions.chromium;
        showUpdateState(settings.update);
    }

    settingsMain.addEventListener('change', async e => {
        const key = e.target.dataset.setting;
        if (!key) return;
        try {
            setSwitch(key, await ipcRenderer.invoke('set-setting', key, e.target.checked));
        } catch (error) {
            setSwitch(key, !e.target.checked);
            showDialog({ title: 'Nicht gespeichert', text: error.message, cancel: false });
        }
    });

    // Updates
    const btnUpdate = document.getElementById('btn-update');
    const btnUpdateAction = document.getElementById('btn-update-action');
    const updateProgress = document.getElementById('update-progress');

    function showUpdateState({ status, version, percent, checkedAt }) {
        const ready = status === 'ready';
        const checked = checkedAt
            ? 'Zuletzt geprüft: ' + new Date(checkedAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
            : 'Die App prüft alle sechs Stunden von selbst.';
        const [title, detail] = {
            idle: ['Automatische Updates sind aktiv', checked],
            checking: ['Suche nach Updates …', ''],
            current: ['Die App ist aktuell', checked],
            downloading: [`Version ${version} wird geladen`, `${percent} %`],
            ready: [`Version ${version} ist bereit`, 'Die App startet kurz neu. Sonst wird beim nächsten Beenden installiert.'],
            error: ['Die Prüfung hat nicht geklappt', 'Bitte Internetverbindung prüfen. ' + checked],
            off: ['Updates sind hier nicht verfügbar', 'Nur die installierte App aktualisiert sich.']
        }[status];

        document.getElementById('update-title').textContent = title;
        document.getElementById('update-detail').textContent = detail;
        document.getElementById('update-dot').hidden = !ready;
        updateProgress.hidden = status !== 'downloading';
        updateProgress.firstElementChild.style.width = `${percent}%`;
        btnUpdateAction.textContent = ready ? 'Installieren und neu starten' : 'Nach Updates suchen';
        btnUpdateAction.disabled = ['checking', 'downloading', 'off'].includes(status);
        btnUpdate.hidden = !ready;
        btnUpdate.setAttribute('data-tooltip', `Version ${version} installieren und neu starten`);
        btnUpdate.setAttribute('aria-label', btnUpdate.getAttribute('data-tooltip'));
        btnUpdateAction.dataset.action = ready ? 'update-install' : 'update-check';
    }
    ipcRenderer.on('update-state', (e, state) => showUpdateState(state));
    btnUpdateAction.addEventListener('click', () => ipcRenderer.send(btnUpdateAction.dataset.action));
    btnUpdate.addEventListener('click', () => ipcRenderer.send('update-install'));

    // Reste früher entfernter Konten
    async function updateOrphans() {
        const count = await ipcRenderer.invoke('count-orphans');
        document.getElementById('orphans-card').hidden = count === 0;
        document.getElementById('orphans-text').textContent =
            `${count === 1 ? 'Ein früher entferntes Konto hat' : count + ' früher entfernte Konten haben'} noch Anmeldedaten auf diesem PC.`;
    }
    document.getElementById('btn-delete-orphans').addEventListener('click', async () => {
        const yes = await showDialog({
            title: 'Reste löschen?',
            text: 'Die gespeicherten Anmeldedaten früher entfernter Konten werden endgültig von diesem PC gelöscht. Ihre Mails bei Google bleiben erhalten.',
            ok: 'Löschen',
            danger: true
        });
        if (!yes) return;
        await ipcRenderer.invoke('delete-orphans');
        updateOrphans();
    });

    function renderSettings() {
        closeColorPicker(); // sonst haengt das Auswahlfeld an einer Kachel, die es nicht mehr gibt
        accountSettingsList.innerHTML = '';
        accounts.forEach(acc => {
            const row = document.createElement('div');
            row.className = 'account-setting-item';
            row.setAttribute('data-id', acc.id);
            row.setAttribute('draggable', 'true');
            
            row.innerHTML = `
                <div class="drag-handle" title="Konto verschieben"><i class="fa-solid fa-grip-vertical"></i></div>
                <div class="avatar-slot">
                    <div class="avatar-upload" data-id="${acc.id}" title="Profilbild ändern">
                        ${avatarMarkup(acc)}
                        <div class="overlay"><i class="fa-solid fa-camera"></i></div>
                    </div>
                    ${acc.image
                        ? `<button class="avatar-badge avatar-remove" data-id="${acc.id}" title="Profilbild entfernen"><i class="fa-solid fa-xmark"></i></button>`
                        : `<button class="avatar-badge avatar-color" data-id="${acc.id}" title="Farbe der Kachel ändern"><i class="fa-solid fa-palette"></i></button>`}
                </div>
                <div class="account-fields">
                    <input type="text" value="${escapeHtml(acc.name)}" data-id="${acc.id}" class="account-name-edit" placeholder="Name">
                    ${acc.email ? `<span class="account-email" title="${escapeHtml(acc.email)}">${escapeHtml(acc.email)}</span>` : ''}
                </div>
                <div class="account-actions">
                    <button class="btn-fetch-google" data-id="${acc.id}" title="Name, E-Mail-Adresse und Profilbild aus dem Google-Konto übernehmen"><i class="fa-brands fa-google"></i> Übernehmen</button>
                    <button class="icon-btn btn-delete" data-id="${acc.id}" title="Konto entfernen"><i class="fa-solid fa-trash"></i></button>
                </div>
            `;
            
            attachDragAndDropHandlers(row, acc.id);
            accountSettingsList.appendChild(row);
        });

        // Attach events for settings
        document.querySelectorAll('.avatar-upload').forEach(el => {
            el.addEventListener('click', () => {
                accountToUpdateImage = el.getAttribute('data-id');
                fileUpload.click();
            });
        });

        // Eigenes Profilbild entfernen: die App fällt auf die farbige Kachel
        // mit dem Anfangsbuchstaben zurück.
        document.querySelectorAll('.avatar-remove').forEach(el => {
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                const acc = accounts.find(a => a.id === el.getAttribute('data-id'));
                if (!acc) return;

                delete acc.image;
                saveAccounts();
                renderSettings();
                renderSidebar();
            });
        });

        // Farbe der Standard-Kachel wählen
        document.querySelectorAll('.avatar-color').forEach(el => {
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                openColorPicker(el);
            });
        });

        // Google Fetch: Profilbild, Name und E-Mail-Adresse übernehmen
        document.querySelectorAll('.btn-fetch-google').forEach(el => {
            el.addEventListener('click', () => {
                const id = el.getAttribute('data-id');
                const targetWebview = document.getElementById(`webview-${id}`);
                if (!targetWebview) return;

                // Gmail hinterlegt Name und Adresse gemeinsam im aria-label des
                // Konto-Schalters, z. B. "Google-Konto: David Grbic (mail@example.com)".
                const script = `
                    (function() {
                        const result = { image: null, name: '', email: '' };
                        try {
                            const profileAnchor = document.querySelector('a[href*="SignOutOptions"]');

                            if (profileAnchor) {
                                const profileImg = profileAnchor.querySelector('img');
                                if (profileImg && profileImg.src) result.image = profileImg.src;

                                const label = profileAnchor.getAttribute('aria-label') || '';
                                const email = label.match(/[\\w.+-]+@[\\w-]+\\.[\\w.-]+/);
                                if (email) result.email = email[0];
                                const name = label.match(/:\\s*([^(]+?)\\s*\\(/);
                                if (name) result.name = name[1].trim();
                            }

                            if (!result.image) {
                                const imgs = Array.from(document.querySelectorAll('img'));
                                const fallbackImg = imgs.find(img => img.src && (img.src.includes('googleusercontent.com/a') || img.src.includes('googleusercontent.com/s96')));
                                if (fallbackImg) result.image = fallbackImg.src;
                            }

                            // Der Seitentitel endet auf die Adresse: "Posteingang - mail@example.com - Gmail"
                            if (!result.email) {
                                const fromTitle = document.title.match(/[\\w.+-]+@[\\w-]+\\.[\\w.-]+/);
                                if (fromTitle) result.email = fromTitle[0];
                            }
                        } catch (e) { /* Teilergebnis ist besser als keins */ }
                        return result;
                    })();
                `;

                targetWebview.executeJavaScript(script).then(result => {
                    const acc = accounts.find(a => a.id === id);
                    if (!acc) return;

                    if (!result || (!result.image && !result.email && !result.name)) {
                        showDialog({ title: 'Keine Daten gefunden', text: 'Bitte melden Sie dieses Konto zuerst an und warten Sie, bis Gmail geladen ist.', cancel: false });
                        return;
                    }

                    if (result.image) {
                        // High-res fix: replace size parameters for high quality (e.g., s192-c instead of s32-c)
                        acc.image = result.image.replace(/(\/|=)s\d+-c/, '$1s192-c');
                    }
                    if (result.name) acc.name = result.name;
                    if (result.email) acc.email = result.email;

                    saveAccounts();
                    renderSettings();
                    renderSidebar();
                }).catch(err => {
                    showDialog({ title: 'Kontodaten nicht abrufbar', text: err.message, cancel: false });
                });
            });
        });

        document.querySelectorAll('.account-name-edit').forEach(el => {
            const id = el.getAttribute('data-id');

            // Beim Tippen läuft der Buchstabe auf beiden Kacheln direkt mit.
            // Neu gerendert wird dabei nichts, sonst verliert das Feld den Fokus.
            el.addEventListener('input', (e) => {
                const initial = accountInitial(e.target.value);

                const rowIcon = el.closest('.account-setting-item').querySelector('.avatar-upload .icon');
                if (rowIcon) rowIcon.textContent = initial;

                const sidebarItem = accountsList.querySelector(`.account-item[data-id="${id}"]`);
                if (sidebarItem) {
                    const sidebarIcon = sidebarItem.querySelector('.icon');
                    if (sidebarIcon) sidebarIcon.textContent = initial;
                    sidebarItem.setAttribute('data-tooltip', e.target.value.trim());
                }
            });

            el.addEventListener('change', (e) => {
                const acc = accounts.find(a => a.id === id);
                if (acc) {
                    acc.name = e.target.value.trim() || acc.name; // don't allow empty
                    e.target.value = acc.name;
                    saveAccounts();
                    renderSidebar();
                }
            });
        });

        document.querySelectorAll('.btn-delete').forEach(el => {
            el.addEventListener('click', async () => {
                const id = el.getAttribute('data-id');
                const acc = accounts.find(a => a.id === id);
                const yes = await showDialog({
                    title: `„${acc.name}“ entfernen?`,
                    text: 'Das Konto wird auf diesem PC abgemeldet und seine Daten werden gelöscht. Ihre Mails bei Google bleiben erhalten.',
                    ok: 'Entfernen',
                    danger: true
                });
                if (!yes) return;
                accounts = accounts.filter(a => a.id !== id);
                syncWebviews(); // erst die Ansicht schließen, dann ihre Daten löschen
                saveAccounts();
                renderSettings();
                renderSidebar();
                try {
                    await ipcRenderer.invoke('remove-account-data', id);
                } catch (error) {
                    console.warn('[konten] Daten werden beim nächsten Start gelöscht:', error.message);
                }
            });
        });
    }

    // --- Farbwahl für die Standard-Kachel -----------------------------------
    // Das Auswahlfeld hängt am <body> und steht fest im Fenster: die
    // Einstellungsliste scrollt und blendet ihre Ränder weich aus - ein Feld
    // innerhalb der Liste würde beschnitten und am Rand mitverblassen.
    let colorPopover = null;

    function openColorPicker(knopf) {
        const warOffen = colorPopover && colorPopover.ankerKnopf === knopf;
        closeColorPicker();
        if (warOffen) return; // zweiter Klick auf denselben Knopf schließt wieder

        const acc = accounts.find(a => a.id === knopf.getAttribute('data-id'));
        if (!acc) return;

        const feld = document.createElement('div');
        feld.className = 'color-popover';
        feld.ankerKnopf = knopf;
        feld.innerHTML = `
            <div class="color-popover-title">Farbe</div>
            <div class="color-grid">
                ${COLOR_OPTIONS.map(option => `
                    <button class="color-swatch ${option.klasse}${option.klasse === accountColor(acc) ? ' selected' : ''}"
                            data-color="${option.klasse}" title="${option.name}" aria-label="${option.name}"
                    ><i class="fa-solid fa-check"></i></button>`).join('')}
            </div>
        `;

        // Das Feld bleibt nach der Wahl offen: so lassen sich die Farben
        // durchprobieren, ohne jedes Mal neu aufzuklappen.
        feld.addEventListener('click', (e) => {
            const swatch = e.target.closest('.color-swatch');
            if (!swatch) return;
            setAccountColor(acc, swatch.getAttribute('data-color'));
            feld.querySelectorAll('.color-swatch').forEach(s => s.classList.toggle('selected', s === swatch));
        });

        document.body.appendChild(feld);
        positionColorPicker(feld, knopf);
        // Erst nach dem Platzieren einblenden, sonst wandert es sichtbar an
        // seinen Platz.
        requestAnimationFrame(() => feld.classList.add('visible'));

        knopf.classList.add('open');
        colorPopover = feld;

        document.addEventListener('mousedown', onColorPickerOutside, true);
        document.addEventListener('keydown', onColorPickerKey, true);
        window.addEventListener('resize', closeColorPicker);
        settingsMain.addEventListener('scroll', closeColorPicker);
    }

    function positionColorPicker(feld, knopf) {
        // An der Kachel ausrichten, nicht am kleinen Knopf in ihrer Ecke.
        const anker = (knopf.closest('.avatar-slot') || knopf).getBoundingClientRect();
        const abstand = 12;

        let links = anker.left + anker.width / 2 - feld.offsetWidth / 2;
        links = Math.max(abstand, Math.min(links, window.innerWidth - feld.offsetWidth - abstand));

        let oben = anker.bottom + 10;
        if (oben + feld.offsetHeight > window.innerHeight - abstand) {
            oben = anker.top - feld.offsetHeight - 10; // darunter kein Platz
        }

        feld.style.left = Math.round(links) + 'px';
        feld.style.top = Math.round(oben) + 'px';
    }

    function setAccountColor(acc, klasse) {
        if (!gradients.includes(klasse)) return;
        acc.color = klasse;
        saveAccounts();

        // Gezielt umfärben statt neu aufzubauen: ein renderSettings() würde das
        // Auswahlfeld samt seinem Anker unter den Fingern wegreißen.
        const kacheln = [
            accountSettingsList.querySelector(`.account-setting-item[data-id="${acc.id}"] .avatar-upload .icon`),
            accountsList.querySelector(`.account-item[data-id="${acc.id}"] .icon`)
        ];
        kacheln.forEach(kachel => {
            if (!kachel) return;
            kachel.classList.remove(...gradients);
            kachel.classList.add(klasse);
        });
    }

    function onColorPickerOutside(e) {
        if (!colorPopover) return;
        if (colorPopover.contains(e.target)) return;
        // Den Anker auslassen: dessen eigener Klick übernimmt das Umschalten.
        if (colorPopover.ankerKnopf && colorPopover.ankerKnopf.contains(e.target)) return;
        closeColorPicker();
    }

    function onColorPickerKey(e) {
        if (e.key !== 'Escape') return;
        e.stopPropagation(); // nur das Feld schließen, nicht die Einstellungen
        closeColorPicker();
    }

    function closeColorPicker() {
        if (!colorPopover) return;
        if (colorPopover.ankerKnopf) colorPopover.ankerKnopf.classList.remove('open');
        colorPopover.remove();
        colorPopover = null;

        document.removeEventListener('mousedown', onColorPickerOutside, true);
        document.removeEventListener('keydown', onColorPickerKey, true);
        window.removeEventListener('resize', closeColorPicker);
        settingsMain.removeEventListener('scroll', closeColorPicker);
    }

    // Avatar Upload & Compression Logic (with Cropper.js)
    fileUpload.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file || !accountToUpdateImage) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            cropperImage.src = event.target.result;
            cropperModal.classList.add('active');

            if (cropperInstance) cropperInstance.destroy();

            // Init Cropper.js
            setTimeout(() => {
                cropperInstance = new Cropper(cropperImage, {
                    aspectRatio: 1, // 1:1 Square
                    viewMode: 1,
                    dragMode: 'move',
                    autoCropArea: 1,
                    restore: false,
                    guides: false,
                    center: false,
                    highlight: false,
                    cropBoxMovable: false,
                    cropBoxResizable: false,
                    toggleDragModeOnDblclick: false,
                });
            }, 50);
        };
        reader.readAsDataURL(file);
    });

    btnCancelCrop.addEventListener('click', () => {
        cropperModal.classList.remove('active');
        fileUpload.value = '';
        accountToUpdateImage = null;
        if (cropperInstance) cropperInstance.destroy();
    });

    btnConfirmCrop.addEventListener('click', () => {
        if (!cropperInstance || !accountToUpdateImage) return;

        // Get cropped canvas
        const canvas = cropperInstance.getCroppedCanvas({
            width: 96,
            height: 96
        });
        
        const compressedBase64 = canvas.toDataURL('image/jpeg', 0.85);

        // Save to account
        const acc = accounts.find(a => a.id === accountToUpdateImage);
        if (acc) {
            acc.image = compressedBase64;
            saveAccounts();
            renderSettings();
            renderSidebar();
        }

        cropperModal.classList.remove('active');
        fileUpload.value = '';
        accountToUpdateImage = null;
        cropperInstance.destroy();
    });

    // Initial setup
    if (accounts.length === 0) {
        accounts.push({ id: 'acc1', name: 'Arbeit', color: 'bg-gradient-1' });
        accounts.push({ id: 'acc2', name: 'Privat', color: 'bg-gradient-2' });
    }
    saveAccounts(); // meldet die Konten auch dem Main-Prozess
    renderSidebar();
    syncWebviews();
});
