/* Campaign map: pan/zoom with three levels of detail (world / region / province) + DOM panels. */
class CampaignScene extends Phaser.Scene {
  constructor() { super('Campaign'); }

  create() {
    const D = GAME.data, M = D.map;
    this.C = GAME.campaign; this.D = D;
    this.GW = 1280; this.GH = 720;
    this.minZoom = 0.42; this.maxZoom = 3.2;
    this.zoom = 0.45; this.camX = M.worldW * 0.5; this.camY = M.worldH * 0.5;
    this.sel = null; this.selArmy = null; this.modalQueue = [];
    this.pids = D.provinceOrder;
    this.drag = { down: false, dist: 0 };
    this.input.mouse.disableContextMenu();
    this.input.addPointer(1);

    this.world = this.add.container(0, 0);
    const bg = this.add.image(0, 0, 'world').setOrigin(0, 0); bg.setDisplaySize(M.worldW, M.worldH);
    this.world.add(bg);
    // region illustrations (fade in when you zoom into a region)
    this.regionImgs = {};
    for (const [rid, r] of Object.entries(D.regions)) {
      const b = r.bounds, img = this.add.image((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 'reg_' + rid).setAlpha(0);
      img.setDisplaySize(b.x1 - b.x0, b.y1 - b.y0); this.world.add(img); this.regionImgs[rid] = img;
    }
    // Distinct miniature settlements make the strategic map feel inhabited.
    // Ports and capitals receive larger silhouettes; ordinary villages stay compact.
    this.settlementSprites = {};
    this.pids.forEach((id) => {
      const p = D.provinces[id];
      const key = p.isPort ? (p.isCapital ? 'seaport' : 'coastal_village')
        : p.isCapital ? 'citadel'
        : p.category === 'Fortress' ? 'hill_fort'
        : p.terrainType === 'mountain' ? 'monastery'
        : p.terrainType === 'river' ? 'river_town'
        : (p.category === 'Trade city' || p.category === 'City' || p.role === 'Main trade crossing') ? 'walled_town' : 'hamlet';
      const sizes = { hamlet:[92,66], walled_town:[112,82], citadel:[154,112], hill_fort:[126,94], coastal_village:[116,84], seaport:[164,118], monastery:[112,86], river_town:[126,92] };
      const [w,h] = sizes[key];
      const sprite = this.add.image(p.pos.x, p.pos.y + 8, 'settlement_' + key).setOrigin(0.5, 0.82).setDisplaySize(w,h);
      this.world.add(sprite); this.settlementSprites[id] = sprite;
    });
    this.gfx = this.add.graphics(); this.world.add(this.gfx);
    const txt = (size, color) => this.add.text(0, 0, '', { fontFamily: 'sans-serif', fontSize: size + 'px', color: color || '#fff', stroke: '#000', strokeThickness: 4 }).setOrigin(0.5);
    this.regionLabels = {};
    for (const [rid, r] of Object.entries(D.regions)) { const t = txt(34, '#ffe9a8').setText(r.name.toUpperCase()); t.setPosition(r.center.x, r.center.y); this.world.add(t); this.regionLabels[rid] = t; }
    this.nameTxt = {};
    this.pids.forEach((id) => { const p = D.provinces[id], t = txt(15).setText(p.name); t.setPosition(p.pos.x, p.pos.y + 26); this.world.add(t); this.nameTxt[id] = t; });
    this.armyTxt = new Map();

    this.input.on('pointerdown', (p) => { this.drag.down = true; this.drag.dist = 0; });
    this.input.on('pointermove', (p) => {
      if (!this.drag.down || !p.isDown || this.input.pointer2.isDown) return;
      const dx = p.x - p.prevPosition.x, dy = p.y - p.prevPosition.y;
      this.drag.dist += Math.abs(dx) + Math.abs(dy);
      if (this.drag.dist > 8) { this.camX -= dx / this.zoom; this.camY -= dy / this.zoom; }
    });
    this.input.on('pointerup', (p) => { if (this.drag.down && this.drag.dist <= 8 && !this.input.pointer2.isDown) this.clickAt(p); this.drag.down = false; });
    this.input.on('wheel', (p, o, dx, dy) => this.zoomAt(p.x, p.y, Math.exp(-dy * 0.0012)));
    this.keys = this.input.keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT');

    const ui = document.getElementById('ui');
    ui.innerHTML = '<div class="bar" id="top"></div><div class="panel" id="left"></div><div class="panel" id="right"></div><div id="modal"></div>';
    ui.onclick = (e) => this.onUiClick(e);
    this.refreshUI();
    this.resumeAfterBattle();
    this.cameras.main.fadeIn(250);
  }

  // ---------- camera ----------
  zoomAt(px, py, f) {
    const wx = this.camX + (px - this.GW / 2) / this.zoom, wy = this.camY + (py - this.GH / 2) / this.zoom;
    this.zoom = Phaser.Math.Clamp(this.zoom * f, this.minZoom, this.maxZoom);
    this.camX = wx - (px - this.GW / 2) / this.zoom; this.camY = wy - (py - this.GH / 2) / this.zoom;
  }

  clickAt(p) {
    const M = this.D.map; let best = null, bd = 28;
    for (const id of this.pids) {
      const pr = this.D.provinces[id].pos, sx = (pr.x - this.camX) * this.zoom + this.GW / 2, sy = (pr.y - this.camY) * this.zoom + this.GH / 2;
      const d = Math.hypot(sx - p.x, sy - p.y); if (d < bd) { bd = d; best = id; }
    }
    if (!best) { if (!this.selArmy) { this.sel = null; this.refreshUI(); } return; }
    if (this.selArmy) { this.tryMove(best); return; }
    this.sel = best; this.refreshUI();
  }

  update(time, delta) {
    const dt = Math.min(delta / 1000, 0.05), M = this.D.map, K = this.keys;
    const sp = 700 * dt / this.zoom;
    if (K.A.isDown || K.LEFT.isDown) this.camX -= sp; if (K.D.isDown || K.RIGHT.isDown) this.camX += sp;
    if (K.W.isDown || K.UP.isDown) this.camY -= sp; if (K.S.isDown || K.DOWN.isDown) this.camY += sp;
    const p1 = this.input.pointer1, p2 = this.input.pointer2;
    if (p1.isDown && p2.isDown) { // pinch zoom
      const d = Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y);
      if (this._pinch) this.zoomAt((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, d / this._pinch);
      this._pinch = d;
    } else this._pinch = 0;
    this.camX = Phaser.Math.Clamp(this.camX, 0, M.worldW); this.camY = Phaser.Math.Clamp(this.camY, 0, M.worldH);
    this.world.setScale(this.zoom);
    this.world.setPosition(this.GW / 2 - this.camX * this.zoom, this.GH / 2 - this.camY * this.zoom);
    this.drawMap(dt);
  }

  // ---------- drawing (three levels of detail) ----------
  colorOf(owner) { return owner === 'neutral' ? 0x9a9a9a : GAME.hex(this.D.factions[owner].color); }

  drawMap(dt) {
    const z = this.zoom, C = this.C, D = this.D, g = this.gfx; g.clear();
    const s = 1 / Math.pow(z, 0.75);                       // markers shrink slower than the map grows
    const far = z < 0.8, close = z > 1.6;
    // region labels (world view) and illustrations (province view)
    for (const [rid, r] of Object.entries(D.regions)) {
      const b = r.bounds, inside = this.camX > b.x0 && this.camX < b.x1 && this.camY > b.y0 && this.camY < b.y1;
      const target = inside ? Phaser.Math.Clamp((z - 1.4) / 0.9, 0, 1) * 0.52 : 0, img = this.regionImgs[rid];
      img.setAlpha(img.alpha + (target - img.alpha) * Math.min(1, 6 * dt));
      const lab = this.regionLabels[rid]; lab.setScale(0.9 / z); lab.setAlpha(Phaser.Math.Clamp((1.05 - z) / 0.3, 0, 1));
    }
    // roads: seen from the region level upward
    const roadA = far ? 0.45 : 0.8, lw = Phaser.Math.Clamp(2.2 / z, 1.2, 6);
    const sea = new Set(D.map.seaLinks.map((l) => l.join('>')));
    for (const id of this.pids) for (const n of D.provinces[id].neighbours) {
      if (n < id) continue;
      const a = D.provinces[id].pos, b = D.provinces[n].pos, isSea = sea.has(id + '>' + n) || sea.has(n + '>' + id);
      g.lineStyle(lw, isSea ? 0x6fb8ff : 0xf2e2b0, roadA * (isSea ? 0.8 : 1)); g.lineBetween(a.x, a.y, b.x, b.y);
    }
    // reachable targets for the selected army
    const reach = this.selArmy ? C.reachable(this.selArmy) : [];
    for (const id of this.pids) {
      const pr = D.provinces[id], st = C.p[id], x = pr.pos.x, y = pr.pos.y, col = this.colorOf(st.owner);
      const r = reach.find((q) => q.id === id);
      if (r) { g.lineStyle(4 * s, r.kind === 'move' ? 0x7CFC00 : 0xff5252, 1); g.strokeCircle(x, y + 4 * s, 40 * s); }
      if (id === this.sel) { g.lineStyle(3 * s, 0xffe066, 1); g.strokeCircle(x, y + 4 * s, 48 * s); }
      const settlement = this.settlementSprites[id];
      if (settlement) { settlement.setVisible(z > 0.32); settlement.setAlpha(Phaser.Math.Clamp((z - 0.28) / 0.22, 0.45, 1)); }
      g.lineStyle(2 * s, 0x1b1b1b, 0.9); g.lineBetween(x + 25 * s, y - 28 * s, x + 25 * s, y - 8 * s);
      g.fillStyle(col, 1); g.fillRoundedRect(x + 17 * s, y - 34 * s, 18 * s, 12 * s, 2 * s);
      g.lineStyle(1.5 * s, 0x17130d, 1); g.strokeRoundedRect(x + 17 * s, y - 34 * s, 18 * s, 12 * s, 2 * s);
      if (pr.isCapital) { g.fillStyle(0xffd24a, 1); g.fillCircle(x + 35 * s, y - 28 * s, 3.2 * s); }
      if (st.blocked > 0) { g.fillStyle(0xff7043, 1); g.fillCircle(x + 13 * s, y - 28 * s, 3 * s); }
      const t = this.nameTxt[id]; t.setVisible(z > 0.72); t.setScale(0.8 / Math.pow(z, 0.8)); t.setPosition(x, y + 50 * s);
      if (close) t.setText(`${pr.name}  [${pr.id}]  fort ${st.fort}  loyal ${Math.round(st.loyalty)}`); else t.setText(pr.name);
    }
    // armies
    const live = new Set();
    for (const a of C.armies) {
      live.add(a.id);
      const pr = D.provinces[a.at].pos, same = C.armies.filter((o) => o.at === a.at), i = same.indexOf(a);
      const x = pr.x + 22 * s + i * 20 * s, y = pr.y - 2 * s;
      g.fillStyle(this.colorOf(a.faction), 1); g.fillRoundedRect(x - 9 * s, y - 7 * s, 18 * s, 14 * s, 3 * s);
      g.lineStyle(2 * s, a.id === this.selArmy ? 0xffe066 : 0x000000, 1); g.strokeRoundedRect(x - 9 * s, y - 7 * s, 18 * s, 14 * s, 3 * s);
      if (C.isPlayer(a.faction) && !a.moved) { g.fillStyle(0x7CFC00, 1); g.fillCircle(x + 9 * s, y - 7 * s, 3 * s); }
      let t = this.armyTxt.get(a.id);
      if (!t) { t = this.add.text(0, 0, '', { fontFamily: 'sans-serif', fontSize: '12px', color: '#fff', stroke: '#000', strokeThickness: 3 }).setOrigin(0.5); this.world.add(t); this.armyTxt.set(a.id, t); }
      t.setText(String(C.count(a.units))).setPosition(x, y).setScale(s * 0.9);
    }
    for (const [id, t] of this.armyTxt) if (!live.has(id)) { t.destroy(); this.armyTxt.delete(id); }
  }

  // ---------- UI panels ----------
  income() {
    const C = this.C, me = C.player.faction, r = { gold: 0, food: 0, iron: 0, timber: 0 };
    C.owned(me).forEach((id) => {
      const sp = this.D.provinces[id], k = Math.max(0.3, Math.min(1, C.p[id].loyalty / 100));
      for (const key of Object.keys(r)) r[key] += sp.income[key] * k / 10;
    });
    C.armies.filter((a) => a.faction === me).forEach((a) => a.units.forEach((e) => { r.gold -= C.units(e.unit).upkeep * e.count * C.cr.upkeepFactor; }));
    return r;
  }

  refreshUI() {
    const C = this.C, me = C.player.faction, f = C.f[me], inc = this.income(), D = this.D;
    const sg = (v) => (v >= 0 ? '+' : '') + v.toFixed(1);
    document.getElementById('top').innerHTML = `
      <b>${D.factions[me].name}</b> <span>Turn ${C.turn}</span>
      <span class="res"><span>Gold ${Math.floor(f.gold)} (${sg(inc.gold)})</span><span>Food ${Math.floor(f.food)} (${sg(inc.food)})</span>
      <span>Iron ${Math.floor(f.iron)} (${sg(inc.iron)})</span><span>Timber ${Math.floor(f.timber)} (${sg(inc.timber)})</span></span>
      <span>Provinces ${C.owned(me).length}/${D.campaignRules.victoryProvinces} to win</span><span class="spacer"></span>
      <button data-act="diplo">Diplomacy</button><button data-act="gens">Commanders</button>
      <button data-act="save">Save</button><button data-act="export">Export</button><button data-act="menu">Menu</button>
      <button class="primary" data-act="end">End turn</button>`;
    document.getElementById('right').innerHTML = C.log.slice(0, 14).map((l) => `<div>${l}</div>`).join('');
    document.getElementById('left').innerHTML = this.provincePanel();
  }

  provincePanel() {
    const C = this.C, D = this.D, id = this.sel, me = C.player.faction;
    if (!id) return `<h3>Command the map</h3><p class="muted">Click a province. Drag to pan; scroll or pinch to zoom: world view, regional view, then province view with illustrated terrain.</p>
      <p class="muted">Select an army in one of your provinces, then click a highlighted neighbour to move or attack.</p>`;
    const sp = D.provinces[id], st = C.p[id], mine = st.owner === me, ownerName = C.fname(st.owner);
    const img = D.map.regionImages[sp.regionId] ? `<img src="${D.map.regionImages[sp.regionId]}" alt="">` : '';
    let h = `${img}<h3>${sp.name} <span class="muted">${sp.id}</span></h3>
      <div><span class="tag">${sp.regionName}</span><span class="tag">${sp.terrain}</span><span class="tag">${sp.role}</span></div>
      <div class="row"><b style="color:${st.owner === 'neutral' ? '#aaa' : D.factions[st.owner].color}">${ownerName}</b></div>
      <div class="muted">Loyalty ${Math.round(st.loyalty)} - Fort ${st.fort}/${D.campaignRules.maxFort} - Manpower ${Math.floor(sp.manpower / 20)}/turn${st.blocked ? ' - BLOCKED ' + st.blocked : ''}</div>
      <div class="muted">Yields: ${['gold', 'food', 'iron', 'timber'].filter((k) => sp.income[k]).map((k) => `${k} ${sp.income[k] / 10}`).join(', ') || 'none'}</div>
      <div class="muted">Garrison: ${C.clean(st.garrison).map((e) => `${e.count} ${C.units(e.unit).name}`).join(', ') || 'none'}</div>`;
    for (const a of C.armiesAt(id)) {
      const own = C.isPlayer(a.faction), cmd = C.commanderOf(a);
      h += `<div class="army"><b>${C.fname(a.faction)} army</b> (${C.count(a.units)})<br><span class="muted">${a.units.map((e) => `${e.count} ${C.units(e.unit).name}`).join(', ')}</span>`;
      if (own) h += `<br>Commander: ${cmd.name}<div class="row">
        <button class="small" data-act="selarmy" data-id="${a.id}" ${a.moved ? 'disabled' : ''}>${this.selArmy === a.id ? 'Selected - click a target' : a.moved ? 'Moved' : 'Move / attack'}</button>
        <button class="small" data-act="cmd" data-id="${a.id}">Commander</button></div>`;
      h += '</div>';
    }
    if (this.selArmy) h += '<div class="row"><button data-act="cancel">Cancel move</button></div>';
    if (mine) {
      const fd = D.factions[me], opts = fd.units.filter((u) => C.units(u).type !== 'naval' || sp.isPort);
      const left = Math.floor(sp.manpower / 20) - st.recruited, fc = D.campaignRules.fortifyCost;
      h += `<div class="row"><select id="usel">${opts.map((u) => { const c = C.recruitCost(u); return `<option value="${u}">${C.units(u).name} - ${c.gold}g${c.iron ? ' ' + c.iron + 'i' : ''}${c.timber ? ' ' + c.timber + 't' : ''}</option>`; }).join('')}</select>
        <button data-act="recruit" ${left > 0 ? '' : 'disabled'}>Recruit (${Math.max(0, left)} left)</button></div>
        <div class="row"><button data-act="muster">Muster army</button><button data-act="fort">Fortify (${fc.gold}g ${fc.iron}i ${fc.timber}t)</button></div>`;
    }
    return h;
  }

  onUiClick(e) {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const act = el.dataset.act, C = this.C, id = this.sel, ret = (r) => { if (r && r.msg) GAME.toast(r.msg); this.refreshUI(); };
    switch (act) {
      case 'end': return this.endTurn();
      case 'save': return GAME.toast(GAME.saveCampaign(C) ? 'Campaign saved.' : 'Could not save. Browser storage may be full or disabled.');
      case 'export': try { GAME.exportCampaign(C); GAME.toast('Campaign export started.'); } catch (err) { GAME.toast(err.message); } return;
      case 'menu': document.getElementById('ui').innerHTML = ''; return this.scene.start('Menu');
      case 'recruit': return ret(C.recruit(id, document.getElementById('usel').value));
      case 'muster': return ret(C.muster(id));
      case 'fort': return ret(C.fortify(id));
      case 'selarmy': this.selArmy = this.selArmy === +el.dataset.id ? null : +el.dataset.id; return this.refreshUI();
      case 'cancel': this.selArmy = null; return this.refreshUI();
      case 'cmd': return this.commanderModal(+el.dataset.id);
      case 'setcmd': this.modal(null); ret(C.assignCommander(+el.dataset.id, el.dataset.g || null)); return this.commanderModal(+el.dataset.id);
      case 'gens': return this.generalsModal();
      case 'diplo': return this.diploModal();
      case 'dip': { const r = C.diplomacy(el.dataset.a, el.dataset.f); GAME.toast(r.msg || ''); this.refreshUI(); return this.diploModal(); }
      case 'close': return this.closeModal();
      case 'war': this.closeModal(); return this.tryMove(this._warTarget, true);
      case 'fight': return this.startFight();
      case 'auto': return this.autoFight();
      case 'next': return this.closeModal();
      case 'tomenu': document.getElementById('ui').innerHTML = ''; return this.scene.start('Menu');
    }
  }

  // ---------- moving, battles, turns ----------
  tryMove(to, declareWar) {
    const C = this.C, r = C.moveArmy(this.selArmy, to, { declareWar });
    if (r.needsWar) { this._warTarget = to; return this.modal('Declare war?', `<p>Attacking ${C.sp(to).name} means war with <b>${C.fname(r.needsWar)}</b>.</p>`, [['Declare war', 'war', 'primary'], ['Cancel', 'close']]); }
    if (!r.ok) { GAME.toast(r.msg); return; }
    this.selArmy = null; this.refreshUI();
    if (r.kind === 'battle') this.battlePrompt(r.battle);
  }

  battlePrompt(b) {
    const C = this.C, s = C.battleSetup(b); this._battle = b; this._setup = s;
    const me = C.strength(s.playerUnits, s.commander), foe = C.strength(s.enemyUnits) * (s.playerIsAttacker ? s.enemyDefMult : 1);
    const odds = me / Math.max(0.1, foe), label = odds > 1.5 ? 'Favourable' : odds > 0.9 ? 'Even' : 'Dangerous';
    const list = (l) => l.map((e) => `${e.count} ${C.units(e.unit).name}`).join(', ');
    this.modal(`${s.playerIsAttacker ? 'Attack' : 'Defend'}: ${s.province}`, `<p class="muted">Terrain: ${s.terrain}${s.hasFort ? ' - fortified (level ' + s.fort + ')' : ''}</p>
      <p><b>Your forces</b> (${s.commander.name}): ${list(s.playerUnits)}<br><b>Enemy</b>: ${list(s.enemyUnits)}</p><p>Odds: <b>${label}</b> (${odds.toFixed(2)})</p>`,
      [['Fight in real time', 'fight', 'primary'], ['Auto-resolve', 'auto']]);
  }

  startFight() {
    document.getElementById('ui').innerHTML = '';
    this.scene.start('Battle', { mode: 'campaign', setup: this._setup, battle: this._battle });
  }

  autoFight() {
    const res = this.C.autoResolve(this._battle);
    this.afterBattleDone(this._battle, res, null);
  }

  resumeAfterBattle() {
    const ab = GAME.afterBattle; GAME.afterBattle = null;
    if (!ab) { this.nextPending(); return; }
    const res = this.C.applyBattleResult(ab.battle, ab.summary);
    this.afterBattleDone(ab.battle, res, ab.summary);
  }

  afterBattleDone(b, res, sum) {
    const C = this.C;
    C.pending = C.pending.filter((x) => x.attackerArmy !== b.attackerArmy);
    this.refreshUI();
    const won = res.playerWon, name = C.sp(b.to).name;
    this.modal(won ? 'Victory' : 'Defeat', `<p>${won ? 'Your forces prevailed' : 'Your forces were beaten'} at <b>${name}</b>.</p>${res.xpGain ? `<p class="muted">${C.gen[res.xpWho].name} gained ${res.xpGain} XP.</p>` : ''}`, [['Continue', 'next', 'primary']]);
    this.afterModal = () => { if (C.over) this.gameOver(); else this.nextPending(); };
  }

  nextPending() {
    const C = this.C;
    if (C.over) return this.gameOver();
    if (C.pending.length) this.battlePrompt(C.pending[0]);
  }

  endTurn() {
    const C = this.C; this.selArmy = null;
    C.endTurn();
    if (!GAME.saveCampaign(C)) GAME.toast('Autosave failed. Export your campaign to keep a backup.');
    this.refreshUI();
    if (C.over) return this.gameOver();
    this.nextPending();
  }

  gameOver() {
    const won = this.C.over === 'won';
    this.modal(won ? 'The subcontinent is united!' : 'Your realm has fallen', `<p>${won ? 'Your banners fly over Aryavarta.' : 'You no longer hold a single province.'}</p>`, [['Back to menu', 'tomenu', 'primary']]);
    this.afterModal = null;
  }

  // ---------- modals ----------
  modal(title, body, buttons) {
    const m = document.getElementById('modal');
    if (!title) { m.innerHTML = ''; return; }
    m.innerHTML = `<div class="modal-bg"><div class="modal"><h2>${title}</h2>${body}<div class="btns">${(buttons || []).map(([l, a, c, x]) => `<button class="${c || ''}" data-act="${a}" ${x || ''}>${l}</button>`).join('')}</div></div></div>`;
  }

  closeModal() {
    document.getElementById('modal').innerHTML = '';
    const cb = this.afterModal; this.afterModal = null; if (cb) cb();
  }

  commanderModal(armyId) {
    const C = this.C, a = C.armies.find((x) => x.id === armyId), list = Object.values(C.gen).filter((g) => g.unlocked && g.id !== 'captain');
    const rows = list.map((g) => `<tr><td><b>${g.name}</b><br><span class="muted">${g.specialty}</span></td><td>Lv ${g.level}</td><td>V${g.valor} I${g.intelligence} L${g.leadership} A${g.agility}</td>
      <td><button class="small" data-act="setcmd" data-id="${armyId}" data-g="${g.id}" ${a.general === g.id ? 'disabled' : ''}>${a.general === g.id ? 'Leading' : 'Assign'}</button></td></tr>`).join('');
    this.modal('Choose a commander', `<table>${rows}</table><p class="muted">Without a legendary commander an army is led by a Veteran Captain. More commanders join as you conquer (every ${this.D.campaignRules.unlockEvery} provinces).</p>`,
      [['Remove commander', 'setcmd', '', `data-id="${armyId}" data-g=""`], ['Close', 'close', 'primary']]);
  }

  generalsModal() {
    const C = this.C, rows = Object.values(C.gen).filter((g) => g.id !== 'captain').map((g) =>
      `<tr><td><b>${g.name}</b><br><span class="muted">${g.activeSkill}: ${g.activeEffect}</span></td><td>${g.unlocked ? 'Lv ' + g.level + ' (' + g.xp + ' xp)' : 'Locked'}</td><td>V${g.valor} I${g.intelligence} L${g.leadership} A${g.agility}</td></tr>`).join('');
    this.modal('Legendary commanders', `<table>${rows}</table>`, [['Close', 'close', 'primary']]);
  }

  diploModal() {
    const C = this.C, me = C.player.faction;
    const rows = Object.keys(C.f).filter((f) => f !== me && C.f[f].alive).map((f) => {
      const s = C.getStatus(me, f), rel = Math.round(C.getRel(me, f)), b = (a, l) => `<button class="small" data-act="dip" data-a="${a}" data-f="${f}">${l}</button>`;
      return `<tr><td><b style="color:${this.D.factions[f].color}">${C.fname(f)}</b></td><td>${s}</td><td>${rel}</td><td>${C.owned(f).length}</td>
        <td>${s === 'war' ? b('peace', 'Peace') : b('war', 'War') + b('trade', 'Trade') + b('alliance', 'Alliance')}</td></tr>`;
    }).join('');
    this.modal('Diplomacy', `<table><tr><th>Faction</th><th>Status</th><th>Trust</th><th>Provinces</th><th>Actions</th></tr>${rows}</table>
      <p class="muted">Trade and peace slowly build trust. Alliances need trust 30+. Peace is accepted after a few turns of war or when one side is clearly weaker.</p>`, [['Close', 'close', 'primary']]);
  }
}
