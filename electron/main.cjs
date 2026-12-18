// Processo principal do app desktop (Electron).
// Abre o build em arquivo único (dist-single/) numa janela própria. Os dados continuam no IndexedDB,
// salvos na pasta de dados do app (%APPDATA%\CrimsonFinance no Windows).
const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('node:path');

app.setName('CrimsonFinance');

// Uma instância só: duas janelas escrevendo no mesmo banco causariam conflito.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 560,
    title: 'CrimsonFinance',
    backgroundColor: '#09090b',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(path.join(__dirname, '..', 'dist-single', 'index.html'));
  win.once('ready-to-show', () => win.show());

  // Links externos abrem no navegador padrão; o app nunca navega para fora.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

Menu.setApplicationMenu(null);
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
