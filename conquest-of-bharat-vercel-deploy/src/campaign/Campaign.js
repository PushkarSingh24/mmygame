/* Campaign layer: provinces, armies, economy, AI, diplomacy, events, saving. No Phaser. */
(function (root) {
  const SAVE_VERSION = 1;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pairKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);

  class Campaign {
    constructor(data, opts = {}) {
      this.data = data;
      this.cr = data.campaignRules;
      this.seed = (opts.seed || 12345) >>> 0;
      this.turn = 1;
      this.player = { faction: opts.faction || 'surya', general: opts.general || 'ashoka' };
      this.autoPlayer = !!opts.autoPlayer; // lets the AI play the player's faction (tests, demos)
      this.over = null; this.log = []; this.pending = []; this.nextArmyId = 1;
      this.rel = {}; this.status = {}; this.warTurns = {};
      this.gen = JSON.parse(JSON.stringify(data.generals));
      Object.values(this.gen).forEach((g) => { g.unlocked = !!g.starter || g.id === 'captain'; });
      this.f = {}; this.p = {}; this.armies = [];
      for (const [id, fd] of Object.entries(data.factions)) {
        if (id === 'neutral') continue;
        this.f[id] = { gold: fd.gold, food: fd.food, iron: fd.iron, timber: fd.timber, alive: true };
      }
      for (const [id, pd] of Object.entries(data.provinces)) {
        this.p[id] = { owner: pd.startOwner, loyalty: pd.loyalty, fort: pd.fortification, garrison: JSON.parse(JSON.stringify(pd.garrison)), blocked: 0, recruited: 0 };
      }
      for (const [id, fd] of Object.entries(data.factions)) {
        if (id === 'neutral') continue;
        const cap = fd.capital, mk = (n) => fd.units.slice(1, 4).map((u) => ({ unit: u, count: n }));
        this.armies.push({ id: this.nextArmyId++, faction: id, at: cap, units: [{ unit: 'militia', count: 4 }, ...mk(2)], general: id === this.player.faction ? this.player.general : null, moved: false });
      }
      this.say(`Turn 1. You lead the ${data.factions[this.player.faction].name} with ${data.generals[this.player.general].name}.`);
    }

    // ---------- small utilities ----------
    rnd() { // mulberry32
      this.seed = (this.seed + 0x6d2b79f5) >>> 0;
      let t = this.seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    say(msg) { this.log.unshift(`T${this.turn}: ${msg}`); if (this.log.length > 80) this.log.pop(); }
    fname(id) { return id === 'neutral' ? 'Independents' : this.data.factions[id].name; }
    isPlayer(fid) { return fid === this.player.faction && !this.autoPlayer; }
    sp(id) { return this.data.provinces[id]; } // static province data
    units(k) { return this.data.units[k]; }
    owned(fid) { return Object.keys(this.p).filter((id) => this.p[id].owner === fid); }
    armiesAt(id) { return this.armies.filter((a) => a.at === id); }
    count(list) { return list.reduce((s, e) => s + e.count, 0); }
    key(a, b) { return pairKey(a, b); }
    getStatus(a, b) { return a === b ? 'own' : this.status[pairKey(a, b)] || 'peace'; }
    getRel(a, b) { return this.rel[pairKey(a, b)] || 0; }
    addRel(a, b, v) { this.rel[pairKey(a, b)] = clamp(this.getRel(a, b) + v, -100, 100); }

    addUnits(list, unit, n) {
      const e = list.find((x) => x.unit === unit);
      if (e) e.count += n; else list.push({ unit, count: n });
    }
    mergeLists(...lists) { const out = []; lists.forEach((l) => l.forEach((e) => this.addUnits(out, e.unit, e.count))); return out; }
    clean(list) { return list.filter((e) => e.count > 0); }

    strength(list, commander) {
      let s = 0;
      for (const e of list) { const u = this.units(e.unit); s += e.count * (u.hp / 100) * (u.attack / 20) * (1 + u.defence / 100); }
      return s * (1 + (commander ? commander.leadership : 40) / 200);
    }
    factionStrength(fid) {
      let l = []; this.armies.filter((a) => a.faction === fid).forEach((a) => { l = l.concat(a.units); });
      this.owned(fid).forEach((id) => { l = l.concat(this.p[id].garrison); });
      return this.strength(l);
    }
    commanderOf(army) { return (army && army.general && this.gen[army.general]) || this.gen.captain; }

    // ---------- player & AI actions ----------
    recruitCost(unit) {
      const u = this.units(unit);
      return { gold: u.cost, iron: u.tier >= 3 ? u.tier * 2 : 0, timber: u.type === 'naval' ? 4 : 0 };
    }
    canAfford(fid, c) { const f = this.f[fid]; return f.gold >= c.gold && f.iron >= c.iron && f.timber >= c.timber; }
    pay(fid, c) { const f = this.f[fid]; f.gold -= c.gold; f.iron -= c.iron; f.timber -= c.timber; }

    recruit(pid, unit) {
      const p = this.p[pid], sp = this.sp(pid), fid = p.owner;
      if (!this.f[fid]) return { ok: false, msg: 'Not your province.' };
      if (!this.data.factions[fid].units.includes(unit)) return { ok: false, msg: 'Your faction cannot train that unit.' };
      if (this.units(unit).type === 'naval' && !sp.isPort) return { ok: false, msg: 'Ships need a port province.' };
      if (p.recruited >= Math.floor(sp.manpower / 20)) return { ok: false, msg: 'No manpower left here this turn.' };
      const c = this.recruitCost(unit);
      if (!this.canAfford(fid, c)) return { ok: false, msg: 'Not enough resources.' };
      this.pay(fid, c); p.recruited++;
      this.addUnits(p.garrison, unit, 1);
      return { ok: true, msg: `Recruited ${this.units(unit).name}.` };
    }

    muster(pid) {
      const p = this.p[pid], fid = p.owner;
      const flat = []; p.garrison.forEach((e) => { for (let i = 0; i < e.count; i++) flat.push(e.unit); });
      flat.sort((a, b) => this.units(b).tier - this.units(a).tier);
      const take = flat.slice(0, Math.max(0, flat.length - this.cr.musterKeepGarrison));
      if (!take.length) return { ok: false, msg: 'Not enough troops to muster an army.' };
      const here = this.armies.find((a) => a.faction === fid && a.at === pid);
      const room = this.cr.armyCap - (here ? this.count(here.units) : 0);
      if (room <= 0) return { ok: false, msg: 'Army is at its size limit.' };
      const moved = take.slice(0, room), left = flat.filter((_, i) => i >= moved.length);
      p.garrison = [];
      left.forEach((u) => this.addUnits(p.garrison, u, 1));
      if (here) moved.forEach((u) => this.addUnits(here.units, u, 1));
      else {
        const army = { id: this.nextArmyId++, faction: fid, at: pid, units: [], general: null, moved: false };
        moved.forEach((u) => this.addUnits(army.units, u, 1));
        if (this.isPlayer(fid)) army.general = this.freeGeneral();
        this.armies.push(army);
      }
      return { ok: true, msg: `Mustered ${moved.length} troops.` };
    }

    freeGeneral() {
      const used = new Set(this.armies.map((a) => a.general).filter(Boolean));
      const pick = [this.player.general, ...Object.keys(this.gen)].find((g) => this.gen[g].unlocked && g !== 'captain' && !used.has(g));
      return pick || null;
    }

    assignCommander(armyId, gid) {
      const a = this.armies.find((x) => x.id === armyId);
      if (!a || !this.isPlayer(a.faction)) return { ok: false };
      if (gid && (!this.gen[gid] || !this.gen[gid].unlocked)) return { ok: false, msg: 'That general is not available yet.' };
      this.armies.forEach((o) => { if (gid && o.general === gid) o.general = null; });
      a.general = gid || null;
      return { ok: true };
    }

    fortify(pid) {
      const p = this.p[pid], c = this.cr.fortifyCost, f = this.f[p.owner];
      if (!f) return { ok: false, msg: 'Not yours.' };
      if (p.fort >= this.cr.maxFort) return { ok: false, msg: 'Already at the highest level.' };
      if (!this.canAfford(p.owner, c)) return { ok: false, msg: 'Not enough resources.' };
      this.pay(p.owner, c); p.fort++;
      return { ok: true, msg: `Fortification raised to level ${p.fort}.` };
    }

    // Targets an army could move to right now.
    reachable(armyId) {
      const a = this.armies.find((x) => x.id === armyId);
      if (!a || a.moved) return [];
      return this.sp(a.at).neighbours.filter((n) => this.p[n].blocked <= 0).map((n) => {
        const o = this.p[n].owner;
        const hostile = o !== a.faction && this.getStatus(a.faction, o) !== 'alliance';
        return { id: n, kind: hostile ? (this.defendersAt(n).units.length ? 'attack' : 'capture') : 'move', owner: o,
          needsWar: hostile && o !== 'neutral' && this.getStatus(a.faction, o) !== 'war' };
      });
    }

    defendersAt(pid) {
      const o = this.p[pid].owner;
      const armies = this.armies.filter((a) => a.at === pid && a.faction === o);
      const units = this.mergeLists(this.p[pid].garrison, ...armies.map((a) => a.units));
      return { units: this.clean(units), armies };
    }

    moveArmy(armyId, to, opts = {}) {
      const a = this.armies.find((x) => x.id === armyId);
      if (!a || a.moved) return { ok: false, msg: 'That army has already moved.' };
      const t = this.reachable(armyId).find((r) => r.id === to);
      if (!t) return { ok: false, msg: 'Cannot move there.' };
      if (t.kind === 'move') { a.at = to; a.moved = true; this.mergeArmies(); return { ok: true, kind: 'move' }; }
      if (t.needsWar) {
        if (!opts.declareWar) return { ok: false, needsWar: t.owner, msg: `This means war with ${this.fname(t.owner)}.` };
        this.declareWar(a.faction, t.owner);
      }
      if (t.kind === 'capture') { this.capture(to, a.faction, a); a.at = to; a.moved = true; this.mergeArmies(); return { ok: true, kind: 'capture' }; }
      const def = this.defendersAt(to);
      const battle = { attackerArmy: a.id, from: a.at, to, attacker: a.faction, defender: t.owner, defArmyIds: def.armies.map((x) => x.id) };
      a.moved = true;
      return { ok: true, kind: 'battle', battle };
    }

    capture(pid, fid, army) {
      const p = this.p[pid], prev = p.owner;
      p.owner = fid; p.loyalty = this.cr.conqueredLoyalty; p.garrison = []; p.blocked = 0;
      this.say(`${this.fname(fid)} took ${this.sp(pid).name}${prev !== 'neutral' ? ' from ' + this.fname(prev) : ''}.`);
      if (prev !== 'neutral') this.checkEliminated(prev);
    }

    mergeArmies() {
      const keep = [];
      for (const a of this.armies) {
        const m = keep.find((k) => k.faction === a.faction && k.at === a.at && this.count(k.units) + this.count(a.units) <= this.cr.armyCap);
        if (m) { m.units = this.mergeLists(m.units, a.units); m.general = m.general || a.general; m.moved = m.moved && a.moved; }
        else keep.push(a);
      }
      this.armies = keep.filter((a) => this.count(a.units) > 0);
    }

    // ---------- battles ----------
    battleSetup(b) {
      const playerAtt = this.isPlayer(b.attacker);
      const att = this.armies.find((a) => a.id === b.attackerArmy);
      const def = this.defendersAt(b.to);
      const attUnits = att ? att.units : [];
      const playerArmy = playerAtt ? att : this.armies.filter((a) => a.at === b.to && this.isPlayer(a.faction)).sort((x, y) => this.count(y.units) - this.count(x.units))[0];
      const sp = this.sp(b.to), fort = this.p[b.to].fort;
      return {
        playerUnits: this.clean(playerAtt ? attUnits : def.units), enemyUnits: this.clean(playerAtt ? def.units : attUnits),
        commander: this.commanderOf(playerArmy), commanderId: playerArmy && playerArmy.general,
        terrain: sp.terrainType, province: sp.name, fort, hasFort: fort >= 3, playerIsAttacker: playerAtt,
        enemyDefMult: playerAtt ? 1 + 0.05 * fort : 1, playerDefMult: playerAtt ? 1 : 1 + 0.05 * fort,
      };
    }

    autoResolve(b) {
      const att = this.armies.find((a) => a.id === b.attackerArmy), def = this.defendersAt(b.to);
      const defArmy = def.armies.slice().sort((x, y) => this.count(y.units) - this.count(x.units))[0];
      const sp = this.sp(b.to), fort = this.p[b.to].fort;
      const terrain = sp.defenceMod * (1 + 0.1 * fort);
      const aStr = this.strength(att.units, this.commanderOf(att)) * (0.9 + 0.2 * this.rnd());
      const dStr = this.strength(def.units, this.commanderOf(defArmy)) * terrain * (0.9 + 0.2 * this.rnd());
      const ratio = aStr / Math.max(0.01, dStr), r = Math.max(ratio, 1 / ratio);
      const winLoss = clamp(0.5 / (r * r), 0.05, 0.6), loseLoss = clamp(0.7 + 0.3 * (r - 1), 0.7, 1);
      const attackerWon = ratio > 1;
      const shrink = (list, f) => this.clean(list.map((e) => ({ unit: e.unit, count: Math.round(e.count * (1 - f)) })));
      return this.finishBattle(b, attackerWon, shrink(att.units, attackerWon ? winLoss : loseLoss), shrink(def.units, attackerWon ? loseLoss : winLoss), { kills: Math.round(this.count(attackerWon ? def.units : att.units) * (attackerWon ? loseLoss : winLoss)) });
    }

    // res: { playerWon, playerSurvivors:[{unit,count}], enemySurvivors:[...], kills }
    applyBattleResult(b, res) {
      const playerAtt = this.isPlayer(b.attacker);
      const attackerWon = playerAtt ? res.playerWon : !res.playerWon;
      const attSurv = playerAtt ? res.playerSurvivors : res.enemySurvivors;
      const defSurv = playerAtt ? res.enemySurvivors : res.playerSurvivors;
      return this.finishBattle(b, attackerWon, attSurv, defSurv, res);
    }

    finishBattle(b, attackerWon, attSurv, defSurv, res) {
      const att = this.armies.find((a) => a.id === b.attackerArmy), p = this.p[b.to];
      const def = this.defendersAt(b.to);
      const attName = this.fname(b.attacker), place = this.sp(b.to).name;
      let xpGain = 0, xpWho = null;
      for (const side of [att, ...def.armies]) { if (side && this.isPlayer(side.faction) && side.general) { xpWho = side.general; } }
      if (attackerWon) {
        att.units = attSurv.length ? attSurv : [{ unit: 'militia', count: 1 }];
        this.armies = this.armies.filter((a) => !def.armies.includes(a));
        p.garrison = [];
        p.fort = Math.max(0, p.fort - 1);
        this.capture(b.to, b.attacker, att);
        att.at = b.to; this.mergeArmies();
        this.say(`${attName} won the battle of ${place}.`);
      } else {
        att.units = this.clean(attSurv.map((e) => ({ unit: e.unit, count: e.count })));
        if (!att.units.length) this.armies = this.armies.filter((a) => a !== att);
        const total = this.count(def.units) || 1, left = this.count(defSurv);
        const f = left / total;
        def.armies.forEach((a) => { a.units = this.clean(a.units.map((e) => ({ unit: e.unit, count: Math.round(e.count * f) }))); });
        p.garrison = this.clean(p.garrison.map((e) => ({ unit: e.unit, count: Math.round(e.count * f) })));
        this.armies = this.armies.filter((a) => this.count(a.units) > 0);
        this.say(`${attName} was repulsed at ${place}.`);
      }
      this.addRel(b.attacker, b.defender, -5);
      const playerWon = this.isPlayer(b.attacker) ? attackerWon : (this.isPlayer(b.defender) ? !attackerWon : null);
      if (xpWho) { xpGain = 30 + (res.kills || 0) * 3 + (playerWon ? 60 : 0); this.addXP(xpWho, xpGain); }
      this.checkEnd();
      return { attackerWon, playerWon, xpGain, xpWho };
    }

    addXP(gid, xp) {
      const g = this.gen[gid]; if (!g) return;
      g.xp += xp;
      while (g.level < this.cr.maxLevel && g.xp >= 100 + g.level * 50) {
        g.xp -= 100 + g.level * 50; g.level++;
        const keys = ['valor', 'intelligence', 'leadership', 'agility'];
        keys.forEach((k) => { g[k] = Math.min(100, g[k] + 1); });
        const top = keys.reduce((a, b) => (g[b] > g[a] ? b : a));
        g[top] = Math.min(100, g[top] + 1);
        this.say(`${g.name} reached level ${g.level}!`);
      }
    }

    // ---------- diplomacy ----------
    declareWar(a, b) {
      const prev = this.getStatus(a, b);
      if (prev === 'alliance') this.say(`${this.fname(a)} broke its alliance with ${this.fname(b)}.`);
      this.status[pairKey(a, b)] = 'war'; this.warTurns[pairKey(a, b)] = 0;
      this.addRel(a, b, -30);
      this.say(`${this.fname(a)} declared war on ${this.fname(b)}.`);
    }

    diplomacy(action, other) {
      const me = this.player.faction, s = this.getStatus(me, other), rel = this.getRel(me, other);
      if (!this.f[other] || !this.f[other].alive) return { ok: false, msg: 'They no longer exist.' };
      const ratio = this.factionStrength(me) / Math.max(0.1, this.factionStrength(other));
      if (action === 'war') { if (s === 'war') return { ok: false, msg: 'Already at war.' }; this.declareWar(me, other); return { ok: true, msg: 'War declared.' }; }
      if (action === 'peace') {
        if (s !== 'war') return { ok: false, msg: 'You are not at war.' };
        if ((this.warTurns[pairKey(me, other)] || 0) >= this.cr.peaceWeariness || ratio > 1.4 || ratio < 0.6) { this.status[pairKey(me, other)] = 'peace'; this.addRel(me, other, 10); return { ok: true, msg: 'Peace accepted.' }; }
        return { ok: false, msg: 'They refuse; the war is still young.' };
      }
      if (s === 'war') return { ok: false, msg: 'Make peace first.' };
      if (action === 'trade') {
        if (s === 'trade' || s === 'alliance') return { ok: false, msg: 'Already trading.' };
        if (rel > -10) { this.status[pairKey(me, other)] = 'trade'; return { ok: true, msg: 'Trade agreement signed (+10 gold per turn each).' }; }
        return { ok: false, msg: 'They distrust you.' };
      }
      if (action === 'alliance') {
        if (s === 'alliance') return { ok: false, msg: 'Already allied.' };
        if (rel >= 30) { this.status[pairKey(me, other)] = 'alliance'; return { ok: true, msg: 'Alliance formed.' }; }
        return { ok: false, msg: 'They do not trust you enough (relations 30+ needed; trade and peace build trust).' };
      }
      return { ok: false };
    }

    // ---------- turn processing ----------
    endTurn() {
      if (this.over) return;
      // 1. AI factions (and the player if autoPlayer) act
      for (const fid of Object.keys(this.f)) if (this.f[fid].alive && !this.isPlayer(fid)) this.aiTurn(fid);
      // 2. economy, loyalty, relations
      for (const fid of Object.keys(this.f)) if (this.f[fid].alive) this.economy(fid);
      this.updateRelations();
      this.randomEvent();
      Object.values(this.p).forEach((p) => { p.recruited = 0; if (p.blocked > 0) p.blocked--; });
      this.armies.forEach((a) => { a.moved = false; });
      this.mergeArmies();
      this.checkUnlocks();
      this.turn++;
      this.checkEnd();
    }

    economy(fid) {
      const f = this.f[fid], cr = this.cr;
      const mine = this.owned(fid);
      for (const id of mine) {
        const p = this.p[id], sp = this.sp(id), k = clamp(p.loyalty / 100, 0.3, 1);
        f.gold += sp.income.gold * k / 10; f.food += sp.income.food * k / 10;
        f.iron += sp.income.iron * k / 10; f.timber += sp.income.timber * k / 10;
        const garrisoned = this.count(p.garrison) + this.armiesAt(id).filter((a) => a.faction === fid).reduce((s, a) => s + this.count(a.units), 0);
        p.loyalty = clamp(p.loyalty + (garrisoned >= 3 ? cr.garrisonLoyaltyGain : -1), 0, 100);
        if (p.loyalty < cr.rebelLoyalty && sp.category !== 'Capital') {
          if (this.armiesAt(id).some((a) => a.faction === fid)) p.loyalty += 10;
          else if (this.rnd() < 0.1) { p.owner = 'neutral'; p.garrison = [{ unit: 'militia', count: 3 }]; p.loyalty = 60; this.say(`${sp.name} rebelled against ${this.fname(fid)}!`); }
        }
      }
      Object.keys(this.f).forEach((o) => { const s = this.getStatus(fid, o); if (o !== fid && (s === 'trade' || s === 'alliance') && this.f[o].alive) f.gold += 10; });
      const mine2 = this.armies.filter((a) => a.faction === fid);
      mine2.forEach((a) => { a.units.forEach((e) => { f.gold -= this.units(e.unit).upkeep * e.count * cr.upkeepFactor; }); });
      mine2.forEach((a) => {
        const own = this.p[a.at].owner;
        if (own !== fid && this.getStatus(fid, own) !== 'alliance') f.food -= this.count(a.units) * cr.foodPerUnit;
      });
      if (f.gold < 0) {
        f.gold = 0;
        const big = mine2.sort((x, y) => this.count(y.units) - this.count(x.units))[0];
        if (big && this.count(big.units) > 1) { big.units[0].count--; big.units = this.clean(big.units); if (this.isPlayer(fid)) this.say('Unpaid troops are deserting!'); }
      }
      if (f.food < 0) {
        f.food = 0;
        mine2.forEach((a) => {
          const own = this.p[a.at].owner;
          if (own === fid || this.getStatus(fid, own) === 'alliance') return;
          a.units = this.clean(a.units.map((e) => ({ unit: e.unit, count: Math.max(0, e.count - Math.max(1, Math.round(e.count * cr.starveLoss))) })));
          if (this.isPlayer(fid)) this.say('An army is starving beyond your borders!');
        });
        this.armies = this.armies.filter((a) => this.count(a.units) > 0);
      }
    }

    updateRelations() {
      const ids = Object.keys(this.f);
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i], b = ids[j], s = this.getStatus(a, b);
        if (s === 'war') {
          this.warTurns[pairKey(a, b)] = (this.warTurns[pairKey(a, b)] || 0) + 1;
          this.addRel(a, b, -2);
          if (!this.isPlayer(a) && !this.isPlayer(b) && this.warTurns[pairKey(a, b)] > 6 && this.rnd() < 0.15) this.status[pairKey(a, b)] = 'peace';
        } else if (s === 'trade' || s === 'alliance') this.addRel(a, b, 1);
        else if (this.rel[pairKey(a, b)] < 10) this.addRel(a, b, 0.5);
      }
    }

    randomEvent() {
      if (this.rnd() > this.cr.eventChance) return;
      const mine = this.owned(this.player.faction); if (!mine.length) return;
      const id = mine[Math.floor(this.rnd() * mine.length)], p = this.p[id], f = this.f[this.player.faction], name = this.sp(id).name;
      const ev = [
        () => { f.gold += 40; this.say(`A caravan paid tolls at ${name}: +40 gold.`); },
        () => { f.food = Math.max(0, f.food - 30); this.say(`Floods damaged the granaries near ${name}: -30 food.`); },
        () => { p.blocked = 2; this.say(`A landslide blocked ${name} for 2 turns.`); },
        () => { p.loyalty = Math.max(0, p.loyalty - 15); this.say(`Unrest in ${name}: loyalty -15.`); },
        () => { f.food += 40; this.say(`A bumper harvest at ${name}: +40 food.`); },
      ];
      ev[Math.floor(this.rnd() * ev.length)]();
    }

    checkUnlocks() {
      const n = this.owned(this.player.faction).length, order = Object.keys(this.gen).filter((g) => !this.gen[g].unlocked);
      const should = Math.floor(n / this.cr.unlockEvery);
      const have = Object.values(this.gen).filter((g) => g.unlocked && !g.starter && g.id !== 'captain').length;
      for (let i = have; i < should && order.length; i++) { const g = this.gen[order.shift()]; g.unlocked = true; this.say(`${g.name} joins your court!`); }
    }

    checkEliminated(fid) {
      if (!this.f[fid]) return;
      if (!this.owned(fid).length) {
        this.f[fid].alive = false;
        this.armies = this.armies.filter((a) => a.faction !== fid);
        this.say(`${this.fname(fid)} has been destroyed.`);
      }
    }

    checkEnd() {
      const me = this.player.faction;
      if (this.autoPlayer) return;
      if (!this.owned(me).length) this.over = 'lost';
      else {
        const caps = this.owned(me).filter((id) => this.sp(id).category === 'Capital').length;
        if (this.owned(me).length >= this.cr.victoryProvinces && caps >= this.cr.victoryCapitals) this.over = 'won';
      }
    }

    // ---------- AI ----------
    provinceValue(id) {
      const w = { Capital: 6, Fortress: 3, 'Trade city': 4, Recruitment: 3, Resource: 2, Frontier: 2 };
      return w[this.sp(id).category] || 2;
    }

    aiTurn(fid) {
      const f = this.f[fid], fd = this.data.factions[fid], cap = fd.capital;
      const mine = this.owned(fid);
      if (!mine.length) return;
      // recruit up to the manpower limit, favouring the faction's strongest units it can afford
      for (const pid of mine) {
        const sp = this.sp(pid);
        if (!['Capital', 'Recruitment'].includes(sp.category)) continue;
        for (let tries = 0; tries < 3; tries++) {
          if (this.count(this.p[pid].garrison) >= 14) break;
          const opts = fd.units.filter((u) => (this.units(u).type !== 'naval' || sp.isPort) && this.canAfford(fid, this.recruitCost(u)) && f.gold > this.units(u).cost * 1.5);
          if (!opts.length) break;
          const u = opts[Math.floor(this.rnd() * opts.length)];
          if (!this.recruit(pid, u).ok) break;
        }
      }
      // muster an army where the garrison is large
      const hasArmy = this.armies.some((a) => a.faction === fid && this.count(a.units) >= 8);
      if (!hasArmy) {
        const best = mine.sort((a, b) => this.count(this.p[b].garrison) - this.count(this.p[a].garrison))[0];
        if (this.count(this.p[best].garrison) >= 9) this.muster(best);
      }
      for (const army of this.armies.filter((a) => a.faction === fid && !a.moved)) this.aiMove(fid, army);
    }

    aiMove(fid, army) {
      if (!this.armies.includes(army)) return;
      const myStr = this.strength(army.units);
      let best = null;
      for (const t of this.reachable(army.id)) {
        if (t.kind === 'move') continue;
        const status = this.getStatus(fid, t.owner);
        if (t.owner !== 'neutral' && status !== 'war') {
          const ratio = myStr / Math.max(0.1, this.factionStrength(t.owner));
          if (!(ratio > 1.6 && this.rnd() < 0.08)) continue;
        }
        const defStr = t.kind === 'capture' ? 0.1 : this.strength(this.defendersAt(t.id).units) * (this.sp(t.id).defenceMod * (1 + 0.1 * this.p[t.id].fort));
        const ratio = myStr / Math.max(0.1, defStr);
        if (ratio < 1.3) continue;
        const score = this.provinceValue(t.id) * Math.min(ratio, 3);
        if (!best || score > best.score) best = { t, score };
      }
      if (best) return this.aiExecute(fid, army, best.t.id);
      if (this.count(army.units) < 6) return; // too weak: stay home and heal via recruitment
      // march toward the nearest valuable target through friendly land
      const next = this.pathToTarget(fid, army.at);
      if (next) this.moveArmy(army.id, next, { declareWar: false });
    }

    aiExecute(fid, army, to) {
      const r = this.moveArmy(army.id, to, { declareWar: true });
      if (!r.ok || r.kind !== 'battle') return;
      if (this.isPlayer(r.battle.defender)) this.pending.push(r.battle);
      else this.autoResolve(r.battle);
    }

    pathToTarget(fid, from) {
      const seen = new Set([from]), q = [[from, null]];
      while (q.length) {
        const [cur, first] = q.shift();
        for (const n of this.sp(cur).neighbours) {
          if (seen.has(n) || this.p[n].blocked > 0) continue;
          seen.add(n);
          const o = this.p[n].owner, f = first || n;
          if (o !== fid && (o === 'neutral' || this.getStatus(fid, o) === 'war')) { if (first) return first; continue; }
          if (o === fid || this.getStatus(fid, o) === 'alliance') q.push([n, f]);
        }
      }
      return null;
    }

    // ---------- saving ----------
    toJSON() {
      const { turn, player, over, log, nextArmyId, rel, status, warTurns, gen, f, p, armies, seed } = this;
      return JSON.stringify({ v: SAVE_VERSION, turn, player, over, log, nextArmyId, rel, status, warTurns, gen, f, p, armies, seed, pending: this.pending });
    }
    static fromJSON(data, json) {
      const s = JSON.parse(json);
      if (s.v !== SAVE_VERSION) throw new Error('Incompatible save');
      const c = new Campaign(data, { faction: s.player.faction, general: s.player.general });
      Object.assign(c, s); c.data = data; c.cr = data.campaignRules; delete c.v;
      return c;
    }
  }

  if (typeof module === 'object' && module.exports) module.exports = Campaign;
  else root.Campaign = Campaign;
})(typeof window !== 'undefined' ? window : globalThis);
