// Run with: node tests/campaign.test.js
const assert = require('assert');
const Campaign = require('../src/campaign/Campaign.js');
const data = require('../data/bharat_data.json');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('  ok  ' + name); };

console.log('Data');
t('96 provinces with positions and symmetric links', () => {
  const ids = Object.keys(data.provinces); assert.strictEqual(ids.length, 96);
  for (const id of ids) {
    const p = data.provinces[id]; assert(p.pos && p.pos.x > 0);
    for (const nb of p.neighbours) assert(data.provinces[nb].neighbours.includes(id), id + '-' + nb);
  }
});
t('map is one connected graph', () => {
  const seen = new Set(['N01']), q = ['N01'];
  while (q.length) for (const nb of data.provinces[q.shift()].neighbours) if (!seen.has(nb)) { seen.add(nb); q.push(nb); }
  assert.strictEqual(seen.size, 96);
});

console.log('Campaign');
t('new campaign, recruit, muster and move', () => {
  const c = new Campaign(data, { faction: 'surya', general: 'ashoka' });
  assert.strictEqual(c.owned('surya').length, 4);
  const g0 = c.f.surya.gold;
  assert(c.recruit('N08', 'spearmen').ok); assert(c.f.surya.gold < g0);
  assert(c.muster('N01').ok);
  const a = c.armies.find((x) => x.faction === 'surya');
  assert(a.general === 'ashoka');
  const reach = c.reachable(a.id); assert(reach.length >= 3);
});
t('capturing an empty province works; owned counts change', () => {
  const c = new Campaign(data, { faction: 'surya' });
  c.p.N05.garrison = []; // empty neutral valley next to N04? N05 neighbours N04
  const a = c.armies.find((x) => x.faction === 'surya'); a.at = 'N04';
  const r = c.moveArmy(a.id, 'N05'); assert.strictEqual(r.kind, 'capture');
  assert.strictEqual(c.p.N05.owner, 'surya');
});
t('attacking another faction asks for a war declaration', () => {
  const c = new Campaign(data, { faction: 'surya' });
  const a = c.armies.find((x) => x.faction === 'surya'); a.at = 'N01';
  const r = c.moveArmy(a.id, 'N02'); assert(r.needsWar === 'vajra');
  const r2 = c.moveArmy(a.id, 'N02', { declareWar: true }); assert.strictEqual(r2.kind, 'battle');
  assert.strictEqual(c.getStatus('surya', 'vajra'), 'war');
});
t('auto-resolve gives a winner and consistent state', () => {
  const c = new Campaign(data, { faction: 'surya' });
  const a = c.armies.find((x) => x.faction === 'surya'); a.at = 'N01';
  const r = c.moveArmy(a.id, 'N02', { declareWar: true });
  const out = c.autoResolve(r.battle);
  assert(typeof out.attackerWon === 'boolean');
  assert(c.armies.every((x) => c.count(x.units) > 0));
});
t('battleSetup gives both armies, a commander and terrain', () => {
  const c = new Campaign(data, { faction: 'surya' });
  const a = c.armies.find((x) => x.faction === 'surya'); a.at = 'N01';
  const r = c.moveArmy(a.id, 'N02', { declareWar: true });
  const s = c.battleSetup(r.battle);
  assert(s.playerUnits.length && s.enemyUnits.length && s.commander.leadership > 0 && s.terrain === 'mountain' && s.hasFort);
});
t('diplomacy: trade then alliance needs trust', () => {
  const c = new Campaign(data, { faction: 'surya' });
  assert(c.diplomacy('trade', 'vardhan').ok);
  assert(!c.diplomacy('alliance', 'vardhan').ok);
  for (let i = 0; i < 35; i++) c.addRel('surya', 'vardhan', 1);
  assert(c.diplomacy('alliance', 'vardhan').ok);
});
t('general levels up from XP and stats rise', () => {
  const c = new Campaign(data, { faction: 'surya' }); const v = c.gen.ashoka.valor;
  c.addXP('ashoka', 1000); assert(c.gen.ashoka.level > 3 && c.gen.ashoka.valor > v);
});
t('save and load round-trips', () => {
  const c = new Campaign(data, { faction: 'vajra', general: 'shivaji' });
  c.recruit('N02', 'spearmen'); c.endTurn();
  const d = Campaign.fromJSON(data, c.toJSON());
  assert.strictEqual(d.turn, c.turn); assert.strictEqual(d.f.vajra.gold, c.f.vajra.gold);
  assert.strictEqual(JSON.stringify(d.p), JSON.stringify(c.p)); d.endTurn();
});

console.log('\nAI-only simulation (all 12 factions, 150 turns)');
for (const seed of [1, 2, 3]) {
  const c = new Campaign(data, { faction: 'surya', autoPlayer: true, seed });
  let negative = 0, t0 = Date.now();
  for (let i = 0; i < 150; i++) {
    c.endTurn();
    for (const f of Object.values(c.f)) if (f.gold < 0 || f.food < 0 || f.iron < 0 || f.timber < 0) negative++;
    for (const a of c.armies) assert(c.count(a.units) > 0 && c.p[a.at]);
  }
  const owners = {}; Object.values(c.p).forEach((p) => { owners[p.owner] = (owners[p.owner] || 0) + 1; });
  const alive = Object.keys(c.f).filter((k) => c.f[k].alive).length;
  const top = Object.entries(owners).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => k + ':' + v).join('  ');
  console.log(`  seed ${seed}: factions alive ${alive}/12, neutral ${owners.neutral || 0}, top ${top}, armies ${c.armies.length}, ${Date.now() - t0} ms, negatives ${negative}`);
  assert.strictEqual(negative, 0);
}
console.log(`\n${n} tests passed`);
