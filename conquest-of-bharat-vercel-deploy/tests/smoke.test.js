// Drives every scene with a tiny fake Phaser/DOM to catch typos and logic errors. (It cannot check real Phaser API names.)
// Run with: node tests/smoke.test.js
const assert = require('assert'); const path = require('path'); const fs = require('fs');
const root = path.join(__dirname, '..');
const load = (f) => (0, eval)(fs.readFileSync(path.join(root, f), 'utf8'));

// ---- fake DOM
const els = {};
const mkEl = (id) => ({ id, innerHTML: '', className: '', textContent: '', onclick: null, value: 'x', dataset: {}, onchange: null,
  querySelector: () => mkEl('q'), querySelectorAll: () => [] });
global.document = { getElementById: (id) => (els[id] = els[id] || mkEl(id)) };
global.window = global; global.localStorage = { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); } };
global.addEventListener = () => {};

// ---- fake Phaser
const chain = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : chain()), apply: () => chain() });
class GO {
  constructor() { Object.assign(this, { x: 0, y: 0, alpha: 1, width: 100, height: 100, active: true, scale: 1, children: [], text: '' }); }
  setPosition(x, y) { this.x = x; this.y = y; return this; } setScale() { return this; } setAlpha(a) { this.alpha = a; return this; }
  setOrigin() { return this; } setDisplaySize() { return this; } setVisible() { return this; } setText(t) { this.text = t; return this; }
  setColor() { return this; } setRotation() { return this; } setTintFill() { return this; } clearTint() { return this; } setScrollFactor() { return this; }
  add(o) { this.children.push(o); return this; } destroy() { this.active = false; } bringToTop() {}
  clear() {} fillStyle() {} lineStyle() {} fillRect() {} strokeRect() {} fillCircle() {} strokeCircle() {} lineBetween() {} fillTriangle() {}
  fillRoundedRect() {} strokeRoundedRect() {} beginPath() {} arc() {} strokePath() {} slice() {} fillPath() {} generateTexture() {}
}
const calls = { start: [] };
class Scene {
  constructor(k) { this.key = k; const self = this;
    this.add = { text: () => new GO(), image: () => new GO(), graphics: () => new GO(), container: () => new GO() };
    this.make = { graphics: () => new GO() }; this.load = { image() {} };
    const handlers = {}; const ptr = () => ({ x: 640, y: 360, isDown: false, button: 0, prevPosition: { x: 640, y: 360 } });
    this.input = { on: (e, f) => { handlers[e] = f; }, handlers, mouse: { disableContextMenu() {} }, addPointer() {}, isOver: true, activePointer: ptr(), pointer1: ptr(), pointer2: ptr(),
      keyboard: { addCapture() {}, addKeys: (s) => Object.fromEntries(s.split(',').map((k) => [k, { isDown: false, _j: false }])) } };
    this.cameras = { main: { fadeIn() {} } }; this.time = { delayedCall(ms, f) { f(); } }; this.tweens = { add(o) { if (o.onComplete) o.onComplete(); } };
    this.scene = { start: (k, d) => calls.start.push([k, d]) }; this.textures = {};
  }
}
global.Phaser = { Scene, Scale: { FIT: 1, CENTER_BOTH: 1 }, AUTO: 0, Game: class {},
  Math: { Clamp: (v, a, b) => Math.max(a, Math.min(b, v)), Distance: { Between: (a, b, c, d) => Math.hypot(a - c, b - d) } },
  Input: { Keyboard: { JustDown: (k) => { const j = k._j; k._j = false; return j; } } } };

global.GAME_DATA = JSON.parse(fs.readFileSync(path.join(root, 'data/bharat_data.json'), 'utf8'));
['src/sim/rules.js', 'src/sim/Battle.js', 'src/campaign/Campaign.js', 'src/save/SaveManager.js'].forEach(load);
global.Rules = window.Rules; global.Battle = window.Battle; global.Campaign = window.Campaign;
load('src/main.js');
for (const f of ['BootScene', 'MenuScene', 'CampaignScene', 'BattleScene']) {
  const code = fs.readFileSync(path.join(root, 'src/scenes/' + f + '.js'), 'utf8');
  (0, eval)(code + `\nglobal.${f} = ${f};`);
}
let n = 0; const t = (name, fn) => { fn(); n++; console.log('  ok  ' + name); };
const click = (scene, act, extra = {}) => scene.onUiClick({ target: { closest: () => ({ dataset: Object.assign({ act }, extra) }) } });
const frames = (scene, k, dt = 16) => { for (let i = 0; i < k; i++) scene.update(i * dt, dt); };

t('Boot and Menu create without errors', () => {
  const b = new BootScene(); b.preload(); b.create(); assert.deepStrictEqual(calls.start.pop()[0], 'Menu');
  const m = new MenuScene(); m.create(); m.leave = function (s) { calls.start.push([s]); };
  document.getElementById('ui').onclick({ target: { closest: () => null, dataset: { act: 'new' } } });
  assert(GAME.campaign && GAME.campaign.turn === 1);
});
let camp;
t('Campaign scene draws, pans, zooms, selects and opens every panel', () => {
  camp = new CampaignScene(); camp.create(); frames(camp, 5);
  camp.zoomAt(640, 360, 3); frames(camp, 5); camp.zoomAt(640, 360, 0.2); frames(camp, 3);
  camp.sel = 'N01'; camp.refreshUI(); assert(document.getElementById('left').innerHTML.includes('Vayunagar'));
  ['diplo', 'gens'].forEach((a) => click(camp, a)); click(camp, 'close');
  click(camp, 'recruit'); click(camp, 'muster'); click(camp, 'fort');
  assert(GAME.campaign.armies.length >= 12);
});
t('moving an army into an enemy province prompts for war, then for battle', () => {
  const C = GAME.campaign, a = C.armies.find((x) => x.faction === C.player.faction);
  camp.sel = a.at; camp.selArmy = a.id; frames(camp, 2);
  camp.tryMove('N02'); assert(document.getElementById('modal').innerHTML.includes('Declare war'));
  click(camp, 'war'); assert(document.getElementById('modal').innerHTML.includes('Fight in real time'));
  assert(camp._setup.playerUnits.length > 0);
});
t('auto-resolve completes and the turn ends with an autosave', () => {
  click(camp, 'auto'); assert(/Victory|Defeat/.test(document.getElementById('modal').innerHTML)); click(camp, 'next');
  click(camp, 'end'); assert(localStorage.getItem(GAME.SAVE_KEY)); assert(GAME.campaign.turn === 2);
});
t('battle scene runs: movement, attacks, tactical switch, orders, skill, finish', () => {
  const C = GAME.campaign, a = C.armies.find((x) => x.faction === C.player.faction); a.moved = false;
  const target = C.sp(a.at).neighbours.find((n) => C.p[n].owner !== C.player.faction) || 'N02';
  C.declareWar(C.player.faction, C.p[target].owner === 'neutral' ? 'vajra' : C.p[target].owner);
  const b = { attackerArmy: a.id, from: a.at, to: target, attacker: C.player.faction, defender: C.p[target].owner, defArmyIds: [] };
  const setup = C.battleSetup(b);
  const bs = new BattleScene(); bs.init({ mode: 'campaign', setup, battle: b }); bs.create();
  const K = bs.keys; frames(bs, 20);
  K.D.isDown = true; frames(bs, 10); K.D.isDown = false;
  bs.input.handlers.pointerdown({ x: 700, y: 360, button: 0 }); bs.input.handlers.pointerdown({ x: 700, y: 360, button: 2 });
  K.SPACE._j = true; K.Q._j = true; frames(bs, 5);
  K.TAB._j = true; frames(bs, 30); assert.strictEqual(bs.mode, 'tactical');
  bs.input.handlers.pointerdown({ x: 400, y: 300, button: 0 }); K.ONE._j = true; frames(bs, 2);
  K.X._j = true; K.H._j = true; frames(bs, 2); bs.input.handlers.pointerdown({ x: 800, y: 300, button: 2 }); K.R._j = true; K.G._j = true; frames(bs, 60);
  bs.input.handlers.wheel(null, null, 0, 200); frames(bs, 10);
  K.TAB._j = true; frames(bs, 5); assert.strictEqual(bs.mode, 'follow');
  K.ESC._j = true; frames(bs, 3); assert(bs.ended);
  bs.input.handlers.pointerdown({ x: 1, y: 1, button: 0 });
  const last = calls.start.pop(); assert.strictEqual(last[0], 'Campaign'); assert(GAME.afterBattle && GAME.afterBattle.summary);
});
t('campaign resumes from a finished battle and applies the result', () => {
  const c2 = new CampaignScene(); c2.create(); assert(!GAME.afterBattle);
  assert(/Victory|Defeat/.test(document.getElementById('modal').innerHTML));
});
t('quick battle (no campaign) runs and returns to the menu', () => {
  const bs = new BattleScene(); bs.init({ mode: 'quick', generalId: 'shivaji' }); bs.create(); frames(bs, 120);
  bs.battle.state = 'won'; frames(bs, 2); bs.input.handlers.pointerdown({ x: 1, y: 1, button: 0 });
  assert.strictEqual(calls.start.pop()[0], 'Menu');
});
console.log(`\n${n} smoke tests passed`);
