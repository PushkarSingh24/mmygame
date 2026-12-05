// Regenerates data/gameData.js from data/bharat_data.json. Run after editing the JSON:  npm run data
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'data');
const json = JSON.parse(fs.readFileSync(path.join(dir, 'bharat_data.json'), 'utf8'));
fs.writeFileSync(path.join(dir, 'gameData.js'), '/* Generated from bharat_data.json. Run "npm run data" after editing the JSON. */\nwindow.GAME_DATA = ' + JSON.stringify(json) + ';\n');
console.log('data/gameData.js updated (' + Object.keys(json.provinces).length + ' provinces)');
