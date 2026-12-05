/* Real-time battle: draws the Battle simulation and turns input into commands. */
class BattleScene extends Phaser.Scene {
  constructor() { super('Battle'); }

  init(d) { this.cfg = d || {}; }

  create() {
    const D = GAME.data, c = this.cfg, s = c.setup;
    this.GW = 1280; this.GH = 720;
    this.battle = new Battle(D, s ? {
      commander: s.commander, playerUnits: s.playerUnits, enemyUnits: s.enemyUnits, terrain: s.terrain, hasFort: s.hasFort,
      playerIsAttacker: s.playerIsAttacker, enemyDefMult: s.enemyDefMult, playerDefMult: s.playerDefMult,
      fortX: s.playerIsAttacker ? 2300 : 900,
    } : { generalId: c.generalId || 'ashoka' });
    const b = this.battle, R = b.rules;
    this.mode = 'follow'; this.zoom = R.zoomFollow; this.zoomTarget = R.zoomFollow;
    this.camX = b.general.x; this.camY = b.general.y; this.ended = false;
    this.sprites = new Map();

    this.input.mouse.disableContextMenu();
    this.input.keyboard.addCapture('TAB,SPACE,UP,DOWN,LEFT,RIGHT');
    this.keys = this.input.keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE,TAB,Q,H,R,G,Z,X,C,V,B,ONE,TWO,THREE,FOUR,FIVE,ENTER,ESC');

    // ---- world (everything inside one container so zooming is just scaling it)
    this.world = this.add.container(0, 0);
    const ground = { plains: 0x3d5a33, forest: 0x2c4a2a, mountain: 0x57534e, hills: 0x4a5a35, desert: 0xb99b5a, marsh: 0x3a4f40, river: 0x3b5a4a, coast: 0xb7a97a, steppe: 0x6b7a3a, plateau: 0x5c6a3c }[b.terrain] || 0x3d5a33;
    const bg = this.add.graphics(); bg.fillStyle(ground, 1); bg.fillRect(0, 0, b.W, b.H);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 90; i++) { bg.fillStyle(0x000000, 0.06); bg.fillCircle(rnd() * b.W, rnd() * b.H, 40 + rnd() * 120); }
    bg.lineStyle(6, 0x000000, 0.4); bg.strokeRect(0, 0, b.W, b.H);
    this.world.add(bg);
    b.obstacles.forEach((o) => { const sp = this.add.image(o.x, o.y, o.kind).setScale((o.r * 2) / 64); this.world.add(sp); });
    b.units.slice().reverse().forEach((u) => { // general last = drawn on top
      const key = u.isGeneral ? 'general' : (u.team === 'player' ? 'p_' : 'e_') + (u.range > 0 ? 'archer' : 'soldier');
      const sp = this.add.image(u.x, u.y, key); this.world.add(sp); this.sprites.set(u.id, sp);
    });
    this.gfx = this.add.graphics(); this.world.add(this.gfx);

    // ---- HUD (not scaled)
    const T = (x, y, size, color) => this.add.text(x, y, '', { fontFamily: 'monospace', fontSize: size + 'px', color: color || '#f3ead7', stroke: '#000', strokeThickness: 3 }).setScrollFactor(0);
    this.hud = this.add.graphics();
    this.tGen = T(20, 40, 14); this.tMode = T(20, 92, 14, '#e0b04a'); this.tSquads = T(930, 14, 14); this.tHelp = T(20, 690, 13, '#cfd6dd');
    this.tMsg = T(640, 300, 44, '#ffd24a').setOrigin(0.5); this.tSub = T(640, 360, 20).setOrigin(0.5);
    this.tHelp.setText('WASD move | mouse aim | L-click attack | R-click heavy | Space dodge | Q skill | Tab tactical | 1-5 squad | Z X C V B formation | H hold R retreat G follow | Esc withdraw');
    this.tFort = T(560, 40, 13, '#cfe8cf');

    this.input.on('pointerdown', (p) => this.onPointer(p));
    this.input.on('wheel', (p, o, dx, dy) => { if (this.mode === 'tactical') this.zoomTarget = Phaser.Math.Clamp(this.zoomTarget - dy * 0.001, 0.3, 0.8); });
    this.cameras.main.fadeIn(250);
  }

  toWorld(p) { return { x: (p.x - this.world.x) / this.zoom, y: (p.y - this.world.y) / this.zoom }; }

  onPointer(p) {
    const b = this.battle;
    if (this.ended) { this.finish(); return; }
    const w = this.toWorld(p), left = p.button === 0, right = p.button === 2;
    if (this.mode === 'follow') {
      if (left) b.lightAttack(); else if (right) b.heavyAttack();
      return;
    }
    if (left) {
      const hit = b.units.find((u) => u.alive && u.team === 'player' && !u.isGeneral && Math.hypot(u.x - w.x, u.y - w.y) < 20 / this.zoom + 14);
      if (hit) b.selectSquad(hit.squadId); else b.deselectAll();
    } else if (right) {
      const foe = b.units.find((u) => u.alive && u.team === 'enemy' && Math.hypot(u.x - w.x, u.y - w.y) < 22);
      b.setOrder(foe ? 'attack' : 'move', w.x, w.y);
    }
  }

  update(time, delta) {
    const dt = Math.min(delta / 1000, 0.05), b = this.battle, R = b.rules, K = this.keys, JD = Phaser.Input.Keyboard.JustDown;
    const G = b.general;
    if (!this.ended) {
      if (JD(K.TAB)) {
        this.mode = this.mode === 'follow' ? 'tactical' : 'follow';
        this.zoomTarget = this.mode === 'tactical' ? R.zoomTactical : R.zoomFollow;
      }
      ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE'].forEach((k, i) => { if (JD(K[k])) b.selectSquad(i); });
      if (JD(K.H)) b.setOrder('hold'); if (JD(K.R)) b.setOrder('retreat'); if (JD(K.G)) b.setOrder('follow');
      [['Z', 'standard'], ['X', 'shield_wall'], ['C', 'wedge'], ['V', 'ranged_line'], ['B', 'encirclement']].forEach(([k, shape]) => { if (JD(K[k])) b.setShape(shape); });
      if (JD(K.Q)) b.useSkill();
      if (JD(K.ESC) && b.state === 'running') { b.state = 'lost'; b.endReason = 'You withdrew from the field.'; }
      const ptr = this.input.activePointer;
      let input = {};
      if (this.mode === 'follow') {
        const mx = (K.D.isDown || K.RIGHT.isDown ? 1 : 0) - (K.A.isDown || K.LEFT.isDown ? 1 : 0);
        const my = (K.S.isDown || K.DOWN.isDown ? 1 : 0) - (K.W.isDown || K.UP.isDown ? 1 : 0);
        const w = this.toWorld(ptr);
        input = { move: { x: mx, y: my }, aim: Math.atan2(w.y - G.y, w.x - G.x) };
        if (JD(K.SPACE)) b.dodge();
        this.camX += (G.x - this.camX) * Math.min(1, 10 * dt); this.camY += (G.y - this.camY) * Math.min(1, 10 * dt);
      } else {
        const sp = R.cameraScrollSpeed * dt / this.zoom, m = R.edgeScrollMargin, over = this.input.isOver;
        if (K.W.isDown || K.UP.isDown || (over && ptr.y < m)) this.camY -= sp;
        if (K.S.isDown || K.DOWN.isDown || (over && ptr.y > this.GH - m)) this.camY += sp;
        if (K.A.isDown || K.LEFT.isDown || (over && ptr.x < m)) this.camX -= sp;
        if (K.D.isDown || K.RIGHT.isDown || (over && ptr.x > this.GW - m)) this.camX += sp;
        input = { move: { x: 0, y: 0 } };
      }
      b.update(dt, input);
    } else if (JD(K.ENTER)) this.finish();

    this.zoom += (this.zoomTarget - this.zoom) * Math.min(1, R.zoomSpeed * dt);
    this.camX = Phaser.Math.Clamp(this.camX, 0, b.W); this.camY = Phaser.Math.Clamp(this.camY, 0, b.H);
    this.world.setScale(this.zoom);
    this.world.setPosition(this.GW / 2 - this.camX * this.zoom, this.GH / 2 - this.camY * this.zoom);

    this.handleEvents();
    this.drawWorld();
    this.drawHud();
    if (b.state !== 'running' && !this.ended) this.endBattle();
  }

  handleEvents() {
    const b = this.battle;
    for (const e of b.events) {
      if (e.type === 'hit') {
        const sp = this.sprites.get(e.id);
        if (sp) { sp.setTintFill(0xffffff); this.time.delayedCall(70, () => sp.active && sp.clearTint()); }
        if (e.general || e.team === 'enemy') this.popText(e.x, e.y - 18, String(Math.round(e.dmg)), e.general ? '#ff8a80' : '#ffffff');
      } else if (e.type === 'death' || e.type === 'routed') {
        const sp = this.sprites.get(e.id);
        if (sp) { this.sprites.delete(e.id); this.tweens.add({ targets: sp, alpha: 0, duration: 350, onComplete: () => sp.destroy() }); }
      } else if (e.type === 'swing') {
        const g = this.add.graphics(); this.world.add(g);
        g.fillStyle(e.heavy ? 0xffb74d : 0xffffff, 0.45); g.slice(e.x, e.y, e.reach, e.facing - e.arc / 2, e.facing + e.arc / 2, false); g.fillPath();
        this.tweens.add({ targets: g, alpha: 0, duration: 160, onComplete: () => g.destroy() });
      } else if (e.type === 'rout') this.popText(e.x, e.y - 40, e.team === 'enemy' ? 'ENEMY ROUTS!' : 'SQUAD ROUTS!', e.team === 'enemy' ? '#9be37f' : '#ff7b6b', 18);
      else if (e.type === 'rally') this.popText(e.x, e.y - 40, 'RALLIED', '#9bd1ff', 16);
      else if (e.type === 'skill') {
        const g = this.add.graphics(); this.world.add(g);
        g.lineStyle(5, e.kind === 'tide' ? 0x4fc3f7 : 0xffd54f, 0.9); g.strokeCircle(e.x, e.y, e.r);
        this.tweens.add({ targets: g, alpha: 0, duration: 500, onComplete: () => g.destroy() });
      }
    }
    b.events.length = 0;
  }

  popText(x, y, str, color, size) {
    const t = this.add.text(x, y, str, { fontFamily: 'monospace', fontSize: (size || 13) + 'px', color: color, stroke: '#000', strokeThickness: 3 }).setOrigin(0.5);
    this.world.add(t);
    this.tweens.add({ targets: t, y: y - 26, alpha: 0, duration: 700, onComplete: () => t.destroy() });
  }

  drawWorld() {
    const b = this.battle, g = this.gfx; g.clear();
    for (const u of b.units) {
      const sp = this.sprites.get(u.id); if (!sp) continue;
      sp.setPosition(u.x, u.y).setRotation(u.facing);
      if (u.isGeneral && u.dodging > 0) sp.setAlpha(0.45); else if (u.alive) sp.setAlpha(1);
    }
    const f = b.fort;
    if (f.enabled) {
      g.lineStyle(4, 0xffffff, 0.5); g.strokeCircle(f.x, f.y, f.r);
      g.fillStyle(0x6b4a2a, 1); g.fillRect(f.x - 18, f.y - 18, 36, 36); g.fillStyle(0xe0b04a, 1); g.fillTriangle(f.x - 4, f.y - 18, f.x - 4, f.y - 44, f.x + 16, f.y - 32);
      if (f.progress > 0) { g.lineStyle(8, 0x66bb6a, 0.95); g.beginPath(); g.arc(f.x, f.y, f.r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * f.progress) / 100, false); g.strokePath(); }
    }
    for (const sq of b.selectedSquads()) {
      g.lineStyle(2, 0xffe066, 1);
      sq.members.forEach((m) => g.strokeCircle(m.x, m.y, 18));
      if (['move', 'attack', 'retreat'].includes(sq.order) || sq.order === 'follow') { g.lineStyle(1, 0xffe066, 0.6); g.lineBetween(sq.cx, sq.cy, sq.tx, sq.ty); g.strokeCircle(sq.tx, sq.ty, 8); }
    }
    for (const u of b.units) {
      if (!u.alive) continue;
      const sq = b.squads[u.squadId];
      if (sq && sq.state === 'rout') { g.lineStyle(2, 0xff9800, 1); g.strokeCircle(u.x, u.y, 16); }
      else if (sq && sq.state === 'waver') { g.lineStyle(1, 0xcccc66, 1); g.strokeCircle(u.x, u.y, 16); }
      if (u.hp < u.maxHp || u.isGeneral) {
        const w = u.isGeneral ? 44 : 26, y = u.y - (u.isGeneral ? 26 : 20);
        g.fillStyle(0x000000, 0.7); g.fillRect(u.x - w / 2, y, w, 5);
        g.fillStyle(u.team === 'player' ? 0x66bb6a : 0xef5350, 1); g.fillRect(u.x - w / 2, y, w * (u.hp / u.maxHp), 5);
      }
    }
    g.lineStyle(2, 0xffe9a8, 1);
    for (const p of b.projectiles) g.lineBetween(p.x, p.y, p.x - Math.cos(p.ang) * 14, p.y - Math.sin(p.ang) * 14);
  }

  drawHud() {
    const b = this.battle, G = b.general, h = this.hud; h.clear();
    h.fillStyle(0x000000, 0.6); h.fillRect(20, 14, 264, 18); h.fillStyle(0x66bb6a, 1); h.fillRect(22, 16, 260 * (G.hp / G.maxHp), 14);
    const cd = (name, v, max) => `${name} ${v <= 0 ? 'ready' : v.toFixed(1) + 's'}`;
    this.tGen.setText(`${G.name}  HP ${Math.ceil(G.hp)}/${G.maxHp}\n${cd('Atk', b.cd.light)} | ${cd('Heavy', b.cd.heavy)} | ${cd('Dodge', b.cd.dodge)} | ${cd('[Q] ' + (b.genData.activeSkill || 'Skill'), b.cd.skill)}`);
    this.tMode.setText('View: ' + (this.mode === 'follow' ? 'THIRD-PERSON (Tab for tactical)' : 'TACTICAL (Tab to fight)'));
    const lines = [];
    b.squadsOf('player').forEach((s) => {
      lines.push(`${s.selected ? '>' : ' '}${s.id + 1} ${s.count ? this.shapeName(s.shape).padEnd(12) : 'destroyed  '} ${s.count ? 'x' + s.count : ''} M${Math.round(s.morale)} ${s.order} ${s.state === 'ok' ? '' : s.state.toUpperCase()}`);
    });
    this.tSquads.setText(lines.join('\n') + `\nEnemies: ${b.units.filter((u) => u.alive && u.team === 'enemy').length}`);
    this.tFort.setText(b.fort.enabled ? `Fort capture ${Math.round(b.fort.progress)}%` : '');
  }

  shapeName(k) { return GAME.data.formations[k].name; }

  endBattle() {
    this.ended = true;
    const b = this.battle, won = b.state === 'won';
    this.tMsg.setText(won ? 'VICTORY' : 'DEFEAT').setColor(won ? '#9be37f' : '#ff7b6b');
    this.tSub.setText(`${b.endReason}\nKills ${b.stats.kills}  Losses ${b.stats.losses}\nClick or press Enter to continue`);
  }

  finish() {
    const c = this.cfg;
    if (c.mode === 'campaign') { GAME.afterBattle = { battle: c.battle, summary: this.battle.summary() }; this.scene.start('Campaign'); }
    else this.scene.start('Menu');
  }
}
