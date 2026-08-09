const { ipcRenderer } = require('electron');

class CustomNotification {
    constructor(title, options) {
        let subject = '';
        let snippet = '';
        try {
            // Try to find the latest unread email subject and snippet
            const unreadRows = document.querySelectorAll('tr.zE');
            if (unreadRows.length > 0) {
                const subjEl = unreadRows[0].querySelector('.bog span');
                if (subjEl) subject = subjEl.innerText;
                
                const snipEl = unreadRows[0].querySelector('.y2');
                if (snipEl) snippet = snipEl.innerText.replace(/^\s*-\s*/, '');
            }
        } catch(e) {}
        
        ipcRenderer.send('show-notification', { title, options, subject, snippet });
    }
    static get permission() { return 'granted'; }
    static requestPermission(cb) { 
        if (cb) cb('granted');
        return Promise.resolve('granted');
    }
    close() {}
    addEventListener() {}
    removeEventListener() {}
}

window.Notification = CustomNotification;
