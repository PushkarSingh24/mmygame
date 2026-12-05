/* Loads art and generates the small textures used in battles (no external sprites needed). */
class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }

  preload() {
    const D = GAME.data, m = D.map;
    this.add.text(640, 340, 'Loading...', { fontFamily: 'sans-serif', fontSize: '28px', color: '#e0b04a' }).setOrigin(0.5);
    this.load.image('world', m.image);
    this.load.image('prov_close', m.provinceCloseImage);
    for (const [rid, path] of Object.entries(m.regionImages)) this.load.image('reg_' + rid, path);
    // Isometric settlement art used by the campaign map.
    for (const key of ['hamlet','walled_town','citadel','hill_fort','coastal_village','seaport','monastery','river_town']) {
      this.load.image('settlement_' + key, 'assets/settlements/' + key + '.png');
    }
  }

  create() {
    const mk = (key, w, h, draw) => {
      const g = this.make.graphics({ x: 0, y: 0, add: false });
      draw(g); g.generateTexture(key, w, h); g.destroy();
    };
    const unit = (key, fill, edge, r, size) => mk(key, size, size, (g) => {
      const c = size / 2;
      g.fillStyle(edge, 1); g.fillCircle(c, c, r + 2);
      g.fillStyle(fill, 1); g.fillCircle(c, c, r);
      g.fillStyle(0xffffff, 1); g.fillTriangle(c + r - 2, c - 4, c + r - 2, c + 4, c + r + 5, c); // facing notch
    });
    unit('p_soldier', 0x3a7bd5, 0x14365c, 12, 40);
    unit('p_archer', 0x5aa0e8, 0x14365c, 9, 40);
    unit('e_soldier', 0xc0453a, 0x5c1a14, 12, 40);
    unit('e_archer', 0xe06a5e, 0x5c1a14, 9, 40);
    unit('general', 0xe0b04a, 0x6b4a00, 16, 52);
    mk('tree', 64, 64, (g) => { g.fillStyle(0x1f3d1f, 1); g.fillCircle(32, 32, 30); g.fillStyle(0x2f6a2f, 1); g.fillCircle(28, 28, 20); });
    mk('rock', 64, 64, (g) => { g.fillStyle(0x4a4a4a, 1); g.fillCircle(32, 32, 30); g.fillStyle(0x7a7a7a, 1); g.fillCircle(27, 27, 19); });
    this.scene.start('Menu');
  }
}
