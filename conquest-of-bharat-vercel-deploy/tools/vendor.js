// Offline/app builds: copies Phaser from node_modules into vendor/ and points index.html at it.
//   npm install phaser@3.80.1 && npm run vendor
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const src = path.join(root, 'node_modules', 'phaser', 'dist', 'phaser.min.js');
if (!fs.existsSync(src)) { console.error('Run "npm install phaser@3.80.1" first.'); process.exit(1); }
fs.mkdirSync(path.join(root, 'vendor'), { recursive: true });
fs.copyFileSync(src, path.join(root, 'vendor', 'phaser.min.js'));
const f = path.join(root, 'index.html');
fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/phaser\/[\d.]+\/phaser\.min\.js/, 'vendor/phaser.min.js'));
console.log('Phaser copied to vendor/ and index.html updated.');
