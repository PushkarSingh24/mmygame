/* Battle simulation (no Phaser). The scene only draws it and feeds it input. */
(function (root) {
  const Rules = typeof module === 'object' && module.exports ? require('./rules.js') : root.Rules;
  const R = 12; // unit radius in px
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

  class Battle {
    constructor(data, opts = {}) {
      this.data = data;
      this.rules = data.battleRules;
      this.forms = data.formations;
      this.W = opts.mapW || 3200;
      this.H = opts.mapH || 2000;
      this.time = 0;
      this.state = 'running'; // running | won | lost
      this.endReason = '';
      this.events = [];
      this.projectiles = [];
      this.units = [];
      this.squads = {};
      this.nextId = 1;
      this.buffs = { speed: 0 };
      this.cd = { light: 0, heavy: 0, dodge: 0, skill: 0 };
      this.skillCooldown = 20;
      this.opts = opts;
      this.terrain = opts.terrain || 'plains';
      this.genData = opts.commander || data.generals[opts.generalId || 'ashoka'];
      this.fort = { x: opts.fortX || 1500, y: 1000, r: 130, progress: 0, holdSeconds: 10, enabled: opts.hasFort !== false && opts.playerIsAttacker !== false };
      this.stats = { kills: 0, losses: 0 };
      this._lowHpPenalty = false;
      this.obstacles = this.makeObstacles();
      this.spawnArmies();
      this.refreshSquads();
    }

    // ---------- setup ----------
    makeObstacles() {
      let s = 12345;
      const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
      const out = [];
      const cfg = { forest: [46, 0.9], marsh: [34, 0.8], mountain: [36, 0.15], hills: [30, 0.4], plains: [16, 0.6], plateau: [18, 0.4],
        desert: [12, 0.05], river: [20, 0.7], coast: [14, 0.5], steppe: [10, 0.3] }[this.terrain] || [20, 0.6];
      for (let tries = 0; out.length < cfg[0] && tries < 900; tries++) {
        const x = 300 + rnd() * (this.W - 600), y = 100 + rnd() * (this.H - 200), r = 24 + rnd() * 18;
        if (dist(x, y, 400, 1000) < 350 || dist(x, y, 2850, 1000) < 450) continue;
        if (this.fort.enabled && dist(x, y, this.fort.x, this.fort.y) < this.fort.r + 120) continue;
        if (out.some((o) => dist(o.x, o.y, x, y) < o.r + r + 30)) continue;
        out.push({ x, y, r, kind: rnd() < cfg[1] ? 'tree' : 'rock' });
      }
      return out;
    }

    newUnit(p) {
      return Object.assign({
        id: this.nextId++, alive: true, isGeneral: false, squadId: -1, slot: 0, origSlot: 0,
        facing: 0, atkT: 0, hitT: 9, dodging: 0, vuln: 0, slow: 0,
      }, p);
    }

    // Turn [{unit,count}] into squads of at most 8 soldiers each, at most maxSquads squads.
    groupSquads(list, maxSquads) {
      const groups = [];
      for (const e of [...list].sort((a, b) => b.count - a.count)) {
        let left = e.count;
        while (left > 0) { const n = Math.min(8, left); groups.push({ key: e.unit, count: n }); left -= n; }
      }
      groups.sort((a, b) => b.count - a.count);
      while (groups.length > maxSquads) { const x = groups.pop(); groups[groups.length - 1].count += x.count; }
      return groups;
    }

    spawnArmies() {
      const g = this.genData, lead = g.leadership, o = this.opts;
      this.general = this.newUnit({
        team: 'player', isGeneral: true, key: g.id, name: g.name,
        hp: 150 + lead, maxHp: 150 + lead, atk: g.valor * 0.4, def: 20 + lead / 5,
        speed: 150 + g.agility * 1.5, range: 0, x: 400, y: 1000,
      });
      this.units.push(this.general);
      const pl = this.groupSquads(o.playerUnits || [{ unit: 'spearmen', count: 5 }, { unit: 'sword_infantry', count: 5 }, { unit: 'archers', count: 5 }], 5);
      pl.forEach((sq, id) => {
        const a = ((id * 72 + 36) * Math.PI) / 180;
        this.createSquad(id, 'player', sq.key, 400 + Math.cos(a) * 160, 1000 + Math.sin(a) * 160, 0, sq.count, o.playerDefMult || 1);
      });
      const en = this.groupSquads(o.enemyUnits || [{ unit: 'militia', count: 10 }, { unit: 'spearmen', count: 5 }], 5);
      en.forEach((sq, i) => {
        this.createSquad(5 + i, 'enemy', sq.key, 2850, 1000 + (i - (en.length - 1) / 2) * 260, Math.PI, sq.count, o.enemyDefMult || 1);
      });
    }

    createSquad(id, team, key, ax, ay, facing, count = 5, defMult = 1) {
      const r = this.rules, player = team === 'player', lead = this.genData.leadership;
      const morale = player ? Rules.startMorale(lead, r) : r.baseMorale;
      this.squads[id] = {
        id, team, key, shape: 'standard', order: player ? 'follow' : 'attack',
        tx: ax, ty: ay, ax, ay, facing, cx: ax, cy: ay, count: 0, speedAvg: 0,
        morale, base: morale, routAt: Rules.routAt(player ? lead : null, r),
        state: 'ok', selected: false, contact: false, members: [],
      };
      const def = this.data.units[key];
      for (let i = 0; i < count; i++) {
        const p = Rules.slotWorld(ax, ay, facing, Rules.slotOffset('standard', i, count));
        this.units.push(this.newUnit({
          team, squadId: id, key, name: def.name, hp: def.hp, maxHp: def.hp,
          atk: def.attack, def: def.defence * defMult, speed: def.mobility * 30, range: def.range,
          x: p.x, y: p.y, facing, slot: i, origSlot: i, atkT: i * 0.2,
        }));
      }
    }

    // ---------- helpers ----------
    nearestEnemy(u, maxD = Infinity) {
      let best = null, bd = maxD;
      for (const o of this.units) {
        if (!o.alive || o.team === u.team) continue;
        const d = dist(o.x, o.y, u.x, u.y);
        if (d < bd) { bd = d; best = o; }
      }
      return best ? { unit: best, d: bd } : null;
    }

    step(u, nx, ny, d) { u.x += nx * d; u.y += ny * d; }

    squadsOf(team) { return Object.values(this.squads).filter((s) => s.team === team); }

    // ---------- main loop ----------
    update(dt, input = {}) {
      if (this.state !== 'running') return;
      this.time += dt;
      this.refreshSquads();
      this.updateSquadTargets(dt);
      this.updateMorale(dt);
      for (const u of this.units) if (u.alive && !u.isGeneral) this.updateSoldier(u, dt);
      this.updateGeneral(dt, input);
      this.updateProjectiles(dt);
      this.resolveCollisions();
      this.updateFort(dt);
      this.checkEnd();
    }

    refreshSquads() {
      for (const sq of Object.values(this.squads)) {
        const m = this.units.filter((u) => u.alive && u.squadId === sq.id).sort((a, b) => a.origSlot - b.origSlot);
        sq.members = m; sq.count = m.length;
        if (!m.length) { sq.selected = false; continue; }
        let cx = 0, cy = 0, sp = 0;
        m.forEach((u, i) => { cx += u.x; cy += u.y; sp += u.speed; u.slot = i; });
        sq.cx = cx / m.length; sq.cy = cy / m.length; sq.speedAvg = sp / m.length;
      }
    }

    updateSquadTargets(dt) {
      const G = this.general;
      for (const sq of Object.values(this.squads)) {
        if (!sq.count) continue;
        if (sq.team === 'enemy') { sq.tx = G.x; sq.ty = G.y; }
        else if (sq.order === 'follow') {
          const a = ((sq.id * 72 + 36) * Math.PI) / 180;
          sq.tx = G.x + Math.cos(a) * 160; sq.ty = G.y + Math.sin(a) * 160;
          sq.facing = Rules.lerpAngle(sq.facing, G.facing, Math.min(1, 4 * dt));
        } else if (sq.order === 'retreat') { sq.tx = G.x; sq.ty = G.y; }

        if (sq.state === 'rout' || sq.order === 'hold') continue;
        if (dist(sq.ax, sq.ay, sq.cx, sq.cy) > 140) continue; // wait for stragglers
        const d = dist(sq.ax, sq.ay, sq.tx, sq.ty);
        if (d <= 8) continue;
        const ang = Math.atan2(sq.ty - sq.ay, sq.tx - sq.ax);
        const speed = sq.speedAvg * 0.9 * this.forms[sq.shape].speedMod * (sq.order === 'retreat' ? 1.2 : 1);
        const mv = Math.min(speed * dt, d);
        sq.ax += Math.cos(ang) * mv; sq.ay += Math.sin(ang) * mv;
        if (sq.order !== 'follow') sq.facing = ang;
      }
    }

    updateMorale(dt) {
      const r = this.rules, G = this.general;
      if (!this._lowHpPenalty && G.hp < G.maxHp * 0.25) {
        this._lowHpPenalty = true;
        this.squadsOf('player').forEach((s) => { s.morale = Math.max(0, s.morale - 10); });
      }
      for (const sq of Object.values(this.squads)) {
        if (!sq.count) continue;
        sq.contact = sq.members.some((m) => this.nearestEnemy(m, r.contactRadius));
        if (!sq.contact) sq.morale = Math.min(sq.base, sq.morale + r.calmRegen * dt);
        if (sq.team === 'player' && G.alive && dist(sq.cx, sq.cy, G.x, G.y) < r.generalNearRadius) {
          const rate = r.generalNearRegen * (sq.state === 'rout' ? r.rallyMultiplier : 1);
          sq.morale = Math.min(sq.base, sq.morale + rate * dt);
        }
        sq.morale = Rules.clamp(sq.morale, 0, 100);
        const prev = sq.state;
        sq.state = Rules.nextState(prev, sq.morale, sq.routAt, r);
        if (prev !== 'rout' && sq.state === 'rout') this.events.push({ type: 'rout', id: sq.id, team: sq.team, x: sq.cx, y: sq.cy });
        if (prev === 'rout' && sq.state !== 'rout') this.events.push({ type: 'rally', id: sq.id, team: sq.team, x: sq.cx, y: sq.cy });
      }
    }

    // ---------- soldiers ----------
    updateSoldier(u, dt) {
      const sq = this.squads[u.squadId], f = this.forms[sq.shape], r = this.rules;
      u.atkT += dt; u.hitT += dt;
      if (u.vuln > 0) u.vuln -= dt;
      if (u.slow > 0) u.slow -= dt;
      const base = u.speed * (u.slow > 0 ? 0.6 : 1) * (u.team === 'player' && this.buffs.speed > 0 ? 1.4 : 1);

      if (sq.state === 'rout') {
        const n = this.nearestEnemy(u), home = u.team === 'enemy' ? 1 : -1;
        let vx = home * 0.8, vy = 0;
        if (n) { const dx = u.x - n.unit.x, dy = u.y - n.unit.y, l = Math.hypot(dx, dy) || 1; vx += dx / l; vy += dy / l; }
        const l = Math.hypot(vx, vy) || 1;
        this.step(u, vx / l, vy / l, base * r.routSpeedMod * dt);
        u.facing = Math.atan2(vy, vx);
        return;
      }

      const slot = Rules.slotWorld(sq.ax, sq.ay, sq.facing, Rules.slotOffset(sq.shape, u.slot, sq.count));
      const aggro = Rules.aggroFor(sq.order, sq.team);
      let target = aggro > 0 ? this.nearestEnemy(u, aggro) : null;
      if (target && sq.order === 'hold' && dist(u.x, u.y, slot.x, slot.y) > 200) target = null;
      const rangePx = u.range * r.pixelsPerRange * f.rangeMod;

      if (target) {
        const t = target.unit, d = target.d, ang = Math.atan2(t.y - u.y, t.x - u.x);
        u.facing = ang;
        if (u.range === 0) {
          if (d > 36) this.step(u, Math.cos(ang), Math.sin(ang), base * f.speedMod * dt);
          else if (u.atkT > 1.0) { u.atkT = 0; this.dealDamage(u, t, 1); }
        } else {
          if (d > rangePx * 0.9) this.step(u, Math.cos(ang), Math.sin(ang), base * f.speedMod * dt);
          if (d <= rangePx && u.atkT > r.reloadTime) { u.atkT = 0; this.shoot(u, ang); }
        }
      } else {
        const dx = slot.x - u.x, dy = slot.y - u.y, d = Math.hypot(dx, dy);
        if (d > 10) {
          const sp = base * f.speedMod * (d > 150 ? 1.3 : 1);
          this.step(u, dx / d, dy / d, Math.min(sp * dt, d));
          u.facing = Math.atan2(dy, dx);
        } else u.facing = sq.facing;
      }
    }

    shoot(u, ang) {
      const sp = this.rules.arrowSpeed;
      this.projectiles.push({ x: u.x, y: u.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, ang, owner: u, life: 0 });
      this.events.push({ type: 'shoot', x: u.x, y: u.y });
    }

    updateProjectiles(dt) {
      for (const p of this.projectiles) {
        p.x += p.vx * dt; p.y += p.vy * dt; p.life += dt;
        if (p.life > this.rules.arrowLife) { p.dead = true; continue; }
        for (const o of this.units) {
          if (!o.alive || o.team === p.owner.team) continue;
          if (dist(o.x, o.y, p.x, p.y) < R + 4) { this.dealDamage(p.owner, o, 1); p.dead = true; break; }
        }
      }
      this.projectiles = this.projectiles.filter((p) => !p.dead);
    }

    dealDamage(att, tgt, mult) {
      if (!tgt.alive || tgt.dodging > 0) return 0;
      const aSq = this.squads[att.squadId], tSq = this.squads[tgt.squadId];
      let atkMod = mult;
      if (aSq) {
        atkMod *= this.forms[aSq.shape].attackMod * (aSq.state === 'waver' ? this.rules.waverAttackMod : 1);
        if (aSq.shape === 'encirclement' && tgt.hitT < 1.5) atkMod *= this.forms.encirclement.engagedBonus;
      }
      if (tgt.vuln > 0) atkMod *= 1.35;
      const defMod = tSq ? this.forms[tSq.shape].defenceMod : 1;
      const dmg = Rules.damage(att.atk, atkMod, tgt.def, defMod);
      tgt.hp -= dmg; tgt.hitT = 0;
      this.events.push({ type: 'hit', id: tgt.id, x: tgt.x, y: tgt.y, dmg, team: tgt.team, general: !!tgt.isGeneral });
      if (tSq) tSq.morale = Math.max(0, tSq.morale - this.rules.hitPenalty);
      if (tgt.hp <= 0) this.kill(tgt);
      return dmg;
    }

    kill(u) {
      u.alive = false; u.hp = 0;
      this.events.push({ type: 'death', id: u.id, x: u.x, y: u.y, team: u.team });
      if (u.team === 'enemy') this.stats.kills++; else this.stats.losses++;
      const own = this.squads[u.squadId];
      if (own) own.morale = Math.max(0, own.morale - this.rules.deathPenalty);
      for (const s of Object.values(this.squads)) {
        if (s.team !== u.team && s.count && dist(s.cx, s.cy, u.x, u.y) < this.rules.enemyDeathRadius) {
          s.morale = Math.min(100, s.morale + this.rules.enemyDeathBonus);
        }
      }
    }

    // ---------- general ----------
    updateGeneral(dt, input) {
      const G = this.general;
      if (!G.alive) return;
      for (const k in this.cd) this.cd[k] = Math.max(0, this.cd[k] - dt);
      G.dodging = Math.max(0, G.dodging - dt);
      G.hitT += dt;
      if (this.buffs.speed > 0) this.buffs.speed -= dt;
      let mx = (input.move && input.move.x) || 0, my = (input.move && input.move.y) || 0;
      const m = Math.hypot(mx, my);
      if (m > 0) { mx /= m; my /= m; G.lastMove = { x: mx, y: my }; }
      if (typeof input.aim === 'number' && G.dodging <= 0) G.facing = input.aim;
      if (G.dodging > 0) this.step(G, Math.cos(G.dodgeAng), Math.sin(G.dodgeAng), 650 * dt);
      else if (m > 0) this.step(G, mx, my, G.speed * (this.buffs.speed > 0 ? 1.4 : 1) * dt);
    }

    swing(mult, reach, arcDeg) {
      const G = this.general, half = (arcDeg * Math.PI) / 360;
      this.events.push({ type: 'swing', x: G.x, y: G.y, facing: G.facing, reach, arc: half * 2, heavy: mult > 1 });
      for (const e of this.units) {
        if (!e.alive || e.team === 'player') continue;
        const dx = e.x - G.x, dy = e.y - G.y, d = Math.hypot(dx, dy);
        if (d > reach + R || Rules.angleDiff(Math.atan2(dy, dx), G.facing) > half) continue;
        this.dealDamage(G, e, mult);
        if (e.alive) this.step(e, dx / (d || 1), dy / (d || 1), 14 * mult);
      }
    }

    lightAttack() {
      if (this.state !== 'running' || !this.general.alive || this.cd.light > 0 || this.general.dodging > 0) return false;
      this.cd.light = 0.4; this.swing(1, 55, 100); return true;
    }

    heavyAttack() {
      if (this.state !== 'running' || !this.general.alive || this.cd.heavy > 0 || this.general.dodging > 0) return false;
      this.cd.heavy = 1.2; this.swing(2, 70, 140); return true;
    }

    dodge() {
      const G = this.general;
      if (this.state !== 'running' || !G.alive || this.cd.dodge > 0 || G.dodging > 0) return false;
      G.dodging = 0.2; this.cd.dodge = 1.0;
      G.dodgeAng = G.lastMove ? Math.atan2(G.lastMove.y, G.lastMove.x) : G.facing;
      this.events.push({ type: 'dodge', x: G.x, y: G.y });
      return true;
    }

    useSkill() {
      const G = this.general;
      if (this.state !== 'running' || !G.alive || this.cd.skill > 0) return false;
      this.cd.skill = this.skillCooldown;
      const foes = () => this.units.filter((u) => u.alive && u.team === 'enemy');
      const near = (list, rad) => list.filter((u) => dist(u.x, u.y, G.x, G.y) < rad);
      switch (G.key) {
        case 'shivaji': // Ganimi Kava: everyone on your side moves faster
          this.buffs.speed = 4;
          this.events.push({ type: 'skill', kind: 'speed', x: G.x, y: G.y, r: 120 });
          break;
        case 'lachit': // Tide of Saraighat: enemies nearby take more damage and slow down
          near(foes(), 260).forEach((e) => { e.vuln = 5; e.slow = 5; });
          this.events.push({ type: 'skill', kind: 'tide', x: G.x, y: G.y, r: 260 });
          break;
        default: // Ashoka: Kalinga's Wrath / Dhamma's Mercy
          near(foes(), 180).forEach((e) => this.dealDamage(G, e, 1.5));
          this.units.filter((u) => u.alive && u.team === 'player' && dist(u.x, u.y, G.x, G.y) < 250)
            .forEach((u) => { u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.15); });
          this.squadsOf('player').forEach((s) => {
            if (s.count && dist(s.cx, s.cy, G.x, G.y) < 250) s.morale = Math.min(100, s.morale + 15);
          });
          this.events.push({ type: 'skill', kind: 'shock', x: G.x, y: G.y, r: 180 });
      }
      return true;
    }

    // ---------- commands (tactical layer) ----------
    selectedSquads() { return this.squadsOf('player').filter((s) => s.selected && s.count > 0); }

    selectSquad(id) {
      this.squadsOf('player').forEach((s) => { s.selected = false; });
      const s = this.squads[id];
      if (s && s.team === 'player' && s.count > 0) s.selected = true;
    }

    deselectAll() { this.squadsOf('player').forEach((s) => { s.selected = false; }); }

    setOrder(order, x, y) {
      this.selectedSquads().forEach((s) => {
        s.order = order;
        if (order === 'move' || order === 'attack') { s.tx = x; s.ty = y; }
        if (order === 'hold') { s.tx = s.ax; s.ty = s.ay; }
      });
    }

    setShape(shape) {
      if (!this.forms[shape]) return;
      this.selectedSquads().forEach((s) => { s.shape = shape; });
    }

    // ---------- world ----------
    resolveCollisions() {
      const L = this.units.filter((u) => u.alive);
      for (let i = 0; i < L.length; i++) {
        for (let j = i + 1; j < L.length; j++) {
          const a = L[i], b = L[j];
          if ((a.isGeneral && a.dodging > 0) || (b.isGeneral && b.dodging > 0)) continue;
          const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = 2 * R;
          if (d >= min) continue;
          const nx = d > 0.001 ? dx / d : 1, ny = d > 0.001 ? dy / d : 0, p = (min - d) / 2;
          a.x -= nx * p; a.y -= ny * p; b.x += nx * p; b.y += ny * p;
        }
      }
      for (const u of L) {
        for (const o of this.obstacles) {
          const dx = u.x - o.x, dy = u.y - o.y, d = Math.hypot(dx, dy), min = o.r + R;
          if (d < min) { const nx = d > 0.001 ? dx / d : 1, ny = d > 0.001 ? dy / d : 0; u.x = o.x + nx * min; u.y = o.y + ny * min; }
        }
        const sq = this.squads[u.squadId];
        if (u.team === 'enemy' && sq && sq.state === 'rout') {
          if (u.x < -60 || u.x > this.W + 60 || u.y < -60 || u.y > this.H + 60) {
            u.alive = false; this.stats.kills++;
            this.events.push({ type: 'routed', id: u.id });
          }
        } else {
          u.x = Rules.clamp(u.x, R, this.W - R); u.y = Rules.clamp(u.y, R, this.H - R);
        }
      }
    }

    updateFort(dt) {
      const f = this.fort;
      if (!f.enabled) return;
      let p = 0, e = 0;
      for (const u of this.units) {
        if (!u.alive || dist(u.x, u.y, f.x, f.y) > f.r) continue;
        if (u.team === 'player') p++; else e++;
      }
      if (p > 0 && e === 0) f.progress = Math.min(100, f.progress + (100 / f.holdSeconds) * dt);
      else if (e > 0 && p === 0) f.progress = Math.max(0, f.progress - 5 * dt);
    }

    // Survivors by unit type, for the campaign layer.
    summary() {
      const count = (team) => {
        const m = {};
        this.units.filter((u) => u.alive && u.team === team && !u.isGeneral).forEach((u) => { m[u.key] = (m[u.key] || 0) + 1; });
        return Object.entries(m).map(([unit, count]) => ({ unit, count }));
      };
      return { playerWon: this.state === 'won', playerSurvivors: count('player'), enemySurvivors: count('enemy'), kills: this.stats.kills,
        generalAlive: this.general.alive, time: this.time };
    }

    checkEnd() {
      if (!this.general.alive) { this.state = 'lost'; this.endReason = 'Your general has fallen.'; }
      else if (this.fort.enabled && this.fort.progress >= 100) { this.state = 'won'; this.endReason = 'The fort is captured.'; }
      else if (!this.units.some((u) => u.alive && u.team === 'enemy')) { this.state = 'won'; this.endReason = 'The enemy army is broken.'; }
    }
  }

  if (typeof module === 'object' && module.exports) module.exports = Battle;
  else root.Battle = Battle;
})(typeof window !== 'undefined' ? window : globalThis);
