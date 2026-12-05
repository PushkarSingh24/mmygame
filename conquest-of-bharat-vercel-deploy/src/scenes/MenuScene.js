/* Main menu: pick a faction and a starting general, continue a save, or try a quick battle. */
class MenuScene extends Phaser.Scene {
  constructor() { super('Menu'); }

  create() {
    const D = GAME.data, ui = document.getElementById('ui');
    const img = this.add.image(640, 360, 'world').setAlpha(0.45);
    img.setScale(Math.max(1280 / img.width, 720 / img.height));
    this.sel = { faction: 'surya', general: 'ashoka' };
    const factions = Object.values(D.factions).filter((f) => f.id !== 'neutral');
    const gens = Object.values(D.generals).filter((g) => g.starter);
    const hasSave = GAME.hasSave();

    ui.innerHTML = `
      <div class="menu"><div class="box">
        <h1>The Conquest of Bharat</h1>
        <div class="sub">An alternate-history strategy RPG. Turn-based conquest, real-time battles. (Test build)</div>
        <div class="row"><b>1. Choose your faction</b>
          <select id="fsel">${factions.map((f) => `<option value="${f.id}">${f.name} - ${f.identity} (${D.provinces[f.capital].name})</option>`).join('')}</select></div>
        <b>2. Choose your legendary commander</b>
        <div class="cards" id="gcards">${gens.map((g) => `
          <div class="card" data-g="${g.id}"><b>${g.name}</b><br><span class="muted">${g.specialty}</span><br>
          Valor ${g.valor} - Int ${g.intelligence}<br>Lead ${g.leadership} - Agi ${g.agility}<br><i>${g.activeSkill}</i></div>`).join('')}</div>
        <p class="muted">Names and borders are fictional. Historical generals appear as legendary commanders in an alternate timeline.</p>
        <div class="row">
          <button class="primary" data-act="new">Start campaign</button>
          <button data-act="cont" ${hasSave ? '' : 'disabled'}>Continue</button>
          <button data-act="quick">Quick battle</button>
          <button data-act="export" ${hasSave ? '' : 'disabled'}>Export save</button>
          <button data-act="import">Import save</button>
          <input id="savefile" type="file" accept="application/json,.json" hidden>
        </div>
        <p class="muted" style="font-size:12px">Map: drag to pan, wheel or pinch to zoom (far / regional / province views). Battle: WASD move, mouse aim, click attack, Tab tactical view. Full controls are shown in battle.</p>
      </div></div>`;
    const mark = () => ui.querySelectorAll('.card').forEach((c) => c.classList.toggle('sel', c.dataset.g === this.sel.general));
    mark();
    ui.querySelector('#fsel').onchange = (e) => { this.sel.faction = e.target.value; };
    ui.onclick = (e) => {
      const card = e.target.closest('.card');
      if (card) { this.sel.general = card.dataset.g; mark(); return; }
      const act = e.target.dataset && e.target.dataset.act;
      if (act === 'new') {
        GAME.campaign = new Campaign(D, { faction: this.sel.faction, general: this.sel.general, seed: (Date.now() & 0xffffff) + 1 });
        this.leave('Campaign');
      } else if (act === 'cont') {
        GAME.campaign = GAME.loadCampaign();
        if (GAME.campaign) this.leave('Campaign'); else GAME.toast('No valid campaign save was found.');
      } else if (act === 'quick') this.leave('Battle', { mode: 'quick', generalId: this.sel.general });
      else if (act === 'export') { try { GAME.exportCampaign(GAME.loadCampaign()); } catch (err) { GAME.toast(err.message); } }
      else if (act === 'import') { const input = ui.querySelector('#savefile'); if (input) input.click(); }
    };
    const fileInput = ui.querySelector('#savefile');
    if (fileInput) fileInput.onchange = async () => {
      const file = fileInput.files && fileInput.files[0]; if (!file) return;
      try { GAME.campaign = SaveManager.importText(await file.text(), D, Campaign); const cont = ui.querySelector('[data-act="cont"]'); if (cont) cont.disabled = false; const exp = ui.querySelector('[data-act="export"]'); if (exp) exp.disabled = false; GAME.toast('Campaign imported. Choose Continue to play.'); }
      catch (err) { GAME.toast(err.message || 'Could not import that save.'); }
      fileInput.value = '';
    };
  }

  leave(scene, data) { document.getElementById('ui').innerHTML = ''; document.getElementById('ui').onclick = null; this.scene.start(scene, data); }
}
