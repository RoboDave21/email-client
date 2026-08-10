const path = require('path');
const { ipcRenderer } = require('electron');

document.addEventListener('DOMContentLoaded', () => {
    ipcRenderer.on('switch-to-webview', (e, webContentsId) => {
        const webviews = document.querySelectorAll('webview');
        let found = false;
        
        for (let wv of webviews) {
            try {
                if (wv.getWebContentsId && wv.getWebContentsId() === webContentsId) {
                    const accId = wv.id.replace('webview-', '');
                    activeAccountId = accId;
                    updateActiveState();
                    found = true;
                    break;
                }
            } catch(err) {
                // webview might not be ready yet, skip
            }
        }
        
        // Retry once after a short delay if webview wasn't found (may not be ready)
        if (!found) {
            setTimeout(() => {
                const webviews2 = document.querySelectorAll('webview');
                for (let wv of webviews2) {
                    try {
                        if (wv.getWebContentsId && wv.getWebContentsId() === webContentsId) {
                            const accId = wv.id.replace('webview-', '');
                            activeAccountId = accId;
                            updateActiveState();
                            break;
                        }
                    } catch(err) {}
                }
            }, 300);
        }
    });

    // Zoom the active Gmail webview without zooming the UI
    ipcRenderer.on('zoom-active-webview', (e, direction) => {
        if (!activeAccountId) return;
        const wv = document.getElementById(`webview-${activeAccountId}`);
        if (wv && wv.setZoomLevel) {
            const applyZoom = (currentZoom) => {
                if (direction === 'in') wv.setZoomLevel(currentZoom + 0.5);
                else if (direction === 'out') wv.setZoomLevel(currentZoom - 0.5);
                else if (direction === 'reset') wv.setZoomLevel(0);
            };
            
            const levelOrPromise = wv.getZoomLevel();
            if (levelOrPromise && typeof levelOrPromise.then === 'function') {
                levelOrPromise.then(applyZoom).catch(err => console.log('Zoom error:', err));
            } else {
                applyZoom(levelOrPromise || 0);
            }
        }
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
    const settingsModal = document.getElementById('settings-modal');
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

    // Gradient classes for variety
    const gradients = [
        'bg-gradient-1', 'bg-gradient-2', 'bg-gradient-3',
        'bg-gradient-4', 'bg-gradient-5', 'bg-gradient-6'
    ];
    let gradientCounter = 0;

    function saveAccounts() {
        localStorage.setItem('gmail-accounts', JSON.stringify(accounts));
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

    function avatarMarkup(acc) {
        // Nur die selbst vergebenen Verlaufsklassen zulassen, damit über
        // acc.color keine fremden Klassen ins Markup gelangen.
        const gradient = gradients.includes(acc.color) ? acc.color : gradients[0];
        return acc.image
            ? `<img src="${escapeHtml(acc.image)}" class="profile-img" alt="">`
            : `<div class="icon ${gradient}">${escapeHtml(accountInitial(acc.name))}</div>`;
    }

    function renderAccounts() {
        accountsList.innerHTML = '';
        webviewContainer.innerHTML = '';

        if (accounts.length > 0 && !activeAccountId) {
            activeAccountId = accounts[0].id;
        }

        accounts.forEach(acc => {
            // Create Sidebar Item
            const item = document.createElement('div');
            item.className = `account-item ${acc.id === activeAccountId ? 'active' : ''}`;
            item.setAttribute('data-id', acc.id);
            // data-tooltip statt title: die App zeigt einen eigenen, gestalteten
            // Tooltip, der native wuerde sonst zusaetzlich aufklappen.
            item.setAttribute('data-tooltip', acc.name);
            item.setAttribute('draggable', 'true');
            
            item.innerHTML = `
                ${avatarMarkup(acc)}
                <div class="badge" id="badge-${acc.id}" style="display: none;">0</div>
            `;
            
            item.addEventListener('click', () => {
                activeAccountId = acc.id;
                updateActiveState();
            });
            
            attachDragAndDropHandlers(item, acc.id);

            accountsList.appendChild(item);

            // Create Webview
            const webview = document.createElement('webview');
            webview.id = `webview-${acc.id}`;
            webview.className = `gmail-view ${acc.id === activeAccountId ? 'active' : ''}`;
            webview.src = "https://mail.google.com";
            webview.setAttribute('partition', `persist:${acc.id}`);
            webview.setAttribute('allowpopups', '');
            webview.setAttribute('webpreferences', 'contextIsolation=no');
            webview.setAttribute('preload', `file://${path.join(__dirname, 'preload.js').replace(/\\/g, '/')}`);
            
            // Listen for title changes to update badge
            webview.addEventListener('page-title-updated', (e) => {
                const badge = document.getElementById(`badge-${acc.id}`);
                if (!badge) return;

                const match = e.title.match(/\((\d+)\)/);
                if (!match) {
                    badge.style.display = 'none';
                    badge.dataset.count = '';
                    return;
                }

                const count = parseInt(match[1], 10);
                const label = count > 99 ? '99+' : String(count);
                const wasVisible = badge.style.display === 'flex';
                const changed = badge.dataset.count !== label;

                badge.innerText = label;
                badge.style.display = 'flex';
                badge.dataset.count = label;

                // War die Bubble schon sichtbar, spielt die Einblend-Animation
                // nicht erneut - dann kurz "bump" auslösen, damit eine neue Mail
                // auch am aktiven Konto auffällt.
                if (wasVisible && changed) {
                    badge.classList.remove('bump');
                    void badge.offsetWidth; // Reflow erzwingen, sonst startet die Animation nicht neu
                    badge.classList.add('bump');
                }
            });

            webviewContainer.appendChild(webview);
        });
    }

    function updateActiveState() {
        document.querySelectorAll('.account-item').forEach(el => {
            if(el.id !== 'btn-add-account' && el.id !== 'btn-settings') {
                el.classList.toggle('active', el.getAttribute('data-id') === activeAccountId);
            }
        });
        document.querySelectorAll('.gmail-view').forEach(wv => {
            wv.classList.toggle('active', wv.id === `webview-${activeAccountId}`);
        });
    }

    // Modal Logic (Add Account)
    const openAddModal = () => {
        inputName.value = '';
        modal.classList.add('active');
        inputName.focus();
    };

    btnAdd.addEventListener('click', openAddModal);
    btnSettingsAddAccount.addEventListener('click', () => {
        settingsModal.classList.remove('active');
        openAddModal();
    });

    btnCancel.addEventListener('click', () => {
        modal.classList.remove('active');
    });

    btnConfirm.addEventListener('click', () => {
        const name = inputName.value.trim();
        if (name) {
            const newId = 'acc_' + Date.now();
            const color = gradients[gradientCounter % gradients.length];
            gradientCounter++;

            accounts.push({ id: newId, name, color });
            saveAccounts();
            activeAccountId = newId;
            renderAccounts();
            if(settingsModal.classList.contains('active')) {
                renderSettings(); // update settings list if open
            }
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

    // --- SETTINGS LOGIC ---
    btnSettings.addEventListener('click', () => {
        renderSettings();
        settingsModal.classList.add('active');
    });

    btnCloseSettings.addEventListener('click', () => {
        settingsModal.classList.remove('active');
        renderAccounts();
    });

    function renderSettings() {
        accountSettingsList.innerHTML = '';
        accounts.forEach(acc => {
            const row = document.createElement('div');
            row.className = 'account-setting-item';
            row.setAttribute('data-id', acc.id);
            row.setAttribute('draggable', 'true');
            
            row.innerHTML = `
                <div class="drag-handle" title="Account verschieben"><i class="fa-solid fa-grip-vertical"></i></div>
                <div class="avatar-slot">
                    <div class="avatar-upload" data-id="${acc.id}" title="Profilbild ändern">
                        ${avatarMarkup(acc)}
                        <div class="overlay"><i class="fa-solid fa-camera"></i></div>
                    </div>
                    ${acc.image ? `<button class="avatar-remove" data-id="${acc.id}" title="Profilbild entfernen"><i class="fa-solid fa-xmark"></i></button>` : ''}
                </div>
                <div class="account-fields">
                    <input type="text" value="${escapeHtml(acc.name)}" data-id="${acc.id}" class="account-name-edit" placeholder="Name">
                    ${acc.email ? `<span class="account-email" title="${escapeHtml(acc.email)}">${escapeHtml(acc.email)}</span>` : ''}
                </div>
                <div class="account-actions">
                    <button class="btn-fetch-google" data-id="${acc.id}" title="Name, E-Mail-Adresse und Profilbild aus dem Google-Konto übernehmen"><i class="fa-brands fa-google"></i> Übernehmen</button>
                    <button class="icon-btn btn-delete" data-id="${acc.id}" title="Account entfernen"><i class="fa-solid fa-trash"></i></button>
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
                renderAccounts();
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
                        alert("Es konnten keine Daten aus dem Google-Konto gelesen werden. Bitte stellen Sie sicher, dass dieser Account bereits eingeloggt und geladen ist.");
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
                    renderAccounts();
                }).catch(err => {
                    alert("Fehler beim Abrufen der Kontodaten: " + err.message);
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
                    renderAccounts();
                }
            });
        });

        document.querySelectorAll('.btn-delete').forEach(el => {
            el.addEventListener('click', () => {
                const id = el.getAttribute('data-id');
                if (confirm('Möchten Sie diesen Account wirklich entfernen?')) {
                    accounts = accounts.filter(a => a.id !== id);
                    if (activeAccountId === id) activeAccountId = accounts.length > 0 ? accounts[0].id : null;
                    saveAccounts();
                    renderSettings();
                }
            });
        });
    }

    // Avatar Upload & Compression Logic (with Cropper.js)
    fileUpload.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file || !accountToUpdateImage) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            cropperImage.src = event.target.result;
            cropperModal.classList.add('active');
            settingsModal.style.opacity = '0.5'; // dim settings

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
        settingsModal.style.opacity = '';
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
            renderAccounts();
        }
        
        cropperModal.classList.remove('active');
        settingsModal.style.opacity = '';
        fileUpload.value = '';
        accountToUpdateImage = null;
        cropperInstance.destroy();
    });

    // Initial setup
    if (accounts.length === 0) {
        accounts.push({ id: 'acc1', name: 'Work', color: 'bg-gradient-1' });
        accounts.push({ id: 'acc2', name: 'Personal', color: 'bg-gradient-2' });
        saveAccounts();
    }
    
    renderAccounts();
});
