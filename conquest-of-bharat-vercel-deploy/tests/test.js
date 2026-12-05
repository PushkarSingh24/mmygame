// Run with:  node tests/test.js
const assert = require('assert');
const Rules = require('../src/sim/rules.js');
const Battle = require('../src/sim/Battle.js');
const data = require('../data/bharat_data.json');
const r = data.battleRules;
let passed = 0;
const t = (name, fn) => { fn(); passed++; console.log('  ok  ' + name); };

console.log('Rules');
t('damage is armour-scaled and never zero', () => {
  assert(Math.abs(Rules.damage(24, 1, 15, 1) - 20.87) < 0.01);
  assert(Rules.damage(1, 1, 500, 1) > 0);
});
t('start morale and rout line use leadership', () => {
  assert(Math.abs(Rules.startMorale(98, r) - 84.5) < 1e-9);
  assert(Math.abs(Rules.routAt(98, r) - 20.2) < 1e-9);
  assert.strictEqual(Rules.routAt(null, r), 30);
});
t('morale states have hysteresis', () => {
  assert.strictEqual(Rules.nextState('ok', 35, 20, r), 'waver');
  assert.strictEqual(Rules.nextState('waver', 20, 20, r), 'rout');
  assert.strictEqual(Rules.nextState('rout', 30, 20, r), 'rout');   // below routAt+gap
  assert.strictEqual(Rules.nextState('rout', 41, 20, r), 'ok');
});
t('aggro depends on order', () => {
  assert.strictEqual(Rules.aggroFor('retreat', 'player'), 0);
  assert(Rules.aggroFor('hold', 'player') < Rules.aggroFor('follow', 'player'));
});
t('every formation gives distinct, symmetric slots', () => {
  for (const shape of Object.keys(data.formations)) {
    const pts = [0, 1, 2, 3, 4].map((i) => Rules.slotOffset(shape, i, 5));
    const keys = new Set(pts.map((p) => p.lx.toFixed(1) + ',' + p.ly.toFixed(1)));
    assert.strictEqual(keys.size, 5, shape + ' slots overlap');
    if (shape !== 'standard') assert(Math.abs(pts[0].ly + pts[4].ly) < 1e-9, shape + ' not symmetric');
  }
  const w = Rules.slotOffset('wedge', 2, 5);
  assert(w.lx === 0 || Math.abs(w.lx) < 1e-9); // tip soldier is the front-most
});
t('slotWorld rotates with facing', () => {
  const p = Rules.slotWorld(0, 0, Math.PI / 2, { lx: 10, ly: 0 });
  assert(Math.abs(p.x) < 1e-9 && Math.abs(p.y - 10) < 1e-9);
});

console.log('Battle');
t('spawns 3 player squads, 3 enemy squads and a general', () => {
  const b = new Battle(data, { generalId: 'ashoka' });
  assert.strictEqual(b.units.length, 1 + 15 + 15);
  assert.strictEqual(Object.keys(b.squads).length, 6);
  assert(b.general.maxHp > 200);
});
t('every starter general can start a battle', () => {
  for (const id of ['ashoka', 'shivaji', 'lachit']) new Battle(data, { generalId: id }).update(0.016, {});
});
t('light attack damages an enemy in front, not behind', () => {
  const b = new Battle(data);
  const e = b.units.find((u) => u.team === 'enemy');
  b.general.x = 1000; b.general.y = 1000; b.general.facing = 0;
  e.x = 1040; e.y = 1000; const hp = e.hp;
  assert(b.lightAttack()); assert(e.hp < hp);
  const e2 = b.units.filter((u) => u.team === 'enemy')[1];
  e2.x = 960; e2.y = 1000; const hp2 = e2.hp; b.cd.heavy = 0; b.heavyAttack();
  assert.strictEqual(e2.hp, hp2);
});
t('dodge makes the general immune for a moment', () => {
  const b = new Battle(data);
  const e = b.units.find((u) => u.team === 'enemy');
  assert(b.dodge()); const hp = b.general.hp;
  assert.strictEqual(b.dealDamage(e, b.general, 1), 0); assert.strictEqual(b.general.hp, hp);
});
t('deaths lower own squad morale', () => {
  const b = new Battle(data);
  const sq = b.squads[5], m = sq.morale, u = sq.members[0];
  b.kill(u); assert(sq.morale < m);
});
t('orders and shapes only affect selected squads', () => {
  const b = new Battle(data);
  b.selectSquad(1); b.setShape('wedge'); b.setOrder('move', 900, 900);
  assert.strictEqual(b.squads[1].shape, 'wedge'); assert.strictEqual(b.squads[0].shape, 'standard');
  assert.strictEqual(b.squads[1].order, 'move'); assert.strictEqual(b.squads[0].order, 'follow');
});
t('shield wall moves slower than standard', () => {
  const run = (shape) => {
    const b = new Battle(data); b.selectSquad(0); b.setShape(shape); b.setOrder('move', 1400, 1000);
    for (let i = 0; i < 90; i++) b.update(1 / 30, {});
    return b.squads[0].cx;
  };
  assert(run('shield_wall') < run('standard') - 10);
});
t('skills run for all starters', () => {
  for (const id of ['ashoka', 'shivaji', 'lachit']) {
    const b = new Battle(data, { generalId: id });
    b.units.filter((u) => u.team === 'enemy').forEach((e) => { e.x = b.general.x + 60; e.y = b.general.y; });
    assert(b.useSkill()); assert(!b.useSkill());
  }
});

// ---- simulated games with simple bots ----
function play(opts, seconds = 150) {
  const b = new Battle(data, { generalId: opts.general || 'ashoka' });
  const dt = 1 / 30; let noRout = true;
  for (let i = 0; i < seconds / dt && b.state === 'running'; i++) {
    const G = b.general;
    let input = {};
    if (opts.bot === 'aggressive') {
      const n = b.nearestEnemy(G);
      if (n) {
        const a = Math.atan2(n.unit.y - G.y, n.unit.x - G.x);
        input = { move: n.d > 50 ? { x: Math.cos(a), y: Math.sin(a) } : { x: 0, y: 0 }, aim: a };
        if (n.d < 60) { b.lightAttack(); if (i % 40 === 0) b.heavyAttack(); }
        if (n.d < 150 && i % 90 === 0) b.useSkill();
      }
    } else if (opts.bot === 'hold') {
      // stay at the start, keep squads in follow order
    }
    if (opts.shape && i === 0) { [0, 1, 2].forEach((s) => { b.selectSquad(s); b.setShape(opts.shape); }); }
    b.update(dt, input); b.events.length = 0;
  }
  return b;
}
t('a full battle runs without errors and ends', () => {
  const b = play({ bot: 'aggressive' });
  assert(b.state !== 'running', 'battle should end within 150 s');
});

console.log('\nBalance snapshot (150 s simulated, 30 fps)');
for (const [label, o] of [
  ['idle general, follow', { bot: 'hold' }],
  ['aggressive general, standard', { bot: 'aggressive' }],
  ['aggressive general, shield wall', { bot: 'aggressive', shape: 'shield_wall' }],
  ['aggressive Shivaji', { bot: 'aggressive', general: 'shivaji' }],
  ['aggressive Lachit', { bot: 'aggressive', general: 'lachit' }],
]) {
  const b = play(o);
  const mine = b.units.filter((u) => u.alive && u.team === 'player' && !u.isGeneral).length;
  const foes = b.units.filter((u) => u.alive && u.team === 'enemy').length;
  console.log(`  ${label.padEnd(34)} ${b.state.padEnd(8)} t=${b.time.toFixed(0).padStart(3)}s  soldiers left ${mine}/15  enemies left ${foes}/15  fort ${b.fort.progress.toFixed(0)}%`);
}
console.log(`\n${passed} tests passed`);
