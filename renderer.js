const path = require('path');
const { ipcRenderer } = require('electron');

document.addEventListener('DOMContentLoaded', () => {
    ipcRenderer.on('switch-to-webview', (e, webContentsId) => {
        const webviews = document.querySelectorAll('webview');
        for (let wv of webviews) {
            if (wv.getWebContentsId() === webContentsId) {
                const accId = wv.id.replace('webview-', '');
                const accBtn = document.getElementById(`acc-${accId}`);
                if (accBtn) accBtn.click();
                break;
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

    // Gradient classes for variety
    const gradients = ['bg-gradient-1', 'bg-gradient-2'];
    let gradientCounter = 0;

    function saveAccounts() {
        localStorage.setItem('gmail-accounts', JSON.stringify(accounts));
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
            item.title = acc.name;
            
            const initial = acc.name.charAt(0).toUpperCase();
            const avatarHtml = acc.image ? 
                `<img src="${acc.image}" class="profile-img">` : 
                `<div class="icon ${acc.color}">${initial}</div>`;

            item.innerHTML = `
                ${avatarHtml}
                <div class="badge" id="badge-${acc.id}" style="display: none;">0</div>
            `;
            
            item.addEventListener('click', () => {
                activeAccountId = acc.id;
                updateActiveState();
            });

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
                const title = e.title;
                const match = title.match(/\((\d+)\)/);
                const badge = document.getElementById(`badge-${acc.id}`);
                if (badge) {
                    if (match && match[1]) {
                        badge.innerText = match[1];
                        badge.style.display = 'flex';
                    } else {
                        badge.style.display = 'none';
                    }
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
            
            const initial = acc.name.charAt(0).toUpperCase();
            const avatarContent = acc.image ? 
                `<img src="${acc.image}" class="profile-img">` : 
                `<div class="icon ${acc.color}">${initial}</div>`;
            
            row.innerHTML = `
                <div class="avatar-controls">
                    <div class="avatar-upload" title="Profilbild ändern" data-id="${acc.id}">
                        ${avatarContent}
                        <div class="overlay"><i class="fa-solid fa-camera"></i></div>
                    </div>
                    <button class="btn-fetch-google" data-id="${acc.id}" title="Aus Google-Konto übernehmen"><i class="fa-brands fa-google"></i> Fetch</button>
                </div>
                <input type="text" value="${acc.name}" data-id="${acc.id}" class="account-name-edit" placeholder="Name">
                <button class="icon-btn btn-delete" data-id="${acc.id}" title="Account entfernen"><i class="fa-solid fa-trash"></i></button>
            `;
            
            accountSettingsList.appendChild(row);
        });

        // Attach events for settings
        document.querySelectorAll('.avatar-upload').forEach(el => {
            el.addEventListener('click', () => {
                accountToUpdateImage = el.getAttribute('data-id');
                fileUpload.click();
            });
        });

        // Google Fetch Auto-Profile Picture
        document.querySelectorAll('.btn-fetch-google').forEach(el => {
            el.addEventListener('click', () => {
                const id = el.getAttribute('data-id');
                const targetWebview = document.getElementById(`webview-${id}`);
                
                if (targetWebview) {
                    const script = `
                        (function() {
                            try {
                                const profileAnchor = document.querySelector('a[href*="SignOutOptions"]');
                                const profileImg = profileAnchor ? profileAnchor.querySelector('img') : null;
                                if (profileImg && profileImg.src) return profileImg.src;
                                
                                const imgs = Array.from(document.querySelectorAll('img'));
                                const fallbackImg = imgs.find(img => img.src && (img.src.includes('googleusercontent.com/a') || img.src.includes('googleusercontent.com/s96')));
                                return fallbackImg ? fallbackImg.src : null;
                            } catch(e) {
                                return null;
                            }
                        })();
                    `;
                    targetWebview.executeJavaScript(script).then(src => {
                        if (src) {
                            // High-res fix: replace size parameters for high quality (e.g., s192-c instead of s32-c)
                            const highResSrc = src.replace(/(\/|=)s\d+-c/, '$1s192-c');
                            
                            const acc = accounts.find(a => a.id === id);
                            if (acc) {
                                acc.image = highResSrc;
                                saveAccounts();
                                renderSettings();
                                renderAccounts();
                            }
                        } else {
                            alert("Kein Google-Profilbild gefunden. Bitte stellen Sie sicher, dass Sie im Hintergrund (oder nach Schließen der Einstellungen) bereits eingeloggt sind.");
                        }
                    }).catch(err => {
                        alert("Fehler beim Abrufen des Bildes: " + err.message);
                    });
                }
            });
        });

        document.querySelectorAll('.account-name-edit').forEach(el => {
            el.addEventListener('change', (e) => {
                const id = el.getAttribute('data-id');
                const acc = accounts.find(a => a.id === id);
                if (acc) {
                    acc.name = e.target.value.trim() || acc.name; // don't allow empty
                    saveAccounts();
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
