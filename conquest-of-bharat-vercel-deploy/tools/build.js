// Copies everything the game needs into dist/ (for Capacitor, Electron, Tauri or any static host).  npm run build
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'dist');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out);
for (const item of ['index.html', 'assets', 'data/gameData.js', 'src', 'vendor']) {
  const from = path.join(root, item);
  if (!fs.existsSync(from)) continue;
  const to = path.join(out, item); fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}
console.log('Built dist/. If index.html still loads Phaser from a CDN, run "npm run vendor" first for offline apps.');
