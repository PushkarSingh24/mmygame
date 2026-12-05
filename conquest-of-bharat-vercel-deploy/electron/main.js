// Desktop wrapper (Windows / macOS / Linux).  npm i -D electron && npm run build && npm run electron
const { app, BrowserWindow } = require('electron');
const path = require('path'), fs = require('fs');
function create() {
  const win = new BrowserWindow({ width: 1280, height: 720, backgroundColor: '#10161c', autoHideMenuBar: true });
  const dist = path.join(__dirname, '..', 'dist', 'index.html');
  win.loadFile(fs.existsSync(dist) ? dist : path.join(__dirname, '..', 'index.html'));
}
app.whenReady().then(create);
app.on('window-all-closed', () => app.quit());
