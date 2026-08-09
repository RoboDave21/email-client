const { app, BrowserWindow, nativeTheme, session, ipcMain, Notification } = require('electron');
const path = require('path');

ipcMain.on('show-notification', (event, { title, options, subject, snippet }) => {
    let finalBody = options && options.body ? options.body : '';
    if (!finalBody && snippet) finalBody = snippet;
    
    let textLines = [];
    if (subject && subject !== "(Kein Betreff)") {
        textLines.push(`Betreff: ${subject}`);
    }
    if (finalBody) {
        textLines.push(finalBody);
    }

    const notification = new Notification({
        title: title,
        body: textLines.join('\n'),
        silent: false // let Windows play the default sound
    });
    
    notification.on('click', () => {
        // 1. Focus the main window
        const mainWindow = BrowserWindow.getAllWindows()[0];
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
            
            // 2. Tell the renderer to switch to the account that received the notification
            mainWindow.webContents.send('switch-to-webview', event.sender.id);
        }
        
        // 3. Tell the specific webview to open the newest unread email
        event.sender.executeJavaScript(`
            (function() {
                const unreadRows = document.querySelectorAll('tr.zE');
                if (unreadRows.length > 0) {
                    unreadRows[0].click();
                }
            })();
        `).catch(e => console.log(e));
    });

    notification.show();
});

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    titleBarStyle: 'hidden', // Apple-inspired aesthetic (hides default title bar)
    titleBarOverlay: {
      color: '#00000000', // transparent background
      symbolColor: nativeTheme.shouldUseDarkColors ? '#ffffff' : '#000000', // match theme
      height: 28 // Slimmer design
    },
    webPreferences: {
      webviewTag: true, // Needed to embed Gmail securely
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  mainWindow.loadFile('index.html');
}

// Ensure Windows notifications show the correct app name/icon
app.setAppUserModelId("com.gmail.workspace");

// Automatically grant Notification permissions for all Gmail accounts (partitions)
app.on('web-contents-created', (event, contents) => {
  contents.session.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'notifications') {
      callback(true); // Allow native notifications
    } else {
      callback(false);
    }
  });
  
  contents.session.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    if (permission === 'notifications') {
      return true;
    }
    return false;
  });
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});
