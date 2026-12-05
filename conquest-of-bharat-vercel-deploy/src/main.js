/* Entry point. GAME holds the state shared between scenes. */
window.GAME = {
  data: window.GAME_DATA,
  campaign: null,      // current Campaign instance
  afterBattle: null,   // { battle, summary } handed from BattleScene back to CampaignScene
  SAVE_KEY: 'conquest_of_bharat_save_v1',
};

GAME.hasSave = () => SaveManager.hasSave();
GAME.saveCampaign = (campaign = GAME.campaign) => SaveManager.save(campaign);
GAME.loadCampaign = () => SaveManager.load(GAME.data, Campaign);
GAME.exportCampaign = (campaign = GAME.campaign) => SaveManager.download(campaign);

GAME.toast = function (msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.className = 'show';
  clearTimeout(GAME._toastT);
  GAME._toastT = setTimeout(() => { el.className = ''; }, 2600);
};

GAME.hex = (s) => parseInt(String(s).replace('#', ''), 16);

window.addEventListener('load', () => {
  GAME.phaser = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: 1280,
    height: 720,
    backgroundColor: '#10161c',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    input: { mouse: { preventDefaultWheel: true }, touch: { capture: true } },
    scene: [BootScene, MenuScene, CampaignScene, BattleScene],
  });
});
